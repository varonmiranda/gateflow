import json
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import desc
from sqlalchemy.orm import Session

from adapters import ERPAdapter
from auth import (
    create_auth_token,
    display_pg,
    get_current_user,
    normalize_pg,
    require_roles,
    user_to_dict,
    verify_password,
)
from database import get_db
from escalation_engine import evaluate_escalations
from models import (
    ASN,
    AgentIntervention,
    AuditLog,
    AutopilotPolicy,
    Buyer,
    BuyerLeaveSchedule,
    CleanupDebt,
    ExceptionRecord,
    HistoricalRollup,
    MasterDataHygieneDebt,
    MockEmail,
    SchedulingAgreement,
    Supplier,
    User,
)
from regression_worker import train_regression_models


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(dt: Optional[datetime]) -> datetime:
    if dt is None:
        return utcnow()
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _safe_json(raw: Optional[str], fallback: Any = None) -> Any:
    if not raw:
        return fallback
    try:
        return json.loads(raw)
    except Exception:
        return fallback


def _write_audit(
    db: Session,
    actor: str,
    action: str,
    sap_payload: Optional[Any] = None,
    sap_response: Optional[Any] = None,
    exception_id: Optional[int] = None,
) -> None:
    db.add(
        AuditLog(
            exception_id=exception_id,
            actor=actor,
            action=action,
            sap_payload=json.dumps(sap_payload) if isinstance(sap_payload, (dict, list)) else sap_payload,
            sap_response=json.dumps(sap_response) if isinstance(sap_response, (dict, list)) else sap_response,
            timestamp=utcnow(),
        )
    )


class LoginRequest(BaseModel):
    email: str
    password: str


class AdvanceClockRequest(BaseModel):
    exception_id: Optional[int] = None
    minutes: float = 15.0


class TierApproveRequest(BaseModel):
    override_reason: Optional[str] = None
    note: Optional[str] = None


class TierRejectRequest(BaseModel):
    reason: Optional[str] = "Rejected during escalation review."


def _ticket_payload(
    exc: ExceptionRecord,
    asn: ASN,
    sa: Optional[SchedulingAgreement],
    buyer_map: Dict[str, Buyer],
    now: datetime,
    email_name_map: Optional[Dict[str, str]] = None,
    hygiene_issue_map: Optional[Dict[int, str]] = None,
) -> Dict[str, Any]:
    proposed = _safe_json(exc.proposed_action_json, {}) or {}
    missed = _safe_json(exc.missed_tiers_json, []) or []
    elapsed = max(
        float(exc.elapsed_minutes or 0.0),
        (now - _as_utc(exc.created_at)).total_seconds() / 60.0,
    )
    tier = int(exc.escalation_tier or 1)
    tier_deadline_mins = tier * 15.0
    seconds_left = max(0, int(round((tier_deadline_mins - elapsed) * 60)))
    total_45_left = max(0, int(round((45.0 - elapsed) * 60)))
    doh = (
        round(sa.plant_stock_qty / sa.daily_consumption_qty, 2)
        if (sa and sa.daily_consumption_qty > 0)
        else 99.0
    )
    pg_db = sa.purch_group if sa else "PG2"
    buyer = buyer_map.get(pg_db)
    est_val = float(proposed.get("estimated_value") or 0.0)
    add_qty = float(proposed.get("add_qty") or max(0.0, asn.invoiced_qty - (sa.open_qty if sa else 0.0)))
    return {
        "exception_id": exc.id,
        "asn_number": asn.asn_number,
        "truck_number": asn.truck_number,
        "invoice_number": asn.invoice_number,
        "sa_number": asn.sa_number,
        "item_no": asn.item_no,
        "part_number": asn.part_number,
        "part_desc": sa.part_desc if sa else "",
        "vendor_name": asn.vendor_name or (sa.vendor_name if sa else "Unknown"),
        "purch_group": display_pg(pg_db),
        "purch_group_db": pg_db,
        "buyer_name": buyer.buyer_name if buyer else "Unassigned",
        "assigned_buyer_email": exc.assigned_buyer_email,
        "error_type": exc.error_type,
        "error_detail": exc.error_detail,
        "invoiced_qty": asn.invoiced_qty,
        "open_qty": sa.open_qty if sa else 0.0,
        "mrp_demand_qty": sa.mrp_demand_qty if sa else 0.0,
        "add_qty": add_qty,
        "estimated_value": round(est_val, 2),
        "doh": doh,
        "line_stop_critical": bool(asn.line_stop_critical or doh < 1.5),
        "escalation_tier": tier,
        "elapsed_minutes": round(elapsed, 2),
        "window_seconds_remaining": seconds_left,
        "failsafe_seconds_remaining": total_45_left,
        "missed_tiers": missed,
        "physically_quarantined": bool(exc.physically_quarantined or asn.quarantined),
        "routing_source": exc.routing_source or "ERP_DEFAULT",
        "original_buyer_email": exc.original_buyer_email,
        "original_buyer_name": (email_name_map or {}).get(exc.original_buyer_email or "", exc.original_buyer_email) if exc.original_buyer_email else None,
        "sla_exempt_buyer_email": exc.sla_exempt_buyer_email,
        "hygiene_issue_type": (hygiene_issue_map or {}).get(exc.id),
        "status": exc.status,
        "created_at": exc.created_at.isoformat(),
    }


def _emails_for_role(db: Session, user: User) -> List[Dict[str, Any]]:
    q = db.query(MockEmail)
    if user.role == "BUYER":
        q = q.filter(MockEmail.recipient_role == "BUYER", MockEmail.recipient_email == user.email)
    else:
        q = q.filter(MockEmail.recipient_role == user.role)
    rows = q.order_by(desc(MockEmail.id)).limit(50).all()
    return [
        {
            "id": e.id,
            "exception_id": e.exception_id,
            "recipient_email": e.recipient_email,
            "recipient_role": e.recipient_role,
            "subject": e.subject,
            "body_html": e.body_html,
            "metadata": _safe_json(e.metadata_json, {}),
            "sent_at": e.sent_at.isoformat(),
            "is_read": e.is_read,
        }
        for e in rows
    ]


