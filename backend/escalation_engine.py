import json
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional

from sqlalchemy.orm import Session

from adapters import ERPAdapter
from auth import display_pg, normalize_pg
from models import (
    ASN,
    AgentIntervention,
    AuditLog,
    Buyer,
    BuyerLeaveSchedule,
    CleanupDebt,
    ExceptionRecord,
    MasterDataHygieneDebt,
    MockEmail,
    RoutingOverride,
    SchedulingAgreement,
    User,
)


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(dt: Optional[datetime]) -> datetime:
    if dt is None:
        return utcnow()
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _safe_json(raw: Optional[str], fallback: Any) -> Any:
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


def _compute_supplier_fpy_map(db: Session) -> Dict[str, float]:
    """Compute historical + resolved FPY % per supplier (excluding currently OPEN exceptions)."""
    open_asns = {
        r[0]
        for r in db.query(ExceptionRecord.asn_number)
        .filter(ExceptionRecord.status == "OPEN")
        .all()
    }
    asns = db.query(ASN).all()
    totals: Dict[str, int] = {}
    clean: Dict[str, int] = {}
    for a in asns:
        if a.asn_number in open_asns:
            continue
        vendor = a.vendor_name or "Unknown"
        totals[vendor] = totals.get(vendor, 0) + 1
        if a.status == "CLEARED":
            clean[vendor] = clean.get(vendor, 0) + 1
    out: Dict[str, float] = {}
    for v, tot in totals.items():
        out[v] = round((clean.get(v, 0) / max(1, tot)) * 100.0, 1)
    return out


def _broadcast_agent_emails(
    db: Session,
    exc: ExceptionRecord,
    asn: ASN,
    missed_tiers: List[str],
    decision_path: str,
    action_taken: str,
    snapshot: Dict[str, Any],
    now: datetime,
) -> None:
    """Broadcast structured emails to all 6 stakeholder roles after T+45m Agent execution."""
    missed_str = " -> ".join(missed_tiers) if missed_tiers else "BUYER -> MRPC -> SC_HEAD"

    deo_instruction = (
        f"Proceed with receiving (GRN) for {asn.asn_number} on truck {asn.truck_number}."
        if decision_path == "AUTO_APPROVE_AND_UPDATE_ERP"
        else f"Move disputed pallet for {asn.asn_number} ({asn.truck_number}) to Hold Zone ({snapshot.get('quarantine_loc', 'SLOC-Q001')}) and release truck."
        if decision_path == "AUTO_QUARANTINE_AND_RELEASE_TRUCK"
        else f"Hold pallet for {asn.asn_number} at gate — rejected by Autonomous Agent. Do not unload."
    )

    recipients = [
        ("deo@plant.local", "DEO", True),
        (exc.assigned_buyer_email, "BUYER", False),
        ("mrpc@plant.local", "MRPC", False),
        ("logistics@plant.local", "LOGISTICS_MGR", False),
        ("schead@plant.local", "SC_HEAD", False),
        ("planthead@plant.local", "PLANT_HEAD", False),
    ]

    for email_addr, role, is_deo in recipients:
        if is_deo:
            subject = f"[Agent Instruction] {asn.truck_number} / {asn.asn_number} — {decision_path.replace('_', ' ').title()}"
            body_html = (
                f"<p><strong>Operational Instruction:</strong> {deo_instruction}</p>"
                f"<p>Decision executed automatically after the 45-minute escalation ladder expired.</p>"
            )
            meta = {
                "kind": "AGENT_DEO_INSTRUCTION",
                "asn_number": asn.asn_number,
                "truck_number": asn.truck_number,
                "decision_path": decision_path,
                "instruction": deo_instruction,
                "missed_chain": missed_str,
            }
        else:
            subject = f"[45m Escalation Breach] {asn.asn_number} ({asn.vendor_name}) — Agent Executed"
            body_html = (
                f"<p><strong>45-Minute Escalation Breach &amp; Agent Action Report</strong></p>"
                f"<p>Missed windows: <strong>{missed_str}</strong></p>"
                f"<p>Action taken: <strong>{action_taken}</strong></p>"
                f"<p>Snapshot: {snapshot.get('doh', 0):.1f} DOH · MRP Demand: {snapshot.get('mrp_demand_qty', 0):g} · "
                f"Invoiced: {snapshot.get('invoiced_qty', 0):g} · Value: ${snapshot.get('invoice_value', 0):,.2f} · "
                f"Supplier FPY: {snapshot.get('supplier_fpy', 0):.1f}%</p>"
            )
            meta = {
                "kind": "AGENT_BREACH_REPORT",
                "asn_number": asn.asn_number,
                "truck_number": asn.truck_number,
                "vendor_name": asn.vendor_name,
                "decision_path": decision_path,
                "action_taken": action_taken,
                "missed_chain": missed_str,
                "parameters_snapshot": snapshot,
            }

        db.add(
            MockEmail(
                exception_id=exc.id,
                recipient_email=email_addr,
                recipient_role=role,
                subject=subject,
                body_html=body_html,
                metadata_json=json.dumps(meta),
                sent_at=now,
                is_read=False,
            )
        )


