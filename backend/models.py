from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    """Authenticated plant stakeholder account for strict RBAC."""

    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(180), nullable=False, unique=True, index=True)
    password_hash = Column(String(256), nullable=False)
    full_name = Column(String(120), nullable=False)
    # Roles: DEO, BUYER, MRPC, LOGISTICS_MGR, SC_HEAD, PLANT_HEAD
    role = Column(String(30), nullable=False, index=True)
    purch_group = Column(String(16), nullable=True, index=True)
    plant_code = Column(String(20), nullable=False, default="PLT-01")
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class Buyer(Base):
    """Mirrors SAP T024 (Purchasing Groups)."""

    __tablename__ = "buyers"

    purch_group = Column(String(10), primary_key=True, index=True)
    buyer_name = Column(String(120), nullable=False)
    buyer_email = Column(String(180), nullable=False, unique=True, index=True)


class Supplier(Base):
    """Supplier configuration table for Green Channel / Express Lane persistence."""

    __tablename__ = "suppliers"

    vendor_name = Column(String(160), primary_key=True, index=True)
    green_channel_enabled = Column(Boolean, nullable=False, default=False)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class SchedulingAgreement(Base):
    """Mirrors SAP EKET / EKPO (Scheduling Agreement Schedule Lines)."""

    __tablename__ = "scheduling_agreements"
    __table_args__ = (
        UniqueConstraint("sa_number", "item_no", name="uq_sa_item"),
    )

    id = Column(Integer, primary_key=True, index=True)
    sa_number = Column(String(20), nullable=False, index=True)
    item_no = Column(String(10), nullable=False, index=True)
    part_number = Column(String(40), nullable=False, index=True)
    part_desc = Column(String(160), nullable=False)
    vendor_name = Column(String(160), nullable=False)
    purch_group = Column(String(10), nullable=False, index=True)  # No hard FK so stale/ghost groups (e.g., PG-99) can be simulated
    open_qty = Column(Float, nullable=False, default=0.0)
    mrp_demand_qty = Column(Float, nullable=False, default=0.0)
    unit_price = Column(Float, nullable=False, default=0.0)
    plant_stock_qty = Column(Float, nullable=False, default=400.0)
    daily_consumption_qty = Column(Float, nullable=False, default=100.0)


class ASN(Base):
    """Inbound Advance Shipping Notice / Invoice (live gate queue + historical analytics)."""

    __tablename__ = "asns"

    asn_number = Column(String(30), primary_key=True, index=True)
    truck_number = Column(String(30), nullable=False, index=True)
    invoice_number = Column(String(30), nullable=False, unique=True)
    sa_number = Column(String(20), nullable=False, index=True)
    item_no = Column(String(10), nullable=False)
    part_number = Column(String(40), nullable=False)
    invoiced_qty = Column(Float, nullable=False)
    # Allowed values: PENDING, CLEARED, BLOCKED, AWAITING_BUYER
    status = Column(String(20), nullable=False, default="PENDING", index=True)
    block_reason = Column(Text, nullable=True)
    vendor_name = Column(String(160), nullable=True, index=True)
    deo_name = Column(String(80), nullable=True, index=True)
    shift = Column(String(16), nullable=True, index=True)  # SHIFT_A, SHIFT_B, SHIFT_C
    processing_seconds = Column(Float, nullable=True)
    is_historical = Column(Boolean, nullable=False, default=False, index=True)
    quarantined = Column(Boolean, nullable=False, default=False)
    line_stop_critical = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    validated_at = Column(DateTime(timezone=True), nullable=True)