def build_rbac_router(
    adapter_factory: Callable[[Session], ERPAdapter],
    quarantine_loc_getter: Callable[[], str],
    sc_metrics_fn: Callable[..., Dict[str, Any]],
) -> APIRouter:
    router = APIRouter()

    # ---------- Auth ----------
    @router.post("/api/auth/login")
    def login(body: LoginRequest, db: Session = Depends(get_db)):
        email = body.email.strip().lower()
        user = db.query(User).filter(User.email == email).first()
        if not user or not verify_password(body.password, user.password_hash):
            raise HTTPException(status_code=401, detail="Invalid email or password.")
        token = create_auth_token(user)
        return {
            "access_token": token,
            "token_type": "bearer",
            "user": user_to_dict(user),
        }

    @router.get("/api/auth/me")
    def auth_me(user: User = Depends(get_current_user)):
        return user_to_dict(user)

    # ---------- Demo Clock Advance ----------
    @router.post("/api/demo/advance-clock")
    def advance_clock(
        body: AdvanceClockRequest,
        db: Session = Depends(get_db),
        user: User = Depends(get_current_user),
    ):
        erp = adapter_factory(db)
        events = evaluate_escalations(
            db=db,
            erp=erp,
            target_exception_id=body.exception_id,
            advance_minutes=max(1.0, min(60.0, float(body.minutes))),
            quarantine_loc=quarantine_loc_getter(),
        )
        open_count = db.query(ExceptionRecord).filter(ExceptionRecord.status == "OPEN").count()
        return {
            "advanced_minutes": body.minutes,
            "triggered_by": user.email,
            "events": events,
            "open_exceptions": open_count,
        }

    # ---------- Agent Interventions Ledger (MRPC, SC_HEAD, PLANT_HEAD) ----------
    @router.get("/api/agent-interventions")
    def list_agent_interventions(
        path: Optional[str] = Query(default=None),
        db: Session = Depends(get_db),
        _user: User = Depends(require_roles("MRPC", "SC_HEAD", "PLANT_HEAD")),
    ):
        q = db.query(AgentIntervention)
        if path and path != "ALL":
            q = q.filter(AgentIntervention.decision_path == path)
        rows = q.order_by(desc(AgentIntervention.id)).all()

        all_rows = db.query(AgentIntervention).all()
        line_stops_prevented = 0
        for r in all_rows:
            snap = _safe_json(r.parameters_snapshot_json, {}) or {}
            if float(snap.get("doh", 99.0)) < 1.5:
                line_stops_prevented += 1

        return {
            "kpis": {
                "total_interventions": len(all_rows),
                "auto_approved": sum(1 for r in all_rows if r.decision_path == "AUTO_APPROVE_AND_UPDATE_ERP"),
                "auto_quarantined": sum(1 for r in all_rows if r.decision_path == "AUTO_QUARANTINE_AND_RELEASE_TRUCK"),
                "hard_rejected": sum(1 for r in all_rows if r.decision_path == "HARD_REJECT_AND_HOLD"),
                "line_stops_prevented": line_stops_prevented,
                "avg_response_breach_mins": 45.0 if all_rows else 0.0,
            },
            "items": [
                {
                    "id": r.id,
                    "exception_id": r.exception_id,
                    "asn_number": r.asn_number,
                    "truck_number": r.truck_number,
                    "vendor_name": r.vendor_name,
                    "purch_group": r.purch_group,
                    "missed_chain": r.missed_chain,
                    "parameters_snapshot": _safe_json(r.parameters_snapshot_json, {}),
                    "decision_path": r.decision_path,
                    "action_taken": r.action_taken,
                    "erp_response": _safe_json(r.erp_response, r.erp_response),
                    "created_at": r.created_at.isoformat(),
                }
                for r in rows
            ],
        }

    # ---------- Cleanup Debt ----------
    @router.get("/api/cleanup-debt")
    def list_cleanup_debt(
        db: Session = Depends(get_db),
        user: User = Depends(require_roles("BUYER", "MRPC", "SC_HEAD", "PLANT_HEAD")),
    ):
        q = db.query(CleanupDebt)
        if user.role == "BUYER":
            q = q.filter(CleanupDebt.assigned_buyer_email == user.email)
        rows = q.order_by(desc(CleanupDebt.id)).all()
        return [
            {
                "id": d.id,
                "exception_id": d.exception_id,
                "asn_number": d.asn_number,
                "vendor_name": d.vendor_name,
                "purch_group": d.purch_group,
                "assigned_buyer_email": d.assigned_buyer_email,
                "reason": d.reason,
                "decision_path": d.decision_path,
                "status": d.status,
                "due_at": d.due_at.isoformat(),
                "created_at": d.created_at.isoformat(),
                "completed_at": d.completed_at.isoformat() if d.completed_at else None,
            }
            for d in rows
        ]

    @router.post("/api/cleanup-debt/{debt_id}/complete")
    def complete_cleanup_debt(
        debt_id: int,
        db: Session = Depends(get_db),
        user: User = Depends(require_roles("BUYER", "MRPC", "SC_HEAD")),
    ):
        row = db.query(CleanupDebt).filter(CleanupDebt.id == debt_id).first()
        if not row:
            raise HTTPException(status_code=404, detail="Cleanup task not found.")
        if user.role == "BUYER" and row.assigned_buyer_email != user.email:
            raise HTTPException(status_code=403, detail="Cannot modify another buyer's cleanup debt.")
        row.status = "COMPLETED"
        row.completed_at = utcnow()
        _write_audit(
            db=db,
            exception_id=row.exception_id,
            actor=user.email,
            action="CLEANUP_DEBT_COMPLETED",
            sap_payload={"debt_id": debt_id, "asn_number": row.asn_number},
            sap_response={"status": "COMPLETED"},
        )
        db.commit()
        return {"status": "COMPLETED", "id": debt_id}

    # ---------- Role-Scoped Workspaces ----------
    @router.get("/api/views/role/deo")
    def view_deo(
        truck_number: Optional[str] = Query(default=None),
        db: Session = Depends(get_db),
        user: User = Depends(require_roles("DEO")),
    ):
        asns_q = db.query(ASN).filter(ASN.is_historical == False)  # noqa: E712
        all_live = asns_q.all()
        by_truck: Dict[str, List[ASN]] = defaultdict(list)
        for a in all_live:
            by_truck[a.truck_number].append(a)
        trucks = [
            {
                "truck_number": trk,
                "total_asns": len(items),
                "pending": sum(1 for i in items if i.status == "PENDING"),
                "cleared": sum(1 for i in items if i.status == "CLEARED"),
                "waiting": sum(1 for i in items if i.status in ("AWAITING_BUYER", "BLOCKED")),
            }
            for trk, items in sorted(by_truck.items())
        ]
        filtered = [a for a in all_live if not truck_number or truck_number == "ALL" or a.truck_number == truck_number]
        excs = {e.asn_number: e for e in db.query(ExceptionRecord).order_by(desc(ExceptionRecord.id)).all()}
        return {
            "trucks": trucks,
            "asns": [
                {
                    "asn_number": a.asn_number,
                    "truck_number": a.truck_number,
                    "invoice_number": a.invoice_number,
                    "sa_number": a.sa_number,
                    "item_no": a.item_no,
                    "part_number": a.part_number,
                    "invoiced_qty": a.invoiced_qty,
                    "vendor_name": a.vendor_name,
                    "status": a.status,
                    "quarantined": bool(a.quarantined),
                    "escalation_tier": excs[a.asn_number].escalation_tier if a.asn_number in excs else None,
                    "created_at": a.created_at.isoformat(),
                }
                for a in sorted(filtered, key=lambda x: x.asn_number)
            ],
            "inbox": _emails_for_role(db, user),
        }

    @router.get("/api/views/role/buyer")
    def view_buyer(
        db: Session = Depends(get_db),
        user: User = Depends(require_roles("BUYER")),
    ):
        now = utcnow()
        pg_db = normalize_pg(user.purch_group)
        buyer_map = {b.purch_group: b for b in db.query(Buyer).all()}
        sa_map = {(s.sa_number, s.item_no): s for s in db.query(SchedulingAgreement).all()}
        asn_map = {a.asn_number: a for a in db.query(ASN).filter(ASN.is_historical == False).all()}  # noqa: E712

        open_excs = (
            db.query(ExceptionRecord)
            .filter(ExceptionRecord.status == "OPEN", ExceptionRecord.escalation_tier == 1)
            .order_by(ExceptionRecord.created_at)
            .all()
        )
        email_name_map = {u.email: u.full_name for u in db.query(User).all()}
        hygiene_map = {h.exception_id: h.issue_type for h in db.query(MasterDataHygieneDebt).all() if h.exception_id}
        my_tickets = []
        for ex in open_excs:
            asn = asn_map.get(ex.asn_number)
            if not asn:
                continue
            sa = sa_map.get((asn.sa_number, asn.item_no))
            # Strict ownership: if delegated/overridden, match ONLY assigned_buyer_email
            if ex.assigned_buyer_email == user.email:
                my_tickets.append(_ticket_payload(ex, asn, sa, buyer_map, now, email_name_map, hygiene_map))
            elif (ex.routing_source or "ERP_DEFAULT") == "ERP_DEFAULT" and not ex.original_buyer_email and sa and sa.purch_group == pg_db:
                my_tickets.append(_ticket_payload(ex, asn, sa, buyer_map, now, email_name_map, hygiene_map))

        pre_gate_gaps = []
        for sa in sa_map.values():
            if sa.purch_group != pg_db:
                continue
            doh = round(sa.plant_stock_qty / sa.daily_consumption_qty, 2) if sa.daily_consumption_qty > 0 else 99.0
            if sa.open_qty == 0 or doh < 2.5:
                pre_gate_gaps.append(
                    {
                        "sa_number": sa.sa_number,
                        "item_no": sa.item_no,
                        "part_number": sa.part_number,
                        "part_desc": sa.part_desc,
                        "vendor_name": sa.vendor_name,
                        "open_qty": sa.open_qty,
                        "mrp_demand_qty": sa.mrp_demand_qty,
                        "doh": doh,
                    }
                )

        debts = (
            db.query(CleanupDebt)
            .filter(CleanupDebt.assigned_buyer_email == user.email)
            .order_by(desc(CleanupDebt.id))
            .all()
        )

        return {
            "purch_group": user.purch_group,
            "my_decisions": my_tickets,
            "pre_gate_gaps": sorted(pre_gate_gaps, key=lambda x: x["doh"]),
            "cleanup_debt": [
                {
                    "id": d.id,
                    "asn_number": d.asn_number,
                    "vendor_name": d.vendor_name,
                    "reason": d.reason,
                    "decision_path": d.decision_path,
                    "status": d.status,
                    "due_at": d.due_at.isoformat(),
                }
                for d in debts
            ],
            "inbox": _emails_for_role(db, user),
        }

    @router.get("/api/views/role/mrpc")
    def view_mrpc(
        db: Session = Depends(get_db),
        user: User = Depends(require_roles("MRPC")),
    ):
        now = utcnow()
        buyer_map = {b.purch_group: b for b in db.query(Buyer).all()}
        sa_map = {(s.sa_number, s.item_no): s for s in db.query(SchedulingAgreement).all()}
        asn_map = {a.asn_number: a for a in db.query(ASN).filter(ASN.is_historical == False).all()}  # noqa: E712

        open_t2 = (
            db.query(ExceptionRecord)
            .filter(ExceptionRecord.status == "OPEN", ExceptionRecord.escalation_tier == 2)
            .order_by(ExceptionRecord.created_at)
            .all()
        )
        email_name_map = {u.email: u.full_name for u in db.query(User).all()}
        hygiene_map = {h.exception_id: h.issue_type for h in db.query(MasterDataHygieneDebt).all() if h.exception_id}
        escalated = [
            _ticket_payload(
                ex,
                asn_map[ex.asn_number],
                sa_map.get((asn_map[ex.asn_number].sa_number, asn_map[ex.asn_number].item_no)),
                buyer_map,
                now,
                email_name_map,
                hygiene_map,
            )
            for ex in open_t2
            if ex.asn_number in asn_map
        ]

        line_stop_radar = []
        for sa in sa_map.values():
            doh = round(sa.plant_stock_qty / sa.daily_consumption_qty, 2) if sa.daily_consumption_qty > 0 else 99.0
            if doh < 1.5:
                b = buyer_map.get(sa.purch_group)
                line_stop_radar.append(
                    {
                        "sa_number": sa.sa_number,
                        "item_no": sa.item_no,
                        "part_number": sa.part_number,
                        "part_desc": sa.part_desc,
                        "vendor_name": sa.vendor_name,
                        "purch_group": display_pg(sa.purch_group),
                        "buyer_name": b.buyer_name if b else "Unassigned",
                        "open_qty": sa.open_qty,
                        "mrp_demand_qty": sa.mrp_demand_qty,
                        "doh": doh,
                    }
                )

        # Buyer Team Scorecard
        all_excs = db.query(ExceptionRecord).all()
        debts = db.query(CleanupDebt).all()
        scorecard = []
        for b in buyer_map.values():
            # Attribute strictly to assigned_buyer_email (delegate during leave); exclude bounced SLA exemptions
            b_excs = [e for e in all_excs if e.assigned_buyer_email == b.buyer_email and e.sla_exempt_buyer_email != b.buyer_email]
            resolved = [e for e in b_excs if e.status in ("EXECUTED", "APPROVED") and e.resolved_at]
            sla_mins = [
                max(1.0, (_as_utc(e.resolved_at) - _as_utc(e.created_at)).total_seconds() / 60.0)
                for e in resolved
            ]
            avg_sla = round(sum(sla_mins) / len(sla_mins), 1) if sla_mins else 0.0
            breaches = sum(1 for e in b_excs if "BUYER" in (_safe_json(e.missed_tiers_json, []) or []))
            bailouts = sum(1 for e in b_excs if e.resolved_by_role in ("MRPC", "SC_HEAD", "AUTONOMOUS_AGENT"))
            bailout_rate = round((bailouts / max(1, len(b_excs))) * 100.0, 1)
            debt_open = sum(1 for d in debts if d.assigned_buyer_email == b.buyer_email and d.status == "OPEN")
            scorecard.append(
                {
                    "purch_group": display_pg(b.purch_group),
                    "buyer_name": b.buyer_name,
                    "buyer_email": b.buyer_email,
                    "total_exceptions": len(b_excs),
                    "avg_sla_mins": avg_sla,
                    "sla_breaches": breaches,
                    "bailout_rate_pct": bailout_rate,
                    "open_cleanup_debt": debt_open,
                }
            )

        today_str = now.strftime("%Y-%m-%d")
        active_leaves = (
            db.query(BuyerLeaveSchedule)
            .filter(BuyerLeaveSchedule.status.in_(["ACTIVE", "SCHEDULED"]), BuyerLeaveSchedule.start_date <= today_str, BuyerLeaveSchedule.end_date >= today_str)
            .count()
        )
        return {
            "escalated_decisions": escalated,
            "line_stop_radar": sorted(line_stop_radar, key=lambda x: x["doh"]),
            "buyer_scorecard": sorted(scorecard, key=lambda x: -x["bailout_rate_pct"]),
            "buyers": [
                {"buyer_name": b.buyer_name, "buyer_email": b.buyer_email, "purch_group": display_pg(b.purch_group)}
                for b in buyer_map.values()
            ],
            "agent_interventions_count": db.query(AgentIntervention).count(),
            "master_data_gaps_count": db.query(MasterDataHygieneDebt).filter(MasterDataHygieneDebt.status == "OPEN").count(),
            "active_leave_delegations": active_leaves,
            "inbox": _emails_for_role(db, user),
        }

    @router.post("/api/mrp/nudge-buyer/{sa_number}/{item_no}")
    def mrp_nudge_buyer(
        sa_number: str,
        item_no: str,
        db: Session = Depends(get_db),
        user: User = Depends(require_roles("MRPC")),
    ):
        sa = db.query(SchedulingAgreement).filter(SchedulingAgreement.sa_number == sa_number, SchedulingAgreement.item_no == item_no).first()
        if not sa:
            raise HTTPException(status_code=404, detail="Commitment line not found.")
        buyer = db.query(Buyer).filter(Buyer.purch_group == sa.purch_group).first()
        target_email = buyer.buyer_email if buyer else "buyer@plant.local"
        doh = round(sa.plant_stock_qty / sa.daily_consumption_qty, 1) if sa.daily_consumption_qty > 0 else 99.0
        db.add(
            MockEmail(
                recipient_email=target_email,
                recipient_role="BUYER",
                subject=f"[MRP Nudge] {sa.part_number} at {doh} DOH — Expedite Open Schedule",
                body_html=f"<p>MRP Controller ({user.full_name}) nudged you on <strong>{sa.vendor_name}</strong> ({sa.part_number}) currently at <strong>{doh} DOH</strong>.</p>",
                metadata_json=json.dumps({"kind": "MRP_NUDGE", "part_number": sa.part_number, "doh": doh}),
                sent_at=utcnow(),
                is_read=False,
            )
        )
        _write_audit(
            db=db,
            actor=user.email,
            action="MRP_BUYER_NUDGED",
            sap_payload={"sa_number": sa_number, "item_no": item_no, "doh": doh},
            sap_response={"nudged_email": target_email},
        )
        db.commit()
        return {"status": "NUDGED", "message": f"Sent nudge to {buyer.buyer_name if buyer else target_email} for {sa.part_number} ({doh} DOH)."}

    @router.get("/api/views/role/logistics")
    def view_logistics(
        db: Session = Depends(get_db),
        user: User = Depends(require_roles("LOGISTICS_MGR")),
    ):
        now = utcnow()
        live_asns = db.query(ASN).filter(ASN.is_historical == False).all()  # noqa: E712
        open_exc_by_asn = {
            e.asn_number: e
            for e in db.query(ExceptionRecord).filter(ExceptionRecord.status == "OPEN").all()
        }

        trucks: Dict[str, List[ASN]] = defaultdict(list)
        for a in live_asns:
            trucks[a.truck_number].append(a)

        yard_queue = []
        for trk, items in trucks.items():
            disputed = [i for i in items if i.status in ("AWAITING_BUYER", "BLOCKED")]
            if not disputed and all(i.status == "CLEARED" for i in items):
                continue
            oldest = min(_as_utc(i.created_at) for i in items)
            wait_mins = max(0.0, (now - oldest).total_seconds() / 60.0)
            all_q = all(i.quarantined for i in disputed) if disputed else False
            detention_usd = 0.0 if all_q else round(max(0.0, wait_mins - 30.0) * 3.0, 2)  # $180/hr = $3/min
            # Check max elapsed on associated open exceptions
            max_exc_elapsed = max(
                [float(open_exc_by_asn[i.asn_number].elapsed_minutes or wait_mins) for i in disputed if i.asn_number in open_exc_by_asn] or [wait_mins]
            )
            yard_queue.append(
                {
                    "truck_number": trk,
                    "vendors": sorted(list({i.vendor_name or "Unknown" for i in items})),
                    "total_asns": len(items),
                    "clean_count": sum(1 for i in items if i.status == "CLEARED"),
                    "disputed_count": len(disputed),
                    "wait_mins": round(max(wait_mins, max_exc_elapsed), 1),
                    "detention_cost_usd": detention_usd,
                    "physically_quarantined": all_q,
                    "can_quarantine": max(wait_mins, max_exc_elapsed) >= 20.0 and len(disputed) > 0 and not all_q,
                    "disputed_exception_ids": [open_exc_by_asn[i.asn_number].id for i in disputed if i.asn_number in open_exc_by_asn],
                    "status": "QUARANTINED" if all_q else "WAITING_AT_GATE",
                }
            )
        yard_queue.sort(key=lambda x: -x["wait_mins"])

        # DEO capacity & Shift x Error heatmap
        all_asns = db.query(ASN).all()
        deo_buckets: Dict[str, List[float]] = defaultdict(list)
        for a in all_asns:
            if a.processing_seconds and a.deo_name:
                deo_buckets[a.deo_name].append(float(a.processing_seconds))
        deo_capacity = [
            {
                "deo_name": deo,
                "processed": len(secs),
                "avg_sec_per_inv": round(sum(secs) / len(secs), 1),
                "inv_per_hr": round(3600.0 / max(1.0, sum(secs) / len(secs)), 1),
            }
            for deo, secs in deo_buckets.items()
        ]
        deo_capacity.sort(key=lambda x: -x["inv_per_hr"])

        all_excs = db.query(ExceptionRecord).all()
        err_types = ["ZERO_SCHEDULE_QTY", "QTY_VARIANCE", "PART_MISMATCH", "MISSING_ASN"]
        heatmap_rows = []
        max_cell = 1
        for sh in ("SHIFT_A", "SHIFT_B", "SHIFT_C"):
            cnt = Counter(e.error_type for e in all_excs if e.shift == sh)
            cells = [{"error_type": et, "count": cnt.get(et, 0)} for et in err_types]
            max_cell = max(max_cell, *[c["count"] for c in cells])
            heatmap_rows.append({"shift": sh, "cells": cells, "row_total": sum(c["count"] for c in cells)})

        return {
            "telemetry": {
                "active_trucks": len(yard_queue),
                "total_detention_usd": round(sum(t["detention_cost_usd"] for t in yard_queue), 2),
                "detention_rate_hr": 180,
                "quarantine_loc": quarantine_loc_getter(),
            },
            "yard_queue": yard_queue,
            "deo_capacity": deo_capacity,
            "shift_heatmap": {"columns": err_types, "max_cell": max_cell, "rows": heatmap_rows},
            "inbox": _emails_for_role(db, user),
        }

    @router.post("/api/exceptions/{exc_id}/quarantine-pallet")
    def quarantine_pallet_only(
        exc_id: int,
        db: Session = Depends(get_db),
        user: User = Depends(require_roles("LOGISTICS_MGR")),
    ):
        exc = db.query(ExceptionRecord).filter(ExceptionRecord.id == exc_id).first()
        if not exc:
            raise HTTPException(status_code=404, detail="Exception not found.")
        asn = db.query(ASN).filter(ASN.asn_number == exc.asn_number).first()
        if not asn:
            raise HTTPException(status_code=404, detail="Shipment not found.")
        erp = adapter_factory(db)
        hold_loc = quarantine_loc_getter()
        erp_resp = erp.move_to_quarantine(asn.asn_number, hold_loc)
        exc.physically_quarantined = True
        asn.quarantined = True
        _write_audit(
            db=db,
            exception_id=exc.id,
            actor=user.email,
            action="PHYSICAL_QUARANTINE_RELEASED_TRUCK",
            sap_payload={"asn_number": asn.asn_number, "hold_loc": hold_loc},
            sap_response=erp_resp,
        )
        db.commit()
        return {
            "status": "QUARANTINED",
            "message": f"Disputed pallet {asn.asn_number} moved to Hold Zone ({hold_loc}). Truck detention stopped; 45m commercial escalation clock remains active.",
        }

    @router.get("/api/views/role/sc-head")
    def view_sc_head(
        db: Session = Depends(get_db),
        user: User = Depends(require_roles("SC_HEAD")),
    ):
        now = utcnow()
        buyer_map = {b.purch_group: b for b in db.query(Buyer).all()}
        sa_map = {(s.sa_number, s.item_no): s for s in db.query(SchedulingAgreement).all()}
        asn_map = {a.asn_number: a for a in db.query(ASN).filter(ASN.is_historical == False).all()}  # noqa: E712

        open_t3 = (
            db.query(ExceptionRecord)
            .filter(ExceptionRecord.status == "OPEN", ExceptionRecord.escalation_tier == 3)
            .order_by(ExceptionRecord.created_at)
            .all()
        )
        final_escalations = [
            _ticket_payload(ex, asn_map[ex.asn_number], sa_map.get((asn_map[ex.asn_number].sa_number, asn_map[ex.asn_number].item_no)), buyer_map, now)
            for ex in open_t3
            if ex.asn_number in asn_map
        ]

        suppliers = db.query(Supplier).order_by(Supplier.vendor_name).all()
        policies = db.query(AutopilotPolicy).order_by(AutopilotPolicy.policy_key).all()

        today_str = now.strftime("%Y-%m-%d")
        active_leaves = (
            db.query(BuyerLeaveSchedule)
            .filter(BuyerLeaveSchedule.status.in_(["ACTIVE", "SCHEDULED"]), BuyerLeaveSchedule.start_date <= today_str, BuyerLeaveSchedule.end_date >= today_str)
            .count()
        )
        line_stop_risk_count = sum(
            1 for s in sa_map.values() if s.daily_consumption_qty > 0 and (s.plant_stock_qty / s.daily_consumption_qty) < 1.5
        )
        open_non_q = (
            db.query(ExceptionRecord)
            .filter(ExceptionRecord.status == "OPEN", ExceptionRecord.physically_quarantined == False)  # noqa: E712
            .all()
        )
        detention_exposure = round(
            sum(max(0.0, max(float(e.elapsed_minutes or 0.0), (now - _as_utc(e.created_at)).total_seconds() / 60.0) - 30.0) * 3.0 for e in open_non_q),
            2,
        )
        return {
            "final_escalations": final_escalations,
            "line_stop_risk_count": line_stop_risk_count,
            "detention_exposure_usd": detention_exposure,
            "override_reasons": [
                {"code": "VALUE_CAP_POLICY", "label": "Value Cap Policy"},
                {"code": "BUYER_UNRESPONSIVE", "label": "Buyer Unresponsive"},
                {"code": "LINE_STOP_EMERGENCY", "label": "Line-Stop Emergency"},
            ],
            "green_channel": [
                {"vendor_name": s.vendor_name, "green_channel_enabled": bool(s.green_channel_enabled)}
                for s in suppliers
            ],
            "autopilot": [
                {
                    "policy_key": p.policy_key,
                    "name": p.name,
                    "description": p.description,
                    "enabled": bool(p.enabled),
                    "executions_count": p.executions_count,
                }
                for p in policies
            ],
            "agent_interventions_count": db.query(AgentIntervention).count(),
            "master_data_gaps_count": db.query(MasterDataHygieneDebt).filter(MasterDataHygieneDebt.status == "OPEN").count(),
            "active_leave_delegations": active_leaves,
            "inbox": _emails_for_role(db, user),
        }

    @router.get("/api/views/role/plant-head")
    def view_plant_head(
        days: int = Query(default=14, ge=7, le=2000),
        db: Session = Depends(get_db),
        user: User = Depends(require_roles("PLANT_HEAD")),
    ):
        sc = sc_metrics_fn(days=days, shift="ALL", db=db)
        sas = db.query(SchedulingAgreement).all()
        line_stop_count = sum(1 for s in sas if (s.plant_stock_qty / max(1.0, s.daily_consumption_qty)) < 1.5)

        all_excs = db.query(ExceptionRecord).all()
        interventions = db.query(AgentIntervention).all()
        failsafe_rate = round((len(interventions) / max(1, len(all_excs))) * 100.0, 1)

        fpy_kpi = next((k["value"] for k in sc["kpis"] if k["id"] == "asn_fpy"), 71.0)
        now = utcnow()
        open_excs = [e for e in all_excs if e.status == "OPEN" and not e.physically_quarantined]
        detention_exposure = round(
            sum(max(0.0, ((now - _as_utc(e.created_at)).total_seconds() / 60.0) - 30.0) * 3.0 for e in open_excs),
            2,
        )

        # Department Bottleneck Attribution (Procurement vs Logistics vs MRP)
        proc_mins = round(sum(max(4.0, float(e.elapsed_minutes or 16.0)) for e in all_excs if e.error_type in ("QTY_VARIANCE", "PART_MISMATCH", "MISSING_ASN")), 1)
        mrp_mins = round(sum(max(6.0, float(e.elapsed_minutes or 20.0)) for e in all_excs if e.error_type == "ZERO_SCHEDULE_QTY"), 1)
        log_mins = round(sum(float(a.processing_seconds or 55.0) / 60.0 for a in db.query(ASN).all()) + 12.0, 1)

        today_str = now.strftime("%Y-%m-%d")
        active_leaves = (
            db.query(BuyerLeaveSchedule)
            .filter(BuyerLeaveSchedule.status.in_(["ACTIVE", "SCHEDULED"]), BuyerLeaveSchedule.start_date <= today_str, BuyerLeaveSchedule.end_date >= today_str)
            .count()
        )
        # Rich Department Tile metrics
        debts_all = db.query(CleanupDebt).all()
        open_cleanup_debt_count = sum(1 for d in debts_all if d.status == "OPEN")
        bailout_count = sum(1 for e in all_excs if e.resolved_by_role in ("MRPC", "SC_HEAD", "AUTONOMOUS_AGENT"))
        bailout_rate_pct = round((bailout_count / max(1, len(all_excs))) * 100.0, 1)
        resolved_with_time = [e for e in all_excs if e.status in ("EXECUTED", "APPROVED") and e.resolved_at]
        avg_buyer_sla_mins = round(
            sum(max(1.0, (_as_utc(e.resolved_at) - _as_utc(e.created_at)).total_seconds() / 60.0) for e in resolved_with_time) / max(1, len(resolved_with_time)),
            1,
        ) if resolved_with_time else 11.8

        all_asns_db = db.query(ASN).all()
        valid_secs = [float(a.processing_seconds) for a in all_asns_db if a.processing_seconds]
        deo_inv_per_hr = round(3600.0 / max(1.0, (sum(valid_secs) / len(valid_secs)) if valid_secs else 55.0), 1)
        quarantined_count = sum(1 for a in all_asns_db if a.quarantined)
        shift_c_share = round(
            (sum(1 for e in all_excs if e.shift == "SHIFT_C") / max(1, len(all_excs))) * 100.0,
            1,
        )
        hygiene_open_count = db.query(MasterDataHygieneDebt).filter(MasterDataHygieneDebt.status == "OPEN").count()
        pre_gate_prevented = sum(1 for s in sas if s.open_qty == 0 or (s.plant_stock_qty / max(1.0, s.daily_consumption_qty)) < 2.5)
        avg_tat_kpi = next((k["value"] for k in sc["kpis"] if k["id"] == "truck_tat"), 38.4)
        t2_excs = [e for e in all_excs if e.escalation_tier == 2]
        mrpc_sla_mins = round(
            sum(max(1.0, float(e.elapsed_minutes or 18.0)) for e in t2_excs) / max(1, len(t2_excs)),
            1,
        ) if t2_excs else 14.2

        return {
            "macro_kpis": {
                "line_stop_risk_count": line_stop_count,
                "total_detention_exposure_usd": detention_exposure,
                "agent_failsafe_rate_pct": failsafe_rate,
                "first_pass_yield_pct": fpy_kpi,
            },
            "department_attribution": [
                {
                    "scope": "procurement",
                    "department": "Procurement",
                    "subtitle": "Buyers & Supplier Compliance",
                    "minutes": proc_mins,
                    "detail": "Variances, mismatches & buyer SLA delays",
                    "metrics": [
                        {"label": "Bailout Rate", "value": f"{bailout_rate_pct}%"},
                        {"label": "Avg Buyer SLA", "value": f"{avg_buyer_sla_mins}m"},
                        {"label": "Cleanup Debt", "value": str(open_cleanup_debt_count)},
                        {"label": "Detention Attributed", "value": f"${detention_exposure:,.0f}"},
                    ],
                },
                {
                    "scope": "logistics",
                    "department": "Logistics & Yard",
                    "subtitle": "Gate Operations & DEOs",
                    "minutes": log_mins,
                    "detail": "Dock check-in, verification & yard flow",
                    "metrics": [
                        {"label": "Avg Truck TAT", "value": f"{avg_tat_kpi}m"},
                        {"label": "DEO Velocity", "value": f"{deo_inv_per_hr} Inv/Hr"},
                        {"label": "Quarantines", "value": str(quarantined_count)},
                        {"label": "Shift C Share", "value": f"{shift_c_share}%"},
                    ],
                },
                {
                    "scope": "mrp",
                    "department": "MRP & Planning",
                    "subtitle": "Inventory Runway & Master Data",
                    "minutes": mrp_mins,
                    "detail": "No Open Schedule release delays",
                    "metrics": [
                        {"label": "Parts < 1.5 DOH", "value": str(line_stop_count)},
                        {"label": "Pre-Gate Gaps", "value": str(pre_gate_prevented)},
                        {"label": "Tier 2 Escalation SLA", "value": f"{mrpc_sla_mins}m"},
                        {"label": "Master Data Debt", "value": str(hygiene_open_count)},
                    ],
                },
            ],
            "granularity": sc.get("granularity", "DAILY"),
            "trend_series": sc.get("trend_series", []),
            "agent_interventions_count": len(interventions),
            "master_data_gaps_count": hygiene_open_count,
            "active_leave_delegations": active_leaves,
            "inbox": _emails_for_role(db, user),
        }

    # ---------- Tier-Enforced Approve / Reject ----------
    @router.post("/api/exceptions/{exc_id}/tier-approve")
    def tier_approve(
        exc_id: int,
        background_tasks: BackgroundTasks,
        body: Optional[TierApproveRequest] = None,
        db: Session = Depends(get_db),
        user: User = Depends(require_roles("BUYER", "MRPC", "SC_HEAD")),
    ):
        exc = db.query(ExceptionRecord).filter(ExceptionRecord.id == exc_id).first()
        if not exc:
            raise HTTPException(status_code=404, detail="Exception not found.")
        if exc.status != "OPEN":
            raise HTTPException(status_code=409, detail=f"Exception already resolved ({exc.status}).")
        asn = db.query(ASN).filter(ASN.asn_number == exc.asn_number).first()
        if not asn:
            raise HTTPException(status_code=404, detail="Shipment not found.")
        sa = db.query(SchedulingAgreement).filter(SchedulingAgreement.sa_number == asn.sa_number, SchedulingAgreement.item_no == asn.item_no).first()

        if user.role == "BUYER":
            if (exc.escalation_tier or 1) != 1:
                raise HTTPException(status_code=403, detail="Ticket has escalated past Tier 1 (Buyer window expired).")
            if sa and normalize_pg(user.purch_group) != sa.purch_group:
                raise HTTPException(status_code=403, detail="Cannot approve another purchasing group's ticket.")
        elif user.role == "MRPC" and (exc.escalation_tier or 1) != 2:
            raise HTTPException(status_code=403, detail="Ticket is not currently in Tier 2 (MRP Controller).")
        elif user.role == "SC_HEAD":
            if (exc.escalation_tier or 1) != 3:
                raise HTTPException(status_code=403, detail="Ticket is not currently in Tier 3 (Supply Chain Head).")
            if not body or not body.override_reason:
                raise HTTPException(status_code=400, detail="Override reason code is required.")
            exc.override_reason = body.override_reason

        proposed = _safe_json(exc.proposed_action_json, {}) or {}
        add_qty = float(proposed.get("add_qty") or max(0.0, asn.invoiced_qty - (sa.open_qty if sa else 0.0)))
        erp = adapter_factory(db)
        erp_resp = erp.update_commitment_qty(asn.sa_number, asn.item_no, add_qty) if add_qty > 0 else {"status": "NO_QTY_UPDATE"}

        exc.status = "EXECUTED"
        exc.resolved_by_role = user.role
        exc.resolved_at = utcnow()
        asn.status = "CLEARED"
        asn.quarantined = False
        asn.block_reason = None

        # Notify DEO immediately
        db.add(
            MockEmail(
                exception_id=exc.id,
                recipient_email="deo@plant.local",
                recipient_role="DEO",
                subject=f"[Cleared for Receiving] {asn.truck_number} / {asn.asn_number}",
                body_html=f"<p>Approved by <strong>{user.full_name}</strong> ({user.role}). Proceed with receiving.</p>",
                metadata_json=json.dumps({"kind": "DEO_CLEARED", "asn_number": asn.asn_number, "truck_number": asn.truck_number, "resolved_by": user.role}),
                sent_at=utcnow(),
                is_read=False,
            )
        )

        # If escalated override by MRPC or SC_HEAD, create Buyer Cleanup Debt boomerang
        if user.role in ("MRPC", "SC_HEAD"):
            db.add(
                CleanupDebt(
                    exception_id=exc.id,
                    asn_number=asn.asn_number,
                    vendor_name=asn.vendor_name or "Unknown",
                    purch_group=display_pg(sa.purch_group if sa else None) or "PG-02",
                    assigned_buyer_email=exc.assigned_buyer_email,
                    reason=f"Post-override cleanup required ({user.role} resolved {asn.asn_number}).",
                    decision_path=f"{user.role}_OVERRIDE",
                    status="OPEN",
                    due_at=utcnow() + timedelta(hours=24),
                    created_at=utcnow(),
                )
            )

        _write_audit(
            db=db,
            exception_id=exc.id,
            actor=user.email,
            action=f"{user.role}_TIER_APPROVED",
            sap_payload={"asn_number": asn.asn_number, "add_qty": add_qty, "override_reason": exc.override_reason},
            sap_response=erp_resp,
        )
        db.commit()
        background_tasks.add_task(train_regression_models)
        return {
            "status": "EXECUTED",
            "message": f"{asn.asn_number} approved and cleared for receiving by {user.full_name}.",
        }

    @router.post("/api/exceptions/{exc_id}/tier-reject")
    def tier_reject(
        exc_id: int,
        body: Optional[TierRejectRequest] = None,
        db: Session = Depends(get_db),
        user: User = Depends(require_roles("BUYER", "MRPC", "SC_HEAD")),
    ):
        exc = db.query(ExceptionRecord).filter(ExceptionRecord.id == exc_id).first()
        if not exc:
            raise HTTPException(status_code=404, detail="Exception not found.")
        if exc.status != "OPEN":
            raise HTTPException(status_code=409, detail=f"Exception already resolved ({exc.status}).")
        asn = db.query(ASN).filter(ASN.asn_number == exc.asn_number).first()
        if asn:
            asn.status = "BLOCKED"
            asn.block_reason = (body.reason if body else None) or f"Rejected by {user.role}."
        exc.status = "REJECTED"
        exc.resolved_by_role = user.role
        exc.resolved_at = utcnow()
        db.add(
            MockEmail(
                exception_id=exc.id,
                recipient_email="deo@plant.local",
                recipient_role="DEO",
                subject=f"[Blocked at Gate] {exc.asn_number} — Rejected by {user.full_name}",
                body_html=f"<p>Hold shipment at gate. Rejected by {user.full_name} ({user.role}).</p>",
                metadata_json=json.dumps({"kind": "DEO_REJECTED", "asn_number": exc.asn_number}),
                sent_at=utcnow(),
                is_read=False,
            )
        )
        _write_audit(
            db=db,
            exception_id=exc.id,
            actor=user.email,
            action=f"{user.role}_TIER_REJECTED",
            sap_payload={"asn_number": exc.asn_number},
            sap_response={"status": "REJECTED"},
        )
        db.commit()
        return {"status": "REJECTED", "message": f"{exc.asn_number} rejected and held at gate."}

    return router