def resolve_active_owner(
    db: Session,
    erp: ERPAdapter,
    purch_group: Optional[str],
    part_number: Optional[str],
    current_date: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Deterministic T+0 ownership resolver with strict 3-step priority:
      1. Active Shadow Mapping (PART_NUMBER first, then PURCH_GROUP)
      2. ApproverDirectory / Ghost-Group detection (skip Tier 1 -> MRPC at T+0)
      3. Active Leave & Delegation schedule (reroute to delegate; chain conflict -> MRPC)
    """
    today_str = current_date or utcnow().strftime("%Y-%m-%d")
    pg_raw = (purch_group or "").strip().upper()
    pg_norm = normalize_pg(pg_raw) or pg_raw
    pg_disp = display_pg(pg_norm) or pg_raw or "UNASSIGNED"
    part_key = (part_number or "").strip().upper()

    def _buyer_name_for(email: Optional[str]) -> str:
        if not email:
            return "Unassigned"
        u = db.query(User).filter(User.email == email).first()
        if u:
            return u.full_name
        b = db.query(Buyer).filter(Buyer.buyer_email == email).first()
        return b.buyer_name if b else email

    # Step 1: Check Shadow Mapping (PART_NUMBER first, then PURCH_GROUP)
    override = None
    if part_key:
        override = (
            db.query(RoutingOverride)
            .filter(RoutingOverride.active == True, RoutingOverride.scope_type == "PART_NUMBER", RoutingOverride.scope_value == part_key)  # noqa: E712
            .order_by(RoutingOverride.id.desc())
            .first()
        )
    if not override and pg_raw:
        pg_candidates = list({pg_raw, pg_norm, pg_disp})
        override = (
            db.query(RoutingOverride)
            .filter(RoutingOverride.active == True, RoutingOverride.scope_type == "PURCH_GROUP", RoutingOverride.scope_value.in_(pg_candidates))  # noqa: E712
            .order_by(RoutingOverride.id.desc())
            .first()
        )

    routing_source = "ERP_DEFAULT"
    original_buyer_email: Optional[str] = None
    resolved_email: Optional[str] = None
    resolved_name: str = "Unassigned"
    resolved_pg_disp: str = pg_disp
    ghost_reason: Optional[str] = None

    if override:
        routing_source = "SHADOW_OVERRIDE"
        resolved_email = override.override_buyer_email
        resolved_name = _buyer_name_for(resolved_email)
        resolved_pg_disp = display_pg(override.override_purch_group) or override.override_purch_group
    else:
        # Step 2: Validate against ApproverDirectory (Ghost-Group Detection)
        approver = erp.get_approver_directory(pg_norm) if pg_norm else None
        if not approver or not approver.get("buyer_email"):
            ghost_reason = f"Purchasing group '{pg_disp}' is unmapped or inactive in Approver Directory."
        else:
            candidate_email = approver["buyer_email"]
            active_user = db.query(User).filter(User.email == candidate_email).first()
            if not active_user:
                ghost_reason = f"Buyer '{candidate_email}' for group '{pg_disp}' is inactive or missing."
            else:
                resolved_email = candidate_email
                resolved_name = active_user.full_name
                resolved_pg_disp = display_pg(approver.get("purch_group") or pg_norm) or pg_disp

    if ghost_reason or not resolved_email:
        return {
            "skip_to_mrpc": True,
            "escalation_tier": 2,
            "routing_source": "GHOST_SKIP_TO_MRPC",
            "buyer_email": "mrpc@plant.local",
            "buyer_name": "A. Deshmukh (MRPC)",
            "purch_group": pg_disp,
            "original_buyer_email": None,
            "original_buyer_name": None,
            "ghost_reason": ghost_reason or "Unassigned owner.",
            "hygiene_issue_type": "GHOST_GROUP",
        }

    # Step 3: Check Active Leave & Delegation
    leave = (
        db.query(BuyerLeaveSchedule)
        .filter(
            BuyerLeaveSchedule.buyer_email == resolved_email,
            BuyerLeaveSchedule.status.in_(["ACTIVE", "SCHEDULED"]),
            BuyerLeaveSchedule.start_date <= today_str,
            BuyerLeaveSchedule.end_date >= today_str,
        )
        .order_by(BuyerLeaveSchedule.id.desc())
        .first()
    )
    if leave:
        # Check chain conflict: is delegate ALSO on leave today?
        delegate_leave = (
            db.query(BuyerLeaveSchedule)
            .filter(
                BuyerLeaveSchedule.buyer_email == leave.delegate_buyer_email,
                BuyerLeaveSchedule.status.in_(["ACTIVE", "SCHEDULED"]),
                BuyerLeaveSchedule.start_date <= today_str,
                BuyerLeaveSchedule.end_date >= today_str,
            )
            .first()
        )
        if delegate_leave:
            return {
                "skip_to_mrpc": True,
                "escalation_tier": 2,
                "routing_source": "GHOST_SKIP_TO_MRPC",
                "buyer_email": "mrpc@plant.local",
                "buyer_name": "A. Deshmukh (MRPC)",
                "purch_group": resolved_pg_disp,
                "original_buyer_email": resolved_email,
                "original_buyer_name": resolved_name,
                "ghost_reason": f"Leave delegation chain conflict: both {resolved_name} and delegate {leave.delegate_buyer_email} are on leave.",
                "hygiene_issue_type": "GHOST_GROUP",
            }
        original_buyer_email = resolved_email
        original_buyer_name = resolved_name
        resolved_email = leave.delegate_buyer_email
        resolved_name = _buyer_name_for(resolved_email)
        resolved_pg_disp = display_pg(leave.delegate_purch_group) or leave.delegate_purch_group
        routing_source = "LEAVE_DELEGATION"
        return {
            "skip_to_mrpc": False,
            "escalation_tier": 1,
            "routing_source": routing_source,
            "buyer_email": resolved_email,
            "buyer_name": resolved_name,
            "purch_group": resolved_pg_disp,
            "original_buyer_email": original_buyer_email,
            "original_buyer_name": original_buyer_name,
            "leave_reason": leave.reason,
            "ghost_reason": None,
            "hygiene_issue_type": None,
        }

    return {
        "skip_to_mrpc": False,
        "escalation_tier": 1,
        "routing_source": routing_source,
        "buyer_email": resolved_email,
        "buyer_name": resolved_name,
        "purch_group": resolved_pg_disp,
        "original_buyer_email": original_buyer_email,
        "original_buyer_name": None,
        "ghost_reason": None,
        "hygiene_issue_type": None,
    }


def _execute_autonomous_agent(
    db: Session,
    erp: ERPAdapter,
    exc: ExceptionRecord,
    asn: ASN,
    sa: Optional[SchedulingAgreement],
    fpy_map: Dict[str, float],
    now: datetime,
    quarantine_loc: str = "SLOC-Q001",
) -> Dict[str, Any]:
    """Run the deterministic 3-path Autonomous Decision Agent at T+45m."""
    proposed = _safe_json(exc.proposed_action_json, {})
    invoiced_qty = float(asn.invoiced_qty or 0)
    open_qty = float(sa.open_qty if sa else 0)
    mrp_demand_qty = float(sa.mrp_demand_qty if sa else 0)
    unit_price = float(sa.unit_price if sa else 0)
    doh = (
        round(sa.plant_stock_qty / sa.daily_consumption_qty, 2)
        if (sa and sa.daily_consumption_qty > 0)
        else 99.0
    )
    add_qty = float(proposed.get("add_qty") or max(0.0, invoiced_qty - open_qty))
    invoice_value = round(float(proposed.get("estimated_value") or (add_qty * unit_price)), 2)
    vendor_name = asn.vendor_name or (sa.vendor_name if sa else "Unknown Supplier")
    supplier_fpy = float(fpy_map.get(vendor_name, 100.0))

    if exc.error_type in ("ZERO_SCHEDULE_QTY", "ZERO_OPEN_SCHEDULE"):
        # Against MRP coverage: if MRP covers invoiced qty, variance is 0%
        variance_pct = (
            0.0
            if mrp_demand_qty >= invoiced_qty
            else round(((invoiced_qty - mrp_demand_qty) / max(1.0, invoiced_qty)) * 100.0, 1)
        )
    elif exc.error_type == "QTY_VARIANCE" and open_qty > 0:
        variance_pct = round((abs(invoiced_qty - open_qty) / open_qty) * 100.0, 1)
    else:
        variance_pct = 100.0

    # Deterministic 3-path matrix
    if mrp_demand_qty == 0 and doh > 5.0:
        decision_path = "HARD_REJECT_AND_HOLD"
        erp_resp = {"status": "REJECTED_AT_GATE", "asn_number": asn.asn_number}
        action_taken = f"Rejected {asn.asn_number} and held pallet at gate due to zero MRP demand and {doh:.1f} DOH stock buffer."
        exc.status = "REJECTED"
        asn.status = "BLOCKED"
        asn.block_reason = f"Autonomous Agent rejected shipment at T+45m ({doh:.1f} DOH, zero MRP demand)."
    elif (
        exc.error_type in ("ZERO_SCHEDULE_QTY", "ZERO_OPEN_SCHEDULE", "QTY_VARIANCE")
        and variance_pct <= 10.0
        and mrp_demand_qty >= invoiced_qty
        and (doh < 2.0 or invoice_value <= 15000.0)
        and supplier_fpy >= 85.0
    ):
        decision_path = "AUTO_APPROVE_AND_UPDATE_ERP"
        erp_resp = erp.update_commitment_qty(asn.sa_number, asn.item_no, add_qty)
        action_taken = f"Auto-released +{add_qty:g} EA on {asn.sa_number}/{asn.item_no} and cleared {asn.asn_number} for receiving."
        exc.status = "EXECUTED"
        asn.status = "CLEARED"
        asn.quarantined = False
        asn.block_reason = None
    else:
        decision_path = "AUTO_QUARANTINE_AND_RELEASE_TRUCK"
        erp_resp = erp.move_to_quarantine(asn.asn_number, quarantine_loc)
        action_taken = f"Moved disputed pallet {asn.asn_number} to Hold Zone ({quarantine_loc}) and released truck {asn.truck_number}."
        exc.status = "EXECUTED"
        asn.quarantined = True
        exc.physically_quarantined = True
        asn.block_reason = f"Autonomous Agent quarantined pallet to {quarantine_loc} at T+45m to release truck."

    exc.escalation_tier = 4
    exc.resolved_by_role = "AUTONOMOUS_AGENT"
    exc.resolved_at = now
    missed = _safe_json(exc.missed_tiers_json, [])
    for req_t in ("BUYER", "MRPC", "SC_HEAD"):
        if req_t not in missed:
            missed.append(req_t)
    exc.missed_tiers_json = json.dumps(missed)
    missed_chain = " -> ".join(missed)

    purch_group = display_pg(sa.purch_group if sa else None) or "PG-02"
    snapshot = {
        "doh": doh,
        "mrp_demand_qty": mrp_demand_qty,
        "invoiced_qty": invoiced_qty,
        "open_qty": open_qty,
        "variance_pct": variance_pct,
        "invoice_value": invoice_value,
        "supplier_fpy": supplier_fpy,
        "error_type": exc.error_type,
        "quarantine_loc": quarantine_loc,
        "routing_source": exc.routing_source or "ERP_DEFAULT",
        "original_buyer_email": exc.original_buyer_email,
        "sla_exempt_buyer_email": exc.sla_exempt_buyer_email,
    }

    db.add(
        AgentIntervention(
            exception_id=exc.id,
            asn_number=asn.asn_number,
            truck_number=asn.truck_number,
            vendor_name=vendor_name,
            purch_group=purch_group,
            missed_chain=missed_chain,
            parameters_snapshot_json=json.dumps(snapshot),
            decision_path=decision_path,
            action_taken=action_taken,
            erp_response=json.dumps(erp_resp),
            created_at=now,
        )
    )

    # Accountability Boomerang: mandatory Cleanup Debt task for Buyer (due in 24h)
    db.add(
        CleanupDebt(
            exception_id=exc.id,
            asn_number=asn.asn_number,
            vendor_name=vendor_name,
            purch_group=purch_group,
            assigned_buyer_email=exc.assigned_buyer_email,
            reason=f"Post-Agent cleanup required after 45m escalation breach ({decision_path.replace('_', ' ').title()}).",
            decision_path=decision_path,
            status="OPEN",
            due_at=now + timedelta(hours=24),
            created_at=now,
        )
    )

    _broadcast_agent_emails(db, exc, asn, missed, decision_path, action_taken, snapshot, now)

    _write_audit(
        db=db,
        exception_id=exc.id,
        actor="AUTONOMOUS_AGENT",
        action=f"AGENT_{decision_path}",
        sap_payload=snapshot,
        sap_response=erp_resp,
    )

    return {
        "exception_id": exc.id,
        "asn_number": asn.asn_number,
        "decision_path": decision_path,
        "action_taken": action_taken,
        "missed_chain": missed_chain,
    }


def evaluate_escalations(
    db: Session,
    erp: ERPAdapter,
    target_exception_id: Optional[int] = None,
    advance_minutes: float = 0.0,
    quarantine_loc: str = "SLOC-Q001",
) -> List[Dict[str, Any]]:
    """Advance/evaluate open exceptions along the 45-minute escalation ladder."""
    now = utcnow()
    query = db.query(ExceptionRecord).filter(ExceptionRecord.status == "OPEN")
    if target_exception_id is not None:
        query = query.filter(ExceptionRecord.id == target_exception_id)
    open_excs = query.all()
    if not open_excs:
        return []

    asn_map = {a.asn_number: a for a in db.query(ASN).filter(ASN.is_historical == False).all()}  # noqa: E712
    sa_map = {(s.sa_number, s.item_no): s for s in db.query(SchedulingAgreement).all()}
    fpy_map = _compute_supplier_fpy_map(db)

    events: List[Dict[str, Any]] = []
    dirty = False

    for exc in open_excs:
        asn = asn_map.get(exc.asn_number)
        if not asn:
            continue
        sa = sa_map.get((asn.sa_number, asn.item_no))

        if advance_minutes > 0:
            exc.elapsed_minutes = round(float(exc.elapsed_minutes or 0.0) + advance_minutes, 2)
            # Rewind created_at/tier_started_at in sync so wall-clock math stays consistent
            exc.tier_started_at = _as_utc(exc.tier_started_at) - timedelta(minutes=advance_minutes)
            exc.created_at = _as_utc(exc.created_at) - timedelta(minutes=advance_minutes)
            dirty = True
        else:
            wall_mins = max(0.0, (now - _as_utc(exc.created_at)).total_seconds() / 60.0)
            if wall_mins > float(exc.elapsed_minutes or 0.0):
                exc.elapsed_minutes = round(wall_mins, 2)
                dirty = True

        elapsed = float(exc.elapsed_minutes or 0.0)
        missed = _safe_json(exc.missed_tiers_json, [])

        if elapsed >= 15.0 and (exc.escalation_tier or 1) < 2:
            exc.escalation_tier = 2
            exc.tier_started_at = now
            if "BUYER" not in missed:
                missed.append("BUYER")
            exc.missed_tiers_json = json.dumps(missed)
            db.add(
                MockEmail(
                    exception_id=exc.id,
                    recipient_email="mrpc@plant.local",
                    recipient_role="MRPC",
                    subject=f"[Tier 2 Escalation] {asn.asn_number} ({asn.vendor_name}) — Buyer SLA Missed",
                    body_html=f"<p>Buyer missed the 15-minute response window on <strong>{asn.asn_number}</strong>. Escalated to MRP Controller (15–30m window).</p>",
                    metadata_json=json.dumps(
                        {
                            "kind": "ESCALATION_MRPC",
                            "asn_number": asn.asn_number,
                            "truck_number": asn.truck_number,
                            "vendor_name": asn.vendor_name,
                            "missed_tiers": missed,
                        }
                    ),
                    sent_at=now,
                    is_read=False,
                )
            )
            _write_audit(
                db=db,
                exception_id=exc.id,
                actor="ESCALATION_ENGINE",
                action="TIER_2_ESCALATED_MRPC",
                sap_payload={"asn_number": asn.asn_number, "elapsed_minutes": elapsed},
                sap_response={"missed_tiers": missed, "next_role": "MRPC"},
            )
            events.append({"exception_id": exc.id, "asn_number": asn.asn_number, "event": "ESCALATED_TO_MRPC", "tier": 2})
            dirty = True

        if elapsed >= 30.0 and (exc.escalation_tier or 1) < 3:
            exc.escalation_tier = 3
            exc.tier_started_at = now
            for t in ("BUYER", "MRPC"):
                if t not in missed:
                    missed.append(t)
            exc.missed_tiers_json = json.dumps(missed)
            db.add(
                MockEmail(
                    exception_id=exc.id,
                    recipient_email="schead@plant.local",
                    recipient_role="SC_HEAD",
                    subject=f"[Tier 3 Urgent] {asn.asn_number} ({asn.vendor_name}) — Final 15m Before Agent Failsafe",
                    body_html=f"<p>Both Buyer and MRP Controller missed their 15-minute windows on <strong>{asn.asn_number}</strong>. Autonomous Agent fires at T+45m.</p>",
                    metadata_json=json.dumps(
                        {
                            "kind": "ESCALATION_SC_HEAD",
                            "asn_number": asn.asn_number,
                            "truck_number": asn.truck_number,
                            "vendor_name": asn.vendor_name,
                            "missed_tiers": missed,
                        }
                    ),
                    sent_at=now,
                    is_read=False,
                )
            )
            _write_audit(
                db=db,
                exception_id=exc.id,
                actor="ESCALATION_ENGINE",
                action="TIER_3_ESCALATED_SC_HEAD",
                sap_payload={"asn_number": asn.asn_number, "elapsed_minutes": elapsed},
                sap_response={"missed_tiers": missed, "next_role": "SC_HEAD"},
            )
            events.append({"exception_id": exc.id, "asn_number": asn.asn_number, "event": "ESCALATED_TO_SC_HEAD", "tier": 3})
            dirty = True

        if elapsed >= 45.0 and exc.status == "OPEN":
            agent_ev = _execute_autonomous_agent(
                db=db,
                erp=erp,
                exc=exc,
                asn=asn,
                sa=sa,
                fpy_map=fpy_map,
                now=now,
                quarantine_loc=quarantine_loc,
            )
            events.append({"event": "AGENT_INTERVENED", "tier": 4, **agent_ev})
            dirty = True

    if dirty:
        db.commit()
    return events


_ticker_stop = threading.Event()
_ticker_thread: Optional[threading.Thread] = None


def start_escalation_ticker(
    session_factory: Callable[[], Session],
    adapter_factory: Callable[[Session], ERPAdapter],
    quarantine_loc_getter: Callable[[], str],
    interval_seconds: int = 15,
) -> None:
    """Start the background 15-second escalation ladder ticker."""
    global _ticker_thread
    if _ticker_thread and _ticker_thread.is_alive():
        return
    _ticker_stop.clear()

    def _loop() -> None:
        while not _ticker_stop.wait(interval_seconds):
            db = session_factory()
            try:
                erp = adapter_factory(db)
                evaluate_escalations(db, erp, quarantine_loc=quarantine_loc_getter())
            except Exception as exc:
                print(f"[GateFlow] Escalation ticker error: {exc}")
            finally:
                db.close()

    _ticker_thread = threading.Thread(target=_loop, daemon=True, name="gateflow-escalation-ticker")
    _ticker_thread.start()


def stop_escalation_ticker() -> None:
    _ticker_stop.set()


def is_ticker_active() -> bool:
    return bool(_ticker_thread and _ticker_thread.is_alive())


_demo_reset_stop = threading.Event()
_demo_reset_thread: Optional[threading.Thread] = None


def start_demo_reset_ticker(
    reset_fn: Callable[[], None],
    interval_seconds: int = 6 * 3600,
) -> None:
    """Periodically reset the public demo sandbox so visitors never see empty queues."""
    global _demo_reset_thread
    if _demo_reset_thread and _demo_reset_thread.is_alive():
        return
    _demo_reset_stop.clear()

    def _loop() -> None:
        while not _demo_reset_stop.wait(interval_seconds):
            try:
                reset_fn()
                print("[GateFlow] Demo sandbox auto-reset completed.")
            except Exception as exc:
                print(f"[GateFlow] Demo sandbox auto-reset error: {exc}")

    _demo_reset_thread = threading.Thread(
        target=_loop, daemon=True, name="gateflow-demo-reset-ticker"
    )
    _demo_reset_thread.start()


def stop_demo_reset_ticker() -> None:
    _demo_reset_stop.set()
