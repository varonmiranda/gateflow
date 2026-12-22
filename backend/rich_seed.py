import json
import secrets
from datetime import datetime, timedelta
from sqlalchemy.orm import Session

from models import (
    ASN,
    AgentIntervention,
    Buyer,
    BuyerLeaveSchedule,
    CleanupDebt,
    ExceptionRecord,
    MasterDataHygieneDebt,
    MockEmail,
    SchedulingAgreement,
)
from security import create_approval_token

ASSEMBLY_LINES = {
    "EVB-INV-990": "EV Powertrain Line 1",
    "BF-4022": "Axle Sub-Assembly Line 2",
    "ECU-MOD-770": "Electrical Harness Line 3",
    "SHK-MNT-211": "Chassis Final Line 1",
    "HAR-ENG-305": "Engine Assembly Line 2",
    "STR-BRK-118": "Body Stamp Line 1",
    "STR-CLM-880": "Steering Module Line 1",
    "STR-CLM-881": "Steering Module Line 2",
}


def seed_rich_demo_state(db: Session, now: datetime) -> None:
    """
    Guarantee zero empty states across every role login:
    - 5 Buyers across 3 MRPC teams (PG1..PG5)
    - Exact 4 parts strictly at < 1.5 DOH (0.8, 1.1, 1.3, 1.4 DOH)
    - 3 active Tier 1 cards for S. Rao (PG-02) + 2 Pre-Gate Gaps + 2 Open Cleanup Debt
    - 3 active Tier 2 cards for MRPC (incl. GHOST_GROUP + WRONG_OWNER_BOUNCE)
    - 2 active Tier 3 cards for SC_HEAD
    - 4 completed AgentInterventions (Path A, B, C)
    - Active leave delegation (P. Joshi -> S. Rao)
    """
    today_str = now.strftime("%Y-%m-%d")
    end_str = (now + timedelta(days=4)).strftime("%Y-%m-%d")

    # Ensure PG4 & PG5 buyers exist
    for pg, name, email in [
        ("PG4", "P. Joshi", "p.joshi@plant.local"),
        ("PG5", "M. Verma", "m.verma@plant.local"),
    ]:
        if not db.query(Buyer).filter(Buyer.purch_group == pg).first():
            db.add(Buyer(purch_group=pg, buyer_name=name, buyer_email=email))
    db.flush()

    # Ensure additional SAs exist for PG4 / PG5 / PG2 delegation / ghost scenarios
    extra_sas = [
        ("5500004001", "STR-CLM-881", "Tie-Rod Link Assembly", "Gabriel India", "PG4", 0.0, 220.0, 64.0, 210.0, 100.0),  # 2.1 DOH
        ("5500009902", "ELC-REL-912", "Power Distribution Relay", "Uno Minda", "PG-99", 0.0, 180.0, 38.0, 320.0, 100.0),  # 3.2 DOH (ghost group)
    ]
    for sa_no, part, desc, vendor, pg, oq, mrp, price, stock, burn in extra_sas:
        if not db.query(SchedulingAgreement).filter(SchedulingAgreement.sa_number == sa_no).first():
            db.add(
                SchedulingAgreement(
                    sa_number=sa_no,
                    item_no="00010",
                    part_number=part,
                    part_desc=desc,
                    vendor_name=vendor,
                    purch_group=pg,
                    open_qty=oq,
                    mrp_demand_qty=mrp,
                    unit_price=price,
                    plant_stock_qty=stock,
                    daily_consumption_qty=burn,
                )
            )
    db.flush()

    # Calibrate exact 4 parts strictly < 1.5 DOH (all others >= 1.8 DOH)
    doh_exact = {
        "5500003002": (80.0, 100.0),    # EVB-INV-990  -> 0.8 DOH (CRITICAL #1)
        "5500009901": (88.0, 80.0),     # BF-4022      -> 1.1 DOH (CRITICAL #2, PG-02)
        "5500002005": (97.5, 75.0),     # ECU-MOD-770  -> 1.3 DOH (CRITICAL #3, PG-05)
        "5500002006": (168.0, 120.0),   # SHK-MNT-211  -> 1.4 DOH (CRITICAL #4, PG-03)
        "5500001005": (228.0, 95.0),    # HAR-ENG-305  -> 2.4 DOH (PG-02 Pre-Gate + Qty Variance)
        "5500001004": (210.0, 100.0),   # STR-BRK-118  -> 2.1 DOH
    }
    for sa_row in db.query(SchedulingAgreement).all():
        if sa_row.sa_number in doh_exact:
            sa_row.plant_stock_qty, sa_row.daily_consumption_qty = doh_exact[sa_row.sa_number]
        else:
            if sa_row.daily_consumption_qty > 0 and (sa_row.plant_stock_qty / sa_row.daily_consumption_qty) < 1.8:
                sa_row.plant_stock_qty = sa_row.daily_consumption_qty * 2.5
        if sa_row.sa_number == "5500002005":
            sa_row.purch_group = "PG5"  # Map to MRPC-03 Electrical & Trim
        if sa_row.sa_number == "5500009901":
            sa_row.purch_group = "PG2"  # BF-4022 owned by S. Rao (PG-02) for 1.1 DOH demo
    db.flush()

    # Active Leave Delegation: P. Joshi (PG-04) on leave -> S. Rao (PG-02) covering
    if not db.query(BuyerLeaveSchedule).filter(BuyerLeaveSchedule.buyer_email == "p.joshi@plant.local").first():
        db.add(
            BuyerLeaveSchedule(
                buyer_email="p.joshi@plant.local",
                purch_group="PG-04",
                delegate_buyer_email="buyer@plant.local",
                delegate_purch_group="PG-02",
                start_date=today_str,
                end_date=end_str,
                reason="Plant Visit",
                status="ACTIVE",
                created_by="r.iyer@plant.local",
                created_at=now - timedelta(hours=2),
            )
        )

    def _add_ticket(
        asn_no: str,
        truck: str,
        inv: str,
        sa_no: str,
        part: str,
        qty: float,
        vendor: str,
        deo: str,
        shift: str,
        err_type: str,
        detail: str,
        buyer_email: str,
        tier: int,
        elapsed_mins: float,
        missed: list,
        routing_source: str = "ERP_DEFAULT",
        orig_email: str = None,
        sla_exempt: str = None,
        est_val: float = 0.0,
        add_qty: float = 0.0,
        line_stop: bool = False,
        hygiene_issue: str = None,
        stale_pg: str = "PG-99",
    ):
        if db.query(ASN).filter(ASN.asn_number == asn_no).first():
            return
        created = now - timedelta(minutes=elapsed_mins)
        db.add(
            ASN(
                asn_number=asn_no,
                truck_number=truck,
                invoice_number=inv,
                sa_number=sa_no,
                item_no="00010",
                part_number=part,
                invoiced_qty=qty,
                status="AWAITING_BUYER",
                block_reason=detail,
                vendor_name=vendor,
                deo_name=deo,
                shift=shift,
                processing_seconds=58.0,
                is_historical=False,
                line_stop_critical=line_stop,
                created_at=created,
                validated_at=created + timedelta(seconds=58),
            )
        )
        db.flush()
        exc = ExceptionRecord(
            asn_number=asn_no,
            error_type=err_type,
            error_detail=detail,
            assigned_buyer_email=buyer_email,
            proposed_action_json=json.dumps(
                {
                    "action_type": "UPDATE_SCHEDULE_QTY" if add_qty > 0 else "HOLD_MASTER_DATA_REVIEW",
                    "sa_number": sa_no,
                    "item_no": "00010",
                    "add_qty": add_qty,
                    "estimated_value": est_val,
                    "requires_escalation": est_val > 10000,
                    "summary": f"Release +{add_qty:g} EA on {sa_no}/00010",
                }
            ),
            approval_token=f"seed-{secrets.token_hex(12)}",
            status="OPEN",
            vendor_name=vendor,
            deo_name=deo,
            shift=shift,
            escalation_tier=tier,
            tier_started_at=now - timedelta(minutes=elapsed_mins % 15.0),
            elapsed_minutes=elapsed_mins,
            missed_tiers_json=json.dumps(missed),
            routing_source=routing_source,
            original_buyer_email=orig_email,
            sla_exempt_buyer_email=sla_exempt,
            created_at=created,
        )
        db.add(exc)
        db.flush()
        tok = create_approval_token(
            {"exception_id": exc.id, "asn_number": asn_no, "buyer_email": buyer_email, "error_type": err_type}
        )
        exc.approval_token = tok

        if hygiene_issue:
            db.add(
                MasterDataHygieneDebt(
                    exception_id=exc.id,
                    part_number=part,
                    stale_purch_group=stale_pg,
                    stale_buyer_email=sla_exempt or orig_email,
                    issue_type=hygiene_issue,
                    status="OPEN",
                    created_at=created,
                )
            )
        if tier == 1:
            db.add(
                MockEmail(
                    exception_id=exc.id,
                    recipient_email=buyer_email,
                    recipient_role="BUYER",
                    subject=f"[{'Covering for P. Joshi' if routing_source == 'LEAVE_DELEGATION' else 'Action Required'}] {truck} / {asn_no} — {part}",
                    body_html=f"<p>{detail}</p>",
                    metadata_json=json.dumps({"kind": "BUYER_ACTION", "asn_number": asn_no, "part_number": part}),
                    sent_at=created,
                    is_read=False,
                )
            )

    # --- 3 Active Tier 1 Decision Cards for S. Rao (PG-02) ---
    # 1) ~12:40 left (elapsed 2.3m), BF-4022 at 1.1 DOH critical!
    _add_ticket(
        "ASN-881001", "TRK-2010", "INV-61001", "5500009901", "BF-4022", 120,
        "Bharat Forge", "R. Sharma", "SHIFT_A", "ZERO_OPEN_SCHEDULE",
        "Critical 1.1 DOH: Open schedule qty is 0, MRP demand covers 120 EA.",
        "buyer@plant.local", tier=1, elapsed_mins=2.3, missed=[],
        est_val=10200.0, add_qty=120.0, line_stop=True,
    )
    # 2) ~08:15 left (elapsed 6.75m), Quantity Variance at 2.4 DOH
    _add_ticket(
        "ASN-881002", "TRK-2011", "INV-61002", "5500001005", "HAR-ENG-305", 140,
        "Motherson Sumi", "A. Patel", "SHIFT_B", "QTY_VARIANCE",
        "Invoiced 140 EA exceeds open schedule by 40 EA (2.4 DOH remaining).",
        "buyer@plant.local", tier=1, elapsed_mins=6.75, missed=[],
        est_val=2720.0, add_qty=40.0,
    )
    # 3) ~04:30 left (elapsed 10.5m), Covering for P. Joshi (On Leave)
    _add_ticket(
        "ASN-881003", "TRK-2012", "INV-61003", "5500004001", "STR-CLM-881", 110,
        "Gabriel India", "R. Sharma", "SHIFT_A", "ZERO_OPEN_SCHEDULE",
        "Delegated from P. Joshi (Plant Visit). Open qty is 0; MRP covers 110 EA.",
        "buyer@plant.local", tier=1, elapsed_mins=10.5, missed=[],
        routing_source="LEAVE_DELEGATION", orig_email="p.joshi@plant.local",
        est_val=7040.0, add_qty=110.0,
    )

    # --- Additional Active Tier 2 Tickets for MRPC (total 3 with ASN-880301) ---
    _add_ticket(
        "ASN-882002", "TRK-2020", "INV-62002", "5500009902", "ELC-REL-912", 150,
        "Uno Minda", "M. Verma", "SHIFT_C", "ZERO_OPEN_SCHEDULE",
        "Master Data Gap: Purchasing group PG-99 is unmapped. Auto-skipped Tier 1 at T+0.",
        "mrpc@plant.local", tier=2, elapsed_mins=19.0, missed=[],
        routing_source="GHOST_SKIP_TO_MRPC", est_val=5700.0, add_qty=150.0,
        hygiene_issue="GHOST_GROUP", stale_pg="PG-99",
    )
    _add_ticket(
        "ASN-882003", "TRK-2021", "INV-62003", "5500001004", "STR-BRK-118", 220,
        "Endurance Tech", "A. Patel", "SHIFT_B", "PART_MISMATCH",
        "Bounced by K. Mehta as wrong owner. Buyer SLA exempted.",
        "mrpc@plant.local", tier=2, elapsed_mins=22.0, missed=[],
        routing_source="GHOST_SKIP_TO_MRPC", orig_email="k.mehta@plant.local",
        sla_exempt="k.mehta@plant.local", est_val=2750.0, add_qty=0.0,
        hygiene_issue="WRONG_OWNER_BOUNCE", stale_pg="PG-01",
    )

    # --- Additional Active Tier 3 Ticket for SC_HEAD (total 2 with ASN-880302) ---
    _add_ticket(
        "ASN-883002", "TRK-2030", "INV-63002", "5500002005", "ECU-MOD-770", 90,
        "Varroc", "M. Verma", "SHIFT_C", "ZERO_OPEN_SCHEDULE",
        "Critical 1.3 DOH: $16,650 escalated past Buyer & MRPC windows.",
        "m.verma@plant.local", tier=3, elapsed_mins=36.0, missed=["BUYER", "MRPC"],
        est_val=16650.0, add_qty=90.0, line_stop=True,
    )

    # --- Ensure 2 Open Cleanup Debt items for S. Rao (buyer@plant.local) ---
    rao_debts = db.query(CleanupDebt).filter(CleanupDebt.assigned_buyer_email == "buyer@plant.local", CleanupDebt.status == "OPEN").count()
    if rao_debts < 2:
        sample_exc = db.query(ExceptionRecord).first()
        for idx, (asn_no, vendor, reason, path) in enumerate([
            ("ASN-880301", "Varroc", "Post-override ME38 release reconciliation due within 24h.", "MRPC_OVERRIDE"),
            ("ASN-H00044", "Motherson Sumi", "Verify supplier packing list alignment after T+45m quarantine.", "AUTO_QUARANTINE_AND_RELEASE_TRUCK"),
        ]):
            if rao_debts + idx >= 2:
                break
            db.add(
                CleanupDebt(
                    exception_id=sample_exc.id if sample_exc else None,
                    asn_number=asn_no,
                    vendor_name=vendor,
                    purch_group="PG-02",
                    assigned_buyer_email="buyer@plant.local",
                    reason=reason,
                    decision_path=path,
                    status="OPEN",
                    due_at=now + timedelta(hours=14 + idx * 6),
                    created_at=now - timedelta(hours=4 + idx * 3),
                )
            )

    # --- Ensure 4 completed T+45m Agent Interventions (Paths A, B, C) ---
    existing_ai = db.query(AgentIntervention).count()
    if existing_ai < 4:
        sample_exc = db.query(ExceptionRecord).first()
        if sample_exc:
            presets = [
                ("ASN-H90011", "TRK-1910", "Varroc", "PG-04", "AUTO_QUARANTINE_AND_RELEASE_TRUCK",
                 "Moved disputed pallet to Hold Zone (SLOC-Q001) and released milk-run truck.",
                 {"doh": 2.2, "mrp_demand_qty": 150, "invoiced_qty": 120, "open_qty": 0, "variance_pct": 100.0, "invoice_value": 18400.0, "supplier_fpy": 72.0, "error_type": "PART_MISMATCH", "routing_source": "LEAVE_DELEGATION", "original_buyer_email": "p.joshi@plant.local"}),
                ("ASN-H90012", "TRK-1911", "Bharat Forge", "PG-01", "AUTO_APPROVE_AND_UPDATE_ERP",
                 "Auto-released +80 EA to prevent line-stop (< 1.5 DOH).",
                 {"doh": 1.1, "mrp_demand_qty": 160, "invoiced_qty": 80, "open_qty": 0, "variance_pct": 0.0, "invoice_value": 6800.0, "supplier_fpy": 91.0, "error_type": "ZERO_OPEN_SCHEDULE", "routing_source": "ERP_DEFAULT"}),
                ("ASN-H90013", "TRK-1912", "Endurance Tech", "PG-03", "HARD_REJECT_AND_HOLD",
                 "Rejected shipment at gate due to zero MRP demand and 6.4 DOH buffer.",
                 {"doh": 6.4, "mrp_demand_qty": 0, "invoiced_qty": 90, "open_qty": 0, "variance_pct": 100.0, "invoice_value": 4200.0, "supplier_fpy": 78.0, "error_type": "QTY_VARIANCE", "routing_source": "ERP_DEFAULT"}),
            ]
            for idx, (asn_no, trk, vendor, pg, path, action, snap) in enumerate(presets):
                if existing_ai + idx >= 4:
                    break
                db.add(
                    AgentIntervention(
                        exception_id=sample_exc.id,
                        asn_number=asn_no,
                        truck_number=trk,
                        vendor_name=vendor,
                        purch_group=pg,
                        missed_chain="BUYER -> MRPC -> SC_HEAD",
                        parameters_snapshot_json=json.dumps(snap),
                        decision_path=path,
                        action_taken=action,
                        erp_response=json.dumps({"status": "EXECUTED", "path": path}),
                        created_at=now - timedelta(hours=8 + idx * 5),
                    )
                )
    db.commit()
