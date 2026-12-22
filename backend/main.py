import csv
import html
import io
import json
import os
import secrets
import threading
from collections import Counter, defaultdict
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from urllib.parse import unquote

from fastapi import BackgroundTasks, Depends, FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import desc
from sqlalchemy.orm import Session

from adapters import ERPAdapter, build_erp_adapter, emit_signed_webhook
from auth import seed_users
from database import Base, SessionLocal, engine, get_db
from escalation_engine import (
    is_ticker_active,
    resolve_active_owner,
    start_demo_reset_ticker,
    start_escalation_ticker,
    stop_demo_reset_ticker,
    stop_escalation_ticker,
)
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
    RegressionRun,
    RoutingOverride,
    SchedulingAgreement,
    Supplier,
    User,
    WebhookLog,
)
from rbac_routes import build_rbac_router
from safeguards_routes import build_safeguards_router
from analytics_scoped import build_analytics_scoped_router
from regression_worker import train_regression_models
from seed import seed_database, seed_historical_rollups_if_empty
from schemas import (
    ApprovalActionRequest,
    ASNView,
    AuditLogOut,
    BatchValidationResponse,
    BuyerOut,
    CreateASNRequest,
    GreenChannelToggleRequest,
    MockEmailOut,
    ReassignBuyerRequest,
    SchedulingAgreementOut,
    TruckSummary,
)
from security import TokenError, create_approval_token, verify_approval_token
from seed import seed_database

AUTO_APPROVE_LIMIT = float(os.environ.get("GATEFLOW_AUTO_APPROVE_LIMIT", "10000"))
DEMO_SANDBOX = os.environ.get("DEMO_SANDBOX", "true").lower() in ("1", "true", "yes")
DEO_EMAIL = os.environ.get("GATEFLOW_DEO_EMAIL", "deo@plant.local")
MANAGER_EMAIL = os.environ.get("GATEFLOW_MANAGER_EMAIL", "plant.manager@plant.local")


ERP_CONFIG_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "erp_config.json")
_ERP_CONFIG_LOCK = threading.Lock()


def load_erp_config() -> Dict[str, Any]:
    with _ERP_CONFIG_LOCK:
        with open(ERP_CONFIG_PATH, "r", encoding="utf-8") as fh:
            return json.load(fh)


def save_erp_config(cfg: Dict[str, Any]) -> None:
    with _ERP_CONFIG_LOCK:
        with open(ERP_CONFIG_PATH, "w", encoding="utf-8") as fh:
            json.dump(cfg, fh, indent=2)


def get_active_profile() -> Dict[str, Any]:
    cfg = load_erp_config()
    env_profile = os.environ.get("ERP_PROFILE")
    active_id = env_profile if (env_profile and env_profile in cfg["profiles"]) else cfg.get("active_profile", "SAP_ECC_S4")
    profile = cfg["profiles"].get(active_id) or next(iter(cfg["profiles"].values()))
    return profile


def get_erp_adapter(db: Session = Depends(get_db)) -> ERPAdapter:
    return build_erp_adapter(db, get_active_profile())


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _safe_json_loads(raw: Optional[str]) -> Any:
    if not raw:
        return None
    try:
        return json.loads(raw)
    except Exception:
        return raw


def _write_audit(
    db: Session,
    actor: str,
    action: str,
    sap_payload: Optional[Any] = None,
    sap_response: Optional[Any] = None,
    exception_id: Optional[int] = None,
) -> AuditLog:
    entry = AuditLog(
        exception_id=exception_id,
        actor=actor,
        action=action,
        sap_payload=json.dumps(sap_payload) if isinstance(sap_payload, (dict, list)) else sap_payload,
        sap_response=json.dumps(sap_response) if isinstance(sap_response, (dict, list)) else sap_response,
        timestamp=utcnow(),
    )
    db.add(entry)
    db.flush()
    return entry


def _build_buyer_email_html(
    buyer_name: str,
    asn: ASN,
    error_type: str,
    error_detail: str,
    sa: Optional[Dict[str, Any]],
    proposed: Dict[str, Any],
) -> str:
    open_qty = sa["open_qty"] if sa else 0
    mrp_qty = sa["mrp_demand_qty"] if sa else 0
    unit_price = sa["unit_price"] if sa else 0
    vendor = sa["vendor_name"] if sa else "Unknown Vendor"
    add_qty = proposed.get("add_qty", 0)
    est_value = proposed.get("estimated_value", 0)
    guardrail_note = (
        f"<p style='color:#b45309;font-size:12px;margin-top:8px;'><strong>Guardrail Notice:</strong> "
        f"Estimated value (${est_value:,.2f}) exceeds auto-execute limit (${AUTO_APPROVE_LIMIT:,.2f}). "
        f"Approving will trigger Manager Escalation instead of posting directly to SAP.</p>"
        if proposed.get("requires_escalation")
        else ""
    )

    return f"""
    <div style="font-family:Inter,system-ui,sans-serif;color:#0f172a;font-size:13px;line-height:1.5;">
      <p>Hi {html.escape(buyer_name)},</p>
      <p>Inbound truck <strong>{html.escape(asn.truck_number)}</strong> is held at the plant gate due to an SAP exception on <strong>{html.escape(asn.asn_number)}</strong> (Invoice <code>{html.escape(asn.invoice_number)}</code>).</p>
      <table style="border-collapse:collapse;width:100%;margin:12px 0;font-size:12px;border:1px solid #cbd5e1;">
        <tr style="background:#f1f5f9;">
          <th style="text-align:left;padding:6px 8px;border:1px solid #cbd5e1;">Field</th>
          <th style="text-align:left;padding:6px 8px;border:1px solid #cbd5e1;">Value</th>
        </tr>
        <tr><td style="padding:6px 8px;border:1px solid #cbd5e1;">Error Type</td><td style="padding:6px 8px;border:1px solid #cbd5e1;"><strong>{html.escape(error_type)}</strong></td></tr>
        <tr><td style="padding:6px 8px;border:1px solid #cbd5e1;">Vendor</td><td style="padding:6px 8px;border:1px solid #cbd5e1;">{html.escape(vendor)}</td></tr>
        <tr><td style="padding:6px 8px;border:1px solid #cbd5e1;">SA / Item</td><td style="padding:6px 8px;border:1px solid #cbd5e1;font-family:monospace;">{html.escape(asn.sa_number)} / {html.escape(asn.item_no)}</td></tr>
        <tr><td style="padding:6px 8px;border:1px solid #cbd5e1;">Part Number</td><td style="padding:6px 8px;border:1px solid #cbd5e1;font-family:monospace;">{html.escape(asn.part_number)}</td></tr>
        <tr><td style="padding:6px 8px;border:1px solid #cbd5e1;">SAP Delta</td><td style="padding:6px 8px;border:1px solid #cbd5e1;font-family:monospace;">Invoiced: {asn.invoiced_qty:g} | Open SA Qty: {open_qty:g} | MRP Demand: {mrp_qty:g}</td></tr>
        <tr><td style="padding:6px 8px;border:1px solid #cbd5e1;">Proposed Action</td><td style="padding:6px 8px;border:1px solid #cbd5e1;">{html.escape(proposed.get("summary", ""))} (Add {add_qty:g} EA @ ${unit_price:,.2f} = ${est_value:,.2f})</td></tr>
      </table>
      <p>{html.escape(error_detail)}</p>
      {guardrail_note}
      <p style="font-size:11px;color:#64748b;">This approval link is HMAC-signed, single-use, and expires in 24 hours. Targeted exclusively to your purchasing group.</p>
    </div>
    """.strip()


def _latest_exceptions_by_asn(db: Session) -> Dict[str, ExceptionRecord]:
    rows = db.query(ExceptionRecord).order_by(desc(ExceptionRecord.id)).all()
    latest: Dict[str, ExceptionRecord] = {}
    for row in rows:
        if row.asn_number not in latest:
            latest[row.asn_number] = row
    return latest


def _reset_sandbox_sync() -> None:
    """Wipe and re-seed the demo SQLite database plus retrain regression models."""
    db = SessionLocal()
    try:
        seed_database(db, force=True)
        seed_users(db)
        seed_historical_rollups_if_empty(db)
        _seed_autopilot_policies_and_fixture(db)
    finally:
        db.close()
    try:
        train_regression_models()
    except Exception as exc:
        print(f"[GateFlow] Regression retrain after sandbox reset skipped: {exc}")


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db, force=False)
        seed_users(db)
        seed_historical_rollups_if_empty(db)
        _seed_autopilot_policies_and_fixture(db)
    finally:
        db.close()
    try:
        train_regression_models()
    except Exception as exc:
        print(f"[GateFlow] Initial regression training skipped: {exc}")
    start_escalation_ticker(
        session_factory=SessionLocal,
        adapter_factory=lambda s: build_erp_adapter(s, get_active_profile()),
        quarantine_loc_getter=lambda: get_active_profile().get("quarantine_loc", "SLOC-Q001"),
        interval_seconds=15,
    )
    if DEMO_SANDBOX:
        start_demo_reset_ticker(_reset_sandbox_sync, interval_seconds=6 * 3600)
    yield
    stop_demo_reset_ticker()
    stop_escalation_ticker()


app = FastAPI(
    title="GateFlow API (Stage 1 MVP)",
    description="Plug-and-play SAP Gate-In & ASN Exception Resolver with HITL Approval Workflow.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health():
    active = get_active_profile()
    return {
        "status": "ok",
        "erp_profile": active.get("profile_id", "SAP_ECC_S4"),
        "erp_write_mode": os.environ.get("ERP_WRITE_MODE", "SHADOW"),
        "plant_code": os.environ.get("PLANT_CODE", "PLANT_01"),
        "demo_sandbox": DEMO_SANDBOX,
        "worker_active": is_ticker_active(),
        "adapter": active.get("adapter_type", "mock_erp"),
        "auto_approve_limit": AUTO_APPROVE_LIMIT,
    }


@app.post("/api/demo/reset")
def reset_demo_sandbox():
    if not DEMO_SANDBOX:
        raise HTTPException(
            status_code=403,
            detail="Demo sandbox reset is disabled (DEMO_SANDBOX=false).",
        )
    _reset_sandbox_sync()
    return {
        "status": "reset",
        "message": "Demo sandbox reset with fresh trucks, users, PG-99 ghost group, and 5-year analytics.",
    }


@app.get("/api/dashboard/summary")
def dashboard_summary(db: Session = Depends(get_db)):
    asns = db.query(ASN).filter(ASN.is_historical == False).all()  # noqa: E712
    emails = db.query(MockEmail).all()
    exceptions = db.query(ExceptionRecord).join(ASN, ExceptionRecord.asn_number == ASN.asn_number).filter(ASN.is_historical == False).all()  # noqa: E712

    return {
        "total_asns": len(asns),
        "pending_asns": sum(1 for a in asns if a.status == "PENDING"),
        "cleared_asns": sum(1 for a in asns if a.status == "CLEARED"),
        "awaiting_buyer_asns": sum(1 for a in asns if a.status == "AWAITING_BUYER"),
        "blocked_asns": sum(1 for a in asns if a.status == "BLOCKED"),
        "active_exceptions_count": sum(
            1 for a in asns if a.status in ("BLOCKED", "AWAITING_BUYER")
        ),
        "unread_buyer_emails": sum(
            1 for e in emails if e.recipient_role == "BUYER" and not e.is_read
        ),
        "unread_deo_emails": sum(
            1 for e in emails if e.recipient_role == "DEO" and not e.is_read
        ),
        "unread_total_emails": sum(1 for e in emails if not e.is_read),
        "open_exceptions": sum(1 for ex in exceptions if ex.status == "OPEN"),
        "executed_exceptions": sum(1 for ex in exceptions if ex.status == "EXECUTED"),
        "escalated_exceptions": sum(1 for ex in exceptions if ex.status == "APPROVED"),
        "auto_approve_limit": AUTO_APPROVE_LIMIT,
        "erp_adapter": "MockSAPAdapter (SQLite)",
    }


@app.get("/api/buyers", response_model=List[BuyerOut])
def list_buyers(db: Session = Depends(get_db)):
    rows = db.query(Buyer).order_by(Buyer.purch_group).all()
    return [
        BuyerOut(
            purch_group=b.purch_group,
            buyer_name=b.buyer_name,
            buyer_email=b.buyer_email,
        )
        for b in rows
    ]


@app.get("/api/trucks", response_model=List[TruckSummary])
def list_trucks(db: Session = Depends(get_db)):
    asns = (
        db.query(ASN)
        .filter(ASN.is_historical == False)  # noqa: E712
        .order_by(ASN.truck_number, ASN.asn_number)
        .all()
    )
    grouped: Dict[str, TruckSummary] = {}
    for a in asns:
        if a.truck_number not in grouped:
            grouped[a.truck_number] = TruckSummary(
                truck_number=a.truck_number,
                total_asns=0,
                pending=0,
                cleared=0,
                awaiting_buyer=0,
                blocked=0,
            )
        t = grouped[a.truck_number]
        t.total_asns += 1
        if a.status == "PENDING":
            t.pending += 1
        elif a.status == "CLEARED":
            t.cleared += 1
        elif a.status == "AWAITING_BUYER":
            t.awaiting_buyer += 1
        elif a.status == "BLOCKED":
            t.blocked += 1
    return list(grouped.values())


@app.get("/api/asns", response_model=List[ASNView])
def list_asns(
    truck_number: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="filter"),
    db: Session = Depends(get_db),
):
    query = db.query(ASN).filter(ASN.is_historical == False)  # noqa: E712
    if truck_number and truck_number != "ALL":
        query = query.filter(ASN.truck_number == truck_number)

    if status_filter == "exceptions":
        query = query.filter(ASN.status.in_(["BLOCKED", "AWAITING_BUYER"]))
    elif status_filter == "cleared":
        query = query.filter(ASN.status == "CLEARED")
    elif status_filter == "pending":
        query = query.filter(ASN.status == "PENDING")

    asns = query.order_by(ASN.truck_number, ASN.asn_number).all()
    sa_map = {
        (sa.sa_number, sa.item_no): sa
        for sa in db.query(SchedulingAgreement).all()
    }
    buyer_map = {b.purch_group: b for b in db.query(Buyer).all()}
    exc_map = _latest_exceptions_by_asn(db)

    result: List[ASNView] = []
    for a in asns:
        sa = sa_map.get((a.sa_number, a.item_no))
        buyer = buyer_map.get(sa.purch_group) if sa else None
        exc = exc_map.get(a.asn_number)
        result.append(
            ASNView(
                asn_number=a.asn_number,
                truck_number=a.truck_number,
                invoice_number=a.invoice_number,
                sa_number=a.sa_number,
                item_no=a.item_no,
                part_number=a.part_number,
                sa_part_number=sa.part_number if sa else None,
                part_desc=sa.part_desc if sa else None,
                vendor_name=sa.vendor_name if sa else None,
                purch_group=sa.purch_group if sa else None,
                buyer_name=buyer.buyer_name if buyer else None,
                buyer_email=buyer.buyer_email if buyer else None,
                invoiced_qty=a.invoiced_qty,
                open_qty=sa.open_qty if sa else None,
                mrp_demand_qty=sa.mrp_demand_qty if sa else None,
                unit_price=sa.unit_price if sa else None,
                status=a.status,
                block_reason=a.block_reason,
                exception_id=exc.id if exc else None,
                exception_status=exc.status if exc else None,
                exception_error_type=exc.error_type if exc else None,
                created_at=a.created_at,
                validated_at=a.validated_at,
            )
        )
    return result


