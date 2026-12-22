import csv
import io
import json
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel
from sqlalchemy import desc
from sqlalchemy.orm import Session

from auth import display_pg, normalize_pg, require_roles
from database import get_db
from models import (
    ASN,
    AuditLog,
    Buyer,
    BuyerLeaveSchedule,
    ExceptionRecord,
    MasterDataHygieneDebt,
    MockEmail,
    RoutingOverride,
    SchedulingAgreement,
    User,
)


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _write_audit(
    db: Session,
    actor: str,
    action: str,
    payload: Any = None,
    response: Any = None,
    exception_id: Optional[int] = None,
) -> None:
    db.add(
        AuditLog(
            exception_id=exception_id,
            actor=actor,
            action=action,
            sap_payload=json.dumps(payload) if isinstance(payload, (dict, list)) else payload,
            sap_response=json.dumps(response) if isinstance(response, (dict, list)) else response,
            timestamp=utcnow(),
        )
    )


class BounceWrongOwnerRequest(BaseModel):
    note: str = "Part is not assigned to my purchasing group."


class CreateRoutingOverrideRequest(BaseModel):
    scope_type: str  # PURCH_GROUP | PART_NUMBER
    scope_value: str
    override_buyer_email: str
    reason: str = "Temporary shadow mapping while ERP master data is updated."
    exception_id: Optional[int] = None
    reset_tier1_clock: bool = True


class CreateLeaveScheduleRequest(BaseModel):
    buyer_email: str
    delegate_buyer_email: str
    start_date: str  # YYYY-MM-DD
    end_date: str    # YYYY-MM-DD
    reason: str = "Annual Leave"


class ResolveHygieneDebtRequest(BaseModel):
    deactivate_override: bool = False


