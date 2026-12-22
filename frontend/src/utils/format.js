const ERROR_LABELS = {
  ZERO_SCHEDULE_QTY: 'No Open Schedule',
  ZERO_OPEN_SCHEDULE: 'No Open Schedule',
  ZERO_SCHED: 'No Open Schedule',
  QTY_VARIANCE: 'Quantity Variance',
  QTY_VAR: 'Quantity Variance',
  PART_MISMATCH: 'Part Mismatch',
  PART_MIS: 'Part Mismatch',
  MISSING_ASN: 'Missing ASN',
  MISS_ASN: 'Missing ASN',
  WRONG_ASN: 'Missing ASN',
  UNKNOWN: 'Other Exception',
};

const FEATURE_LABELS = {
  buyer_clearance_mins: 'Buyer Approval Time (min)',
  is_night_shift: 'Night Shift (Shift C)',
  deo_avg_sec_per_inv: 'DEO Processing Speed (sec/inv)',
  invoice_count_per_truck: 'Invoices per Truck',
  open_sa_coverage_ratio: 'Schedule Coverage Ratio',
  truck_turnaround_mins: 'Truck Turnaround (min)',
  blocked_asn_count: 'Blocked ASNs',
  buyer_bailout_rate: 'Buyer Bailout Rate',
  time_to_first_touch_mins: 'Time to First Touch (min)',
  is_quarantined: 'Quarantined Release',
  detention_cost_usd: 'Detention Cost ($)',
  supplier_historical_block_rate: 'Supplier Block Rate',
  sa_open_qty_ratio: 'Open Schedule Ratio',
  invoice_count: 'Invoice Count',
  is_blocked: 'ASN Blocked Risk',
};

const SHIFT_LABELS = {
  ALL: 'All shifts',
  SHIFT_A: 'Shift A',
  SHIFT_B: 'Shift B',
  SHIFT_C: 'Shift C',
};

const GRANULARITY_LABELS = {
  DAILY: 'Daily',
  WEEKLY: 'Weekly',
  MONTHLY: 'Monthly',
  QUARTERLY: 'Quarterly',
};

const STATUS_LABELS = {
  CLEARED: 'Cleared',
  AWAITING_BUYER: 'Waiting on buyer',
  BLOCKED: 'Blocked',
  PENDING: 'Pending',
  QUARANTINED: 'Quarantined',
  DELAYED_AT_GATE: 'Delayed',
  PROVISIONAL_QUARANTINED: 'Quarantined',
};

const EXC_STATUS_LABELS = {
  OPEN: 'Open',
  EXECUTED: 'Executed',
  APPROVED: 'Escalated',
  REJECTED: 'Rejected',
};

const AUDIT_LABELS = {
  SYSTEM_SEEDED: 'System seeded',
  ASN_CREATED: 'ASN created',
  GATE_PASS_AUTO_CLEAR: 'Auto-cleared at gate',
  EXCEPTION_CREATED_EMAIL_SENT: 'Exception routed to buyer',
  TOKEN_VERIFIED: 'Approval token verified',
  TOKEN_VERIFICATION_FAILED: 'Token verification failed',
  TOKEN_REPLAY_BLOCKED: 'Duplicate approval blocked',
  SAP_SCHEDULE_UPDATED: 'Schedule updated in ERP',
  GUARDRAIL_ESCALATION_TRIGGERED: 'Guardrail escalation triggered',
  PART_MISMATCH_CONFIRMED: 'Part mismatch confirmed',
  BUYER_REJECTED: 'Rejected by buyer',
  PROVISIONAL_GATE_IN_QUARANTINE: 'Provisional gate-in release',
  PROC_MGR_APPROVED: 'Approved by Proc Mgr',
  BUYER_REASSIGNED: 'Buyer reassigned',
  SC_HEAD_OVERRIDE: 'Executive override cleared',
  SUPPLIER_GREEN_CHANNEL_UPDATED: 'Express Lane updated',
  MRP_LINE_STOP_FLAG_UPDATED: 'Line-stop flag updated',
  ERP_CONFIG_UPDATED: 'ERP profile updated',
  CSV_INBOUND_INGESTED: 'CSV shipments ingested',
  WEBHOOK_TEST_DISPATCHED: 'Test webhook sent',
  AUTOPILOT_AUTO_CLEARED: 'Autopilot auto-cleared',
  AUTOPILOT_AUTO_QUARANTINED: 'Autopilot quarantined pallet',
  AUTOPILOT_ESCALATED_LINE_RISK: 'Autopilot escalated line risk',
  POLICY_SIMULATION_APPLIED: 'Policy simulation applied',
};

const SHORT_ERP_PILL = {
  SAP_ECC_S4: 'SAP',
  ORACLE_FUSION: 'Oracle',
  DYNAMICS_365: 'D365',
  GENERIC_WEBHOOK_CSV: 'Generic',
};

export function humanizeErrorType(key) {
  if (!key) return 'Other Exception';
  return ERROR_LABELS[key] || String(key).replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function humanizeFeature(key) {
  if (!key) return '';
  return FEATURE_LABELS[key] || String(key).replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function humanizeShift(key) {
  if (!key) return 'Shift A';
  return SHIFT_LABELS[key] || String(key).replace('_', ' ');
}

export function humanizeGranularity(key) {
  if (!key) return 'Daily';
  return GRANULARITY_LABELS[key] || key;
}

export function humanizeStatus(key) {
  return STATUS_LABELS[key] || key;
}

export function humanizeExceptionStatus(key) {
  return EXC_STATUS_LABELS[key] || key;
}

export function humanizeAuditAction(key) {
  if (!key) return '';
  return AUDIT_LABELS[key] || String(key).replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function shortErpName(profileId) {
  return SHORT_ERP_PILL[profileId] || 'ERP';
}
