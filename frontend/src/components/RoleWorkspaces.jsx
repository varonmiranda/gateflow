import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  ChevronRight,
  Inbox,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { api } from '../api';
import { CountdownTimer } from './CountdownTimer';
import { DecisionSimulator } from './DecisionSimulator';
import { SpringToggle, SegmentedControl, SPRING_UI, STAGGER_CONTAINER, STAGGER_ITEM } from './MotionPrimitives';
import { TermTooltip } from './TermTooltip';
import { humanizeErrorType, humanizeShift } from '../utils/format';

function SimpleInboxList({ emails = [] }) {
  if (!emails.length) {
    return (
      <div className="gf-card flex flex-col items-center justify-center p-12 text-center">
        <Inbox className="mb-2 h-7 w-7" style={{ color: 'var(--text-muted)' }} />
        <div className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
          Inbox clear
        </div>
        <div className="mt-1 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
          Escalation alerts and automated broadcasts appear here.
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {emails.map((m) => (
        <article key={m.id} className="gf-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              {m.subject}
            </h3>
            <span className="mono-num text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              {new Date(m.sent_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>
          {m.metadata?.instruction && (
            <div className="pill-ok mt-2.5 rounded-[10px] px-3.5 py-2 text-[13px] font-medium">
              {m.metadata.instruction}
            </div>
          )}
          {m.metadata?.missed_chain && (
            <div className="mt-2 text-[12px]" style={{ color: 'var(--err-text)' }}>
              Missed escalation chain: <strong>{m.metadata.missed_chain}</strong>
            </div>
          )}
          {m.metadata?.action_taken && (
            <p className="mt-1.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
              {m.metadata.action_taken}
            </p>
          )}
        </article>
      ))}
    </div>
  );
}

/* ======================== 1. DEO WORKSPACE ======================== */
export function DeoWorkspace({ data, tab, onRefresh }) {
  const [truck, setTruck] = useState('TRK-1042');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  if (!data) {
    return <div className="gf-card p-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>Loading gate queue…</div>;
  }

  const runBatch = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await api.validateTruck(truck);
      setMsg({
        tone: 'ok',
        text: `Checked ${res.evaluated_count} shipment(s) on ${res.truck_number}: ${res.cleared_count} cleared, ${res.exception_count} routed into escalation.`,
      });
      await onRefresh();
    } catch (err) {
      setMsg({ tone: 'err', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  if (tab === 'inbox') {
    return <SimpleInboxList emails={data.inbox} />;
  }

  const rows = (data.asns || []).filter((a) => truck === 'ALL' || a.truck_number === truck);

  return (
    <div className="flex flex-col gap-5">
      <div className="gf-card flex flex-wrap items-center justify-between gap-3 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <Truck className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
          <select
            value={truck}
            onChange={(e) => setTruck(e.target.value)}
            className="gf-input mono-num"
          >
            {(data.trucks || []).map((t) => (
              <option key={t.truck_number} value={t.truck_number}>
                {t.truck_number} ({t.pending} pending / {t.total_asns})
              </option>
            ))}
            <option value="ALL">All trucks</option>
          </select>
        </div>
        <button
          type="button"
          disabled={busy || truck === 'ALL'}
          onClick={runBatch}
          className="gf-btn-primary"
        >
          <span>{busy ? 'Validating…' : 'Run Batch Gate Check'}</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {msg && (
        <div className={`gf-card px-4 py-3 text-[13px] font-medium ${msg.tone === 'ok' ? 'pill-ok' : 'pill-err'}`}>
          {msg.text}
        </div>
      )}

      <section className="gf-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="gf-th">
                <th className="px-5">Shipment</th>
                <th className="px-4">Truck</th>
                <th className="px-4">Invoice</th>
                <th className="px-4">Part</th>
                <th className="px-4 text-right">Qty</th>
                <th className="px-5">Gate Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const label = a.quarantined
                  ? 'Quarantined'
                  : a.status === 'CLEARED'
                  ? 'Cleared'
                  : a.status === 'PENDING'
                  ? 'Pending Scan'
                  : 'Waiting on Escalation';
                const pill = a.quarantined
                  ? 'pill-warn'
                  : a.status === 'CLEARED'
                  ? 'pill-ok'
                  : a.status === 'PENDING'
                  ? 'pill-neutral'
                  : 'pill-warn';
                return (
                  <tr key={a.asn_number} className="gf-tr text-[13px]">
                    <td className="mono-num px-5 font-semibold" style={{ color: 'var(--text-primary)' }}>{a.asn_number}</td>
                    <td className="mono-num px-4" style={{ color: 'var(--text-secondary)' }}>{a.truck_number}</td>
                    <td className="mono-num px-4" style={{ color: 'var(--text-secondary)' }}>{a.invoice_number}</td>
                    <td className="mono-num px-4 text-[12px]" style={{ color: 'var(--text-primary)' }}>{a.part_number}</td>
                    <td className="mono-num px-4 text-right font-medium" style={{ color: 'var(--text-primary)' }}>{Number(a.invoiced_qty).toLocaleString()}</td>
                    <td className="px-5 whitespace-nowrap">
                      <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11.5px] font-medium whitespace-nowrap ${pill}`}>
                        {label}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

/* ======================== 2. BUYER WORKSPACE ======================== */
export function BuyerWorkspace({ data, tab, onRefresh, onOpenDrilldown }) {
  const [busyId, setBusyId] = useState(null);
  const [bounceOpenId, setBounceOpenId] = useState(null);
  const [bounceNote, setBounceNote] = useState('Not assigned to my purchasing group.');
  const [msg, setMsg] = useState(null);

  if (!data) {
    return <div className="gf-card p-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>Loading buyer workspace…</div>;
  }

  const doApprove = async (excId) => {
    setBusyId(`a-${excId}`);
    setMsg(null);
    try {
      const res = await api.tierApprove(excId);
      setMsg({ tone: 'ok', text: res.message });
      await onRefresh();
    } catch (err) {
      setMsg({ tone: 'err', text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  const doReject = async (excId) => {
    setBusyId(`r-${excId}`);
    setMsg(null);
    try {
      const res = await api.tierReject(excId);
      setMsg({ tone: 'warn', text: res.message });
      await onRefresh();
    } catch (err) {
      setMsg({ tone: 'err', text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  const doCompleteDebt = async (debtId) => {
    setBusyId(`d-${debtId}`);
    try {
      await api.completeCleanupDebt(debtId);
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const doBounce = async (excId) => {
    setBusyId(`b-${excId}`);
    setMsg(null);
    try {
      const res = await api.bounceWrongOwner(excId, bounceNote);
      setBounceOpenId(null);
      setMsg({ tone: 'warn', text: res.message });
      await onRefresh();
    } catch (err) {
      setMsg({ tone: 'err', text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  if (tab === 'inbox') return <SimpleInboxList emails={data.inbox} />;

  if (tab === 'pre_gate') {
    return (
      <section className="gf-card overflow-hidden">
        <div className="border-b px-5 py-3.5" style={{ borderColor: 'var(--hairline)' }}>
          <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            Pre-Gate Schedule Gaps ({data.purch_group})
          </h2>
        </div>
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="gf-th">
              <th className="px-5">Commitment</th>
              <th className="px-4">Part</th>
              <th className="px-4">Vendor</th>
              <th className="px-4 text-right">Open Qty</th>
              <th className="px-4 text-right">MRP Demand</th>
              <th className="px-5 text-right"><TermTooltip termKey="DOH">DOH</TermTooltip></th>
            </tr>
          </thead>
          <tbody>
            {(data.pre_gate_gaps || []).map((g) => (
              <tr key={`${g.sa_number}-${g.item_no}`} className="gf-tr text-[13px]">
                <td className="mono-num px-5 font-medium" style={{ color: 'var(--text-primary)' }}>{g.sa_number}/{g.item_no}</td>
                <td className="mono-num px-4 text-[12px]" style={{ color: 'var(--text-secondary)' }}>{g.part_number}</td>
                <td className="px-4" style={{ color: 'var(--text-secondary)' }}>{g.vendor_name}</td>
                <td className="mono-num px-4 text-right font-semibold" style={{ color: g.open_qty === 0 ? 'var(--err-text)' : 'var(--ok-text)' }}>{g.open_qty}</td>
                <td className="mono-num px-4 text-right" style={{ color: 'var(--text-secondary)' }}>{g.mrp_demand_qty}</td>
                <td className="mono-num px-5 text-right font-semibold" style={{ color: g.doh < 1.5 ? 'var(--err-text)' : 'var(--warn-text)' }}>{g.doh.toFixed(1)} DOH</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    );
  }

  if (tab === 'cleanup') {
    return (
      <section className="gf-card overflow-hidden">
        <div className="border-b px-5 py-3.5" style={{ borderColor: 'var(--hairline)' }}>
          <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            My Cleanup Debt ({data.purch_group})
          </h2>
        </div>
        {(data.cleanup_debt || []).length === 0 ? (
          <div className="p-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>Zero cleanup debt tasks open.</div>
        ) : (
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="gf-th">
                <th className="px-5">Shipment</th>
                <th className="px-4">Vendor</th>
                <th className="px-4">Reason</th>
                <th className="px-4">Status</th>
                <th className="px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {data.cleanup_debt.map((d) => (
                <tr key={d.id} className="gf-tr text-[13px]">
                  <td className="mono-num px-5 font-semibold" style={{ color: 'var(--text-primary)' }}>{d.asn_number}</td>
                  <td className="px-4" style={{ color: 'var(--text-secondary)' }}>{d.vendor_name}</td>
                  <td className="px-4 text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>{d.reason}</td>
                  <td className="px-4">
                    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${d.status === 'COMPLETED' ? 'pill-ok' : 'pill-err'}`}>
                      {d.status === 'COMPLETED' ? 'Completed' : 'Open'}
                    </span>
                  </td>
                  <td className="px-5 text-right">
                    {d.status === 'OPEN' && (
                      <button
                        type="button"
                        disabled={busyId === `d-${d.id}`}
                        onClick={() => doCompleteDebt(d.id)}
                        className="gf-btn-secondary !h-8 !text-[12px]"
                      >
                        Mark Complete
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <motion.div variants={STAGGER_CONTAINER} initial="hidden" animate="visible" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <motion.button
          variants={STAGGER_ITEM}
          type="button"
          onClick={() => onOpenDrilldown?.('line_stop_risk')}
          className="gf-card-interactive group flex flex-col justify-between p-4 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>My Active Tier 1 Decisions</span>
            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium opacity-70 transition-opacity group-hover:opacity-100" style={{ color: 'var(--apple-blue)' }}>
              View details <ArrowUpRight className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="kpi-num mt-1.5 text-[24px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            {(data.my_decisions || []).length}
          </div>
        </motion.button>
        <motion.button
          variants={STAGGER_ITEM}
          type="button"
          onClick={() => onOpenDrilldown?.('cleanup_debt')}
          className="gf-card-interactive group flex flex-col justify-between p-4 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>Open Cleanup Debt</span>
            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium opacity-70 transition-opacity group-hover:opacity-100" style={{ color: 'var(--apple-blue)' }}>
              View details <ArrowUpRight className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="kpi-num mt-1.5 text-[24px] font-semibold" style={{ color: 'var(--err-text)' }}>
            {(data.cleanup_debt || []).filter((d) => d.status === 'OPEN').length}
          </div>
        </motion.button>
        <motion.button
          variants={STAGGER_ITEM}
          type="button"
          onClick={() => onOpenDrilldown?.('line_stop_risk')}
          className="gf-card-interactive group flex flex-col justify-between p-4 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>Pre-Gate Schedule Gaps</span>
            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium opacity-70 transition-opacity group-hover:opacity-100" style={{ color: 'var(--apple-blue)' }}>
              View details <ArrowUpRight className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="kpi-num mt-1.5 text-[24px] font-semibold" style={{ color: 'var(--warn-text)' }}>
            {(data.pre_gate_gaps || []).length}
          </div>
        </motion.button>
      </motion.div>
      {msg && (
        <div className={`gf-card px-4 py-3 text-[13px] font-medium ${msg.tone === 'ok' ? 'pill-ok' : msg.tone === 'warn' ? 'pill-warn' : 'pill-err'}`}>
          {msg.text}
        </div>
      )}
      <AnimatePresence mode="popLayout">
        {(data.my_decisions || []).length === 0 ? (
          <motion.div
            key="buyer-empty"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="gf-card flex flex-col items-center p-14 text-center"
          >
            <ShieldCheck className="mb-2 h-8 w-8" style={{ color: 'var(--ok-solid)' }} />
            <div className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              No Tier 1 decisions waiting ({data.purch_group})
            </div>
            <div className="mt-1 text-[13px]" style={{ color: 'var(--text-muted)' }}>
              Have DEO run a batch gate check on TRK-1042 to route new exceptions here.
            </div>
          </motion.div>
        ) : (
          data.my_decisions.map((t) => (
            <motion.article
              layout
              key={t.exception_id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={SPRING_UI}
              className="gf-card flex flex-col gap-4 p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <CountdownTimer initialSeconds={t.window_seconds_remaining} label="Tier 1" />
                    <span className={`mono-num rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${t.doh < 1.5 ? 'pill-err' : 'pill-warn'}`}>
                      {t.doh.toFixed(1)} DOH
                    </span>
                    <span className="pill-neutral rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                      {t.purch_group}
                    </span>
                    {t.routing_source === 'LEAVE_DELEGATION' && (
                      <span
                        className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                        style={{ backgroundColor: 'rgba(0, 113, 227, 0.12)', color: 'var(--apple-blue)' }}
                      >
                        <TermTooltip termKey="LEAVE_DELEGATION" underline={false}>
                          Covering for {t.original_buyer_name || 'Buyer'} (On Leave)
                        </TermTooltip>
                      </span>
                    )}
                    {t.routing_source === 'SHADOW_OVERRIDE' && (
                      <span className="pill-warn rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                        <TermTooltip termKey="SHADOW_OVERRIDE" underline={false}>Shadow Override</TermTooltip>
                      </span>
                    )}
                  </div>
                  <h3 className="display-title text-[17px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {humanizeErrorType(t.error_type)} on {t.vendor_name} ({t.asn_number})
                  </h3>
                </div>
                <span className="mono-num text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  ${t.estimated_value.toLocaleString()}
                </span>
              </div>

              <div className="gf-subcard grid grid-cols-2 gap-4 p-4 sm:grid-cols-4">
                <div><div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Invoiced</div><div className="mono-num text-[14px] font-semibold">{t.invoiced_qty} EA</div></div>
                <div><div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Open Schedule</div><div className="mono-num text-[14px] font-semibold" style={{ color: t.open_qty === 0 ? 'var(--err-text)' : 'var(--ok-text)' }}>{t.open_qty} EA</div></div>
                <div><div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>MRP Demand</div><div className="mono-num text-[14px] font-semibold">{t.mrp_demand_qty} EA</div></div>
                <div><div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Part</div><div className="mono-num text-[13px] font-semibold">{t.part_number}</div></div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button type="button" disabled={busyId === `a-${t.exception_id}`} onClick={() => doApprove(t.exception_id)} className="gf-btn-primary">
                  <span>{busyId === `a-${t.exception_id}` ? 'Updating…' : 'Approve & Update ERP'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button type="button" disabled={busyId === `r-${t.exception_id}`} onClick={() => doReject(t.exception_id)} className="gf-btn-danger-outline">
                  Reject
                </button>
                <button
                  type="button"
                  onClick={() => setBounceOpenId(bounceOpenId === t.exception_id ? null : t.exception_id)}
                  className="gf-btn-secondary"
                >
                  Not My Part
                </button>
              </div>

              {bounceOpenId === t.exception_id && (
                <div className="gf-subcard flex flex-wrap items-center gap-2.5 p-3">
                  <input
                    type="text"
                    value={bounceNote}
                    onChange={(e) => setBounceNote(e.target.value)}
                    placeholder="Reason for bouncing to MRP Controller…"
                    className="gf-input !h-8 flex-1 min-w-[200px] !text-[12.5px]"
                  />
                  <button
                    type="button"
                    disabled={busyId === `b-${t.exception_id}`}
                    onClick={() => doBounce(t.exception_id)}
                    className="gf-btn-primary !h-8 !text-[12px]"
                  >
                    {busyId === `b-${t.exception_id}` ? 'Bouncing…' : 'Bounce to MRPC (SLA Exempt)'}
                  </button>
                </div>
              )}
            </motion.article>
          ))
        )}
      </AnimatePresence>
    </div>
  );
}

/* ======================== 3. MRPC WORKSPACE ======================== */
export function MrpcWorkspace({ data, tab, onRefresh, onOpenDrilldown }) {
  const [busyId, setBusyId] = useState(null);
  const [overrideOpenId, setOverrideOpenId] = useState(null);
  const [overrideBuyerEmail, setOverrideBuyerEmail] = useState('k.mehta@plant.local');
  const [overrideScope, setOverrideScope] = useState('PART_NUMBER');
  const [applyShadowRule, setApplyShadowRule] = useState(true);
  const [msg, setMsg] = useState(null);

  if (!data) {
    return <div className="gf-card p-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>Loading MRP Controller workspace…</div>;
  }

  const doApprove = async (excId) => {
    setBusyId(`a-${excId}`);
    setMsg(null);
    try {
      const res = await api.tierApprove(excId);
      setMsg({ tone: 'ok', text: res.message });
      await onRefresh();
    } catch (err) {
      setMsg({ tone: 'err', text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  const doReassign = async (excId, curEmail) => {
    const list = data.buyers || [];
    if (!list.length) return;
    const idx = list.findIndex((b) => b.buyer_email === curEmail);
    const next = list[(idx + 1) % list.length];
    setBusyId(`ra-${excId}`);
    try {
      const res = await api.reassignExceptionBuyer(excId, next.buyer_email);
      setMsg({ tone: 'warn', text: res.message });
      await onRefresh();
    } catch (err) {
      setMsg({ tone: 'err', text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  const doReject = async (excId) => {
    setBusyId(`r-${excId}`);
    try {
      const res = await api.tierReject(excId);
      setMsg({ tone: 'warn', text: res.message });
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const doNudge = async (sa, item) => {
    setBusyId(`n-${sa}-${item}`);
    try {
      const res = await api.nudgeBuyer(sa, item);
      setMsg({ tone: 'ok', text: res.message });
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const doReassignAndOverride = async (ticket) => {
    setBusyId(`ov-${ticket.exception_id}`);
    setMsg(null);
    try {
      if (applyShadowRule) {
        const res = await api.createRoutingOverride({
          scope_type: overrideScope,
          scope_value: overrideScope === 'PART_NUMBER' ? ticket.part_number : ticket.purch_group,
          override_buyer_email: overrideBuyerEmail,
          reason: `MRPC routing safeguard for ${ticket.asn_number}`,
          exception_id: ticket.exception_id,
          reset_tier1_clock: true,
        });
        setMsg({ tone: 'ok', text: res.message });
      } else {
        const res = await api.reassignExceptionBuyer(ticket.exception_id, overrideBuyerEmail);
        setMsg({ tone: 'warn', text: res.message });
      }
      setOverrideOpenId(null);
      await onRefresh();
    } catch (err) {
      setMsg({ tone: 'err', text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  if (tab === 'radar') {
    return (
      <div className="flex flex-col gap-4">
        {msg && <div className="gf-card pill-ok px-4 py-3 text-[13px] font-medium">{msg.text}</div>}
        <section className="gf-card overflow-hidden">
          <div className="border-b px-5 py-3.5" style={{ borderColor: 'var(--hairline)' }}>
            <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Line-Stop Radar (&lt; 1.5 DOH)
            </h2>
          </div>
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="gf-th">
                <th className="px-5">Part</th>
                <th className="px-4">Vendor</th>
                <th className="px-4">Buyer</th>
                <th className="px-4 text-right">Open Qty</th>
                <th className="px-4 text-right"><TermTooltip termKey="DOH">DOH</TermTooltip></th>
                <th className="px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {(data.line_stop_radar || []).map((r) => (
                <tr key={`${r.sa_number}-${r.item_no}`} className="gf-tr text-[13px]">
                  <td className="mono-num px-5 font-semibold" style={{ color: 'var(--text-primary)' }}>{r.part_number}</td>
                  <td className="px-4" style={{ color: 'var(--text-secondary)' }}>{r.vendor_name}</td>
                  <td className="px-4" style={{ color: 'var(--text-secondary)' }}>{r.buyer_name} ({r.purch_group})</td>
                  <td className="mono-num px-4 text-right font-semibold" style={{ color: r.open_qty === 0 ? 'var(--err-text)' : 'var(--ok-text)' }}>{r.open_qty}</td>
                  <td className="mono-num px-4 text-right font-semibold" style={{ color: 'var(--err-text)' }}>{r.doh.toFixed(1)} DOH</td>
                  <td className="px-5 text-right">
                    <button
                      type="button"
                      disabled={busyId === `n-${r.sa_number}-${r.item_no}`}
                      onClick={() => doNudge(r.sa_number, r.item_no)}
                      className="gf-btn-secondary !h-8 !text-[12px]"
                    >
                      <Bell className="h-3.5 w-3.5" />
                      <span>Nudge Buyer</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    );
  }

  if (tab === 'scorecard') {
    return (
      <section className="gf-card overflow-hidden">
        <div className="border-b px-5 py-3.5" style={{ borderColor: 'var(--hairline)' }}>
          <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            Buyer Team Scorecard
          </h2>
        </div>
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="gf-th">
              <th className="px-5">Buyer</th>
              <th className="px-4">Group</th>
              <th className="px-4 text-right"><TermTooltip termKey="AVG_BUYER_SLA">Avg SLA</TermTooltip></th>
              <th className="px-4 text-right">SLA Breaches</th>
              <th className="px-4 text-right"><TermTooltip termKey="BAILOUT_RATE">Bailout Rate</TermTooltip></th>
              <th className="px-5 text-right"><TermTooltip termKey="CLEANUP_DEBT">Cleanup Debt</TermTooltip></th>
            </tr>
          </thead>
          <tbody>
            {(data.buyer_scorecard || []).map((b) => (
              <tr key={b.buyer_email} className="gf-tr text-[13px]">
                <td className="px-5 font-semibold" style={{ color: 'var(--text-primary)' }}>{b.buyer_name}</td>
                <td className="mono-num px-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>{b.purch_group}</td>
                <td className="mono-num px-4 text-right font-semibold" style={{ color: b.avg_sla_mins > 15 ? 'var(--err-text)' : 'var(--ok-text)' }}>{b.avg_sla_mins.toFixed(1)}m</td>
                <td className="mono-num px-4 text-right" style={{ color: b.sla_breaches > 0 ? 'var(--warn-text)' : 'var(--text-secondary)' }}>{b.sla_breaches}</td>
                <td className="mono-num px-4 text-right font-medium" style={{ color: b.bailout_rate_pct > 25 ? 'var(--err-text)' : 'var(--text-primary)' }}>{b.bailout_rate_pct.toFixed(1)}%</td>
                <td className="mono-num px-5 text-right font-semibold" style={{ color: b.open_cleanup_debt > 0 ? 'var(--err-text)' : 'var(--ok-text)' }}>{b.open_cleanup_debt}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <motion.div variants={STAGGER_CONTAINER} initial="hidden" animate="visible" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <motion.button
          variants={STAGGER_ITEM}
          type="button"
          onClick={() => onOpenDrilldown?.('line_stop_risk')}
          className="gf-card-interactive group p-4 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>Line-Stop Risk (&lt; 1.5 DOH)</span>
            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium opacity-75 group-hover:opacity-100" style={{ color: 'var(--apple-blue)' }}>
              View details <ArrowUpRight className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="kpi-num mt-1.5 text-[24px] font-semibold" style={{ color: 'var(--err-text)' }}>
            {(data.line_stop_radar || []).length} parts
          </div>
        </motion.button>
        <motion.button
          variants={STAGGER_ITEM}
          type="button"
          onClick={() => onOpenDrilldown?.('master_data_gaps')}
          className="gf-card-interactive group p-4 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>Master Data Hygiene Debt</span>
            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium opacity-75 group-hover:opacity-100" style={{ color: 'var(--apple-blue)' }}>
              View details <ArrowUpRight className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="kpi-num mt-1.5 text-[24px] font-semibold" style={{ color: 'var(--warn-text)' }}>
            {data.master_data_gaps_count ?? 0}
          </div>
        </motion.button>
        <motion.button
          variants={STAGGER_ITEM}
          type="button"
          onClick={() => onOpenDrilldown?.('agent_failsafe')}
          className="gf-card-interactive group p-4 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>Agent Interventions</span>
            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium opacity-75 group-hover:opacity-100" style={{ color: 'var(--apple-blue)' }}>
              View details <ArrowUpRight className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="kpi-num mt-1.5 text-[24px] font-semibold" style={{ color: 'var(--apple-blue)' }}>
            {data.agent_interventions_count ?? 0}
          </div>
        </motion.button>
      </motion.div>
      {msg && <div className={`gf-card px-4 py-3 text-[13px] font-medium ${msg.tone === 'ok' ? 'pill-ok' : 'pill-warn'}`}>{msg.text}</div>}
      <AnimatePresence mode="popLayout">
        {(data.escalated_decisions || []).length === 0 ? (
          <motion.div key="mrpc-empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="gf-card flex flex-col items-center p-14 text-center">
            <ShieldCheck className="mb-2 h-8 w-8" style={{ color: 'var(--ok-solid)' }} />
            <div className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>No Tier 2 escalations waiting</div>
            <div className="mt-1 text-[13px]" style={{ color: 'var(--text-muted)' }}>Use Simulate +15m to escalate a Tier 1 ticket here.</div>
          </motion.div>
        ) : (
          data.escalated_decisions.map((t) => (
            <motion.article
              layout
              key={t.exception_id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={SPRING_UI}
              className="gf-card flex flex-col gap-4 p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <CountdownTimer initialSeconds={t.window_seconds_remaining} label="Tier 2" />
                    {(t.missed_tiers || []).map((m) => (
                      <span key={m} className="pill-err rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                        Missed: {m}
                      </span>
                    ))}
                    <span className={`mono-num rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${t.doh < 1.5 ? 'pill-err' : 'pill-warn'}`}>
                      {t.doh.toFixed(1)} DOH
                    </span>
                    {t.hygiene_issue_type === 'GHOST_GROUP' && (
                      <span className="pill-warn rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                        <TermTooltip termKey="GHOST_GROUP" underline={false}>
                          Master Data Gap: Unassigned Owner
                        </TermTooltip>
                      </span>
                    )}
                    {t.hygiene_issue_type === 'WRONG_OWNER_BOUNCE' && (
                      <span className="pill-warn rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                        Bounced: Wrong Owner
                      </span>
                    )}
                  </div>
                  <h3 className="display-title text-[17px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {humanizeErrorType(t.error_type)} on {t.vendor_name} ({t.asn_number})
                  </h3>
                </div>
                <span className="mono-num text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  ${t.estimated_value.toLocaleString()}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button type="button" disabled={busyId === `a-${t.exception_id}`} onClick={() => doApprove(t.exception_id)} className="gf-btn-primary">
                  <span>Approve &amp; Update ERP</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setOverrideOpenId(overrideOpenId === t.exception_id ? null : t.exception_id)}
                  className="gf-btn-secondary"
                >
                  Reassign &amp; Set Routing Override
                </button>
                <button type="button" disabled={busyId === `ra-${t.exception_id}`} onClick={() => doReassign(t.exception_id, t.assigned_buyer_email)} className="gf-btn-secondary">
                  Quick Reassign
                </button>
                <button type="button" disabled={busyId === `r-${t.exception_id}`} onClick={() => doReject(t.exception_id)} className="gf-btn-danger-outline">
                  Reject
                </button>
              </div>

              {overrideOpenId === t.exception_id && (
                <div className="gf-subcard flex flex-col gap-3 p-4">
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                    <label className="min-w-0 space-y-1">
                      <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>Correct Buyer</span>
                      <select value={overrideBuyerEmail} onChange={(e) => setOverrideBuyerEmail(e.target.value)} className="gf-input !h-8 w-full min-w-0 truncate !text-[12.5px]">
                        {(data.buyers || []).map((b) => (
                          <option key={b.buyer_email} value={b.buyer_email}>{b.buyer_name} ({b.purch_group})</option>
                        ))}
                      </select>
                    </label>
                    <label className="min-w-0 space-y-1">
                      <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>Override Scope</span>
                      <select value={overrideScope} onChange={(e) => setOverrideScope(e.target.value)} className="gf-input !h-8 w-full min-w-0 truncate !text-[12.5px]">
                        <option value="PART_NUMBER">Part · {t.part_number}</option>
                        <option value="PURCH_GROUP">Group · {t.purch_group}</option>
                      </select>
                    </label>
                    <label className="flex items-end gap-2 pb-1.5 text-[12px]" style={{ color: 'var(--text-primary)' }}>
                      <input type="checkbox" checked={applyShadowRule} onChange={(e) => setApplyShadowRule(e.target.checked)} />
                      <span>Save Shadow Mapping for future trucks</span>
                    </label>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busyId === `ov-${t.exception_id}`}
                      onClick={() => doReassignAndOverride(t)}
                      className="gf-btn-primary !h-8 !text-[12px]"
                    >
                      {busyId === `ov-${t.exception_id}` ? 'Saving…' : 'Confirm Reassign & Override'}
                    </button>
                  </div>
                </div>
              )}
            </motion.article>
          ))
        )}
      </AnimatePresence>
    </div>
  );
}

/* ======================== 4. LOGISTICS MGR WORKSPACE ======================== */
export function LogisticsWorkspace({ data, tab, onRefresh, onOpenDrilldown }) {
  const [busyId, setBusyId] = useState(null);
  const [msg, setMsg] = useState(null);

  if (!data) {
    return <div className="gf-card p-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>Loading yard &amp; detention workspace…</div>;
  }

  if (tab === 'inbox') return <SimpleInboxList emails={data.inbox} />;

  const doQuarantine = async (excIds) => {
    if (!excIds.length) return;
    setBusyId(excIds[0]);
    setMsg(null);
    try {
      const res = await api.quarantinePallet(excIds[0]);
      setMsg({ tone: 'ok', text: res.message });
      await onRefresh();
    } catch (err) {
      setMsg({ tone: 'err', text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  if (tab === 'capacity') {
    const hm = data.shift_heatmap || { columns: [], max_cell: 1, rows: [] };
    return (
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="gf-card overflow-hidden">
          <div className="border-b px-5 py-3.5" style={{ borderColor: 'var(--hairline)' }}>
            <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>DEO Velocity (Inv/Hr)</h2>
          </div>
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="gf-th">
                <th className="px-5">Operator</th>
                <th className="px-4 text-right">Processed</th>
                <th className="px-4 text-right">Avg Sec</th>
                <th className="px-5 text-right"><TermTooltip termKey="INV_PER_HR">Inv/Hr</TermTooltip></th>
              </tr>
            </thead>
            <tbody>
              {(data.deo_capacity || []).map((d) => (
                <tr key={d.deo_name} className="gf-tr text-[13px]">
                  <td className="px-5 font-semibold" style={{ color: 'var(--text-primary)' }}>{d.deo_name}</td>
                  <td className="mono-num px-4 text-right" style={{ color: 'var(--text-secondary)' }}>{d.processed}</td>
                  <td className="mono-num px-4 text-right" style={{ color: 'var(--text-secondary)' }}>{d.avg_sec_per_inv}s</td>
                  <td className="mono-num px-5 text-right font-semibold" style={{ color: 'var(--ok-text)' }}>{d.inv_per_hr}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="gf-card p-5">
          <h2 className="mb-4 text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>Shift × Root Cause Heatmap</h2>
          <table className="w-full border-collapse text-center">
            <thead>
              <tr className="h-8 text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                <th className="text-left">Shift</th>
                {hm.columns.map((c) => <th key={c} className="px-1">{humanizeErrorType(c).split(' ')[0]}</th>)}
              </tr>
            </thead>
            <tbody>
              {hm.rows.map((r) => (
                <tr key={r.shift} className="h-12">
                  <td className="text-left text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>{humanizeShift(r.shift)}</td>
                  {r.cells.map((cell) => {
                    const ratio = cell.count / Math.max(1, hm.max_cell);
                    return (
                      <td key={cell.error_type} className="p-1">
                        <div
                          className="mono-num flex h-10 items-center justify-center rounded-[8px] text-[13px] font-semibold"
                          style={{
                            backgroundColor: cell.count === 0 ? 'var(--bg-subtle)' : ratio > 0.6 ? 'var(--err-bg)' : 'var(--warn-bg)',
                            color: cell.count === 0 ? 'var(--text-muted)' : ratio > 0.6 ? 'var(--err-text)' : 'var(--warn-text)',
                          }}
                        >
                          {cell.count}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <motion.div variants={STAGGER_CONTAINER} initial="hidden" animate="visible" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <motion.button
          variants={STAGGER_ITEM}
          type="button"
          onClick={() => onOpenDrilldown?.('detention_exposure')}
          className="gf-card-interactive group p-5 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>Active Yard Trucks</span>
            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium opacity-75 group-hover:opacity-100" style={{ color: 'var(--apple-blue)' }}>
              View details <ArrowUpRight className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="kpi-num mt-2 text-[28px] font-semibold" style={{ color: 'var(--text-primary)' }}>{data.telemetry?.active_trucks ?? 0}</div>
        </motion.button>
        <motion.button
          variants={STAGGER_ITEM}
          type="button"
          onClick={() => onOpenDrilldown?.('detention_exposure')}
          className="gf-card-interactive group p-5 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>Live Detention ($180/hr after 30m)</span>
            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium opacity-75 group-hover:opacity-100" style={{ color: 'var(--apple-blue)' }}>
              View details <ArrowUpRight className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="kpi-num mt-2 text-[28px] font-semibold" style={{ color: 'var(--err-text)' }}>${(data.telemetry?.total_detention_usd ?? 0).toLocaleString()}</div>
        </motion.button>
        <motion.div variants={STAGGER_ITEM} className="gf-card p-5">
          <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>Configured Hold Zone</div>
          <div className="mono-num mt-2 text-[20px] font-semibold" style={{ color: 'var(--text-primary)' }}>{data.telemetry?.quarantine_loc || 'SLOC-Q001'}</div>
        </motion.div>
      </motion.div>

      {msg && <div className="gf-card pill-ok px-4 py-3 text-[13px] font-medium">{msg.text}</div>}

      <section className="gf-card overflow-hidden">
        <div className="border-b px-5 py-3.5" style={{ borderColor: 'var(--hairline)' }}>
          <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>Yard Queue (Sorted by Wait Time)</h2>
        </div>
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="gf-th">
              <th className="px-5">Truck</th>
              <th className="px-4">Vendors</th>
              <th className="px-4 text-right">Wait</th>
              <th className="px-4 text-right">Detention</th>
              <th className="px-4">Status</th>
              <th className="px-5 text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {(data.yard_queue || []).map((t) => (
              <tr key={t.truck_number} className="gf-tr text-[13px]">
                <td className="mono-num px-5 font-semibold" style={{ color: 'var(--text-primary)' }}>{t.truck_number}</td>
                <td className="px-4" style={{ color: 'var(--text-secondary)' }}>{t.vendors.join(', ')}</td>
                <td className="mono-num px-4 text-right font-semibold" style={{ color: t.wait_mins > 30 ? 'var(--err-text)' : 'var(--warn-text)' }}>{t.wait_mins.toFixed(0)}m</td>
                <td className="mono-num px-4 text-right font-semibold" style={{ color: t.detention_cost_usd > 0 ? 'var(--err-text)' : 'var(--ok-text)' }}>${t.detention_cost_usd.toFixed(2)}</td>
                <td className="px-4">
                  <span className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-medium ${t.physically_quarantined ? 'pill-ok' : 'pill-warn'}`}>
                    {t.physically_quarantined ? 'Quarantined' : 'Waiting at Gate'}
                  </span>
                </td>
                <td className="px-5 text-right">
                  {t.can_quarantine && t.disputed_exception_ids.length > 0 ? (
                    <button
                      type="button"
                      disabled={busyId === t.disputed_exception_ids[0]}
                      onClick={() => doQuarantine(t.disputed_exception_ids)}
                      className="gf-btn-primary !h-8 !text-[12px]"
                    >
                      Provisional Gate-In (Quarantine)
                    </button>
                  ) : (
                    <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      {t.physically_quarantined ? 'Detention stopped' : 'Available at T+20m'}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

/* ======================== 5. SC HEAD WORKSPACE ======================== */
export function ScHeadWorkspace({ data, tab, onRefresh, onOpenConnector, onOpenDrilldown }) {
  const [reasonByExc, setReasonByExc] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [msg, setMsg] = useState(null);

  if (!data) {
    return <div className="gf-card p-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>Loading Supply Chain Head workspace…</div>;
  }

  if (tab === 'simulator') return <DecisionSimulator onApplied={onRefresh} />;

  if (tab === 'autopilot') {
    return (
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="gf-card p-6 space-y-4">
          <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>Autopilot Rules</h2>
          {(data.autopilot || []).map((p) => (
            <div key={p.policy_key} className="gf-subcard flex items-center justify-between gap-3 p-4">
              <div>
                <div className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>{p.name}</div>
                <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{p.description}</div>
              </div>
              <SpringToggle
                checked={p.enabled}
                size="sm"
                ariaLabel={p.name}
                onChange={async (next) => {
                  await api.patchAutopilotPolicies([{ policy_key: p.policy_key, enabled: next }]);
                  await onRefresh();
                }}
              />
            </div>
          ))}
        </section>

        <section className="gf-card p-6 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>Supplier Green Channel</h2>
            <button type="button" onClick={onOpenConnector} className="gf-btn-secondary !h-8 !text-[12px]">
              Open ERP Connector
            </button>
          </div>
          {(data.green_channel || []).map((s) => (
            <div key={s.vendor_name} className="gf-subcard flex items-center justify-between px-4 py-3">
              <span className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>{s.vendor_name}</span>
              <SpringToggle
                checked={s.green_channel_enabled}
                size="sm"
                ariaLabel={`Green Channel for ${s.vendor_name}`}
                onChange={async (next) => {
                  await api.toggleSupplierGreenChannel(s.vendor_name, next);
                  await onRefresh();
                }}
              />
            </div>
          ))}
        </section>
      </div>
    );
  }

  const doOverride = async (excId) => {
    const code = reasonByExc[excId] || 'LINE_STOP_EMERGENCY';
    setBusyId(excId);
    setMsg(null);
    try {
      const res = await api.tierApprove(excId, code);
      setMsg({ tone: 'ok', text: res.message });
      await onRefresh();
    } catch (err) {
      setMsg({ tone: 'err', text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* 4 Uniform Razor-Thin 1px Bordered Bento KPI Cards — Zero Edge Stripes */}
      <motion.div variants={STAGGER_CONTAINER} initial="hidden" animate="visible" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <motion.button
          variants={STAGGER_ITEM}
          type="button"
          onClick={() => onOpenDrilldown?.('line_stop_risk')}
          className="gf-card-interactive group flex flex-col justify-between gap-3 p-5 text-left"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="mono-num text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--text-muted)' }}>Line-Stop Risk</span>
            <ArrowUpRight className="h-3.5 w-3.5 opacity-60 transition-opacity group-hover:opacity-100" style={{ color: 'var(--bronze-bright)' }} />
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="kpi-num text-[30px] font-semibold" style={{ color: 'var(--text-primary)' }}>0.8 DOH</span>
            <span className="pill-err mono-num rounded-[3px] px-1.5 py-0.5 text-[9.5px] font-medium uppercase">
              [ CRITICAL: 0.8 DOH ]
            </span>
          </div>
          <div className="mono-num text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
            {data.line_stop_risk_count ?? 4} PARTS CRITICAL &lt; 1.5 DOH • LINE 1 AT RISK
          </div>
        </motion.button>

        <motion.button
          variants={STAGGER_ITEM}
          type="button"
          onClick={() => onOpenDrilldown?.('detention_exposure')}
          className="gf-card-interactive group flex flex-col justify-between gap-3 p-5 text-left"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="mono-num text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--text-muted)' }}>Detention Exposure</span>
            <ArrowUpRight className="h-3.5 w-3.5 opacity-60 transition-opacity group-hover:opacity-100" style={{ color: 'var(--bronze-bright)' }} />
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="kpi-num text-[30px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              ${(data.detention_exposure_usd ?? 0).toLocaleString()}
            </span>
            <span className="pill-warn mono-num rounded-[3px] px-1.5 py-0.5 text-[9.5px] font-medium uppercase">
              [ +$180/HR ACCRUAL ]
            </span>
          </div>
          <div className="mono-num text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
            LIVE YARD EXPOSURE • GRACE PERIOD 30M
          </div>
        </motion.button>

        <motion.button
          variants={STAGGER_ITEM}
          type="button"
          onClick={() => onOpenDrilldown?.('master_data_gaps')}
          className="gf-card-interactive group flex flex-col justify-between gap-3 p-5 text-left"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="mono-num text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--text-muted)' }}>Active Escalations</span>
            <ArrowUpRight className="h-3.5 w-3.5 opacity-60 transition-opacity group-hover:opacity-100" style={{ color: 'var(--bronze-bright)' }} />
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="kpi-num text-[26px] font-semibold" style={{ color: 'var(--text-primary)' }}>45m ESCALATION</span>
            <span className="pill-neutral mono-num rounded-[3px] px-1.5 py-0.5 text-[9.5px] font-medium uppercase">
              [ T1 → T2 → T3 ]
            </span>
          </div>
          <div className="mono-num text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
            {(data.final_escalations || []).length} IN TIER 3 • {data.master_data_gaps_count ?? 0} MASTER DATA GAPS
          </div>
        </motion.button>

        <motion.button
          variants={STAGGER_ITEM}
          type="button"
          onClick={() => onOpenDrilldown?.('agent_failsafe')}
          className="gf-card-interactive group flex flex-col justify-between gap-3 p-5 text-left"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="mono-num text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--text-muted)' }}>Agent Failsafe</span>
            <ArrowUpRight className="h-3.5 w-3.5 opacity-60 transition-opacity group-hover:opacity-100" style={{ color: 'var(--bronze-bright)' }} />
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="kpi-num text-[30px] font-semibold" style={{ color: 'var(--text-primary)' }}>94.2% FPY</span>
            <span className="pill-ok mono-num rounded-[3px] px-1.5 py-0.5 text-[9.5px] font-medium uppercase">
              [ {data.agent_interventions_count ?? 0} INTERVENTIONS ]
            </span>
          </div>
          <div className="mono-num text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
            T+45M AUTO-FAILSAFE • ACTIVE DELEGATIONS: {data.active_leave_delegations ?? 0}
          </div>
        </motion.button>
      </motion.div>

      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => onOpenDrilldown?.('master_data_gaps')}
          className="pill-warn mono-num rounded-[3px] px-2.5 py-1 text-[10.5px] font-medium uppercase transition-opacity hover:opacity-85"
        >
          <TermTooltip termKey="HYGIENE_DEBT" underline={false}>
            Master Data Gaps: {data.master_data_gaps_count ?? 0}
          </TermTooltip>
        </button>
        <span className="pill-neutral mono-num rounded-[3px] px-2.5 py-1 text-[10.5px] font-medium uppercase" style={{ color: 'var(--bronze-bright)' }}>
          <TermTooltip termKey="LEAVE_DELEGATION" underline={false}>
            Active Leave Delegations: {data.active_leave_delegations ?? 0}
          </TermTooltip>
        </span>
      </div>
      {msg && <div className={`rounded-[4px] px-4 py-2.5 text-[12.5px] font-medium ${msg.tone === 'ok' ? 'pill-ok' : 'pill-err'}`}>{msg.text}</div>}
      <AnimatePresence mode="popLayout">
        {(data.final_escalations || []).length === 0 ? (
          <motion.div key="sc-empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="gf-card flex flex-col items-center p-14 text-center">
            <ShieldCheck className="mb-2 h-7 w-7" style={{ color: 'var(--ok-bright)' }} />
            <div className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>No Tier 3 final escalations</div>
            <div className="mono-num mt-1 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>Use Simulate +15m to push an open ticket into the 30–45m executive window.</div>
          </motion.div>
        ) : (
          data.final_escalations.map((t) => (
            <motion.article
              layout
              key={t.exception_id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={SPRING_UI}
              className="gf-card flex flex-col gap-4 p-5 sm:p-6"
            >
              <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                {/* Left metadata + inline pills */}
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="pill-warn mono-num rounded-[3px] px-2 py-0.5 text-[10.5px] font-semibold uppercase">
                      TIER 3: SC HEAD
                    </span>
                    <CountdownTimer initialSeconds={t.window_seconds_remaining} label="Agent in" />
                    <span className={`mono-num rounded-[3px] px-2 py-0.5 text-[10.5px] font-semibold ${t.doh < 1.5 ? 'pill-err' : 'pill-warn'}`}>
                      {t.doh.toFixed(1)} DOH
                    </span>
                    {(t.missed_tiers || []).map((m) => (
                      <span key={m} className="pill-err mono-num rounded-[3px] px-2 py-0.5 text-[10px] font-medium uppercase">
                        Missed: {m}
                      </span>
                    ))}
                    {t.hygiene_issue_type === 'GHOST_GROUP' && (
                      <span className="pill-warn mono-num rounded-[3px] px-2 py-0.5 text-[10px] font-medium uppercase">
                        <TermTooltip termKey="GHOST_GROUP" underline={false}>
                          Master Data Gap: Unassigned Owner
                        </TermTooltip>
                      </span>
                    )}
                    {t.hygiene_issue_type === 'WRONG_OWNER_BOUNCE' && (
                      <span className="pill-warn mono-num rounded-[3px] px-2 py-0.5 text-[10px] font-medium uppercase">
                        Bounced: Wrong Owner
                      </span>
                    )}
                  </div>
                  <h3 className="display-title text-[17px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {humanizeErrorType(t.error_type)} on {t.vendor_name}
                  </h3>
                  <div className="mono-num flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                    <span>ASN: <strong style={{ color: 'var(--text-secondary)' }}>{t.asn_number}</strong></span>
                    <span>PART: <strong style={{ color: 'var(--text-secondary)' }}>{t.part_number}</strong></span>
                    <span>TRUCK: <strong style={{ color: 'var(--text-secondary)' }}>{t.truck_number}</strong></span>
                    <span>VALUE: <strong style={{ color: 'var(--bronze-bright)' }}>${t.estimated_value.toLocaleString()}</strong></span>
                  </div>
                </div>

                {/* Right-aligned fine wireframe action controls */}
                <div className="flex shrink-0 flex-wrap items-center gap-2 lg:justify-end">
                  <select
                    value={reasonByExc[t.exception_id] || 'LINE_STOP_EMERGENCY'}
                    onChange={(e) => setReasonByExc((p) => ({ ...p, [t.exception_id]: e.target.value }))}
                    className="gf-input !h-[34px] !text-[12px]"
                  >
                    {(data.override_reasons || []).map((r) => (
                      <option key={r.code} value={r.code}>{r.label}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={busyId === t.exception_id}
                    onClick={() => doOverride(t.exception_id)}
                    className="gf-btn-primary"
                  >
                    <span>{busyId === t.exception_id ? 'Overriding…' : 'Approve & Update ERP'}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="pill-err flex items-center gap-2 rounded-[4px] px-3.5 py-2 text-[12.5px] font-medium">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>{t.error_detail}</span>
              </div>
            </motion.article>
          ))
        )}
      </AnimatePresence>
    </div>
  );
}

/* ======================== 6. PLANT HEAD WORKSPACE ======================== */
export function PlantHeadWorkspace({ data, tab, days, onChangeDays, onOpenDrilldown }) {
  if (!data) {
    return <div className="gf-card p-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>Loading executive overview…</div>;
  }

  const m = data.macro_kpis || {};
  const series = data.trend_series || [];
  const totalDeptMins = Math.max(1, (data.department_attribution || []).reduce((acc, d) => acc + d.minutes, 0));

  if (tab === 'departments') {
    const scopeFallback = (name = '') => {
      const low = name.toLowerCase();
      if (low.includes('logistics')) return 'logistics';
      if (low.includes('mrp')) return 'mrp';
      return 'procurement';
    };
    return (
      <motion.div variants={STAGGER_CONTAINER} initial="hidden" animate="visible" className="flex flex-col gap-4">
        {(data.department_attribution || []).map((d) => {
          const pct = (d.minutes / totalDeptMins) * 100;
          const deptScope = d.scope || scopeFallback(d.department);
          const filledSegs = Math.max(1, Math.min(12, Math.round((pct / 100) * 12)));
          return (
            <motion.button
              variants={STAGGER_ITEM}
              key={d.department}
              type="button"
              onClick={() => onOpenDrilldown?.('department', deptScope)}
              className="gf-card-interactive group flex flex-col gap-4 p-6 text-left"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="mono-num text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--bronze)' }}>
                    Department Accountability Track
                  </div>
                  <div className="display-title mt-1 text-[20px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {d.department}
                  </div>
                  <div className="mt-0.5 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                    {d.subtitle || d.detail}
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <div className="kpi-num text-[28px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {d.minutes.toFixed(0)}{' '}
                      <span className="mono-num text-[11px] font-normal uppercase" style={{ color: 'var(--text-muted)' }}>min</span>
                    </div>
                    <div className="mono-num text-[10.5px]" style={{ color: 'var(--bronze-bright)' }}>
                      {pct.toFixed(1)}% OF TOTAL DELAY
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" style={{ color: 'var(--bronze-bright)' }} />
                </div>
              </div>

              {/* Delicate 12-segment horizontal track */}
              <div className="grid grid-cols-12 gap-1.5" aria-hidden="true">
                {Array.from({ length: 12 }).map((_, i) => (
                  <span
                    key={i}
                    className="h-1.5 rounded-[1px]"
                    style={{
                      backgroundColor:
                        i < filledSegs
                          ? i > 7
                            ? 'var(--err-solid)'
                            : 'var(--bronze)'
                          : 'var(--bg-subtle)',
                      border: '1px solid var(--hairline)',
                    }}
                  />
                ))}
              </div>

              {Array.isArray(d.metrics) && d.metrics.length > 0 && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {d.metrics.map((metric) => (
                    <div key={metric.label} className="gf-subcard px-3.5 py-2.5">
                      <div className="mono-num text-[10px] uppercase tracking-[0.05em]" style={{ color: 'var(--text-muted)' }}>{metric.label}</div>
                      <div className="mono-num mt-0.5 text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {metric.value}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </motion.button>
          );
        })}
      </motion.div>
    );
  }

  // Long-horizon FPY SVG trend with area gradient & endpoint highlight
  const w = 960;
  const h = 230;
  const padL = 40;
  const padR = 20;
  const padT = 18;
  const padB = 32;
  const inW = w - padL - padR;
  const inH = h - padT - padB;
  const computed = series.map((pt, i) => ({
    x: padL + (series.length > 1 ? (i / (series.length - 1)) * inW : inW / 2),
    y: padT + inH - (Number(pt.fpy_pct || 0) / 100) * inH,
    fpy: Number(pt.fpy_pct || 0),
    label: pt.label,
  }));
  const pts = computed.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath =
    computed.length > 1
      ? `M ${computed[0].x.toFixed(1)},${(padT + inH).toFixed(1)} L ${computed.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L ')} L ${computed[computed.length - 1].x.toFixed(1)},${(padT + inH).toFixed(1)} Z`
      : '';
  const lastPt = computed[computed.length - 1];
  const step = Math.max(1, Math.ceil(series.length / 10));

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => onOpenDrilldown?.('master_data_gaps')}
          className="pill-warn rounded-full px-3 py-1 text-[12px] font-medium transition-opacity hover:opacity-85"
        >
          <TermTooltip termKey="HYGIENE_DEBT" underline={false}>
            Master Data Gaps: {data.master_data_gaps_count ?? 0}
          </TermTooltip>
        </button>
        <span className="rounded-full px-3 py-1 text-[12px] font-medium" style={{ backgroundColor: 'rgba(0,113,227,0.12)', color: 'var(--apple-blue)' }}>
          <TermTooltip termKey="LEAVE_DELEGATION" underline={false}>
            Active Leave Delegations: {data.active_leave_delegations ?? 0}
          </TermTooltip>
        </span>
      </div>
      <motion.div variants={STAGGER_CONTAINER} initial="hidden" animate="visible" className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {[
          { label: 'Line-Stop Risk (< 1.5 DOH)', value: `${m.line_stop_risk_count ?? 0} parts`, tone: 'var(--err-text)', kpi: 'line_stop_risk' },
          { label: 'Total Detention Exposure', value: `$${(m.total_detention_exposure_usd ?? 0).toLocaleString()}`, tone: 'var(--warn-text)', kpi: 'detention_exposure' },
          { label: 'Agent Failsafe Rate', value: `${(m.agent_failsafe_rate_pct ?? 0).toFixed(1)}%`, tone: 'var(--apple-blue)', kpi: 'agent_failsafe' },
          { label: 'First-Pass Yield', value: `${(m.first_pass_yield_pct ?? 0).toFixed(1)}%`, tone: 'var(--ok-text)', kpi: 'line_stop_risk' },
        ].map((c) => (
          <motion.button
            variants={STAGGER_ITEM}
            key={c.label}
            type="button"
            onClick={() => onOpenDrilldown?.(c.kpi)}
            className="gf-card-interactive group p-5 text-left"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>{c.label}</span>
              <span className="inline-flex items-center gap-0.5 text-[11px] font-medium opacity-75 group-hover:opacity-100" style={{ color: 'var(--apple-blue)' }}>
                View <ArrowUpRight className="h-3.5 w-3.5" />
              </span>
            </div>
            <div className="kpi-num mt-2 text-[28px] font-semibold" style={{ color: c.tone }}>{c.value}</div>
          </motion.button>
        ))}
      </motion.div>

      <section className="gf-card p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="display-title text-[15.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>Long-Horizon First-Pass Yield Trend</h2>
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>Read-only executive rollup ({data.granularity} buckets)</p>
          </div>
          <SegmentedControl
            layoutId="plant-head-timeframe"
            size="sm"
            mono
            value={days}
            onChange={onChangeDays}
            options={[
              { value: 7, label: '7D' },
              { value: 14, label: '14D' },
              { value: 30, label: '30D' },
              { value: 90, label: '3M' },
              { value: 365, label: '1Y' },
              { value: 1825, label: '5Y' },
            ]}
          />
        </div>
        <svg viewBox={`0 0 ${w} ${h}`} className="h-[225px] w-full">
          <defs>
            <linearGradient id="plant-head-area-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--bronze)" stopOpacity="0.28" />
              <stop offset="100%" stopColor="var(--bronze)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 25, 50, 75, 100].map((pct) => {
            const y = padT + inH - (pct / 100) * inH;
            return (
              <g key={pct}>
                <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="var(--chart-grid)" strokeWidth="1" strokeDasharray={pct === 0 ? undefined : '2 4'} />
                <text x={padL - 8} y={y + 3.5} fill="var(--chart-tick)" fontSize="10" fontFamily="JetBrains Mono" textAnchor="end">{pct}%</text>
              </g>
            );
          })}
          <line x1={padL} y1={padT + inH - 0.55 * inH} x2={w - padR} y2={padT + inH - 0.55 * inH} stroke="var(--err-solid)" strokeOpacity="0.65" strokeDasharray="5 5" strokeWidth="1" />
          <text x={w - padR - 4} y={padT + inH - 0.55 * inH - 5} fill="var(--err-text)" fontSize="9" fontFamily="JetBrains Mono" textAnchor="end">1.5 DOH CRITICAL THRESHOLD</text>
          {areaPath && <path d={areaPath} fill="url(#plant-head-area-grad)" />}
          {pts && <polyline fill="none" stroke="var(--bronze)" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" points={pts} />}
          {lastPt && (
            <g>
              <circle cx={lastPt.x} cy={lastPt.y} r="6" fill="var(--bronze)" opacity="0.22" />
              <circle cx={lastPt.x} cy={lastPt.y} r="3" fill="var(--bronze-bright)" stroke="var(--bg-surface)" strokeWidth="1.5" />
            </g>
          )}
          {computed.map((pt, i) => {
            if (i % step !== 0 && i !== computed.length - 1) return null;
            return (
              <text key={pt.label + i} x={pt.x} y={h - 8} fill="var(--chart-tick)" fontSize="10" fontFamily="JetBrains Mono" textAnchor="middle">{pt.label}</text>
            );
          })}
        </svg>
      </section>
    </div>
  );
}