def build_safeguards_router() -> APIRouter:
    router = APIRouter()

    # ---------- 1. Buyer Bounce (Wrong Owner, SLA Exempt) ----------
    @router.post("/api/exceptions/{exc_id}/bounce-wrong-owner")
    def bounce_wrong_owner(
        exc_id: int,
        body: BounceWrongOwnerRequest,
        db: Session = Depends(get_db),
        user: User = Depends(require_roles("BUYER")),
    ):
        exc = db.query(ExceptionRecord).filter(ExceptionRecord.id == exc_id).first()
        if not exc:
            raise HTTPException(status_code=404, detail="Exception not found.")
        if exc.status != "OPEN":
            raise HTTPException(status_code=409, detail="Exception is already resolved.")
        asn = db.query(ASN).filter(ASN.asn_number == exc.asn_number).first()
        sa = (
            db.query(SchedulingAgreement)
            .filter(SchedulingAgreement.sa_number == asn.sa_number, SchedulingAgreement.item_no == asn.item_no)
            .first()
            if asn
            else None
        )
        now = utcnow()
        exc.escalation_tier = 2
        exc.tier_started_at = now
        exc.sla_exempt_buyer_email = user.email
        exc.original_buyer_email = exc.original_buyer_email or user.email
        exc.routing_source = "GHOST_SKIP_TO_MRPC"

        stale_pg = display_pg(sa.purch_group if sa else None) or (user.purch_group or "UNASSIGNED")
        part_no = asn.part_number if asn else "UNKNOWN"
        db.add(
            MasterDataHygieneDebt(
                exception_id=exc.id,
                part_number=part_no,
                stale_purch_group=stale_pg,
                stale_buyer_email=user.email,
                issue_type="WRONG_OWNER_BOUNCE",
                suggested_buyer_email=None,
                status="OPEN",
                created_at=now,
            )
        )
        db.add(
            MockEmail(
                exception_id=exc.id,
                recipient_email="mrpc@plant.local",
                recipient_role="MRPC",
                subject=f"[Bounced: Wrong Owner] {exc.asn_number} ({part_no}) — Returned by {user.full_name}",
                body_html=f"<p><strong>{user.full_name}</strong> bounced {exc.asn_number} as wrong owner. Note: {body.note}</p><p>Buyer exempted from SLA breach and detention attribution.</p>",
                metadata_json=json.dumps(
                    {
                        "kind": "WRONG_OWNER_BOUNCE",
                        "asn_number": exc.asn_number,
                        "part_number": part_no,
                        "stale_purch_group": stale_pg,
                        "bounced_by": user.email,
                        "note": body.note,
                    }
                ),
                sent_at=now,
                is_read=False,
            )
        )
        _write_audit(
            db=db,
            exception_id=exc.id,
            actor=user.email,
            action="BUYER_BOUNCED_WRONG_OWNER",
            payload={"asn_number": exc.asn_number, "part_number": part_no, "note": body.note},
            response={"escalation_tier": 2, "sla_exempt_buyer_email": user.email},
        )
        db.commit()
        return {
            "status": "BOUNCED_TO_MRPC",
            "message": f"{exc.asn_number} bounced to MRP Controller. Your SLA and detention score are exempt.",
        }

    # ---------- 2. Shadow Routing Overrides ----------
    @router.get("/api/routing/overrides")
    def list_routing_overrides(
        db: Session = Depends(get_db),
        _user: User = Depends(require_roles("MRPC", "SC_HEAD", "PLANT_HEAD")),
    ):
        rows = db.query(RoutingOverride).order_by(desc(RoutingOverride.id)).all()
        users = {u.email: u.full_name for u in db.query(User).all()}
        return [
            {
                "id": r.id,
                "scope_type": r.scope_type,
                "scope_value": r.scope_value,
                "override_buyer_email": r.override_buyer_email,
                "override_buyer_name": users.get(r.override_buyer_email, r.override_buyer_email),
                "override_purch_group": display_pg(r.override_purch_group) or r.override_purch_group,
                "created_by_role": r.created_by_role,
                "reason": r.reason,
                "active": bool(r.active),
                "created_at": r.created_at.isoformat(),
            }
            for r in rows
        ]

    @router.post("/api/routing/overrides")
    def create_routing_override(
        body: CreateRoutingOverrideRequest,
        db: Session = Depends(get_db),
        user: User = Depends(require_roles("MRPC", "SC_HEAD")),
    ):
        scope_type = body.scope_type.strip().upper()
        if scope_type not in ("PURCH_GROUP", "PART_NUMBER"):
            raise HTTPException(status_code=400, detail="scope_type must be PURCH_GROUP or PART_NUMBER.")
        scope_val = body.scope_value.strip().upper()
        target_buyer = db.query(User).filter(User.email == body.override_buyer_email.strip().lower()).first()
        if not target_buyer:
            raise HTTPException(status_code=404, detail="Override buyer account not found.")

        now = utcnow()
        ov = RoutingOverride(
            scope_type=scope_type,
            scope_value=scope_val,
            override_buyer_email=target_buyer.email,
            override_purch_group=target_buyer.purch_group or "PG-02",
            created_by_role=user.role,
            reason=body.reason.strip() or "Shadow routing override",
            active=True,
            created_at=now,
        )
        db.add(ov)
        db.flush()

        reassigned_asn = None
        if body.exception_id:
            exc = db.query(ExceptionRecord).filter(ExceptionRecord.id == body.exception_id).first()
            if exc and exc.status == "OPEN":
                exc.assigned_buyer_email = target_buyer.email
                exc.routing_source = "SHADOW_OVERRIDE"
                if body.reset_tier1_clock:
                    exc.escalation_tier = 1
                    exc.tier_started_at = now
                    exc.elapsed_minutes = 0.0
                    exc.created_at = now
                reassigned_asn = exc.asn_number
                db.add(
                    MockEmail(
                        exception_id=exc.id,
                        recipient_email=target_buyer.email,
                        recipient_role="BUYER",
                        subject=f"[Shadow Override Assigned] {exc.asn_number} — Assigned to You",
                        body_html=f"<p>{user.full_name} set a shadow routing override ({scope_type}: {scope_val}) and assigned <strong>{exc.asn_number}</strong> to you.</p>",
                        metadata_json=json.dumps({"kind": "SHADOW_OVERRIDE", "asn_number": exc.asn_number, "scope_type": scope_type, "scope_value": scope_val}),
                        sent_at=now,
                        is_read=False,
                    )
                )

        _write_audit(
            db=db,
            exception_id=body.exception_id,
            actor=user.email,
            action="SHADOW_ROUTING_OVERRIDE_CREATED",
            payload={"scope_type": scope_type, "scope_value": scope_val, "override_buyer_email": target_buyer.email},
            response={"override_id": ov.id, "reassigned_asn": reassigned_asn},
        )
        db.commit()
        return {
            "id": ov.id,
            "scope_type": scope_type,
            "scope_value": scope_val,
            "override_buyer_email": target_buyer.email,
            "reassigned_asn": reassigned_asn,
            "message": f"Shadow override active for {scope_val} -> {target_buyer.full_name}.",
        }

    @router.delete("/api/routing/overrides/{override_id}")
    def revoke_routing_override(
        override_id: int,
        db: Session = Depends(get_db),
        user: User = Depends(require_roles("MRPC", "SC_HEAD")),
    ):
        row = db.query(RoutingOverride).filter(RoutingOverride.id == override_id).first()
        if not row:
            raise HTTPException(status_code=404, detail="Routing override not found.")
        row.active = False
        _write_audit(
            db=db,
            actor=user.email,
            action="SHADOW_ROUTING_OVERRIDE_REVOKED",
            payload={"override_id": override_id, "scope_value": row.scope_value},
            response={"active": False},
        )
        db.commit()
        return {"status": "REVOKED", "id": override_id}

    # ---------- 3. Buyer Leave & Email Delegation ----------
    @router.get("/api/mrpc/leave-schedules")
    def list_leave_schedules(
        db: Session = Depends(get_db),
        _user: User = Depends(require_roles("MRPC", "SC_HEAD", "PLANT_HEAD")),
    ):
        today = utcnow().strftime("%Y-%m-%d")
        rows = db.query(BuyerLeaveSchedule).order_by(desc(BuyerLeaveSchedule.id)).all()
        users = {u.email: u.full_name for u in db.query(User).all()}
        out = []
        for r in rows:
            status = r.status
            if status != "CANCELLED":
                if r.end_date < today:
                    status = "EXPIRED"
                elif r.start_date <= today <= r.end_date:
                    status = "ACTIVE"
                else:
                    status = "SCHEDULED"
            out.append(
                {
                    "id": r.id,
                    "buyer_email": r.buyer_email,
                    "buyer_name": users.get(r.buyer_email, r.buyer_email),
                    "purch_group": r.purch_group,
                    "delegate_buyer_email": r.delegate_buyer_email,
                    "delegate_buyer_name": users.get(r.delegate_buyer_email, r.delegate_buyer_email),
                    "delegate_purch_group": r.delegate_purch_group,
                    "start_date": r.start_date,
                    "end_date": r.end_date,
                    "reason": r.reason,
                    "status": status,
                    "created_at": r.created_at.isoformat(),
                }
            )
        return out

    @router.post("/api/mrpc/leave-schedules")
    def create_leave_schedule(
        body: CreateLeaveScheduleRequest,
        db: Session = Depends(get_db),
        user: User = Depends(require_roles("MRPC")),
    ):
        b_email = body.buyer_email.strip().lower()
        d_email = body.delegate_buyer_email.strip().lower()
        if b_email == d_email:
            raise HTTPException(status_code=400, detail="Delegate buyer must be different from the leaving buyer.")
        if body.end_date < body.start_date:
            raise HTTPException(status_code=400, detail="End date cannot be earlier than start date.")

        leaving = db.query(User).filter(User.email == b_email).first()
        delegate = db.query(User).filter(User.email == d_email).first()
        if not leaving or not delegate:
            raise HTTPException(status_code=404, detail="Buyer or delegate account not found.")

        # Warn on overlapping delegate leave
        overlap = (
            db.query(BuyerLeaveSchedule)
            .filter(
                BuyerLeaveSchedule.buyer_email == d_email,
                BuyerLeaveSchedule.status.in_(["ACTIVE", "SCHEDULED"]),
                BuyerLeaveSchedule.start_date <= body.end_date,
                BuyerLeaveSchedule.end_date >= body.start_date,
            )
            .first()
        )
        warning = (
            f"Warning: {delegate.full_name} already has overlapping leave ({overlap.start_date} to {overlap.end_date})."
            if overlap
            else None
        )

        today = utcnow().strftime("%Y-%m-%d")
        is_active_now = body.start_date <= today <= body.end_date
        now = utcnow()
        sched = BuyerLeaveSchedule(
            buyer_email=b_email,
            purch_group=leaving.purch_group or "PG-02",
            delegate_buyer_email=d_email,
            delegate_purch_group=delegate.purch_group or "PG-01",
            start_date=body.start_date,
            end_date=body.end_date,
            reason=body.reason.strip() or "Annual Leave",
            status="ACTIVE" if is_active_now else "SCHEDULED",
            created_by=user.email,
            created_at=now,
        )
        db.add(sched)
        db.flush()

        handed_off = 0
        if is_active_now:
            open_t1 = (
                db.query(ExceptionRecord)
                .filter(
                    ExceptionRecord.status == "OPEN",
                    ExceptionRecord.escalation_tier == 1,
                    ExceptionRecord.assigned_buyer_email == b_email,
                )
                .all()
            )
            for ex in open_t1:
                ex.original_buyer_email = ex.original_buyer_email or b_email
                ex.assigned_buyer_email = d_email
                ex.routing_source = "LEAVE_DELEGATION"
                handed_off += 1

            # Handoff summary email to both buyers
            for recip, role_lbl in ((b_email, "Leaving"), (d_email, "Covering")):
                db.add(
                    MockEmail(
                        recipient_email=recip,
                        recipient_role="BUYER",
                        subject=f"[Leave Delegation Active] {leaving.full_name} → {delegate.full_name} ({body.start_date} to {body.end_date})",
                        body_html=f"<p>{role_lbl} notice: {leaving.full_name}'s tickets and emails are delegated to <strong>{delegate.full_name}</strong> through {body.end_date}. {handed_off} open Tier 1 ticket(s) handed off immediately.</p>",
                        metadata_json=json.dumps({"kind": "LEAVE_HANDOFF", "handed_off": handed_off, "covering_for_name": leaving.full_name}),
                        sent_at=now,
                        is_read=False,
                    )
                )

        _write_audit(
            db=db,
            actor=user.email,
            action="BUYER_LEAVE_SCHEDULED",
            payload={"buyer": b_email, "delegate": d_email, "start_date": body.start_date, "end_date": body.end_date},
            response={"id": sched.id, "handed_off_tickets": handed_off, "warning": warning},
        )
        db.commit()
        return {
            "id": sched.id,
            "status": sched.status,
            "handed_off_tickets": handed_off,
            "warning": warning,
            "message": f"Leave scheduled for {leaving.full_name} ({body.start_date} to {body.end_date}). {handed_off} open ticket(s) reassigned to {delegate.full_name}.",
        }

    @router.delete("/api/mrpc/leave-schedules/{leave_id}")
    def cancel_leave_schedule(
        leave_id: int,
        db: Session = Depends(get_db),
        user: User = Depends(require_roles("MRPC")),
    ):
        row = db.query(BuyerLeaveSchedule).filter(BuyerLeaveSchedule.id == leave_id).first()
        if not row:
            raise HTTPException(status_code=404, detail="Leave schedule not found.")
        row.status = "CANCELLED"
        _write_audit(
            db=db,
            actor=user.email,
            action="BUYER_LEAVE_CANCELLED",
            payload={"leave_id": leave_id, "buyer_email": row.buyer_email},
            response={"status": "CANCELLED"},
        )
        db.commit()
        return {"status": "CANCELLED", "id": leave_id}

    # ---------- 4. Master Data Hygiene Debt ----------
    @router.get("/api/master-data/hygiene-debt")
    def list_hygiene_debt(
        db: Session = Depends(get_db),
        _user: User = Depends(require_roles("MRPC", "SC_HEAD", "PLANT_HEAD")),
    ):
        rows = db.query(MasterDataHygieneDebt).order_by(desc(MasterDataHygieneDebt.id)).all()
        return [
            {
                "id": r.id,
                "exception_id": r.exception_id,
                "part_number": r.part_number,
                "stale_purch_group": r.stale_purch_group,
                "stale_buyer_email": r.stale_buyer_email,
                "issue_type": r.issue_type,
                "suggested_buyer_email": r.suggested_buyer_email,
                "status": r.status,
                "created_at": r.created_at.isoformat(),
                "resolved_at": r.resolved_at.isoformat() if r.resolved_at else None,
            }
            for r in rows
        ]

    @router.post("/api/master-data/hygiene-debt/{debt_id}/resolve")
    def resolve_hygiene_debt(
        debt_id: int,
        body: Optional[ResolveHygieneDebtRequest] = None,
        db: Session = Depends(get_db),
        user: User = Depends(require_roles("MRPC", "SC_HEAD")),
    ):
        row = db.query(MasterDataHygieneDebt).filter(MasterDataHygieneDebt.id == debt_id).first()
        if not row:
            raise HTTPException(status_code=404, detail="Hygiene debt item not found.")
        row.status = "RESOLVED_IN_ERP"
        row.resolved_at = utcnow()
        if body and body.deactivate_override:
            ov_rows = (
                db.query(RoutingOverride)
                .filter(
                    RoutingOverride.active == True,  # noqa: E712
                    RoutingOverride.scope_value.in_([row.part_number, row.stale_purch_group]),
                )
                .all()
            )
            for ov in ov_rows:
                ov.active = False
        _write_audit(
            db=db,
            exception_id=row.exception_id,
            actor=user.email,
            action="MASTER_DATA_HYGIENE_RESOLVED",
            payload={"debt_id": debt_id, "part_number": row.part_number},
            response={"status": "RESOLVED_IN_ERP"},
        )
        db.commit()
        return {"status": "RESOLVED_IN_ERP", "id": debt_id}

    @router.get("/api/master-data/hygiene-debt/export")
    def export_hygiene_debt_csv(
        db: Session = Depends(get_db),
        _user: User = Depends(require_roles("MRPC", "SC_HEAD")),
    ):
        rows = db.query(MasterDataHygieneDebt).filter(MasterDataHygieneDebt.status == "OPEN").order_by(desc(MasterDataHygieneDebt.id)).all()
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["ID", "Part Number", "Stale Purchasing Group", "Stale Buyer Email", "Issue Type", "Status", "Created At"])
        for r in rows:
            writer.writerow([r.id, r.part_number, r.stale_purch_group, r.stale_buyer_email or "", r.issue_type, r.status, r.created_at.isoformat()])
        return Response(
            content=buf.getvalue(),
            media_type="text/csv",
            headers={"Content-Disposition": 'attachment; filename="gateflow-master-data-hygiene.csv"'},
        )

    return router