@app.post("/api/asns", response_model=ASNView, status_code=201)
def create_asn(payload: CreateASNRequest, db: Session = Depends(get_db)):
    asn_no = (payload.asn_number or "").strip()
    if not asn_no:
        asn_no = f"ASN-{secrets.randbelow(900000) + 100000}"

    if db.query(ASN).filter(ASN.asn_number == asn_no).first():
        raise HTTPException(status_code=409, detail=f"ASN {asn_no} already exists.")
    if db.query(ASN).filter(ASN.invoice_number == payload.invoice_number.strip()).first():
        raise HTTPException(
            status_code=409,
            detail=f"Invoice {payload.invoice_number.strip()} already exists.",
        )

    sa_lookup = (
        db.query(SchedulingAgreement)
        .filter(
            SchedulingAgreement.sa_number == payload.sa_number.strip(),
            SchedulingAgreement.item_no == payload.item_no.strip().zfill(5),
        )
        .first()
    )

    asn = ASN(
        asn_number=asn_no,
        truck_number=payload.truck_number.strip().upper(),
        invoice_number=payload.invoice_number.strip().upper(),
        sa_number=payload.sa_number.strip(),
        item_no=payload.item_no.strip().zfill(5),
        part_number=payload.part_number.strip().upper(),
        invoiced_qty=payload.invoiced_qty,
        status="PENDING",
        vendor_name=sa_lookup.vendor_name if sa_lookup else "Unknown Supplier",
        deo_name="R. Sharma",
        shift=_current_shift(),
        is_historical=False,
        created_at=utcnow(),
    )
    db.add(asn)
    db.flush()

    _write_audit(
        db=db,
        actor=DEO_EMAIL,
        action="ASN_CREATED",
        sap_payload={
            "asn_number": asn.asn_number,
            "truck_number": asn.truck_number,
            "invoice_number": asn.invoice_number,
            "sa_number": asn.sa_number,
            "item_no": asn.item_no,
            "part_number": asn.part_number,
            "invoiced_qty": asn.invoiced_qty,
        },
        sap_response={"status": "PENDING_GATE_CHECK"},
    )
    db.commit()

    sa = (
        db.query(SchedulingAgreement)
        .filter(
            SchedulingAgreement.sa_number == asn.sa_number,
            SchedulingAgreement.item_no == asn.item_no,
        )
        .first()
    )
    buyer = (
        db.query(Buyer).filter(Buyer.purch_group == sa.purch_group).first()
        if sa
        else None
    )
    return ASNView(
        asn_number=asn.asn_number,
        truck_number=asn.truck_number,
        invoice_number=asn.invoice_number,
        sa_number=asn.sa_number,
        item_no=asn.item_no,
        part_number=asn.part_number,
        sa_part_number=sa.part_number if sa else None,
        part_desc=sa.part_desc if sa else None,
        vendor_name=sa.vendor_name if sa else None,
        purch_group=sa.purch_group if sa else None,
        buyer_name=buyer.buyer_name if buyer else None,
        buyer_email=buyer.buyer_email if buyer else None,
        invoiced_qty=asn.invoiced_qty,
        open_qty=sa.open_qty if sa else None,
        mrp_demand_qty=sa.mrp_demand_qty if sa else None,
        unit_price=sa.unit_price if sa else None,
        status=asn.status,
        block_reason=asn.block_reason,
        created_at=asn.created_at,
        validated_at=asn.validated_at,
    )


@app.post("/api/gate/validate-truck/{truck_number}", response_model=BatchValidationResponse)
def validate_truck(
    truck_number: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    erp: ERPAdapter = Depends(get_erp_adapter),
):
    truck_key = truck_number.strip().upper()
    pending_asns = (
        db.query(ASN)
        .filter(ASN.truck_number == truck_key, ASN.status == "PENDING")
        .order_by(ASN.asn_number)
        .all()
    )

    if not pending_asns:
        any_asns = db.query(ASN).filter(ASN.truck_number == truck_key).count()
        if any_asns == 0:
            raise HTTPException(status_code=404, detail=f"Truck {truck_key} not found.")
        return BatchValidationResponse(
            truck_number=truck_key,
            evaluated_count=0,
            cleared_count=0,
            exception_count=0,
            results=[],
        )

    cleared_count = 0
    exception_count = 0
    results: List[Dict[str, Any]] = []
    now = utcnow()

    for asn in pending_asns:
        sa = erp.get_purchase_commitment(asn.sa_number, asn.item_no)
        asn.validated_at = now
        if sa and not asn.vendor_name:
            asn.vendor_name = sa["vendor_name"]
        if not asn.deo_name:
            asn.deo_name = "R. Sharma"
        if not asn.shift:
            asn.shift = _current_shift(now)
        if asn.processing_seconds is None:
            # Deterministic realistic processing time per operator speed profile
            base_sec = {
                "R. Sharma": 44.0,
                "A. Patel": 69.0,
                "M. Verma": 103.0,
            }.get(asn.deo_name, 65.0)
            asn.processing_seconds = base_sec

        # Case 1: Scheduling agreement line not found or part mismatch
        if not sa:
            error_type = "PART_MISMATCH"
            error_detail = (
                f"Scheduling Agreement {asn.sa_number}/{asn.item_no} was not found in SAP EKET/EKPO."
            )
            buyer_info = erp.get_approver_directory("PG1") or {
                "purch_group": "PG1",
                "buyer_name": "Elena Vance",
                "buyer_email": "elena.vance@plant.local",
            }
            proposed = {
                "action_type": "HOLD_MASTER_DATA_REVIEW",
                "sa_number": asn.sa_number,
                "item_no": asn.item_no,
                "add_qty": 0,
                "unit_price": 0,
                "estimated_value": 0,
                "requires_escalation": False,
                "summary": "Flag for Master Data / SA correction (no auto quantity update)",
            }
        elif sa["part_number"].upper() != asn.part_number.upper():
            error_type = "PART_MISMATCH"
            error_detail = (
                f"ASN part {asn.part_number} does not match SAP SA {asn.sa_number}/{asn.item_no} "
                f"part {sa['part_number']}."
            )
            buyer_info = erp.get_approver_directory(sa["purch_group"]) or {
                "purch_group": sa["purch_group"],
                "buyer_name": "Purchasing Buyer",
                "buyer_email": "elena.vance@plant.local",
            }
            proposed = {
                "action_type": "HOLD_MASTER_DATA_REVIEW",
                "sa_number": asn.sa_number,
                "item_no": asn.item_no,
                "asn_part_number": asn.part_number,
                "sa_part_number": sa["part_number"],
                "add_qty": 0,
                "unit_price": sa["unit_price"],
                "estimated_value": 0,
                "requires_escalation": False,
                "summary": f"Confirm part mismatch ({asn.part_number} vs {sa['part_number']}) for Master Data fix",
            }
        elif sa["open_qty"] >= asn.invoiced_qty:
            # Clean pass!
            asn.status = "CLEARED"
            asn.block_reason = None
            cleared_count += 1
            _write_audit(
                db=db,
                actor="gate-engine@gateflow.local",
                action="GATE_PASS_AUTO_CLEAR",
                sap_payload={
                    "asn_number": asn.asn_number,
                    "truck_number": asn.truck_number,
                    "sa_number": asn.sa_number,
                    "item_no": asn.item_no,
                    "invoiced_qty": asn.invoiced_qty,
                },
                sap_response={
                    "open_qty": sa["open_qty"],
                    "part_number": sa["part_number"],
                    "decision": "CLEARED_FOR_GRN",
                },
            )
            results.append(
                {
                    "asn_number": asn.asn_number,
                    "status": "CLEARED",
                    "error_type": None,
                }
            )
            continue
        elif sa["open_qty"] == 0:
            # Zero Open Schedule Qty
            add_qty = round(asn.invoiced_qty, 4)
            est_value = round(add_qty * sa["unit_price"], 2)
            requires_escalation = est_value > AUTO_APPROVE_LIMIT
            error_type = "ZERO_OPEN_SCHEDULE"
            if sa["mrp_demand_qty"] >= asn.invoiced_qty:
                error_detail = (
                    f"Open SA quantity is 0, but MRP demand covers shipment "
                    f"(MRP: {sa['mrp_demand_qty']:g} >= Invoiced: {asn.invoiced_qty:g})."
                )
            else:
                error_detail = (
                    f"Open SA quantity is 0 and MRP demand ({sa['mrp_demand_qty']:g}) "
                    f"is below invoiced qty ({asn.invoiced_qty:g}). Buyer review required."
                )
            buyer_info = erp.get_approver_directory(sa["purch_group"]) or {
                "purch_group": sa["purch_group"],
                "buyer_name": "Purchasing Buyer",
                "buyer_email": "elena.vance@plant.local",
            }
            proposed = {
                "action_type": "UPDATE_SCHEDULE_QTY",
                "sa_number": asn.sa_number,
                "item_no": asn.item_no,
                "add_qty": add_qty,
                "unit_price": sa["unit_price"],
                "estimated_value": est_value,
                "requires_escalation": requires_escalation,
                "summary": f"Release +{add_qty:g} EA on EKET {asn.sa_number}/{asn.item_no}",
            }
        else:
            # Qty Variance (0 < open_qty < invoiced_qty)
            add_qty = round(asn.invoiced_qty - sa["open_qty"], 4)
            est_value = round(add_qty * sa["unit_price"], 2)
            requires_escalation = est_value > AUTO_APPROVE_LIMIT
            error_type = "QTY_VARIANCE"
            error_detail = (
                f"Invoiced qty ({asn.invoiced_qty:g}) exceeds open SA qty ({sa['open_qty']:g}) "
                f"by {add_qty:g} EA (MRP Demand: {sa['mrp_demand_qty']:g})."
            )
            buyer_info = erp.get_approver_directory(sa["purch_group"]) or {
                "purch_group": sa["purch_group"],
                "buyer_name": "Purchasing Buyer",
                "buyer_email": "elena.vance@plant.local",
            }
            proposed = {
                "action_type": "UPDATE_SCHEDULE_QTY",
                "sa_number": asn.sa_number,
                "item_no": asn.item_no,
                "add_qty": add_qty,
                "unit_price": sa["unit_price"],
                "estimated_value": est_value,
                "requires_escalation": requires_escalation,
                "summary": f"Increase EKET {asn.sa_number}/{asn.item_no} by +{add_qty:g} EA",
            }

        # Resolve active owner via 3-step priority:
        # 1) Shadow Override -> 2) Ghost-Group Auto-Skip to MRPC -> 3) Leave Delegation
        owner = resolve_active_owner(
            db=db,
            erp=erp,
            purch_group=sa["purch_group"] if sa else None,
            part_number=asn.part_number,
        )
        initial_tier = owner["escalation_tier"]
        routing_source = owner["routing_source"]
        target_email = owner["buyer_email"]
        target_name = owner["buyer_name"]
        target_pg = owner["purch_group"]
        orig_email = owner.get("original_buyer_email")

        # Create exception + targeted email
        asn.status = "AWAITING_BUYER"
        asn.block_reason = f"{error_type}: {error_detail}"
        exception_count += 1

        exc = ExceptionRecord(
            asn_number=asn.asn_number,
            error_type=error_type,
            error_detail=error_detail,
            assigned_buyer_email=target_email,
            proposed_action_json=json.dumps(proposed),
            approval_token=f"pending-{secrets.token_hex(12)}",
            status="OPEN",
            vendor_name=asn.vendor_name or (sa["vendor_name"] if sa else "Unknown Supplier"),
            deo_name=asn.deo_name or "R. Sharma",
            shift=asn.shift or _current_shift(now),
            escalation_tier=initial_tier,
            tier_started_at=now,
            elapsed_minutes=0.0,
            routing_source=routing_source,
            original_buyer_email=orig_email,
            created_at=now,
        )
        db.add(exc)
        db.flush()

        token = create_approval_token(
            {
                "exception_id": exc.id,
                "asn_number": asn.asn_number,
                "sa_number": asn.sa_number,
                "item_no": asn.item_no,
                "buyer_email": target_email,
                "error_type": error_type,
            }
        )
        exc.approval_token = token
        approve_url = f"/api/approvals/{token}/approve"
        reject_url = f"/api/approvals/{token}/reject"

        if owner["skip_to_mrpc"]:
            db.add(
                MasterDataHygieneDebt(
                    exception_id=exc.id,
                    part_number=asn.part_number,
                    stale_purch_group=(sa["purch_group"] if sa else "UNASSIGNED"),
                    stale_buyer_email=orig_email,
                    issue_type="GHOST_GROUP",
                    suggested_buyer_email=None,
                    status="OPEN",
                    created_at=now,
                )
            )
            metadata = {
                "kind": "GHOST_GROUP_MRPC",
                "asn_number": asn.asn_number,
                "truck_number": asn.truck_number,
                "part_number": asn.part_number,
                "vendor_name": sa["vendor_name"] if sa else None,
                "stale_purch_group": sa["purch_group"] if sa else "UNASSIGNED",
                "error_type": error_type,
                "error_detail": owner["ghost_reason"],
                "routing_source": routing_source,
            }
            db.add(
                MockEmail(
                    exception_id=exc.id,
                    recipient_email="mrpc@plant.local",
                    recipient_role="MRPC",
                    subject=f"[Master Data Gap: Unassigned Owner] {asn.truck_number} / {asn.asn_number} ({asn.part_number})",
                    body_html=f"<p><strong>Skipped Tier 1 at T+0.</strong> {html.escape(owner['ghost_reason'] or '')}</p><p>Logged to Master Data Hygiene Debt.</p>",
                    metadata_json=json.dumps(metadata),
                    sent_at=now,
                    is_read=False,
                )
            )
            _write_audit(
                db=db,
                exception_id=exc.id,
                actor="gate-engine@gateflow.local",
                action="GHOST_GROUP_SKIPPED_TO_MRPC",
                sap_payload={"asn_number": asn.asn_number, "part_number": asn.part_number, "stale_purch_group": sa["purch_group"] if sa else None},
                sap_response={"escalation_tier": 2, "routing_source": routing_source},
            )
        else:
            metadata = {
                "kind": "BUYER_ACTION",
                "asn_number": asn.asn_number,
                "truck_number": asn.truck_number,
                "invoice_number": asn.invoice_number,
                "sa_number": asn.sa_number,
                "item_no": asn.item_no,
                "part_number": asn.part_number,
                "sa_part_number": sa["part_number"] if sa else None,
                "part_desc": sa["part_desc"] if sa else None,
                "vendor_name": sa["vendor_name"] if sa else None,
                "purch_group": target_pg,
                "buyer_name": target_name,
                "error_type": error_type,
                "error_detail": error_detail,
                "invoiced_qty": asn.invoiced_qty,
                "open_qty": sa["open_qty"] if sa else 0,
                "mrp_demand_qty": sa["mrp_demand_qty"] if sa else 0,
                "unit_price": sa["unit_price"] if sa else 0,
                "add_qty": proposed["add_qty"],
                "estimated_value": proposed["estimated_value"],
                "requires_escalation": proposed["requires_escalation"],
                "action_type": proposed["action_type"],
                "proposed_summary": proposed["summary"],
                "auto_approve_limit": AUTO_APPROVE_LIMIT,
                "routing_source": routing_source,
                "original_buyer_email": orig_email,
                "covering_for_name": owner.get("original_buyer_name"),
            }
            subj_prefix = (
                f"[Covering for {owner.get('original_buyer_name')}] "
                if routing_source == "LEAVE_DELEGATION"
                else "[Shadow Override] "
                if routing_source == "SHADOW_OVERRIDE"
                else "[Action Required] "
            )
            email = MockEmail(
                exception_id=exc.id,
                recipient_email=target_email,
                recipient_role="BUYER",
                subject=f"{subj_prefix}{asn.truck_number} / {asn.asn_number} — {error_type.replace('_', ' ').title()} ({asn.part_number})",
                body_html=_build_buyer_email_html(target_name, asn, error_type, error_detail, sa, proposed),
                metadata_json=json.dumps(metadata),
                approve_url=approve_url,
                reject_url=reject_url,
                sent_at=now,
                is_read=False,
            )
            db.add(email)

            _write_audit(
                db=db,
                exception_id=exc.id,
                actor="gate-engine@gateflow.local",
                action="EXCEPTION_CREATED_EMAIL_SENT",
                sap_payload={
                    "asn_number": asn.asn_number,
                    "sa_number": asn.sa_number,
                    "item_no": asn.item_no,
                    "error_type": error_type,
                    "routing_source": routing_source,
                    "proposed_action": proposed,
                },
                sap_response={
                    "assigned_buyer_email": target_email,
                    "purch_group": target_pg,
                    "original_buyer_email": orig_email,
                    "token_issued": True,
                },
            )

        results.append(
            {
                "asn_number": asn.asn_number,
                "status": "AWAITING_BUYER",
                "error_type": error_type,
                "assigned_buyer_email": target_email,
                "routing_source": routing_source,
                "escalation_tier": initial_tier,
                "exception_id": exc.id,
            }
        )

    db.commit()
    background_tasks.add_task(train_regression_models)
    return BatchValidationResponse(
        truck_number=truck_key,
        evaluated_count=len(pending_asns),
        cleared_count=cleared_count,
        exception_count=exception_count,
        results=results,
    )


def _resolve_token_and_exception(token: str, db: Session) -> tuple[Dict[str, Any], ExceptionRecord]:
    try:
        claims = verify_approval_token(token)
    except TokenError as exc:
        _write_audit(
            db=db,
            actor="anonymous-token-caller",
            action="TOKEN_VERIFICATION_FAILED",
            sap_payload={"token_prefix": token[:24]},
            sap_response={"error": str(exc)},
        )
        db.commit()
        raise HTTPException(status_code=401, detail=str(exc)) from exc

    exc_record = (
        db.query(ExceptionRecord)
        .filter(ExceptionRecord.approval_token == token)
        .first()
    )
    if not exc_record:
        raise HTTPException(status_code=404, detail="Approval token record not found.")

    if exc_record.status in ("EXECUTED", "REJECTED", "APPROVED"):
        _write_audit(
            db=db,
            exception_id=exc_record.id,
            actor=claims.get("buyer_email", exc_record.assigned_buyer_email),
            action="TOKEN_REPLAY_BLOCKED",
            sap_payload={"asn_number": exc_record.asn_number, "jti": claims.get("jti")},
            sap_response={
                "http_status": 409,
                "existing_status": exc_record.status,
                "message": "Idempotency check blocked duplicate execution.",
            },
        )
        db.commit()
        raise HTTPException(
            status_code=409,
            detail=(
                f"Idempotency conflict: approval token was already processed "
                f"(exception #{exc_record.id} status is {exc_record.status}). "
                f"No duplicate SAP update performed."
            ),
        )

    return claims, exc_record