class ExceptionRecord(Base):
    """Gate-in exception created when ASN validation fails against SAP."""

    __tablename__ = "exceptions"

    id = Column(Integer, primary_key=True, index=True)
    asn_number = Column(String(30), ForeignKey("asns.asn_number"), nullable=False, index=True)
    error_type = Column(String(40), nullable=False)
    error_detail = Column(Text, nullable=False)
    assigned_buyer_email = Column(String(180), nullable=False, index=True)
    proposed_action_json = Column(Text, nullable=False)
    approval_token = Column(Text, nullable=False, unique=True)
    # Allowed values: OPEN, APPROVED, REJECTED, EXECUTED
    status = Column(String(20), nullable=False, default="OPEN", index=True)
    vendor_name = Column(String(160), nullable=True, index=True)
    deo_name = Column(String(80), nullable=True, index=True)
    shift = Column(String(16), nullable=True, index=True)
    # 45-minute escalation ladder state (1=BUYER, 2=MRPC, 3=SC_HEAD, 4=AUTONOMOUS_AGENT)
    escalation_tier = Column(Integer, nullable=False, default=1, index=True)
    tier_started_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    elapsed_minutes = Column(Float, nullable=False, default=0.0)
    missed_tiers_json = Column(Text, nullable=False, default="[]")
    resolved_by_role = Column(String(40), nullable=True)
    override_reason = Column(String(80), nullable=True)
    physically_quarantined = Column(Boolean, nullable=False, default=False)
    # Master Data Safeguards & Leave Delegation metadata
    routing_source = Column(String(40), nullable=False, default="ERP_DEFAULT")
    original_buyer_email = Column(String(180), nullable=True)
    sla_exempt_buyer_email = Column(String(180), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    resolved_at = Column(DateTime(timezone=True), nullable=True)


class MockEmail(Base):
    """Simulated outbound notifications to Buyers or DEO."""

    __tablename__ = "mock_emails"

    id = Column(Integer, primary_key=True, index=True)
    exception_id = Column(Integer, ForeignKey("exceptions.id"), nullable=True, index=True)
    recipient_email = Column(String(180), nullable=False, index=True)
    recipient_role = Column(String(30), nullable=False, index=True)  # DEO, BUYER, MRPC, LOGISTICS_MGR, SC_HEAD, PLANT_HEAD
    subject = Column(String(240), nullable=False)
    body_html = Column(Text, nullable=False)
    metadata_json = Column(Text, nullable=True)
    approve_url = Column(String(500), nullable=True)
    reject_url = Column(String(500), nullable=True)
    sent_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    is_read = Column(Boolean, nullable=False, default=False)


class AuditLog(Base):
    """Chronological immutable audit log for gate checks, tokens, and SAP calls."""

    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    exception_id = Column(Integer, ForeignKey("exceptions.id"), nullable=True, index=True)
    actor = Column(String(180), nullable=False)
    action = Column(String(80), nullable=False, index=True)
    sap_payload = Column(Text, nullable=True)
    sap_response = Column(Text, nullable=True)
    timestamp = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class RegressionRun(Base):
    """Persisted output of background OLS / Logistic Regression driver models."""

    __tablename__ = "regression_runs"

    id = Column(Integer, primary_key=True, index=True)
    model_name = Column(String(80), nullable=False, index=True)
    model_type = Column(String(40), nullable=False)  # OLS_LINEAR or LOGISTIC
    target_metric = Column(String(80), nullable=False)
    r_squared = Column(Float, nullable=False, default=0.0)
    sample_size = Column(Integer, nullable=False, default=0)
    coefficients_json = Column(Text, nullable=False)
    scatter_points_json = Column(Text, nullable=False)
    trained_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class WebhookLog(Base):
    """Persisted log of signed outbound JSON webhooks fired for external ERPs / iPaaS."""

    __tablename__ = "webhook_logs"

    id = Column(Integer, primary_key=True, index=True)
    event_type = Column(String(80), nullable=False, index=True)
    profile_id = Column(String(60), nullable=False, index=True)
    target_url = Column(String(300), nullable=False)
    signature = Column(String(120), nullable=False)
    payload_json = Column(Text, nullable=False)
    delivery_status = Column(String(20), nullable=False, default="LOGGED")
    http_status = Column(Integer, nullable=True, default=202)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class HistoricalRollup(Base):
    """Pre-aggregated 5-year weekly/monthly operational history for fast long-horizon charts."""

    __tablename__ = "historical_rollups"

    id = Column(Integer, primary_key=True, index=True)
    period_date = Column(DateTime(timezone=True), nullable=False, index=True)
    shift = Column(String(16), nullable=False, index=True)
    total_asns = Column(Integer, nullable=False, default=0)
    clean_asns = Column(Integer, nullable=False, default=0)
    exceptions = Column(Integer, nullable=False, default=0)
    avg_tat_mins = Column(Float, nullable=False, default=22.0)
    avg_buyer_mins = Column(Float, nullable=False, default=19.0)
    avg_d2s_mins = Column(Float, nullable=False, default=11.0)
    otif_ok = Column(Integer, nullable=False, default=0)


class AutopilotPolicy(Base):
    """Configurable automated decision engine rules."""

    __tablename__ = "autopilot_policies"

    policy_key = Column(String(60), primary_key=True, index=True)
    name = Column(String(120), nullable=False)
    description = Column(Text, nullable=False)
    enabled = Column(Boolean, nullable=False, default=False)
    thresholds_json = Column(Text, nullable=False, default="{}")
    executions_count = Column(Integer, nullable=False, default=0)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class AgentIntervention(Base):
    """Immutable ledger of T+45m Autonomous Agent failsafe executions."""

    __tablename__ = "agent_interventions"

    id = Column(Integer, primary_key=True, index=True)
    exception_id = Column(Integer, ForeignKey("exceptions.id"), nullable=False, index=True)
    asn_number = Column(String(30), nullable=False, index=True)
    truck_number = Column(String(30), nullable=False)
    vendor_name = Column(String(160), nullable=False)
    purch_group = Column(String(16), nullable=False, index=True)
    missed_chain = Column(String(120), nullable=False)
    parameters_snapshot_json = Column(Text, nullable=False)
    decision_path = Column(String(60), nullable=False, index=True)
    action_taken = Column(Text, nullable=False)
    erp_response = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class CleanupDebt(Base):
    """Accountability boomerang tasks assigned to Buyers after overrides or Agent interventions."""

    __tablename__ = "cleanup_debt"

    id = Column(Integer, primary_key=True, index=True)
    exception_id = Column(Integer, ForeignKey("exceptions.id"), nullable=True, index=True)
    asn_number = Column(String(30), nullable=False, index=True)
    vendor_name = Column(String(160), nullable=False)
    purch_group = Column(String(16), nullable=False, index=True)
    assigned_buyer_email = Column(String(180), nullable=False, index=True)
    reason = Column(Text, nullable=False)
    decision_path = Column(String(60), nullable=False, default="AUTONOMOUS_AGENT")
    status = Column(String(20), nullable=False, default="OPEN", index=True)  # OPEN, COMPLETED
    due_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    completed_at = Column(DateTime(timezone=True), nullable=True)


class RoutingOverride(Base):
    """Shadow mapping bypassing stale ERP purchasing group or part ownership."""

    __tablename__ = "routing_overrides"

    id = Column(Integer, primary_key=True, index=True)
    scope_type = Column(String(20), nullable=False, index=True)  # PURCH_GROUP | PART_NUMBER
    scope_value = Column(String(60), nullable=False, index=True)
    override_buyer_email = Column(String(180), nullable=False)
    override_purch_group = Column(String(16), nullable=False)
    created_by_role = Column(String(30), nullable=False, default="MRPC")
    reason = Column(Text, nullable=False)
    active = Column(Boolean, nullable=False, default=True, index=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class BuyerLeaveSchedule(Base):
    """Leave and email/ticket delegation schedule managed by MRPC."""

    __tablename__ = "buyer_leave_schedules"

    id = Column(Integer, primary_key=True, index=True)
    buyer_email = Column(String(180), nullable=False, index=True)
    purch_group = Column(String(16), nullable=False)
    delegate_buyer_email = Column(String(180), nullable=False, index=True)
    delegate_purch_group = Column(String(16), nullable=False)
    start_date = Column(String(10), nullable=False, index=True)  # YYYY-MM-DD
    end_date = Column(String(10), nullable=False, index=True)    # YYYY-MM-DD
    reason = Column(String(180), nullable=False, default="Annual Leave")
    status = Column(String(20), nullable=False, default="ACTIVE", index=True)  # ACTIVE | SCHEDULED | EXPIRED | CANCELLED
    created_by = Column(String(180), nullable=False, default="mrpc@plant.local")
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class MasterDataHygieneDebt(Base):
    """Tracker for ghost purchasing groups and bounced wrong-owner ERP records."""

    __tablename__ = "master_data_hygiene_debt"

    id = Column(Integer, primary_key=True, index=True)
    exception_id = Column(Integer, ForeignKey("exceptions.id"), nullable=True, index=True)
    part_number = Column(String(40), nullable=False, index=True)
    stale_purch_group = Column(String(20), nullable=False)
    stale_buyer_email = Column(String(180), nullable=True)
    issue_type = Column(String(40), nullable=False, index=True)  # GHOST_GROUP | WRONG_OWNER_BOUNCE
    suggested_buyer_email = Column(String(180), nullable=True)
    status = Column(String(20), nullable=False, default="OPEN", index=True)  # OPEN | RESOLVED_IN_ERP
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    resolved_at = Column(DateTime(timezone=True), nullable=True)