@app.post("/api/approvals/{token}/approve")
def approve_exception(
    token: str,
    background_tasks: BackgroundTasks,
    body: Optional[ApprovalActionRequest] = None,
    db: Session = Depends(get_db),
    erp: ERPAdapter = Depends(get_erp_adapter),
):
    claims, exc_record = _resolve_token_and_exception(token, db)
    actor = (body.actor_email if body and body.actor_email else None) or exc_record.assigned_buyer_email
    asn = db.query(ASN).filter(ASN.asn_number == exc_record.asn_number).first()
    if not asn:
        raise HTTPException(status_code=404, detail="Linked ASN record not found.")

    proposed = _safe_json_loads(exc_record.proposed_action_json) or {}
    now = utcnow()

    _write_audit(
        db=db,
        exception_id=exc_record.id,
        actor=actor,
        action="TOKEN_VERIFIED",
        sap_payload={"jti": claims.get("jti"), "asn_number": asn.asn_number},
        sap_response={"signature_valid": True, "single_use_ok": True},
    )

    # Part mismatch cannot auto-increment scheduling agreement quantity
    if proposed.get("action_type") == "HOLD_MASTER_DATA_REVIEW":
        exc_record.status = "APPROVED"
        exc_record.resolved_at = now
        asn.status = "AWAITING_BUYER"
        asn.block_reason = "Buyer confirmed Part/ASN mismatch — awaiting Master Data / Vendor correction."

        deo_email = MockEmail(
            exception_id=exc_record.id,
            recipient_email=DEO_EMAIL,
            recipient_role="DEO",
            subject=f"[Master Data Hold] {asn.truck_number} / {asn.asn_number} — Part Mismatch Confirmed",
            body_html=(
                f"<p>Buyer <strong>{html.escape(actor)}</strong> confirmed a part mismatch on "
                f"<strong>{html.escape(asn.asn_number)}</strong>. Hold truck line for Master Data correction "
                f"(SAP SA {html.escape(asn.sa_number)}/{html.escape(asn.item_no)}).</p>"
            ),
            metadata_json=json.dumps(
                {
                    "kind": "DEO_ESCALATION",
                    "asn_number": asn.asn_number,
                    "truck_number": asn.truck_number,
                    "invoice_number": asn.invoice_number,
                    "sa_number": asn.sa_number,
                    "item_no": asn.item_no,
                    "part_number": asn.part_number,
                    "buyer_email": actor,
                    "reason": "Part/ASN mismatch confirmed — Master Data review required before GRN.",
                }
            ),
            sent_at=now,
            is_read=False,
        )
        db.add(deo_email)
        _write_audit(
            db=db,
            exception_id=exc_record.id,
            actor=actor,
            action="PART_MISMATCH_CONFIRMED",
            sap_payload=proposed,
            sap_response={"sap_updated": False, "status": "MASTER_DATA_HOLD"},
        )
        db.commit()
        return {
            "status": "APPROVED_ESCALATED",
            "exception_id": exc_record.id,
            "exception_status": exc_record.status,
            "asn_status": asn.status,
            "sap_updated": False,
            "message": "Part mismatch confirmed. No SAP qty updated; DEO notified for Master Data hold.",
        }

    add_qty = float(proposed.get("add_qty", 0))
    unit_price = float(proposed.get("unit_price", 0))
    estimated_value = round(add_qty * unit_price, 2)

    # Guardrail check: <= $10,000 auto-executes, > $10,000 triggers Manager Escalation
    if estimated_value > AUTO_APPROVE_LIMIT:
        exc_record.status = "APPROVED"
        exc_record.resolved_at = now
        asn.status = "AWAITING_BUYER"
        asn.block_reason = (
            f"MANAGER ESCALATION: Value ${estimated_value:,.2f} exceeds "
            f"${AUTO_APPROVE_LIMIT:,.2f} auto-approve limit (Buyer approved)."
        )

        escalation_email = MockEmail(
            exception_id=exc_record.id,
            recipient_email=DEO_EMAIL,
            recipient_role="DEO",
            subject=(
                f"[Manager Escalation] {asn.truck_number} / {asn.asn_number} — "
                f"${estimated_value:,.2f} Exceeds Guardrail Limit"
            ),
            body_html=(
                f"<p>Buyer <strong>{html.escape(actor)}</strong> approved releasing "
                f"<strong>+{add_qty:g} EA</strong> on SA <code>{html.escape(asn.sa_number)}/{html.escape(asn.item_no)}</code>, "
                f"but the estimated value (<strong>${estimated_value:,.2f}</strong>) exceeds the "
                f"<strong>${AUTO_APPROVE_LIMIT:,.2f}</strong> auto-execution guardrail.</p>"
                f"<p>Escalated to <strong>{html.escape(MANAGER_EMAIL)}</strong>. SAP has NOT been updated yet.</p>"
            ),
            metadata_json=json.dumps(
                {
                    "kind": "DEO_ESCALATION",
                    "asn_number": asn.asn_number,
                    "truck_number": asn.truck_number,
                    "invoice_number": asn.invoice_number,
                    "sa_number": asn.sa_number,
                    "item_no": asn.item_no,
                    "part_number": asn.part_number,
                    "buyer_email": actor,
                    "add_qty": add_qty,
                    "estimated_value": estimated_value,
                    "auto_approve_limit": AUTO_APPROVE_LIMIT,
                    "reason": (
                        f"Approval value ${estimated_value:,.2f} exceeds ${AUTO_APPROVE_LIMIT:,.2f} "
                        f"limit. Escalated to {MANAGER_EMAIL}."
                    ),
                }
            ),
            sent_at=now,
            is_read=False,
        )
        db.add(escalation_email)
        _write_audit(
            db=db,
            exception_id=exc_record.id,
            actor=actor,
            action="GUARDRAIL_ESCALATION_TRIGGERED",
            sap_payload={
                "sa_number": asn.sa_number,
                "item_no": asn.item_no,
                "add_qty": add_qty,
                "unit_price": unit_price,
                "estimated_value": estimated_value,
                "guardrail_limit": AUTO_APPROVE_LIMIT,
            },
            sap_response={
                "sap_updated": False,
                "escalated_to": MANAGER_EMAIL,
                "reason": "VALUE_EXCEEDS_AUTO_APPROVE_LIMIT",
            },
        )
        db.commit()
        return {
            "status": "ESCALATED",
            "exception_id": exc_record.id,
            "exception_status": exc_record.status,
            "asn_status": asn.status,
            "sap_updated": False,
            "estimated_value": estimated_value,
            "auto_approve_limit": AUTO_APPROVE_LIMIT,
            "message": (
                f"Guardrail triggered: ${estimated_value:,.2f} exceeds ${AUTO_APPROVE_LIMIT:,.2f}. "
                f"Escalated to {MANAGER_EMAIL}; SAP not auto-updated."
            ),
        }

    # Auto-execute SAP schedule update via pluggable ERP adapter
    sap_payload = {
        "sa_number": asn.sa_number,
        "item_no": asn.item_no,
        "add_qty": add_qty,
        "unit_price": unit_price,
        "estimated_value": estimated_value,
    }
    sap_response = erp.update_commitment_qty(asn.sa_number, asn.item_no, add_qty)
    active_prof = get_active_profile()
    if active_prof.get("adapter_type") != "WEBHOOK_CSV":
        emit_signed_webhook(
            db=db,
            event_type="COMMITMENT_QTY_UPDATED",
            profile_id=active_prof["profile_id"],
            target_url=active_prof.get("webhook_url", ""),
            payload={
                "event": "COMMITMENT_QTY_UPDATED",
                "profile_id": active_prof["profile_id"],
                "asn_number": asn.asn_number,
                "doc_number": asn.sa_number,
                "item_no": asn.item_no,
                "previous_open_qty": sap_response["previous_open_qty"],
                "added_qty": add_qty,
                "new_open_qty": sap_response["new_open_qty"],
                "actor": actor,
            },
        )

    exc_record.status = "EXECUTED"
    exc_record.resolved_at = now
    asn.status = "CLEARED"
    asn.block_reason = None

    _write_audit(
        db=db,
        exception_id=exc_record.id,
        actor=actor,
        action="SAP_SCHEDULE_UPDATED",
        sap_payload=sap_payload,
        sap_response=sap_response,
    )

    deo_email = MockEmail(
        exception_id=exc_record.id,
        recipient_email=DEO_EMAIL,
        recipient_role="DEO",
        subject=f"[Cleared for GRN] {asn.truck_number} / {asn.asn_number} — Proceed to Receive",
        body_html=(
            f"<div style='font-family:Inter,system-ui,sans-serif;font-size:13px;color:#0f172a;'>"
            f"<p><strong>Gate Release Approved:</strong> Buyer <strong>{html.escape(actor)}</strong> "
            f"approved schedule update for <strong>{html.escape(asn.asn_number)}</strong> "
            f"(Invoice <code>{html.escape(asn.invoice_number)}</code>, Truck <strong>{html.escape(asn.truck_number)}</strong>).</p>"
            f"<p>SAP <code>EKET {html.escape(asn.sa_number)}/{html.escape(asn.item_no)}</code> updated: "
            f"<strong>+{add_qty:g} EA</strong> (new open qty: <strong>{sap_response['new_open_qty']:g} EA</strong>).</p>"
            f"<p style='color:#15803d;font-weight:600;'>Action: Cleared for GRN — proceed with MIGO goods receipt.</p>"
            f"</div>"
        ),
        metadata_json=json.dumps(
            {
                "kind": "DEO_CLEARED",
                "asn_number": asn.asn_number,
                "truck_number": asn.truck_number,
                "invoice_number": asn.invoice_number,
                "sa_number": asn.sa_number,
                "item_no": asn.item_no,
                "part_number": asn.part_number,
                "buyer_email": actor,
                "added_qty": add_qty,
                "previous_open_qty": sap_response["previous_open_qty"],
                "new_open_qty": sap_response["new_open_qty"],
                "estimated_value": estimated_value,
                "sap_document": sap_response["sap_document"],
            }
        ),
        sent_at=now,
        is_read=False,
    )
    db.add(deo_email)
    db.commit()
    background_tasks.add_task(train_regression_models)

    return {
        "status": "EXECUTED",
        "exception_id": exc_record.id,
        "exception_status": exc_record.status,
        "asn_number": asn.asn_number,
        "asn_status": asn.status,
        "sap_updated": True,
        "sap_response": sap_response,
        "message": (
            f"SAP updated (+{add_qty:g} EA -> {sap_response['new_open_qty']:g} EA). "
            f"{asn.asn_number} cleared for GRN and DEO notified."
        ),
    }


@app.post("/api/approvals/{token}/reject")
def reject_exception(
    token: str,
    body: Optional[ApprovalActionRequest] = None,
    db: Session = Depends(get_db),
):
    claims, exc_record = _resolve_token_and_exception(token, db)
    actor = (body.actor_email if body and body.actor_email else None) or exc_record.assigned_buyer_email
    note = body.note.strip() if body and body.note else "Rejected by buyer during gate exception review."
    asn = db.query(ASN).filter(ASN.asn_number == exc_record.asn_number).first()
    if not asn:
        raise HTTPException(status_code=404, detail="Linked ASN record not found.")

    now = utcnow()
    exc_record.status = "REJECTED"
    exc_record.resolved_at = now
    asn.status = "BLOCKED"
    asn.block_reason = f"Rejected by buyer ({actor}): {note}"

    deo_email = MockEmail(
        exception_id=exc_record.id,
        recipient_email=DEO_EMAIL,
        recipient_role="DEO",
        subject=f"[Blocked at Gate] {asn.truck_number} / {asn.asn_number} — Buyer Rejected",
        body_html=(
            f"<p>Buyer <strong>{html.escape(actor)}</strong> <strong>rejected</strong> release for "
            f"<strong>{html.escape(asn.asn_number)}</strong> (Truck {html.escape(asn.truck_number)}).</p>"
            f"<p>Reason: {html.escape(note)}</p>"
            f"<p style='color:#b91c1c;font-weight:600;'>Action: Hold line / do NOT post GRN.</p>"
        ),
        metadata_json=json.dumps(
            {
                "kind": "DEO_REJECTED",
                "asn_number": asn.asn_number,
                "truck_number": asn.truck_number,
                "invoice_number": asn.invoice_number,
                "sa_number": asn.sa_number,
                "item_no": asn.item_no,
                "part_number": asn.part_number,
                "buyer_email": actor,
                "reason": note,
            }
        ),
        sent_at=now,
        is_read=False,
    )
    db.add(deo_email)

    _write_audit(
        db=db,
        exception_id=exc_record.id,
        actor=actor,
        action="BUYER_REJECTED",
        sap_payload={"jti": claims.get("jti"), "asn_number": asn.asn_number, "note": note},
        sap_response={"asn_status": "BLOCKED", "sap_updated": False},
    )
    db.commit()

    return {
        "status": "REJECTED",
        "exception_id": exc_record.id,
        "exception_status": exc_record.status,
        "asn_number": asn.asn_number,
        "asn_status": asn.status,
        "sap_updated": False,
        "message": f"Exception rejected. {asn.asn_number} marked BLOCKED and DEO notified.",
    }


@app.get("/api/emails", response_model=List[MockEmailOut])
def list_emails(
    recipient_email: Optional[str] = Query(default=None),
    role: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    query = db.query(MockEmail)
    if recipient_email and recipient_email != "ALL":
        query = query.filter(MockEmail.recipient_email == recipient_email)
    if role and role != "ALL":
        query = query.filter(MockEmail.recipient_role == role.upper())

    emails = query.order_by(desc(MockEmail.id)).all()
    exc_status_map = {
        e.id: e.status for e in db.query(ExceptionRecord.id, ExceptionRecord.status).all()
    }

    return [
        MockEmailOut(
            id=e.id,
            exception_id=e.exception_id,
            recipient_email=e.recipient_email,
            recipient_role=e.recipient_role,
            subject=e.subject,
            body_html=e.body_html,
            metadata=_safe_json_loads(e.metadata_json),
            approve_url=e.approve_url,
            reject_url=e.reject_url,
            sent_at=e.sent_at,
            is_read=e.is_read,
            exception_status=exc_status_map.get(e.exception_id) if e.exception_id else None,
        )
        for e in emails
    ]


@app.post("/api/emails/{email_id}/read")
def mark_email_read(email_id: int, db: Session = Depends(get_db)):
    email = db.query(MockEmail).filter(MockEmail.id == email_id).first()
    if not email:
        raise HTTPException(status_code=404, detail="Email not found.")
    email.is_read = True
    db.commit()
    return {"id": email.id, "is_read": True}


@app.get("/api/sap/scheduling-agreements", response_model=List[SchedulingAgreementOut])
def list_scheduling_agreements(db: Session = Depends(get_db)):
    buyer_map = {b.purch_group: b for b in db.query(Buyer).all()}
    rows = (
        db.query(SchedulingAgreement)
        .order_by(SchedulingAgreement.sa_number, SchedulingAgreement.item_no)
        .all()
    )
    return [
        SchedulingAgreementOut(
            id=r.id,
            sa_number=r.sa_number,
            item_no=r.item_no,
            part_number=r.part_number,
            part_desc=r.part_desc,
            vendor_name=r.vendor_name,
            purch_group=r.purch_group,
            buyer_name=buyer_map[r.purch_group].buyer_name if r.purch_group in buyer_map else None,
            buyer_email=buyer_map[r.purch_group].buyer_email if r.purch_group in buyer_map else None,
            open_qty=r.open_qty,
            mrp_demand_qty=r.mrp_demand_qty,
            unit_price=r.unit_price,
        )
        for r in rows
    ]


@app.get("/api/audit-logs", response_model=List[AuditLogOut])
def list_audit_logs(
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    rows = db.query(AuditLog).order_by(desc(AuditLog.id)).limit(limit).all()
    return [
        AuditLogOut(
            id=r.id,
            exception_id=r.exception_id,
            actor=r.actor,
            action=r.action,
            sap_payload=_safe_json_loads(r.sap_payload),
            sap_response=_safe_json_loads(r.sap_response),
            timestamp=r.timestamp,
        )
        for r in rows
    ]


@app.post("/api/admin/reset")
def reset_demo_data(db: Session = Depends(get_db)):
    seed_database(db, force=True)
    _seed_autopilot_policies_and_fixture(db)
    return {"status": "reset", "message": "Database reset and re-seeded with initial automotive plant data."}


def _as_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _current_shift(dt: Optional[datetime] = None) -> str:
    ts = _as_utc(dt) or utcnow()
    hour = ts.hour
    if 6 <= hour < 14:
        return "SHIFT_A"
    if 14 <= hour < 22:
        return "SHIFT_B"
    return "SHIFT_C"


def _normalize_error_type(error_type: str) -> str:
    mapping = {
        "ZERO_OPEN_SCHEDULE": "ZERO_SCHEDULE_QTY",
        "WRONG_ASN": "MISSING_ASN",
    }
    return mapping.get(error_type, error_type)


def _granularity_for_days(days: int) -> str:
    if days <= 30:
        return "DAILY"
    if days <= 180:
        return "WEEKLY"
    if days <= 365:
        return "MONTHLY"
    return "QUARTERLY"


def _bucket_key_and_label(dt: datetime, granularity: str) -> tuple[str, str]:
    if granularity == "DAILY":
        return dt.strftime("%Y-%m-%d"), dt.strftime("%m/%d")
    if granularity == "WEEKLY":
        iso = dt.isocalendar()
        return f"{iso.year}-W{iso.week:02d}", f"W{iso.week:02d}"
    if granularity == "MONTHLY":
        return dt.strftime("%Y-%m"), dt.strftime("%b %y")
    q = ((dt.month - 1) // 3) + 1
    return f"{dt.year}-Q{q}", f"Q{q} '{str(dt.year)[2:]}"


def _build_sparkline(base: float, days: int, seed_str: str, improving: bool = False) -> List[float]:
    import hashlib
    h = int(hashlib.md5(seed_str.encode("utf-8")).hexdigest()[:8], 16)
    slope = -0.14 if improving else 0.16
    scale = 1.15 if days >= 365 else 1.0
    pts = []
    for i in range(6):
        wobble = (((h >> (i * 3)) & 7) - 3.5) * 0.035
        factor = 1.0 + slope * ((i - 2.5) / 2.5) * scale + wobble
        pts.append(round(max(0.5, base * factor), 1))
    return pts


@app.get("/api/analytics/overview")
def analytics_overview(
    shift: str = Query(default="ALL"),
    days: int = Query(default=14, ge=1, le=2000),
    db: Session = Depends(get_db),
):
    granularity = _granularity_for_days(days)
    shift_key = shift.upper().strip()
    if shift_key not in ("ALL", "SHIFT_A", "SHIFT_B", "SHIFT_C"):
        raise HTTPException(status_code=400, detail=f"Invalid shift filter: {shift}")

    cutoff = utcnow() - timedelta(days=days)
    all_asns = db.query(ASN).all()
    all_exceptions = db.query(ExceptionRecord).all()
    buyers = db.query(Buyer).order_by(Buyer.purch_group).all()
    supplier_rows = {s.vendor_name: s for s in db.query(Supplier).all()}

    asns_in_window: List[ASN] = []
    for a in all_asns:
        created = _as_utc(a.created_at)
        if created and created < cutoff:
            continue
        if shift_key != "ALL" and a.shift != shift_key:
            continue
        asns_in_window.append(a)

    exc_in_window: List[ExceptionRecord] = []
    for ex in all_exceptions:
        created = _as_utc(ex.created_at)
        if created and created < cutoff:
            continue
        if shift_key != "ALL" and ex.shift != shift_key:
            continue
        exc_in_window.append(ex)

    # Index exceptions by ASN number (any ASN with >=1 exception is NOT first-pass clean)
    exc_by_asn: Dict[str, List[ExceptionRecord]] = defaultdict(list)
    for ex in exc_in_window:
        exc_by_asn[ex.asn_number].append(ex)

    # Only include evaluated ASNs (CLEARED/AWAITING_BUYER/BLOCKED) or historical records
    # so unvalidated PENDING live trucks don't skew supplier clean rates artificially.
    evaluated_asns = [a for a in asns_in_window if a.is_historical or a.status != "PENDING"]
    total_asns = len(evaluated_asns)
    clean_first_pass = sum(1 for a in evaluated_asns if a.asn_number not in exc_by_asn)
    first_pass_yield_pct = round((clean_first_pass / total_asns) * 100, 1) if total_asns else 0.0

    # Summary buyer clearance average
    resolved_durations_all: List[float] = []
    for ex in exc_in_window:
        if ex.resolved_at and ex.status in ("EXECUTED", "APPROVED", "REJECTED"):
            c_dt = _as_utc(ex.created_at)
            r_dt = _as_utc(ex.resolved_at)
            if c_dt and r_dt:
                diff_mins = max(0.5, (r_dt - c_dt).total_seconds() / 60.0)
                resolved_durations_all.append(diff_mins)
    avg_buyer_clearance_mins = (
        round(sum(resolved_durations_all) / len(resolved_durations_all), 1)
        if resolved_durations_all
        else 0.0
    )

    # --- Suppliers at Risk & Green Channel Viable ---
    vendor_total: Counter = Counter()
    vendor_blocked: Counter = Counter()
    vendor_errors: Dict[str, Counter] = defaultdict(Counter)

    for a in evaluated_asns:
        vendor = a.vendor_name or "Unknown Supplier"
        vendor_total[vendor] += 1
        asn_excs = exc_by_asn.get(a.asn_number, [])
        if asn_excs:
            vendor_blocked[vendor] += 1
            for ex in asn_excs:
                vendor_errors[vendor][_normalize_error_type(ex.error_type)] += 1

    suppliers_at_risk = []
    green_channel_viable = []
    for vendor, total_cnt in vendor_total.items():
        blocked_cnt = vendor_blocked.get(vendor, 0)
        clean_cnt = total_cnt - blocked_cnt
        risk_rate_pct = round((blocked_cnt / total_cnt) * 100, 1) if total_cnt else 0.0
        clean_rate_pct = round((clean_cnt / total_cnt) * 100, 1) if total_cnt else 0.0

        if blocked_cnt > 0:
            top_issue = (
                vendor_errors[vendor].most_common(1)[0][0]
                if vendor_errors[vendor]
                else "UNKNOWN"
            )
            suppliers_at_risk.append(
                {
                    "vendor_name": vendor,
                    "blocked_count": blocked_cnt,
                    "total_count": total_cnt,
                    "risk_rate_pct": risk_rate_pct,
                    "top_issue": top_issue,
                    "trend_sparkline": _build_sparkline(
                        risk_rate_pct,
                        days,
                        vendor,
                        improving=(vendor in ("Motherson Sumi", "Endurance Tech")),
                    ),
                }
            )

        if clean_rate_pct >= 95.0 and total_cnt >= 5:
            sup_row = supplier_rows.get(vendor)
            green_channel_viable.append(
                {
                    "vendor_name": vendor,
                    "clean_rate_pct": clean_rate_pct,
                    "clean_count": clean_cnt,
                    "total_count": total_cnt,
                    "green_channel_enabled": bool(sup_row.green_channel_enabled) if sup_row else False,
                }
            )

    suppliers_at_risk.sort(key=lambda x: (-x["risk_rate_pct"], -x["blocked_count"], x["vendor_name"]))
    green_channel_viable.sort(key=lambda x: (-x["clean_rate_pct"], -x["total_count"], x["vendor_name"]))

    # --- Buyer Clearance Timeline ---
    buyer_resolved_mins: Dict[str, List[float]] = defaultdict(list)
    buyer_pending: Counter = Counter()
    for ex in exc_in_window:
        if ex.status == "OPEN":
            buyer_pending[ex.assigned_buyer_email] += 1
        elif ex.resolved_at and ex.status in ("EXECUTED", "APPROVED", "REJECTED"):
            c_dt = _as_utc(ex.created_at)
            r_dt = _as_utc(ex.resolved_at)
            if c_dt and r_dt:
                buyer_resolved_mins[ex.assigned_buyer_email].append(
                    max(0.5, (r_dt - c_dt).total_seconds() / 60.0)
                )

    buyer_clearance_timeline = []
    for b in buyers:
        durs = buyer_resolved_mins.get(b.buyer_email, [])
        avg_m = round(sum(durs) / len(durs), 1) if durs else 0.0
        max_m = round(max(durs), 1) if durs else 0.0
        total_b_exc = len(durs) + buyer_pending.get(b.buyer_email, 0)
        bailout_rate = round((len(durs) / total_b_exc) * 100.0, 1) if total_b_exc else 0.0
        cleanup_debt = buyer_pending.get(b.buyer_email, 0) + (1 if avg_m > 20.0 else 0)
        buyer_clearance_timeline.append(
            {
                "purch_group": b.purch_group,
                "buyer_name": b.buyer_name,
                "buyer_email": b.buyer_email,
                "avg_clearance_mins": avg_m,
                "max_clearance_mins": max_m,
                "resolved_count": len(durs),
                "bailout_count": len(durs),
                "bailout_rate_pct": bailout_rate,
                "cleanup_debt": cleanup_debt,
                "currently_pending_count": buyer_pending.get(b.buyer_email, 0),
                "trend_sparkline": _build_sparkline(
                    max(4.0, avg_m),
                    days,
                    b.buyer_email,
                    improving=(b.purch_group == "PG3"),
                ),
            }
        )
    buyer_clearance_timeline.sort(key=lambda x: x["avg_clearance_mins"])

    # --- DEO Capacity & Velocity ---
    deo_secs: Dict[str, List[float]] = defaultdict(list)
    deo_counts: Counter = Counter()
    deo_escalations: Counter = Counter()
    for a in evaluated_asns:
        deo = a.deo_name or "Unassigned"
        deo_counts[deo] += 1
        if a.processing_seconds is not None and a.processing_seconds > 0:
            deo_secs[deo].append(float(a.processing_seconds))
    for ex in exc_in_window:
        deo = ex.deo_name or "Unassigned"
        deo_escalations[deo] += 1

    deo_capacity = []
    for deo, count in deo_counts.items():
        secs = deo_secs.get(deo, [])
        avg_sec = round(sum(secs) / len(secs), 1) if secs else 0.0
        inv_per_hr = round(3600.0 / avg_sec, 1) if avg_sec > 0 else 0.0
        deo_capacity.append(
            {
                "deo_name": deo,
                "total_processed": count,
                "avg_seconds_per_invoice": avg_sec,
                "invoices_per_hour": inv_per_hr,
                "error_escalation_count": deo_escalations.get(deo, 0),
            }
        )
    deo_capacity.sort(key=lambda x: (-x["invoices_per_hour"], -x["total_processed"]))

    # --- Issues by Shift (always display all 3 shifts for context, highlighting active/peak) ---
    shift_labels = {
        "SHIFT_A": "06:00-14:00",
        "SHIFT_B": "14:00-22:00",
        "SHIFT_C": "22:00-06:00",
    }
    shift_buckets: Dict[str, Counter] = {
        "SHIFT_A": Counter(),
        "SHIFT_B": Counter(),
        "SHIFT_C": Counter(),
    }
    # For shift comparison, use all exceptions inside the date window so user sees
    # how selected shift compares, OR strictly filter when shift != ALL? Keep date-window
    # counts across shifts when ALL, and zero out non-selected shifts when filtered so
    # toggling SHIFT C clearly re-aggregates dynamically.
    for ex in exc_in_window:
        sh = ex.shift or "SHIFT_A"
        if sh in shift_buckets:
            shift_buckets[sh][_normalize_error_type(ex.error_type)] += 1

    error_keys = ["ZERO_SCHEDULE_QTY", "QTY_VARIANCE", "PART_MISMATCH", "MISSING_ASN"]
    issues_by_shift = []
    for sh in ("SHIFT_A", "SHIFT_B", "SHIFT_C"):
        by_type = {k: shift_buckets[sh].get(k, 0) for k in error_keys}
        issues_by_shift.append(
            {
                "shift": sh,
                "window": shift_labels[sh],
                "total": sum(by_type.values()),
                "by_type": by_type,
            }
        )
    peak_entry = max(issues_by_shift, key=lambda x: x["total"]) if issues_by_shift else None
    peak_shift = peak_entry["shift"] if peak_entry and peak_entry["total"] > 0 else None

    # --- Root Cause Issue Breakdown ---
    type_counts: Counter = Counter()
    for ex in exc_in_window:
        type_counts[_normalize_error_type(ex.error_type)] += 1
    total_exc_count = len(exc_in_window)
    issue_breakdown = [
        {
            "error_type": etype,
            "count": count,
            "share_pct": round((count / total_exc_count) * 100, 1) if total_exc_count else 0.0,
        }
        for etype, count in type_counts.most_common()
    ]

    return {
        "filters": {"shift": shift_key, "days": days, "granularity": granularity},
        "granularity": granularity,
        "summary": {
            "total_asns": total_asns,
            "first_pass_yield_pct": first_pass_yield_pct,
            "total_exceptions": total_exc_count,
            "avg_buyer_clearance_mins": avg_buyer_clearance_mins,
            "sla_target_mins": 20,
        },
        "suppliers_at_risk": suppliers_at_risk,
        "green_channel_viable": green_channel_viable,
        "buyer_clearance_timeline": buyer_clearance_timeline,
        "buyer_accountability": buyer_clearance_timeline,
        "deo_capacity": deo_capacity,
        "issues_by_shift": issues_by_shift,
        "peak_shift": peak_shift,
        "issue_breakdown": issue_breakdown,
    }


@app.patch("/api/suppliers/{vendor_name}/green-channel")
def toggle_supplier_green_channel(
    vendor_name: str,
    body: GreenChannelToggleRequest,
    db: Session = Depends(get_db),
):
    decoded_name = unquote(vendor_name).strip()
    supplier = db.query(Supplier).filter(Supplier.vendor_name == decoded_name).first()
    if not supplier:
        supplier = Supplier(
            vendor_name=decoded_name,
            green_channel_enabled=body.enabled,
            updated_at=utcnow(),
        )
        db.add(supplier)
    else:
        supplier.green_channel_enabled = body.enabled
        supplier.updated_at = utcnow()
    db.flush()

    _write_audit(
        db=db,
        actor=DEO_EMAIL,
        action="SUPPLIER_GREEN_CHANNEL_UPDATED",
        sap_payload={"vendor_name": decoded_name, "green_channel_enabled": body.enabled},
        sap_response={"status": "PERSISTED"},
    )
    db.commit()
    return {
        "vendor_name": supplier.vendor_name,
        "green_channel_enabled": supplier.green_channel_enabled,
        "updated_at": supplier.updated_at.isoformat(),
    }


DETENTION_GRACE_MINS = 30.0
DETENTION_RATE_PER_MIN = 2.0  # $120/hr after 30-min gate grace period
MID_TIER_MIN = 10000.0
EXEC_TIER_MIN = 50000.0


def _compute_truck_detention(truck_asns: List[ASN], now: datetime) -> Dict[str, Any]:
    oldest = min((_as_utc(a.created_at) for a in truck_asns if a.created_at), default=now)
    wait_mins = max(0.0, (now - oldest).total_seconds() / 60.0)
    active_wait = any(a.status in ("PENDING", "AWAITING_BUYER", "BLOCKED") and not a.quarantined for a in truck_asns)
    billable_mins = max(0.0, wait_mins - DETENTION_GRACE_MINS) if active_wait else 0.0
    cost = round(billable_mins * DETENTION_RATE_PER_MIN, 2)
    return {
        "wait_mins": round(wait_mins, 1),
        "billable_mins": round(billable_mins, 1),
        "detention_cost_usd": cost,
        "is_active": active_wait,
        "quarantined_count": sum(1 for a in truck_asns if a.quarantined),
        "disputed_count": sum(1 for a in truck_asns if a.status in ("AWAITING_BUYER", "BLOCKED") and not a.quarantined),
        "clean_count": sum(1 for a in truck_asns if a.status == "CLEARED"),
        "pending_count": sum(1 for a in truck_asns if a.status == "PENDING"),
        "total_count": len(truck_asns),
    }


def _enrich_exception_row(
    ex: ExceptionRecord,
    asn: Optional[ASN],
    sa: Optional[SchedulingAgreement],
    buyer_map: Dict[str, Buyer],
    now: datetime,
) -> Dict[str, Any]:
    proposed = _safe_json_loads(ex.proposed_action_json) or {}
    add_qty = float(proposed.get("add_qty") or 0)
    unit_price = float(proposed.get("unit_price") or (sa.unit_price if sa else 0))
    est_value = float(proposed.get("estimated_value") or round(add_qty * unit_price, 2))
    created = _as_utc(ex.created_at) or now
    age_mins = round(max(0.0, (now - created).total_seconds() / 60.0), 1)
    dos_days = (
        round(sa.plant_stock_qty / sa.daily_consumption_qty, 2)
        if sa and sa.daily_consumption_qty > 0
        else 99.0
    )
    buyer = next((b for b in buyer_map.values() if b.buyer_email == ex.assigned_buyer_email), None)
    return {
        "exception_id": ex.id,
        "asn_number": ex.asn_number,
        "truck_number": asn.truck_number if asn else "—",
        "invoice_number": asn.invoice_number if asn else "—",
        "sa_number": asn.sa_number if asn else proposed.get("sa_number", "—"),
        "item_no": asn.item_no if asn else proposed.get("item_no", "00010"),
        "part_number": asn.part_number if asn else (sa.part_number if sa else "—"),
        "vendor_name": ex.vendor_name or (sa.vendor_name if sa else "Unknown"),
        "error_type": _normalize_error_type(ex.error_type),
        "error_detail": ex.error_detail,
        "assigned_buyer_email": ex.assigned_buyer_email,
        "buyer_name": buyer.buyer_name if buyer else ex.assigned_buyer_email,
        "purch_group": buyer.purch_group if buyer else "—",
        "status": ex.status,
        "asn_status": asn.status if asn else "—",
        "add_qty": add_qty,
        "unit_price": unit_price,
        "estimated_value": est_value,
        "age_mins": age_mins,
        "sla_breached": age_mins > 20.0,
        "dos_days": dos_days,
        "line_stop_critical": bool((asn and asn.line_stop_critical) or dos_days < 1.5),
        "shift": ex.shift or "SHIFT_A",
        "deo_name": ex.deo_name or "R. Sharma",
    }


def _execute_manager_sap_clearance(
    exc_record: ExceptionRecord,
    actor: str,
    audit_action: str,
    email_subject_prefix: str,
    db: Session,
    erp: ERPAdapter,
) -> Dict[str, Any]:
    if exc_record.status in ("EXECUTED", "REJECTED"):
        raise HTTPException(
            status_code=409,
            detail=f"Exception #{exc_record.id} is already {exc_record.status}.",
        )
    asn = db.query(ASN).filter(ASN.asn_number == exc_record.asn_number).first()
    if not asn:
        raise HTTPException(status_code=404, detail="Linked ASN record not found.")

    proposed = _safe_json_loads(exc_record.proposed_action_json) or {}
    add_qty = float(proposed.get("add_qty") or 0)
    unit_price = float(proposed.get("unit_price") or 0)
    est_value = float(proposed.get("estimated_value") or round(add_qty * unit_price, 2))
    now = utcnow()

    sap_response = None
    if add_qty > 0:
        sap_response = erp.update_commitment_qty(asn.sa_number, asn.item_no, add_qty)
    active_prof = get_active_profile()
    if active_prof.get("adapter_type") != "WEBHOOK_CSV":
        emit_signed_webhook(
            db=db,
            event_type="COMMITMENT_QTY_UPDATED",
            profile_id=active_prof["profile_id"],
            target_url=active_prof.get("webhook_url", ""),
            payload={
                "event": "COMMITMENT_QTY_UPDATED",
                "profile_id": active_prof["profile_id"],
                "asn_number": asn.asn_number,
                "doc_number": asn.sa_number,
                "item_no": asn.item_no,
                "previous_open_qty": sap_response["previous_open_qty"],
                "added_qty": add_qty,
                "new_open_qty": sap_response["new_open_qty"],
                "actor": actor,
            },
        )
    else:
        sap_response = {
            "status": "CLEARED_NO_QTY_CHANGE",
            "sa_number": asn.sa_number,
            "item_no": asn.item_no,
            "added_qty": 0,
            "new_open_qty": 0,
            "sap_document": f"EKET-{asn.sa_number}-{asn.item_no}",
        }

    exc_record.status = "EXECUTED"
    exc_record.resolved_at = now
    asn.status = "CLEARED"
    asn.quarantined = False
    asn.block_reason = None

    _write_audit(
        db=db,
        exception_id=exc_record.id,
        actor=actor,
        action=audit_action,
        sap_payload={
            "asn_number": asn.asn_number,
            "sa_number": asn.sa_number,
            "item_no": asn.item_no,
            "add_qty": add_qty,
            "estimated_value": est_value,
        },
        sap_response=sap_response,
    )

    db.add(
        MockEmail(
            exception_id=exc_record.id,
            recipient_email=DEO_EMAIL,
            recipient_role="DEO",
            subject=f"[{email_subject_prefix}] {asn.truck_number} / {asn.asn_number} — Cleared for GRN",
            body_html=(
                f"<p><strong>{html.escape(actor)}</strong> cleared <strong>{html.escape(asn.asn_number)}</strong> "
                f"(<code>{html.escape(audit_action)}</code>, value ${est_value:,.2f}). Proceed with GRN.</p>"
            ),
            metadata_json=json.dumps(
                {
                    "kind": "DEO_CLEARED",
                    "asn_number": asn.asn_number,
                    "truck_number": asn.truck_number,
                    "invoice_number": asn.invoice_number,
                    "sa_number": asn.sa_number,
                    "item_no": asn.item_no,
                    "part_number": asn.part_number,
                    "buyer_email": actor,
                    "added_qty": add_qty,
                    "previous_open_qty": sap_response.get("previous_open_qty", 0),
                    "new_open_qty": sap_response.get("new_open_qty", 0),
                    "estimated_value": est_value,
                    "sap_document": sap_response.get("sap_document", f"EKET-{asn.sa_number}-{asn.item_no}"),
                }
            ),
            sent_at=now,
            is_read=False,
        )
    )
    db.commit()
    return {
        "status": "EXECUTED",
        "exception_id": exc_record.id,
        "asn_number": asn.asn_number,
        "asn_status": asn.status,
        "sap_response": sap_response,
        "audit_action": audit_action,
        "message": f"{audit_action}: {asn.asn_number} cleared for GRN (+{add_qty:g} EA).",
    }


@app.get("/api/views/manager/gate")
def manager_gate_view(
    shift: str = Query(default="ALL"),
    db: Session = Depends(get_db),
):
    now = utcnow()
    live_asns = db.query(ASN).filter(ASN.is_historical == False).all()  # noqa: E712
    by_truck: Dict[str, List[ASN]] = defaultdict(list)
    for a in live_asns:
        by_truck[a.truck_number].append(a)

    yard_watchlist = []
    all_waits = []
    total_detention = 0.0
    active_yard_count = 0
    for truck_no, items in sorted(by_truck.items()):
        metrics = _compute_truck_detention(items, now)
        if metrics["is_active"]:
            active_yard_count += 1
            all_waits.append(metrics["wait_mins"])
            total_detention += metrics["detention_cost_usd"]
        if metrics["wait_mins"] > 20.0 or metrics["quarantined_count"] > 0:
            yard_watchlist.append(
                {
                    "truck_number": truck_no,
                    **metrics,
                    "primary_shift": items[0].shift or "SHIFT_A",
                    "primary_deo": items[0].deo_name or "R. Sharma",
                    "vendors": sorted({a.vendor_name for a in items if a.vendor_name}),
                    "status": (
                        "PROVISIONAL_QUARANTINED"
                        if metrics["quarantined_count"] > 0 and metrics["disputed_count"] == 0
                        else "DELAYED_AT_GATE"
                        if metrics["is_active"]
                        else "CLEARED"
                    ),
                }
            )
    yard_watchlist.sort(key=lambda x: (-x["detention_cost_usd"], -x["wait_mins"]))

    analytics = analytics_overview(shift=shift, days=14, db=db)
    avg_turnaround = round(sum(all_waits) / len(all_waits), 1) if all_waits else 0.0

    return {
        "telemetry": {
            "avg_truck_turnaround_mins": avg_turnaround,
            "active_yard_queue": active_yard_count,
            "peak_bottleneck_shift": analytics["peak_shift"] or "NONE",
            "total_detention_cost_usd": round(total_detention, 2),
        },
        "yard_watchlist": yard_watchlist,
        "deo_capacity": analytics["deo_capacity"],
        "issues_by_shift": analytics["issues_by_shift"],
        "peak_shift": analytics["peak_shift"],
    }


@app.post("/api/gate/trucks/{truck_number}/provisional-gate-in")
def provisional_gate_in(
    truck_number: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    truck_key = truck_number.strip().upper()
    asns = (
        db.query(ASN)
        .filter(ASN.truck_number == truck_key, ASN.is_historical == False)  # noqa: E712
        .all()
    )
    if not asns:
        raise HTTPException(status_code=404, detail=f"Truck {truck_key} not found.")

    quarantined = []
    cleared_clean = []
    now = utcnow()
    active_prof = get_active_profile()
    quarantine_loc = active_prof.get("quarantine_loc", "SLOC-Q001")
    for a in asns:
        if a.status in ("AWAITING_BUYER", "BLOCKED"):
            a.quarantined = True
            a.block_reason = (
                f"PROVISIONAL GATE-IN ({quarantine_loc}): Disputed invoice quarantined — truck released. "
                f"({a.block_reason or 'Pending buyer sign-off'})"
            )
            quarantined.append(a.asn_number)
        elif a.status == "PENDING":
            a.status = "CLEARED"
            a.validated_at = now
            cleared_clean.append(a.asn_number)

    if quarantined:
        emit_signed_webhook(
            db=db,
            event_type="SHIPMENT_QUARANTINED",
            profile_id=active_prof["profile_id"],
            target_url=active_prof.get("webhook_url", ""),
            payload={
                "event": "SHIPMENT_QUARANTINED",
                "profile_id": active_prof["profile_id"],
                "truck_number": truck_key,
                "hold_location": quarantine_loc,
                "quarantined_shipments": quarantined,
                "cleared_clean": cleared_clean,
            },
        )

    _write_audit(
        db=db,
        actor="gate.manager@plant.local",
        action="PROVISIONAL_GATE_IN_QUARANTINE",
        sap_payload={"truck_number": truck_key, "quarantined_asns": quarantined},
        sap_response={"cleared_clean_asns": cleared_clean, "yard_released": True},
    )
    db.commit()
    background_tasks.add_task(train_regression_models)
    return {
        "truck_number": truck_key,
        "quarantined_asns": quarantined,
        "cleared_clean_asns": cleared_clean,
        "message": (
            f"Truck {truck_key} released via provisional gate-in: "
            f"{len(quarantined)} invoice(s) quarantined, {len(cleared_clean)} clean line(s) cleared."
        ),
    }


@app.get("/api/views/manager/procurement")
def manager_procurement_view(days: int = Query(default=14, ge=1, le=2000), db: Session = Depends(get_db)):
    now = utcnow()
    analytics = analytics_overview(shift="ALL", days=days, db=db)
    buyers = db.query(Buyer).all()
    buyer_map = {b.purch_group: b for b in buyers}
    asn_map = {a.asn_number: a for a in db.query(ASN).filter(ASN.is_historical == False).all()}  # noqa: E712
    sa_map = {(s.sa_number, s.item_no): s for s in db.query(SchedulingAgreement).all()}

    open_excs = (
        db.query(ExceptionRecord)
        .filter(ExceptionRecord.status.in_(["OPEN", "APPROVED"]))
        .order_by(ExceptionRecord.id)
        .all()
    )
    mid_tier_queue = []
    for ex in open_excs:
        asn = asn_map.get(ex.asn_number)
        if not asn:
            continue
        sa = sa_map.get((asn.sa_number, asn.item_no))
        row = _enrich_exception_row(ex, asn, sa, buyer_map, now)
        if (MID_TIER_MIN <= row["estimated_value"] <= EXEC_TIER_MIN) or row["sla_breached"]:
            mid_tier_queue.append(row)

    sla_breaches = sum(1 for b in analytics["buyer_clearance_timeline"] if b["avg_clearance_mins"] > 20.0)

    # Green channel share % of total evaluated volume
    total_vol = analytics["summary"]["total_asns"]
    green_vol = sum(g["total_count"] for g in analytics["green_channel_viable"] if g["green_channel_enabled"])
    green_share_pct = round((green_vol / total_vol) * 100, 1) if total_vol else 0.0

    return {
        "telemetry": {
            "buyer_sla_breaches": sla_breaches,
            "mid_tier_escalations": len(mid_tier_queue),
            "suppliers_at_risk_count": len(analytics["suppliers_at_risk"]),
            "green_channel_eligible": len(analytics["green_channel_viable"]),
            "green_channel_share_pct": green_share_pct,
        },
        "mid_tier_queue": mid_tier_queue,
        "buyer_clearance_timeline": analytics["buyer_clearance_timeline"],
        "suppliers_at_risk": analytics["suppliers_at_risk"],
        "green_channel_viable": analytics["green_channel_viable"],
        "buyers": [
            {"purch_group": b.purch_group, "buyer_name": b.buyer_name, "buyer_email": b.buyer_email}
            for b in buyers
        ],
    }


@app.post("/api/exceptions/{exception_id}/proc-approve")
def proc_manager_approve(
    exception_id: int,
    db: Session = Depends(get_db),
    erp: ERPAdapter = Depends(get_erp_adapter),
):
    exc = db.query(ExceptionRecord).filter(ExceptionRecord.id == exception_id).first()
    if not exc:
        raise HTTPException(status_code=404, detail="Exception not found.")
    return _execute_manager_sap_clearance(
        exc_record=exc,
        actor="procurement.mgr@plant.local",
        audit_action="PROC_MGR_APPROVED",
        email_subject_prefix="Proc Mgr Approved",
        db=db,
        erp=erp,
    )


@app.post("/api/exceptions/{exception_id}/reassign")
def reassign_exception_buyer(
    exception_id: int,
    body: ReassignBuyerRequest,
    db: Session = Depends(get_db),
):
    exc = db.query(ExceptionRecord).filter(ExceptionRecord.id == exception_id).first()
    if not exc:
        raise HTTPException(status_code=404, detail="Exception not found.")
    prev = exc.assigned_buyer_email
    exc.assigned_buyer_email = body.buyer_email.strip()
    _write_audit(
        db=db,
        exception_id=exc.id,
        actor="procurement.mgr@plant.local",
        action="BUYER_REASSIGNED",
        sap_payload={"previous_buyer": prev, "new_buyer": exc.assigned_buyer_email},
        sap_response={"status": "REASSIGNED", "asn_number": exc.asn_number},
    )
    db.commit()
    return {
        "exception_id": exc.id,
        "assigned_buyer_email": exc.assigned_buyer_email,
        "message": f"Exception #{exc.id} reassigned to {exc.assigned_buyer_email}.",
    }


@app.get("/api/views/manager/sc-head")
def manager_sc_head_view(days: int = Query(default=14, ge=1, le=2000), db: Session = Depends(get_db)):
    now = utcnow()
    analytics = analytics_overview(shift="ALL", days=days, db=db)
    gate_view = manager_gate_view(shift="ALL", db=db)
    buyers = db.query(Buyer).all()
    buyer_map = {b.purch_group: b for b in buyers}
    asn_map = {a.asn_number: a for a in db.query(ASN).filter(ASN.is_historical == False).all()}  # noqa: E712
    sa_map = {(s.sa_number, s.item_no): s for s in db.query(SchedulingAgreement).all()}

    open_excs = (
        db.query(ExceptionRecord)
        .filter(ExceptionRecord.status.in_(["OPEN", "APPROVED"]))
        .order_by(ExceptionRecord.id)
        .all()
    )
    exec_override_queue = []
    line_stop_count = 0
    for ex in open_excs:
        asn = asn_map.get(ex.asn_number)
        if not asn:
            continue
        sa = sa_map.get((asn.sa_number, asn.item_no))
        row = _enrich_exception_row(ex, asn, sa, buyer_map, now)
        if row["line_stop_critical"]:
            line_stop_count += 1
        if row["estimated_value"] > EXEC_TIER_MIN or row["line_stop_critical"]:
            exec_override_queue.append(row)

    # Cross-functional delay minutes attribution
    all_excs = db.query(ExceptionRecord).all()
    gate_delay_mins = round(
        sum((a.processing_seconds or 0) / 60.0 for a in db.query(ASN).filter(ASN.processing_seconds != None).all()),  # noqa: E711
        1,
    )
    buyer_delay_mins = round(
        sum(
            max(0.0, (_as_utc(ex.resolved_at) - _as_utc(ex.created_at)).total_seconds() / 60.0)
            for ex in all_excs
            if ex.resolved_at and _normalize_error_type(ex.error_type) != "ZERO_SCHEDULE_QTY"
        ),
        1,
    )
    mrp_delay_mins = round(
        sum(
            max(0.0, (_as_utc(ex.resolved_at) - _as_utc(ex.created_at)).total_seconds() / 60.0)
            for ex in all_excs
            if ex.resolved_at and _normalize_error_type(ex.error_type) == "ZERO_SCHEDULE_QTY"
        ),
        1,
    )

    total_vol = analytics["summary"]["total_asns"]
    green_vol = sum(g["total_count"] for g in analytics["green_channel_viable"] if g["green_channel_enabled"])
    green_share_pct = round((green_vol / total_vol) * 100, 1) if total_vol else 0.0

    return {
        "telemetry": {
            "first_pass_yield_pct": analytics["summary"]["first_pass_yield_pct"],
            "total_detention_exposure_usd": gate_view["telemetry"]["total_detention_cost_usd"],
            "line_stop_risk_count": line_stop_count,
            "high_value_overrides_count": len(exec_override_queue),
            "green_channel_share_pct": green_share_pct,
        },
        "exec_override_queue": exec_override_queue,
        "bottleneck_attribution": {
            "gate_deo_mins": gate_delay_mins,
            "procurement_buyer_mins": buyer_delay_mins,
            "mrp_planning_mins": mrp_delay_mins,
        },
        "issue_breakdown": analytics["issue_breakdown"],
        "suppliers_at_risk": analytics["suppliers_at_risk"],
    }


@app.post("/api/exceptions/{exception_id}/sc-override")
def sc_head_override(
    exception_id: int,
    db: Session = Depends(get_db),
    erp: ERPAdapter = Depends(get_erp_adapter),
):
    exc = db.query(ExceptionRecord).filter(ExceptionRecord.id == exception_id).first()
    if not exc:
        raise HTTPException(status_code=404, detail="Exception not found.")
    return _execute_manager_sap_clearance(
        exc_record=exc,
        actor="sc.head@plant.local",
        audit_action="SC_HEAD_OVERRIDE",
        email_subject_prefix="SC Head Override",
        db=db,
        erp=erp,
    )


@app.get("/api/views/mrp")
def mrp_planning_view(db: Session = Depends(get_db)):
    sas = db.query(SchedulingAgreement).order_by(SchedulingAgreement.sa_number).all()
    live_asns = db.query(ASN).filter(ASN.is_historical == False).all()  # noqa: E712
    buyer_map = {b.purch_group: b for b in db.query(Buyer).all()}

    rows = []
    critical_count = 0
    warning_count = 0
    for sa in sas:
        dos = round(sa.plant_stock_qty / sa.daily_consumption_qty, 2) if sa.daily_consumption_qty > 0 else 99.0
        risk_band = "CRITICAL" if dos < 1.5 else "WARNING" if dos < 3.0 else "HEALTHY"
        if risk_band == "CRITICAL":
            critical_count += 1
        elif risk_band == "WARNING":
            warning_count += 1
        linked = [a for a in live_asns if a.sa_number == sa.sa_number and a.item_no == sa.item_no]
        buyer = buyer_map.get(sa.purch_group)
        rows.append(
            {
                "sa_number": sa.sa_number,
                "item_no": sa.item_no,
                "part_number": sa.part_number,
                "part_desc": sa.part_desc,
                "vendor_name": sa.vendor_name,
                "purch_group": sa.purch_group,
                "buyer_name": buyer.buyer_name if buyer else "—",
                "open_qty": sa.open_qty,
                "mrp_demand_qty": sa.mrp_demand_qty,
                "plant_stock_qty": sa.plant_stock_qty,
                "daily_consumption_qty": sa.daily_consumption_qty,
                "dos_days": dos,
                "risk_band": risk_band,
                "line_stop_critical": any(a.line_stop_critical for a in linked),
                "open_asn_count": sum(1 for a in linked if a.status != "CLEARED"),
            }
        )
    rows.sort(key=lambda x: (x["dos_days"], x["sa_number"]))
    return {
        "telemetry": {
            "critical_dos_count": critical_count,
            "warning_dos_count": warning_count,
            "total_lines": len(rows),
        },
        "items": rows,
    }


@app.post("/api/mrp/{sa_number}/{item_no}/flag-line-stop")
def flag_line_stop(sa_number: str, item_no: str, db: Session = Depends(get_db)):
    asns = (
        db.query(ASN)
        .filter(
            ASN.sa_number == sa_number,
            ASN.item_no == item_no,
            ASN.is_historical == False,  # noqa: E712
        )
        .all()
    )
    if not asns:
        raise HTTPException(status_code=404, detail="No live ASNs found for this SA line.")
    next_flag = not any(a.line_stop_critical for a in asns)
    for a in asns:
        a.line_stop_critical = next_flag
    _write_audit(
        db=db,
        actor="mrp.planner@plant.local",
        action="MRP_LINE_STOP_FLAG_UPDATED",
        sap_payload={"sa_number": sa_number, "item_no": item_no, "line_stop_critical": next_flag},
        sap_response={"affected_asns": [a.asn_number for a in asns]},
    )
    db.commit()
    return {
        "sa_number": sa_number,
        "item_no": item_no,
        "line_stop_critical": next_flag,
        "affected_asns": [a.asn_number for a in asns],
    }


def _latest_regression_rows(db: Session) -> List[Dict[str, Any]]:
    rows = db.query(RegressionRun).order_by(desc(RegressionRun.id)).all()
    seen: Dict[str, Dict[str, Any]] = {}
    for r in rows:
        if r.model_name not in seen:
            seen[r.model_name] = {
                "id": r.id,
                "model_name": r.model_name,
                "model_type": r.model_type,
                "target_metric": r.target_metric,
                "r_squared": r.r_squared,
                "sample_size": r.sample_size,
                "coefficients": _safe_json_loads(r.coefficients_json) or [],
                "scatter_points": _safe_json_loads(r.scatter_points_json) or [],
                "trained_at": r.trained_at.isoformat(),
            }
    order = ["gate_turnaround_driver", "detention_cost_driver", "asn_block_risk"]
    return [seen[k] for k in order if k in seen]


@app.get("/api/analytics/regressions")
def get_regressions(db: Session = Depends(get_db)):
    models = _latest_regression_rows(db)
    if not models:
        models = train_regression_models()
    return {
        "models": models,
        "count": len(models),
    }


@app.post("/api/analytics/regressions/run")
def run_regressions_now(
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    # Retrain immediately in worker so UI receives fresh R² and betas right away,
    # and keep lock-protected background retraining compatible with FastAPI tasks.
    models = train_regression_models()
    return {
        "status": "TRAINED",
        "count": len(models),
        "trained_at": models[0]["trained_at"] if models else utcnow().isoformat(),
        "models": models,
    }


@app.get("/api/analytics/sc-metrics")
def get_sc_metrics(
    days: int = Query(default=14, ge=1, le=2000),
    shift: str = Query(default="ALL"),
    db: Session = Depends(get_db),
):
    now = utcnow()
    granularity = _granularity_for_days(days)
    shift_key = shift.upper().strip()
    all_asns = db.query(ASN).all()
    all_excs = db.query(ExceptionRecord).all()
    suppliers = {s.vendor_name: s for s in db.query(Supplier).all()}

    exc_by_asn: Dict[str, List[ExceptionRecord]] = defaultdict(list)
    for ex in all_excs:
        exc_by_asn[ex.asn_number].append(ex)

    evaluated = [a for a in all_asns if a.is_historical or a.status != "PENDING"]

    def _window_stats(start_dt: datetime, end_dt: datetime) -> Dict[str, float]:
        w_asns = [
            a
            for a in evaluated
            if a.created_at and start_dt <= _as_utc(a.created_at) < end_dt
        ]
        if not w_asns:
            return {
                "gate_to_grn_mins": 0.0,
                "tat_mins": 0.0,
                "fpy_pct": 0.0,
                "otif_pct": 0.0,
                "dock_to_stock_mins": 0.0,
                "count": 0,
            }
        clean = 0
        otif_ok = 0
        gate_to_grn_list = []
        tat_list = []
        d2s_list = []
        for a in w_asns:
            excs = exc_by_asn.get(a.asn_number, [])
            is_clean = len(excs) == 0
            if is_clean:
                clean += 1
                # Clean ASN arriving on-time (non-night or low handling delay) counts as OTIF
                if a.shift != "SHIFT_C" or (a.processing_seconds or 45.0) < 95.0:
                    otif_ok += 1
            proc_mins = (a.processing_seconds or 60.0) / 60.0
            buyer_mins = 0.0
            for ex in excs:
                if ex.resolved_at and ex.created_at:
                    buyer_mins = max(
                        buyer_mins,
                        max(0.5, (_as_utc(ex.resolved_at) - _as_utc(ex.created_at)).total_seconds() / 60.0),
                    )
            g2g = proc_mins + buyer_mins
            tat = 12.0 + g2g + (4.5 if a.shift == "SHIFT_C" else 0.0)
            d2s = 8.5 + (6.0 if not is_clean else 0.0) + (3.2 if a.shift == "SHIFT_C" else 0.0)
            gate_to_grn_list.append(g2g)
            tat_list.append(tat)
            d2s_list.append(d2s)

        n = len(w_asns)
        return {
            "gate_to_grn_mins": round(sum(gate_to_grn_list) / n, 1),
            "tat_mins": round(sum(tat_list) / n, 1),
            "fpy_pct": round((clean / n) * 100.0, 1),
            "otif_pct": round((otif_ok / n) * 100.0, 1),
            "dock_to_stock_mins": round(sum(d2s_list) / n, 1),
            "count": n,
        }

    # Compare last 7 days vs prior 7 days (days 7-14)
    recent_7d = _window_stats(now - timedelta(days=7), now + timedelta(hours=1))
    prior_7d = _window_stats(now - timedelta(days=14), now - timedelta(days=7))
    overall = _window_stats(now - timedelta(days=14), now + timedelta(hours=1))

    def _delta(curr: float, prev: float, suffix: str, higher_is_good: bool) -> Dict[str, Any]:
        diff = round(curr - prev, 1)
        is_good = (diff >= 0) if higher_is_good else (diff <= 0)
        sign = "+" if diff > 0 else ""
        return {
            "delta": diff,
            "delta_label": f"{sign}{diff:.1f}{suffix}",
            "is_good": is_good,
        }

    kpis = [
        {
            "id": "gate_to_grn",
            "label": "GATE-TO-GRN CYCLE",
            "value": overall["gate_to_grn_mins"],
            "display": f"{overall['gate_to_grn_mins']:.1f}m",
            "tooltip_key": "GATE_TO_GRN",
            **_delta(recent_7d["gate_to_grn_mins"], prior_7d["gate_to_grn_mins"], "m", False),
        },
        {
            "id": "truck_turnaround",
            "label": "TRUCK TURNAROUND",
            "value": overall["tat_mins"],
            "display": f"{overall['tat_mins']:.1f}m",
            "tooltip_key": "TRUCK_TAT",
            **_delta(recent_7d["tat_mins"], prior_7d["tat_mins"], "m", False),
        },
        {
            "id": "asn_fpy",
            "label": "ASN FPY %",
            "value": overall["fpy_pct"],
            "display": f"{overall['fpy_pct']:.1f}%",
            "tooltip_key": "FIRST_PASS_YIELD",
            **_delta(recent_7d["fpy_pct"], prior_7d["fpy_pct"], "%", True),
        },
        {
            "id": "supplier_otif",
            "label": "SUPPLIER OTIF %",
            "value": overall["otif_pct"],
            "display": f"{overall['otif_pct']:.1f}%",
            "tooltip_key": "SUPPLIER_OTIF",
            **_delta(recent_7d["otif_pct"], prior_7d["otif_pct"], "%", True),
        },
        {
            "id": "dock_to_stock",
            "label": "DOCK-TO-STOCK DELAY",
            "value": overall["dock_to_stock_mins"],
            "display": f"{overall['dock_to_stock_mins']:.1f}m",
            "tooltip_key": "DOCK_TO_STOCK",
            **_delta(recent_7d["dock_to_stock_mins"], prior_7d["dock_to_stock_mins"], "m", False),
        },
    ]

    # Auto-granularity trend series:
    #   <= 30D -> DAILY (raw ASNs / rollups)
    #   90D / 180D -> WEEKLY (HistoricalRollup)
    #   365D -> MONTHLY (HistoricalRollup)
    #   1825D -> QUARTERLY (HistoricalRollup)
    trend_series = []
    if days <= 30:
        for days_ago in range(days - 1, -1, -1):
            day_start = (now - timedelta(days=days_ago)).replace(hour=0, minute=0, second=0, microsecond=0)
            day_end = day_start + timedelta(days=1)
            st = _window_stats(day_start, day_end)
            day_excs = sum(
                1
                for ex in all_excs
                if ex.created_at and day_start <= _as_utc(ex.created_at) < day_end
            )
            key, lbl = _bucket_key_and_label(day_start, "DAILY")
            trend_series.append(
                {
                    "bucket": key,
                    "date": key,
                    "label": lbl,
                    "total_asns": st["count"],
                    "exceptions": day_excs,
                    "fpy_pct": st["fpy_pct"],
                    "avg_tat_mins": st["tat_mins"],
                }
            )
    else:
        cutoff = now - timedelta(days=days)
        q_roll = db.query(HistoricalRollup).filter(HistoricalRollup.period_date >= cutoff)
        if shift_key in ("SHIFT_A", "SHIFT_B", "SHIFT_C"):
            q_roll = q_roll.filter(HistoricalRollup.shift == shift_key)
        rollups = q_roll.order_by(HistoricalRollup.period_date.asc()).all()

        buckets: Dict[str, Dict[str, Any]] = {}
        for r in rollups:
            pdt = _as_utc(r.period_date) or now
            bkey, blbl = _bucket_key_and_label(pdt, granularity)
            if bkey not in buckets:
                buckets[bkey] = {
                    "bucket": bkey,
                    "date": bkey,
                    "label": blbl,
                    "total_asns": 0,
                    "clean_asns": 0,
                    "exceptions": 0,
                    "tat_sum": 0.0,
                    "weight": 0,
                }
            b = buckets[bkey]
            b["total_asns"] += r.total_asns
            b["clean_asns"] += r.clean_asns
            b["exceptions"] += r.exceptions
            b["tat_sum"] += r.avg_tat_mins * r.total_asns
            b["weight"] += r.total_asns

        for bkey in sorted(buckets.keys()):
            b = buckets[bkey]
            fpy = round((b["clean_asns"] / b["total_asns"]) * 100.0, 1) if b["total_asns"] else 0.0
            tat = round(b["tat_sum"] / b["weight"], 1) if b["weight"] else 0.0
            trend_series.append(
                {
                    "bucket": b["bucket"],
                    "date": b["date"],
                    "label": b["label"],
                    "total_asns": b["total_asns"],
                    "exceptions": b["exceptions"],
                    "fpy_pct": fpy,
                    "avg_tat_mins": tat,
                }
            )

    daily_trend_14d = trend_series[-14:] if len(trend_series) > 14 else trend_series

    # Shift x Error Heatmap Matrix
    error_cols = ["ZERO_SCHEDULE_QTY", "QTY_VARIANCE", "PART_MISMATCH", "MISSING_ASN"]
    shift_rows = ["SHIFT_A", "SHIFT_B", "SHIFT_C"]
    matrix: Dict[str, Counter] = {s: Counter() for s in shift_rows}
    for ex in all_excs:
        sh = ex.shift or "SHIFT_A"
        if sh in matrix:
            matrix[sh][_normalize_error_type(ex.error_type)] += 1

    max_cell = 0
    heatmap_rows = []
    for sh in shift_rows:
        cells = []
        for err in error_cols:
            cnt = matrix[sh].get(err, 0)
            if cnt > max_cell:
                max_cell = cnt
            cells.append({"error_type": err, "count": cnt})
        heatmap_rows.append({"shift": sh, "cells": cells, "row_total": sum(c["count"] for c in cells)})

    # Supplier Risk vs. Volume Scatter Points
    sup_tot: Counter = Counter()
    sup_blk: Counter = Counter()
    for a in evaluated:
        v = a.vendor_name or "Unknown"
        sup_tot[v] += 1
        if a.asn_number in exc_by_asn:
            sup_blk[v] += 1

    supplier_risk_scatter = []
    for v, tot in sorted(sup_tot.items()):
        blk = sup_blk.get(v, 0)
        risk_pct = round((blk / tot) * 100.0, 1) if tot else 0.0
        sup = suppliers.get(v)
        supplier_risk_scatter.append(
            {
                "vendor_name": v,
                "volume": tot,
                "blocked_count": blk,
                "clean_count": tot - blk,
                "risk_rate_pct": risk_pct,
                "green_channel_enabled": bool(sup.green_channel_enabled) if sup else False,
            }
        )

    return {
        "granularity": granularity,
        "days": days,
        "kpis": kpis,
        "trend_series": trend_series,
        "daily_trend_14d": daily_trend_14d,
        "shift_error_heatmap": {
            "columns": error_cols,
            "max_cell": max(1, max_cell),
            "rows": heatmap_rows,
        },
        "supplier_risk_scatter": supplier_risk_scatter,
    }


class ERPConfigPatchRequest(BaseModel):
    active_profile: Optional[str] = None
    webhook_url: Optional[str] = None
    buyer_value_cap_usd: Optional[float] = None
    exec_value_cap_usd: Optional[float] = None
    quarantine_loc: Optional[str] = None
    field_mapping: Optional[Dict[str, str]] = None


class CSVUploadJSONRequest(BaseModel):
    csv_text: str


@app.get("/api/config/erp")
def get_erp_config_endpoint():
    cfg = load_erp_config()
    active_id = cfg.get("active_profile", "SAP_ECC_S4")
    return {
        "active_profile": active_id,
        "profile": cfg["profiles"].get(active_id),
        "profiles": list(cfg["profiles"].values()),
    }


@app.patch("/api/config/erp")
def patch_erp_config_endpoint(
    body: ERPConfigPatchRequest,
    db: Session = Depends(get_db),
):
    cfg = load_erp_config()
    if body.active_profile:
        if body.active_profile not in cfg["profiles"]:
            raise HTTPException(
                status_code=400,
                detail=f"Unknown ERP profile '{body.active_profile}'.",
            )
        cfg["active_profile"] = body.active_profile

    target_profile = cfg["profiles"][cfg["active_profile"]]
    if body.webhook_url is not None:
        target_profile["webhook_url"] = body.webhook_url.strip()
    if body.buyer_value_cap_usd is not None:
        target_profile["buyer_value_cap_usd"] = float(body.buyer_value_cap_usd)
    if body.exec_value_cap_usd is not None:
        target_profile["exec_value_cap_usd"] = float(body.exec_value_cap_usd)
    if body.quarantine_loc is not None:
        target_profile["quarantine_loc"] = body.quarantine_loc.strip().upper()
    if body.field_mapping is not None:
        target_profile["field_mapping"] = {
            **target_profile.get("field_mapping", {}),
            **body.field_mapping,
        }

    save_erp_config(cfg)
    _write_audit(
        db=db,
        actor="admin@gateflow.local",
        action="ERP_CONFIG_UPDATED",
        sap_payload={"active_profile": cfg["active_profile"], "webhook_url": target_profile["webhook_url"]},
        sap_response={"status": "PERSISTED", "adapter_type": target_profile["adapter_type"]},
    )
    db.commit()

    return {
        "active_profile": cfg["active_profile"],
        "profile": target_profile,
        "profiles": list(cfg["profiles"].values()),
    }


@app.post("/api/v1/inbound/csv-upload")
async def inbound_csv_upload(
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    content_type = request.headers.get("content-type", "")
    csv_text = ""
    if "multipart/form-data" in content_type:
        form = await request.form()
        file_obj = form.get("file")
        if file_obj is None or not hasattr(file_obj, "read"):
            raise HTTPException(status_code=400, detail="Missing 'file' field in multipart upload.")
        raw_bytes = await file_obj.read()
        csv_text = raw_bytes.decode("utf-8-sig")
    else:
        body = await request.json()
        csv_text = body.get("csv_text", "")

    if not csv_text.strip():
        raise HTTPException(status_code=400, detail="CSV content is empty.")

    profile = get_active_profile()
    fmap = profile.get("field_mapping", {})
    reader = csv.DictReader(io.StringIO(csv_text.strip()))
    headers = [h.strip() for h in (reader.fieldnames or [])]
    if not headers:
        raise HTTPException(status_code=400, detail="CSV header row is missing.")

    def _pick(row: Dict[str, Any], canonical_key: str, fallback: str = "") -> str:
        mapped_col = fmap.get(canonical_key, canonical_key)
        for key in (mapped_col, canonical_key):
            if key in row and row[key] is not None and str(row[key]).strip() != "":
                return str(row[key]).strip()
        return fallback

    ingested_asns = []
    updated_commitments = []
    errors = []
    now = utcnow()

    for idx, row in enumerate(reader, start=2):
        try:
            doc_no = _pick(row, "doc_number")
            item_no = _pick(row, "item_no", "00010").zfill(5)
            part_no = _pick(row, "part_number").upper()
            invoiced_raw = _pick(row, "invoiced_qty")
            open_raw = _pick(row, "open_qty")
            mrp_raw = _pick(row, "mrp_demand_qty")
            truck_no = _pick(row, "truck_number", "TRK-CSV1").upper()
            inv_no = _pick(row, "invoice_number") or f"INV-CSV-{secrets.randbelow(90000) + 10000}"
            ship_id = _pick(row, "shipment_id") or f"ASN-CSV-{secrets.randbelow(90000) + 10000}"

            if not doc_no or not part_no:
                errors.append(f"Row {idx}: missing mapped doc_number ({fmap.get('doc_number')}) or part_number ({fmap.get('part_number')}).")
                continue

            sa = (
                db.query(SchedulingAgreement)
                .filter(SchedulingAgreement.sa_number == doc_no, SchedulingAgreement.item_no == item_no)
                .first()
            )
            if sa and open_raw:
                sa.open_qty = float(open_raw)
                if mrp_raw:
                    sa.mrp_demand_qty = float(mrp_raw)
                updated_commitments.append(f"{doc_no}/{item_no}")
            elif not sa and open_raw:
                db.add(
                    SchedulingAgreement(
                        sa_number=doc_no,
                        item_no=item_no,
                        part_number=part_no,
                        part_desc=f"CSV Imported ({profile['profile_id']})",
                        vendor_name="CSV Supplier",
                        purch_group="PG1",
                        open_qty=float(open_raw),
                        mrp_demand_qty=float(mrp_raw) if mrp_raw else float(open_raw),
                        unit_price=45.0,
                        plant_stock_qty=300.0,
                        daily_consumption_qty=100.0,
                    )
                )
                updated_commitments.append(f"{doc_no}/{item_no}")

            if invoiced_raw:
                if db.query(ASN).filter(ASN.asn_number == ship_id).first():
                    ship_id = f"{ship_id}-{secrets.randbelow(99)}"
                if db.query(ASN).filter(ASN.invoice_number == inv_no).first():
                    inv_no = f"{inv_no}-{secrets.randbelow(99)}"
                db.add(
                    ASN(
                        asn_number=ship_id,
                        truck_number=truck_no,
                        invoice_number=inv_no,
                        sa_number=doc_no,
                        item_no=item_no,
                        part_number=part_no,
                        invoiced_qty=float(invoiced_raw),
                        status="PENDING",
                        vendor_name=sa.vendor_name if sa else "CSV Supplier",
                        deo_name="R. Sharma",
                        shift=_current_shift(now),
                        is_historical=False,
                        created_at=now,
                    )
                )
                ingested_asns.append(ship_id)
        except Exception as exc:
            errors.append(f"Row {idx}: {exc}")

    _write_audit(
        db=db,
        actor="csv-ingest@gateflow.local",
        action="CSV_INBOUND_INGESTED",
        sap_payload={"profile_id": profile["profile_id"], "columns": headers},
        sap_response={
            "ingested_asns": len(ingested_asns),
            "updated_commitments": len(updated_commitments),
            "errors": len(errors),
        },
    )
    db.commit()
    background_tasks.add_task(train_regression_models)

    return {
        "status": "INGESTED",
        "profile_id": profile["profile_id"],
        "headers_detected": headers,
        "ingested_asns": ingested_asns,
        "updated_commitments": updated_commitments,
        "errors": errors,
    }


@app.get("/api/v1/webhooks/logs")
def list_webhook_logs(limit: int = Query(default=50, ge=1, le=200), db: Session = Depends(get_db)):
    rows = db.query(WebhookLog).order_by(desc(WebhookLog.id)).limit(limit).all()
    return {
        "count": len(rows),
        "logs": [
            {
                "id": r.id,
                "event_type": r.event_type,
                "profile_id": r.profile_id,
                "target_url": r.target_url,
                "signature": r.signature,
                "payload": _safe_json_loads(r.payload_json),
                "delivery_status": r.delivery_status,
                "http_status": r.http_status,
                "created_at": r.created_at.isoformat(),
            }
            for r in rows
        ],
    }


@app.post("/api/v1/webhooks/approval-executed")
def test_approval_executed_webhook(
    request_body: Optional[Dict[str, Any]] = None,
    db: Session = Depends(get_db),
):
    profile = get_active_profile()
    payload = request_body or {
        "event": "APPROVAL_EXECUTED_TEST",
        "profile_id": profile["profile_id"],
        "adapter_type": profile.get("adapter_type", "MOCK_ERP"),
        "commitment_type": profile.get("commitment_label"),
        "doc_number": "5500001004",
        "item_no": "00010",
        "added_qty": 250,
        "new_open_qty": 750,
        "quarantine_loc": profile.get("quarantine_loc"),
        "test_ping": True,
        "timestamp": utcnow().isoformat(),
    }
    entry = emit_signed_webhook(
        db=db,
        event_type="APPROVAL_EXECUTED_TEST",
        profile_id=profile["profile_id"],
        target_url=profile.get("webhook_url", ""),
        payload=payload,
    )
    _write_audit(
        db=db,
        actor="erp-connector@gateflow.local",
        action="WEBHOOK_TEST_DISPATCHED",
        sap_payload={"profile_id": profile["profile_id"], "target_url": entry.target_url},
        sap_response={"webhook_log_id": entry.id, "signature_prefix": entry.signature[:24]},
    )
    db.commit()
    return {
        "status": "DISPATCHED",
        "id": entry.id,
        "event_type": entry.event_type,
        "profile_id": entry.profile_id,
        "target_url": entry.target_url,
        "signature": entry.signature,
        "payload": payload,
    }


def _seed_autopilot_policies_and_fixture(db: Session) -> None:
    """Ensure the 3 Autopilot policies and 1 low-value eligible shipment exist."""
    now = utcnow()
    defaults = [
        (
            "auto_clear_low_value",
            "Auto-clear low-value shipments",
            "Automatically release ERP schedule qty when value is within cap, MRP demand covers qty, and supplier FPY is >= 95%.",
            False,
            {"max_value_usd": 2500, "min_supplier_fpy_pct": 95},
        ),
        (
            "auto_quarantine_milkrun",
            "Auto-quarantine milk-run exceptions",
            "Release trucks immediately by quarantining disputed pallets when clean invoices dominate the load.",
            False,
            {"min_clean_invoices": 8, "max_bad_invoices": 2},
        ),
        (
            "auto_escalate_line_risk",
            "Auto-escalate line-stop risk",
            "Immediately flag and escalate open exceptions to Procurement Manager and SC Head when stock coverage drops below 1.5 DOH.",
            True,
            {"max_dos_days": 1.5},
        ),
    ]
    for key, name, desc_txt, enabled, thresholds in defaults:
        if not db.query(AutopilotPolicy).filter(AutopilotPolicy.policy_key == key).first():
            db.add(
                AutopilotPolicy(
                    policy_key=key,
                    name=name,
                    description=desc_txt,
                    enabled=enabled,
                    thresholds_json=json.dumps(thresholds),
                    executions_count=0,
                    updated_at=now,
                )
            )
    db.flush()

    # Seed 1 low-value open exception from a 100%-FPY supplier (Bosch Chassis)
    # so managers can test Run Autopilot Now immediately with zero extra setup.
    if not db.query(ASN).filter(ASN.asn_number == "ASN-880401").first():
        sa_bosch = (
            db.query(SchedulingAgreement)
            .filter(SchedulingAgreement.sa_number == "5500001002")
            .first()
        )
        if sa_bosch:
            created = now - timedelta(minutes=26)
            db.add(
                ASN(
                    asn_number="ASN-880401",
                    truck_number="TRK-1049",
                    invoice_number="INV-50401",
                    sa_number="5500001002",
                    item_no="00010",
                    part_number="SNS-ABS-220",
                    invoiced_qty=40,
                    status="AWAITING_BUYER",
                    block_reason="No open schedule qty for low-value ABS sensor top-up ($1,160).",
                    vendor_name="Bosch Chassis",
                    deo_name="R. Sharma",
                    shift="SHIFT_A",
                    processing_seconds=42.0,
                    is_historical=False,
                    line_stop_critical=False,
                    created_at=created,
                    validated_at=created + timedelta(seconds=42),
                )
            )
            db.flush()
            exc = ExceptionRecord(
                asn_number="ASN-880401",
                error_type="ZERO_SCHEDULE_QTY",
                error_detail="Low-value Bosch Chassis shipment ($1,160) eligible for auto-clear when autopilot is enabled.",
                assigned_buyer_email="buyer@plant.local",
                proposed_action_json=json.dumps(
                    {
                        "action_type": "UPDATE_SCHEDULE_QTY",
                        "sa_number": "5500001002",
                        "item_no": "00010",
                        "add_qty": 40,
                        "unit_price": 29.0,
                        "estimated_value": 1160.0,
                        "requires_escalation": False,
                        "summary": "Release +40 EA on 5500001002/00010",
                    }
                ),
                approval_token=f"auto-demo-{secrets.token_hex(12)}",
                status="OPEN",
                vendor_name="Bosch Chassis",
                deo_name="R. Sharma",
                shift="SHIFT_A",
                created_at=created,
            )
            db.add(exc)
    db.commit()


class AutopilotPatchItem(BaseModel):
    policy_key: str
    enabled: Optional[bool] = None
    thresholds: Optional[Dict[str, Any]] = None


class AutopilotPatchRequest(BaseModel):
    policies: List[AutopilotPatchItem]


class SimulationRequest(BaseModel):
    target_buyer_sla_mins: float = 15.0
    enable_top_green_channel: bool = True
    night_shift_rebalance: bool = False


def _supplier_fpy_map(db: Session, exclude_open: bool = False) -> Dict[str, float]:
    asns = db.query(ASN).all()
    if exclude_open:
        exc_asns = {
            e.asn_number
            for e in db.query(ExceptionRecord.asn_number)
            .filter(ExceptionRecord.status != "OPEN")
            .all()
        }
    else:
        exc_asns = {e.asn_number for e in db.query(ExceptionRecord.asn_number).all()}
    tot: Counter = Counter()
    clean: Counter = Counter()
    for a in asns:
        if not (a.is_historical or a.status != "PENDING"):
            continue
        if exclude_open and a.status == "AWAITING_BUYER":
            continue
        v = a.vendor_name or "Unknown"
        tot[v] += 1
        if a.asn_number not in exc_asns:
            clean[v] += 1
    return {v: round((clean[v] / tot[v]) * 100.0, 1) if tot[v] else 100.0 for v in tot}


@app.get("/api/decisions")
def get_ranked_decisions(
    role: str = Query(default="ALL"),
    db: Session = Depends(get_db),
):
    now = utcnow()
    role_key = role.upper().strip()
    buyers = db.query(Buyer).all()
    buyer_map = {b.purch_group: b for b in buyers}
    live_asns = db.query(ASN).filter(ASN.is_historical == False).all()  # noqa: E712
    asn_map = {a.asn_number: a for a in live_asns}
    sa_list = db.query(SchedulingAgreement).all()
    sa_map = {(s.sa_number, s.item_no): s for s in sa_list}
    fpy_map = _supplier_fpy_map(db)

    open_excs = (
        db.query(ExceptionRecord)
        .filter(ExceptionRecord.status.in_(["OPEN", "APPROVED"]))
        .all()
    )

    action_required = []
    total_value_at_stake = 0.0
    detention_per_hr = 0.0
    trucks_seen = set()

    for ex in open_excs:
        asn = asn_map.get(ex.asn_number)
        if not asn:
            continue
        sa = sa_map.get((asn.sa_number, asn.item_no))
        row = _enrich_exception_row(ex, asn, sa, buyer_map, now)

        # Urgency score weighted by DOS < 1.5d, detention/hr, and invoice value
        dos_pts = 40 if row["dos_days"] < 1.5 else 24 if row["dos_days"] < 3.0 else 8
        det_pts = 25 if row["age_mins"] > 30 else 15 if row["age_mins"] > 20 else 5
        val_pts = 35 if row["estimated_value"] >= 50000 else 22 if row["estimated_value"] >= 10000 else 10
        urgency = min(100, dos_pts + det_pts + val_pts)

        if row["estimated_value"] > 50000 or row["line_stop_critical"]:
            category = "POLICY_ESCALATION"
            target_roles = ["SC_HEAD", "PROC_MGR", "MRP"]
            rec_endpoint = f"/api/exceptions/{ex.id}/sc-override"
            rec_label = "Override & clear shipment"
            conf_reason = "Line-stop risk or >$50k value cap requires executive sign-off."
        elif row["estimated_value"] >= 10000 or row["sla_breached"]:
            category = "POLICY_ESCALATION"
            target_roles = ["PROC_MGR", "BUYER", "GATE_MGR"]
            rec_endpoint = f"/api/exceptions/{ex.id}/proc-approve"
            rec_label = "Approve & update ERP"
            conf_reason = "MRP covers shipment quantity; mid-tier clearance stops detention."
        else:
            category = "GATE_BLOCK"
            target_roles = ["DEO", "BUYER", "GATE_MGR"]
            rec_endpoint = f"/api/exceptions/{ex.id}/proc-approve"
            rec_label = "Release schedule & clear"
            sup_fpy = fpy_map.get(row["vendor_name"], 0.0)
            conf_reason = (
                f"Low-value shipment from {sup_fpy}% FPY supplier with MRP coverage."
                if sup_fpy >= 95
                else "Within buyer auto-approve guardrail and backed by MRP demand."
            )

        if role_key != "ALL" and role_key not in target_roles:
            continue

        total_value_at_stake += row["estimated_value"]
        if asn.truck_number not in trucks_seen and not asn.quarantined:
            trucks_seen.add(asn.truck_number)
            detention_per_hr += 120.0

        friendly_err = {
            "ZERO_SCHEDULE_QTY": "No Open Schedule",
            "QTY_VARIANCE": "Quantity Variance",
            "PART_MISMATCH": "Part Mismatch",
            "MISSING_ASN": "Missing ASN",
        }.get(row["error_type"], row["error_type"])

        stakes_parts = []
        if row["dos_days"] < 1.5:
            stakes_parts.append(f"Line-stop risk ({row['dos_days']:.1f} DOH)")
        if row["age_mins"] > 20:
            stakes_parts.append("$120/hr detention active")
        stakes_parts.append(f"${row['estimated_value']:,.0f} value")

        action_required.append(
            {
                "id": f"exc-{ex.id}",
                "exception_id": ex.id,
                "category": category,
                "urgency_score": urgency,
                "headline": f"{friendly_err} on {row['vendor_name']} ({row['asn_number']})",
                "stakes_summary": " · ".join(stakes_parts),
                "target_roles": target_roles,
                "evidence": {
                    "shipment": row["asn_number"],
                    "truck": row["truck_number"],
                    "part": row["part_number"],
                    "invoiced_qty": asn.invoiced_qty,
                    "open_qty": sa.open_qty if sa else 0,
                    "mrp_demand_qty": sa.mrp_demand_qty if sa else 0,
                    "dos_days": row["dos_days"],
                    "doh_days": row["dos_days"],
                    "age_mins": row["age_mins"],
                    "estimated_value": row["estimated_value"],
                    "buyer": row["buyer_name"],
                },
                "recommended_action": {
                    "label": rec_label,
                    "method": "POST",
                    "endpoint": rec_endpoint,
                    "payload": {},
                    "confidence_reason": conf_reason,
                },
                "alternative_action": {
                    "label": "Quarantine pallet & release truck",
                    "method": "POST",
                    "endpoint": f"/api/gate/trucks/{asn.truck_number}/provisional-gate-in",
                    "payload": {},
                },
            }
        )

    action_required.sort(key=lambda x: (-x["urgency_score"], -x["evidence"]["estimated_value"]))

    # Pre-Gate Prevention cards (tomorrow's likely jams)
    pre_gate = []
    for sa in sa_list:
        dos = round(sa.plant_stock_qty / sa.daily_consumption_qty, 2) if sa.daily_consumption_qty > 0 else 99.0
        if dos < 2.5 or sa.open_qty == 0:
            buyer = buyer_map.get(sa.purch_group)
            pre_gate.append(
                {
                    "id": f"pre-{sa.sa_number}-{sa.item_no}",
                    "category": "PRE_GATE_PREVENTION",
                    "urgency_score": 88 if dos < 1.5 else 62,
                    "headline": f"Pre-release schedule for {sa.vendor_name} ({sa.part_number})",
                    "stakes_summary": f"{dos:.1f} DOH remaining · Open qty: {sa.open_qty:g} EA",
                    "evidence": {
                        "commitment": f"{sa.sa_number}/{sa.item_no}",
                        "part": sa.part_number,
                        "open_qty": sa.open_qty,
                        "mrp_demand_qty": sa.mrp_demand_qty,
                        "dos_days": dos,
                        "doh_days": dos,
                        "buyer": buyer.buyer_name if buyer else "Unassigned",
                    },
                    "recommended_action": {
                        "label": "Flag line-stop watch",
                        "method": "POST",
                        "endpoint": f"/api/mrp/{sa.sa_number}/{sa.item_no}/flag-line-stop",
                        "payload": {},
                        "confidence_reason": "Proactive planning flag alerts SC Head before trucks arrive.",
                    },
                }
            )
    pre_gate.sort(key=lambda x: -x["urgency_score"])

    # Autopilot Log from audit_logs
    auto_rows = (
        db.query(AuditLog)
        .filter(AuditLog.actor == "AUTOPILOT_ENGINE")
        .order_by(desc(AuditLog.id))
        .limit(40)
        .all()
    )
    autopilot_log = [
        {
            "id": r.id,
            "action": r.action,
            "exception_id": r.exception_id,
            "payload": _safe_json_loads(r.sap_payload),
            "response": _safe_json_loads(r.sap_response),
            "timestamp": r.timestamp.isoformat(),
        }
        for r in auto_rows
    ]

    return {
        "role": role_key,
        "summary": {
            "waiting": len(action_required),
            "value_at_stake_usd": round(total_value_at_stake, 2),
            "detention_per_hr_usd": round(detention_per_hr, 2),
            "auto_resolved_today": len(
                [r for r in auto_rows if r.action in ("AUTOPILOT_AUTO_CLEARED", "AUTOPILOT_AUTO_QUARANTINED")]
            ),
        },
        "action_required": action_required,
        "pre_gate": pre_gate,
        "autopilot_log": autopilot_log,
    }


@app.get("/api/policies/autopilot")
def get_autopilot_policies(db: Session = Depends(get_db)):
    rows = db.query(AutopilotPolicy).order_by(AutopilotPolicy.policy_key).all()
    auto_logs = (
        db.query(AuditLog)
        .filter(AuditLog.actor == "AUTOPILOT_ENGINE")
        .order_by(desc(AuditLog.id))
        .limit(40)
        .all()
    )
    total_exec = sum(r.executions_count for r in rows)
    return {
        "policies": [
            {
                "policy_key": r.policy_key,
                "name": r.name,
                "description": r.description,
                "enabled": r.enabled,
                "thresholds": _safe_json_loads(r.thresholds_json) or {},
                "executions_count": r.executions_count,
                "updated_at": r.updated_at.isoformat(),
            }
            for r in rows
        ],
        "savings": {
            "auto_executions": total_exec,
            "hours_saved_week": round(total_exec * 0.35, 1),
            "dollars_saved_week": round(total_exec * 65.0, 0),
        },
        "activity_feed": [
            {
                "id": l.id,
                "action": l.action,
                "payload": _safe_json_loads(l.sap_payload),
                "response": _safe_json_loads(l.sap_response),
                "timestamp": l.timestamp.isoformat(),
            }
            for l in auto_logs
        ],
    }


@app.patch("/api/policies/autopilot")
def patch_autopilot_policies(body: AutopilotPatchRequest, db: Session = Depends(get_db)):
    now = utcnow()
    for item in body.policies:
        row = db.query(AutopilotPolicy).filter(AutopilotPolicy.policy_key == item.policy_key).first()
        if not row:
            continue
        if item.enabled is not None:
            row.enabled = item.enabled
        if item.thresholds is not None:
            merged = {**(_safe_json_loads(row.thresholds_json) or {}), **item.thresholds}
            row.thresholds_json = json.dumps(merged)
        row.updated_at = now
    db.commit()
    return get_autopilot_policies(db)


@app.post("/api/policies/run")
def run_autopilot_now(
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    erp: ERPAdapter = Depends(get_erp_adapter),
):
    policies = {p.policy_key: p for p in db.query(AutopilotPolicy).all()}
    # Evaluate prior supplier FPY excluding currently open exceptions so a low-value
    # pending exception from a 100% supplier doesn't disqualify itself.
    fpy_map = _supplier_fpy_map(db, exclude_open=True)
    sa_map = {(s.sa_number, s.item_no): s for s in db.query(SchedulingAgreement).all()}
    asn_map = {a.asn_number: a for a in db.query(ASN).filter(ASN.is_historical == False).all()}  # noqa: E712

    actions_taken = []
    now = utcnow()

    # 1. auto_clear_low_value
    p_clear = policies.get("auto_clear_low_value")
    if p_clear and p_clear.enabled:
        th = _safe_json_loads(p_clear.thresholds_json) or {}
        max_val = float(th.get("max_value_usd", 2500))
        min_fpy = float(th.get("min_supplier_fpy_pct", 95))
        open_excs = db.query(ExceptionRecord).filter(ExceptionRecord.status == "OPEN").all()
        for ex in open_excs:
            asn = asn_map.get(ex.asn_number)
            if not asn:
                continue
            sa = sa_map.get((asn.sa_number, asn.item_no))
            proposed = _safe_json_loads(ex.proposed_action_json) or {}
            add_qty = float(proposed.get("add_qty") or 0)
            est_val = float(proposed.get("estimated_value") or 0)
            vendor_fpy = fpy_map.get(asn.vendor_name or "", 0.0)
            mrp_ok = bool(sa and sa.mrp_demand_qty >= asn.invoiced_qty)
            if add_qty > 0 and est_val <= max_val and mrp_ok and vendor_fpy >= min_fpy:
                sap_res = erp.update_commitment_qty(asn.sa_number, asn.item_no, add_qty)
                ex.status = "EXECUTED"
                ex.resolved_at = now
                asn.status = "CLEARED"
                asn.quarantined = False
                asn.block_reason = None
                p_clear.executions_count += 1
                _write_audit(
                    db=db,
                    exception_id=ex.id,
                    actor="AUTOPILOT_ENGINE",
                    action="AUTOPILOT_AUTO_CLEARED",
                    sap_payload={"asn_number": asn.asn_number, "estimated_value": est_val, "supplier_fpy": vendor_fpy},
                    sap_response=sap_res,
                )
                actions_taken.append({"rule": "auto_clear_low_value", "asn_number": asn.asn_number, "value": est_val})

    # 2. auto_quarantine_milkrun
    p_quar = policies.get("auto_quarantine_milkrun")
    if p_quar and p_quar.enabled:
        th = _safe_json_loads(p_quar.thresholds_json) or {}
        min_clean = int(th.get("min_clean_invoices", 8))
        max_bad = int(th.get("max_bad_invoices", 2))
        by_truck: Dict[str, List[ASN]] = defaultdict(list)
        for a in asn_map.values():
            by_truck[a.truck_number].append(a)
        for trk, items in by_truck.items():
            clean_cnt = sum(1 for i in items if i.status == "CLEARED")
            bad_items = [i for i in items if i.status in ("AWAITING_BUYER", "BLOCKED") and not i.quarantined]
            if clean_cnt >= min_clean and 0 < len(bad_items) <= max_bad:
                for b in bad_items:
                    b.quarantined = True
                    b.block_reason = "Autopilot quarantined disputed pallet to release milk-run truck."
                p_quar.executions_count += 1
                _write_audit(
                    db=db,
                    actor="AUTOPILOT_ENGINE",
                    action="AUTOPILOT_AUTO_QUARANTINED",
                    sap_payload={"truck_number": trk, "clean_count": clean_cnt},
                    sap_response={"quarantined_asns": [b.asn_number for b in bad_items]},
                )
                actions_taken.append({"rule": "auto_quarantine_milkrun", "truck_number": trk, "count": len(bad_items)})

    # 3. auto_escalate_line_risk
    p_esc = policies.get("auto_escalate_line_risk")
    if p_esc and p_esc.enabled:
        th = _safe_json_loads(p_esc.thresholds_json) or {}
        max_dos = float(th.get("max_dos_days", 1.5))
        for ex in db.query(ExceptionRecord).filter(ExceptionRecord.status == "OPEN").all():
            asn = asn_map.get(ex.asn_number)
            if not asn or asn.line_stop_critical:
                continue
            sa = sa_map.get((asn.sa_number, asn.item_no))
            dos = (sa.plant_stock_qty / sa.daily_consumption_qty) if (sa and sa.daily_consumption_qty > 0) else 99.0
            if dos < max_dos:
                asn.line_stop_critical = True
                p_esc.executions_count += 1
                _write_audit(
                    db=db,
                    exception_id=ex.id,
                    actor="AUTOPILOT_ENGINE",
                    action="AUTOPILOT_ESCALATED_LINE_RISK",
                    sap_payload={"asn_number": asn.asn_number, "dos_days": round(dos, 2), "doh_days": round(dos, 2)},
                    sap_response={"line_stop_critical": True},
                )
                actions_taken.append({"rule": "auto_escalate_line_risk", "asn_number": asn.asn_number, "dos_days": round(dos, 2), "doh_days": round(dos, 2)})

    db.commit()
    background_tasks.add_task(train_regression_models)
    return {
        "status": "COMPLETED",
        "actions_count": len(actions_taken),
        "actions": actions_taken,
    }


@app.post("/api/analytics/simulate")
def simulate_policy_impact(body: SimulationRequest, db: Session = Depends(get_db)):
    models = {m["model_name"]: m for m in _latest_regression_rows(db)}
    turn_model = models.get("gate_turnaround_driver")
    block_model = models.get("asn_block_risk")

    def _beta(model: Optional[Dict[str, Any]], feat: str, fallback: float) -> float:
        if not model:
            return fallback
        for c in model.get("coefficients", []):
            if c["feature"] == feat:
                return float(c["beta"])
        return fallback

    beta_buyer_clr = abs(_beta(turn_model, "buyer_clearance_mins", 0.92))
    beta_night = abs(_beta(turn_model, "is_night_shift", 7.2))
    beta_block_sup = abs(_beta(block_model, "supplier_historical_block_rate", 1.4))

    sc = get_sc_metrics(days=14, shift="ALL", db=db)
    curr_tat = next((k["value"] for k in sc["kpis"] if k["id"] == "truck_turnaround"), 24.5)
    curr_fpy = next((k["value"] for k in sc["kpis"] if k["id"] == "asn_fpy"), 71.4)
    curr_buyer_sla = 24.0
    curr_monthly_det = round(max(4500.0, (curr_tat - 12.0) * 140 * 8.5), 0)

    # Calculate beta-driven deltas
    sla_delta = max(0.0, curr_buyer_sla - body.target_buyer_sla_mins)
    tat_gain_from_sla = min(curr_tat * 0.48, sla_delta * min(1.05, beta_buyer_clr * 0.55))
    tat_gain_from_night = min(8.0, beta_night * 0.45) if body.night_shift_rebalance else 0.0
    tat_gain_from_green = 2.6 if body.enable_top_green_channel else 0.0

    proj_tat = round(max(11.5, curr_tat - tat_gain_from_sla - tat_gain_from_night - tat_gain_from_green), 1)
    fpy_gain_green = min(14.0, 5.5 + beta_block_sup * 2.2) if body.enable_top_green_channel else 0.0
    fpy_gain_night = 4.2 if body.night_shift_rebalance else 0.0
    proj_fpy = round(min(98.5, curr_fpy + fpy_gain_green + fpy_gain_night), 1)

    det_ratio = max(0.28, proj_tat / max(1.0, curr_tat))
    proj_monthly_det = round(curr_monthly_det * det_ratio * (0.82 if body.enable_top_green_channel else 1.0), 0)
    monthly_savings = round(max(0.0, curr_monthly_det - proj_monthly_det), 0)

    drivers = [
        {
            "label": "Buyer Approval Time target",
            "impact": f"-{tat_gain_from_sla:.1f} min turnaround",
            "detail": f"Tightening average approval SLA from {curr_buyer_sla:.0f}m to {body.target_buyer_sla_mins:.0f}m directly removes dock wait time.",
        },
        {
            "label": "Green Channel supplier fast-track",
            "impact": f"+{fpy_gain_green:.1f}% yield" if body.enable_top_green_channel else "Disabled",
            "detail": "Bypassing manual checks for 95%+ clean suppliers increases first-pass yield and reduces review load.",
        },
        {
            "label": "Night shift (Shift C) rebalancing",
            "impact": f"-{tat_gain_from_night:.1f} min turnaround" if body.night_shift_rebalance else "Disabled",
            "detail": "Moving senior operators and escalation coverage onto Shift C curbs the overnight exception spike.",
        },
    ]

    return {
        "inputs": body.model_dump(),
        "current_vs_projected": {
            "avg_turnaround_mins": {"current": curr_tat, "projected": proj_tat},
            "monthly_detention_cost_usd": {"current": curr_monthly_det, "projected": proj_monthly_det},
            "fpy_pct": {"current": curr_fpy, "projected": proj_fpy},
        },
        "monthly_savings_usd": monthly_savings,
        "drivers": drivers,
    }


@app.post("/api/analytics/simulate/apply")
def apply_simulated_policy(body: SimulationRequest, db: Session = Depends(get_db)):
    if body.enable_top_green_channel:
        for vendor in ("Bosch Chassis", "Sundram Fasteners", "Gabriel India"):
            sup = db.query(Supplier).filter(Supplier.vendor_name == vendor).first()
            if sup:
                sup.green_channel_enabled = True
                sup.updated_at = utcnow()
    _write_audit(
        db=db,
        actor="sc.head@plant.local",
        action="POLICY_SIMULATION_APPLIED",
        sap_payload=body.model_dump(),
        sap_response={"status": "APPLIED_TO_PLANT"},
    )
    db.commit()
    return {
        "status": "APPLIED",
        "message": (
            f"Applied plant policy: {body.target_buyer_sla_mins:.0f}m Buyer SLA"
            f"{', Green Channel enabled' if body.enable_top_green_channel else ''}"
            f"{', Night Shift rebalance active' if body.night_shift_rebalance else ''}."
        ),
    }


app.include_router(
    build_rbac_router(
        adapter_factory=lambda s: build_erp_adapter(s, get_active_profile()),
        quarantine_loc_getter=lambda: get_active_profile().get("quarantine_loc", "SLOC-Q001"),
        sc_metrics_fn=get_sc_metrics,
    )
)
app.include_router(build_safeguards_router())
app.include_router(build_analytics_scoped_router(sc_metrics_fn=get_sc_metrics))


# ---------- Single-Container SPA Static Serving ----------
_BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
_STATIC_CANDIDATES = [
    "/app/static",
    os.path.abspath(os.path.join(_BACKEND_DIR, "..", "frontend", "dist")),
]
STATIC_DIR = next((p for p in _STATIC_CANDIDATES if os.path.isdir(p)), None)

if STATIC_DIR:
    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found.")
        candidate = os.path.realpath(os.path.join(STATIC_DIR, full_path))
        if (
            full_path
            and candidate.startswith(os.path.realpath(STATIC_DIR))
            and os.path.isfile(candidate)
        ):
            return FileResponse(candidate)
        if full_path.startswith("assets/"):
            raise HTTPException(status_code=404, detail="Static asset not found.")
        index_path = os.path.join(STATIC_DIR, "index.html")
        if os.path.isfile(index_path):
            return FileResponse(index_path)
        raise HTTPException(status_code=404, detail="Frontend bundle not found.")
