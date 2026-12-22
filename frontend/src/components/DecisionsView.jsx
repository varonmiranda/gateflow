import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, AlertTriangle, ShieldCheck, Zap, ArrowRight } from 'lucide-react';
import { api } from '../api';
import { humanizeAuditAction } from '../utils/format';
import { TermTooltip } from './TermTooltip';
import { SegmentedControl, SpringToggle, UnderlineTabs, SPRING_UI } from './MotionPrimitives';

const ROLE_FILTERS = [
  { value: 'ALL', label: 'All' },
  { value: 'DEO', label: 'DEO' },
  { value: 'BUYER', label: 'Buyer' },
  { value: 'MRP', label: 'MRP' },
  { value: 'GATE_MGR', label: 'Gate' },
  { value: 'PROC_MGR', label: 'Proc' },
  { value: 'SC_HEAD', label: 'SC Head' },
];

/**
 * Compact 14-day DOH runway projection SVG (pure SVG, zero layout shift).
 */
function DohRunwayChart({ currentDoh = 2.0, openQty = 0, invoicedQty = 0 }) {
  const w = 220;
  const h = 76;
  const padL = 6;
  const padR = 6;
  const padT = 8;
  const padB = 16;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const baseDoh = Math.max(0.2, Math.min(8, Number(currentDoh) || 1.2));
  const boost = invoicedQty > 0 ? Math.min(4.2, Math.max(1.2, (invoicedQty / Math.max(50, invoicedQty)) * 2.8)) : 2.0;

  // 14 points: 0..3 dips without release; 4..13 stabilizes if approved
  const ptsUnresolved = [];
  const ptsResolved = [];
  for (let i = 0; i < 14; i++) {
    const dip = Math.max(0, baseDoh - i * 0.34);
    const recover = i < 2 ? Math.max(0.15, baseDoh - i * 0.18) : Math.min(6.5, baseDoh + boost * Math.exp(-(i - 2) * 0.08));
    ptsUnresolved.push(dip);
    ptsResolved.push(recover);
  }
  const maxY = Math.max(4.5, ...ptsResolved, baseDoh + 1);
  const thresholdY = padT + innerH - (1.5 / maxY) * innerH;

  const toPath = (arr) =>
    arr
      .map((val, idx) => {
        const x = padL + (idx / 13) * innerW;
        const y = padT + innerH - (val / maxY) * innerH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  const critical = baseDoh < 1.5;
  const strokeColor = critical ? 'var(--err-solid)' : baseDoh < 3 ? 'var(--warn-solid)' : 'var(--ok-solid)';

  return (
    <div className="gf-subcard flex flex-col justify-between p-3">
      <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
        <TermTooltip termKey="DOH">
          <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
            14-day DOH runway
          </span>
        </TermTooltip>
        <span
          className="mono-num font-semibold"
          style={{ color: critical ? 'var(--err-text)' : 'var(--ok-text)' }}
        >
          {baseDoh.toFixed(1)} DOH
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-[68px] w-full">
        {/* 1.5 DOH critical threshold line */}
        <line
          x1={padL}
          y1={thresholdY}
          x2={w - padR}
          y2={thresholdY}
          stroke="var(--err-solid)"
          strokeWidth="1"
          strokeDasharray="3 3"
          strokeOpacity="0.55"
        />
        {/* Hold/unreleased trajectory */}
        <polyline
          fill="none"
          stroke={strokeColor}
          strokeWidth="1.6"
          strokeDasharray="3 2"
          strokeOpacity="0.65"
          points={toPath(ptsUnresolved)}
        />
        {/* Approved trajectory */}
        <polyline
          fill="none"
          stroke="var(--ok-solid)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={toPath(ptsResolved)}
        />
        <text x={padL} y={h - 3} fill="var(--text-muted)" fontSize="9" fontFamily="Inter">
          Today
        </text>
        <text x={w - padR} y={h - 3} fill="var(--text-muted)" fontSize="9" fontFamily="Inter" textAnchor="end">
          Day 14
        </text>
        <text
          x={w - padR}
          y={Math.min(h - 14, thresholdY + 9.5)}
          fill="var(--err-text)"
          fontSize="8"
          fontFamily="Inter"
          textAnchor="end"
        >
          1.5 DOH min
        </text>
      </svg>
      <div className="mt-0.5 flex items-center justify-between text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
        <span>Open: <strong className="mono-num" style={{ color: openQty === 0 ? 'var(--err-text)' : 'var(--text-primary)' }}>{Number(openQty).toLocaleString()}</strong></span>
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--ok-solid)' }} />
          With approval
        </span>
      </div>
    </div>
  );
}

/**
 * Right-rail live Policy Simulator card inside Decisions Home.
 */
function PolicySimulatorCard({ autopilotData, onRefresh }) {
  const [targetSla, setTargetSla] = useState(14);
  const [quarantineThreshold, setQuarantineThreshold] = useState(8);
  const [greenChannel, setGreenChannel] = useState(true);
  const [autoEscalateDoh, setAutoEscalateDoh] = useState(true);
  const [sim, setSim] = useState(null);
  const [applying, setApplying] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const escPolicy = autopilotData?.policies?.find((p) => p.policy_key === 'auto_escalate_line_risk');
    if (escPolicy && typeof escPolicy.enabled === 'boolean') {
      setAutoEscalateDoh(escPolicy.enabled);
    }
    const quarPolicy = autopilotData?.policies?.find((p) => p.policy_key === 'auto_quarantine_milkrun');
    if (quarPolicy?.thresholds?.min_clean_invoices) {
      setQuarantineThreshold(Number(quarPolicy.thresholds.min_clean_invoices));
    }
  }, [autopilotData?.policies]);

  useEffect(() => {
    let active = true;
    api
      .simulatePolicy({
        target_buyer_sla_mins: targetSla,
        enable_top_green_channel: greenChannel,
        night_shift_rebalance: autoEscalateDoh,
      })
      .then((res) => {
        if (active) setSim(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [targetSla, greenChannel, autoEscalateDoh]);

  const handleApply = async () => {
    setApplying(true);
    setNotice('');
    try {
      const [simRes] = await Promise.all([
        api.applySimulatedPolicy({
          target_buyer_sla_mins: targetSla,
          enable_top_green_channel: greenChannel,
          night_shift_rebalance: autoEscalateDoh,
        }),
        api.patchAutopilotPolicies([
          { policy_key: 'auto_escalate_line_risk', enabled: autoEscalateDoh },
          {
            policy_key: 'auto_quarantine_milkrun',
            thresholds: { min_clean_invoices: quarantineThreshold },
          },
        ]),
      ]);
      setNotice(simRes.message || 'Active policy applied to plant.');
      if (onRefresh) await onRefresh({ silent: true });
    } catch (err) {
      setNotice(err.message);
    } finally {
      setApplying(false);
    }
  };

  const cvp = sim?.current_vs_projected;

  return (
    <aside className="gf-card flex flex-col gap-5 p-6 lg:sticky lg:top-6">
      <div>
        <h2 className="display-title text-[16px] font-semibold" style={{ color: 'var(--text-primary)' }}>
          Policy Simulator
        </h2>
        <p className="mt-1 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
          Tune live guardrails and preview regression-projected impact.
        </p>
      </div>

      {/* macOS-style Sliders */}
      <div className="space-y-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[13px]">
            <label htmlFor="home-sla-slider" className="font-medium" style={{ color: 'var(--text-primary)' }}>
              <TermTooltip termKey="AVG_BUYER_SLA">Buyer SLA Limit</TermTooltip>
            </label>
            <span className="mono-num text-[12.5px] font-semibold" style={{ color: 'var(--apple-blue)' }}>
              {targetSla} min
            </span>
          </div>
          <input
            id="home-sla-slider"
            type="range"
            min={5}
            max={40}
            step={1}
            value={targetSla}
            onChange={(e) => setTargetSla(Number(e.target.value))}
            className="gf-slider"
          />
          <div className="mono-num flex justify-between text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
            <span>5m</span>
            <span>20m benchmark</span>
            <span>40m</span>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-[13px]">
            <label htmlFor="home-quar-slider" className="font-medium" style={{ color: 'var(--text-primary)' }}>
              <TermTooltip termKey="PROVISIONAL_QUARANTINE">Auto-Quarantine Threshold</TermTooltip>
            </label>
            <span className="mono-num text-[12.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              {quarantineThreshold} clean inv
            </span>
          </div>
          <input
            id="home-quar-slider"
            type="range"
            min={3}
            max={12}
            step={1}
            value={quarantineThreshold}
            onChange={(e) => setQuarantineThreshold(Number(e.target.value))}
            className="gf-slider"
          />
          <div className="mono-num flex justify-between text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
            <span>3 inv</span>
            <span>Milk-run split</span>
            <span>12 inv</span>
          </div>
        </div>
      </div>

      {/* Green Spring Toggle Switches */}
      <div className="space-y-2.5">
        <div className="gf-subcard flex items-center justify-between gap-3 px-3.5 py-3">
          <div className="min-w-0">
            <div className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
              Green Channel Priority
            </div>
            <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              Fast-track 95%+ clean suppliers
            </div>
          </div>
          <SpringToggle
            checked={greenChannel}
            onChange={setGreenChannel}
            ariaLabel="Green Channel Priority"
          />
        </div>

        <div className="gf-subcard flex items-center justify-between gap-3 px-3.5 py-3">
          <div className="min-w-0">
            <div className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
              Auto-Escalate &lt; 1.5 DOH
            </div>
            <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              Route critical shortages to leadership
            </div>
          </div>
          <SpringToggle
            checked={autoEscalateDoh}
            onChange={setAutoEscalateDoh}
            ariaLabel="Auto-Escalate below 1.5 DOH"
          />
        </div>
      </div>

      {/* Live Projected Impact Readout */}
      <div className="gf-subcard space-y-3 p-4">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
            Projected monthly savings
          </span>
          <span className="kpi-num text-[24px] font-semibold" style={{ color: 'var(--ok-text)' }}>
            ${(sim?.monthly_savings_usd ?? 0).toLocaleString()}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 border-t pt-3" style={{ borderColor: 'var(--hairline)' }}>
          <div>
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Turnaround</div>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span className="mono-num text-[12px] line-through" style={{ color: 'var(--text-muted)' }}>
                {cvp ? `${cvp.avg_turnaround_mins.current.toFixed(1)}m` : '—'}
              </span>
              <span className="mono-num text-[14px] font-semibold" style={{ color: 'var(--ok-text)' }}>
                {cvp ? `${cvp.avg_turnaround_mins.projected.toFixed(1)}m` : '—'}
              </span>
            </div>
          </div>
          <div>
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>First-Pass Yield</div>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span className="mono-num text-[12px] line-through" style={{ color: 'var(--text-muted)' }}>
                {cvp ? `${cvp.fpy_pct.current.toFixed(1)}%` : '—'}
              </span>
              <span className="mono-num text-[14px] font-semibold" style={{ color: 'var(--ok-text)' }}>
                {cvp ? `${cvp.fpy_pct.projected.toFixed(1)}%` : '—'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {notice && (
        <div className="pill-ok flex items-center gap-2 rounded-[10px] px-3 py-2 text-[12px] font-medium">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <button
        type="button"
        disabled={applying}
        onClick={handleApply}
        className="gf-btn-primary w-full"
      >
        <span>{applying ? 'Applying policy…' : 'Apply Active Policy to Plant'}</span>
        <ArrowRight className="h-4 w-4" />
      </button>
    </aside>
  );
}

export function DecisionsView({
  data,
  scMetrics,
  autopilotData,
  roleFilter,
  onChangeRole,
  onRefresh,
  activeTab,
  onChangeTab,
}) {
  const [busyId, setBusyId] = useState(null);
  const [feedback, setFeedback] = useState(null);

  if (!data) {
    return (
      <div className="gf-card p-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
        Loading ranked decisions…
      </div>
    );
  }

  const { summary = {}, action_required = [], pre_gate = [], autopilot_log = [] } = data;
  const kpiMap = Object.fromEntries((scMetrics?.kpis || []).map((k) => [k.id, k]));

  const homeKpis = [
    {
      label: 'Gate-to-GRN Cycle',
      tip: 'GATE_TO_GRN',
      value: kpiMap.gate_to_grn?.display || '—',
      delta: kpiMap.gate_to_grn?.delta_label || 'vs. 7d',
      good: kpiMap.gate_to_grn?.is_good ?? true,
    },
    {
      label: 'Truck Turnaround',
      tip: 'TRUCK_TAT',
      value: kpiMap.truck_turnaround?.display || '—',
      delta: kpiMap.truck_turnaround?.delta_label || 'vs. 7d',
      good: kpiMap.truck_turnaround?.is_good ?? true,
    },
    {
      label: 'First-Pass Yield',
      tip: 'ASN_FPY',
      value: kpiMap.asn_fpy?.display || '—',
      delta: kpiMap.asn_fpy?.delta_label || 'vs. 7d',
      good: kpiMap.asn_fpy?.is_good ?? true,
    },
    {
      label: 'Detention Risk',
      tip: 'DETENTION_RISK',
      value: `$${(summary.detention_per_hr_usd ?? 0).toLocaleString()}/hr`,
      delta: `$${(summary.value_at_stake_usd ?? 0).toLocaleString()} held`,
      good: (summary.detention_per_hr_usd ?? 0) === 0,
    },
    {
      label: 'Autopilot Savings',
      tip: 'AUTOPILOT_SAVINGS',
      value: `$${(autopilotData?.savings?.dollars_saved_week ?? 0).toLocaleString()}`,
      delta: `${summary.auto_resolved_today ?? 0} auto-cleared`,
      good: true,
    },
  ];

  const runCardAction = async (cardKey, actionObj) => {
    setBusyId(cardKey);
    setFeedback(null);
    try {
      const res = await api.postActionUrl(actionObj.endpoint, actionObj.payload || {});
      const cleanMsg = String(res.message || `Executed: ${actionObj.label}`)
        .replace(/^PROC_MGR_APPROVED:\s*/i, 'Approved by Procurement Manager: ')
        .replace(/^SC_HEAD_OVERRIDE:\s*/i, 'Executive override cleared: ')
        .replace(/\bGRN\b/g, 'receiving');
      setFeedback({
        tone: 'ok',
        message: cleanMsg,
      });
      await onRefresh({ silent: true });
    } catch (err) {
      setFeedback({ tone: 'err', message: err.message });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* 5 Calm Elevated KPI Cards */}
      <section className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        {homeKpis.map((k) => (
          <div key={k.label} className="gf-card flex flex-col justify-between p-5">
            <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
              <TermTooltip termKey={k.tip}>{k.label}</TermTooltip>
            </div>
            <div className="kpi-num mt-2.5 text-[26px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              {k.value}
            </div>
            <div className="mt-2">
              <span
                className={`mono-num inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
                  k.good ? 'pill-ok' : 'pill-err'
                }`}
              >
                {k.delta}
              </span>
            </div>
          </div>
        ))}
      </section>

      <AnimatePresence initial={false}>
        {feedback && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4 }}
            transition={SPRING_UI}
            className={`gf-card flex items-center gap-2.5 px-4 py-3 text-[13px] font-medium ${
              feedback.tone === 'ok' ? 'pill-ok' : 'pill-err'
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{feedback.message}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main 2-Column Executive Split: 65% Decision Cards / 35% Policy Simulator */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        {/* Left Column (65% ≈ 8/12) */}
        <div className="flex flex-col gap-4 lg:col-span-8">
          {/* Tabs + Sliding Role Segmented Control */}
          <div
            className="flex flex-wrap items-center justify-between gap-3 border-b"
            style={{ borderColor: 'var(--hairline)' }}
          >
            <UnderlineTabs
              layoutId="decisions-subtabs"
              value={activeTab}
              onChange={onChangeTab}
              tabs={[
                { id: 'action', label: `Action required (${action_required.length})` },
                { id: 'pre_gate', label: `Prevent jams (${pre_gate.length})` },
                { id: 'autopilot', label: `Autopilot log (${autopilot_log.length})` },
              ]}
            />
            <div className="overflow-x-auto pb-2">
              <SegmentedControl
                layoutId="decisions-role-filter"
                size="sm"
                options={ROLE_FILTERS}
                value={roleFilter}
                onChange={onChangeRole}
              />
            </div>
          </div>

          {/* TAB 1: Ranked Decision Cards with smooth collapse/exit spring */}
          {activeTab === 'action' && (
            <div className="flex flex-col gap-4">
              {action_required.length === 0 ? (
                <motion.div
                  initial={{ opacity: 0, scale: 0.98 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={SPRING_UI}
                  className="gf-card flex flex-col items-center justify-center px-6 py-16 text-center"
                >
                  <ShieldCheck className="mb-2.5 h-8 w-8" style={{ color: 'var(--ok-solid)' }} />
                  <div className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    All caught up
                  </div>
                  <div className="mt-1 text-[13px]" style={{ color: 'var(--text-muted)' }}>
                    No urgent gate decisions waiting for this role.
                  </div>
                </motion.div>
              ) : (
                <AnimatePresence mode="popLayout">
                  {action_required.map((card) => {
                    const ev = card.evidence || {};
                    const dohVal = Number(ev.doh_days ?? ev.dos_days ?? 0);
                    const criticalDoh = dohVal < 1.5;
                    const highUrgency = card.urgency_score >= 70 || criticalDoh;

                    return (
                      <motion.article
                        layout
                        key={card.id}
                        initial={{ opacity: 0, y: 10, scale: 0.99 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.96, y: -6 }}
                        transition={SPRING_UI}
                        className="gf-card flex flex-col gap-5 p-6"
                      >
                        {/* Header */}
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`mono-num inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                  criticalDoh ? 'pill-err' : dohVal < 3 ? 'pill-warn' : 'pill-ok'
                                }`}
                              >
                                <TermTooltip termKey="DOH" underline={false}>
                                  {dohVal.toFixed(1)} DOH
                                </TermTooltip>
                              </span>
                              <span
                                className={`mono-num inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                                  highUrgency ? 'pill-err' : 'pill-warn'
                                }`}
                              >
                                Urgency {card.urgency_score}
                              </span>
                              <span className="pill-neutral rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                                {card.category === 'POLICY_ESCALATION' ? 'Policy escalation' : 'Gate block'}
                              </span>
                            </div>
                            <h3 className="display-title text-[17px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                              {card.headline}
                            </h3>
                          </div>
                          <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                            Owner: <strong className="font-medium" style={{ color: 'var(--text-secondary)' }}>{ev.buyer}</strong>
                          </span>
                        </div>

                        {/* Stakes Callout */}
                        <div
                          className={`flex items-center gap-2.5 rounded-[10px] px-3.5 py-2.5 text-[13px] font-medium ${
                            highUrgency ? 'pill-err' : 'pill-warn'
                          }`}
                        >
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          <span>{card.stakes_summary}</span>
                        </div>

                        {/* Clean 2-Column Split: ERP Delta Summary + 14-day DOH Runway Mini-Chart */}
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div className="gf-subcard grid grid-cols-2 gap-x-4 gap-y-2.5 p-3.5">
                            <div>
                              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Invoiced qty</div>
                              <div className="mono-num text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                                {Number(ev.invoiced_qty).toLocaleString()} EA
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Open schedule qty</div>
                              <div
                                className="mono-num text-[14px] font-semibold"
                                style={{ color: ev.open_qty === 0 ? 'var(--err-text)' : 'var(--ok-text)' }}
                              >
                                {Number(ev.open_qty).toLocaleString()} EA
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>MRP demand</div>
                              <div className="mono-num text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                                {Number(ev.mrp_demand_qty).toLocaleString()} EA
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Truck wait</div>
                              <div className="mono-num text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                                {ev.age_mins.toFixed(0)} min
                              </div>
                            </div>
                          </div>

                          <DohRunwayChart
                            currentDoh={dohVal}
                            openQty={ev.open_qty}
                            invoicedQty={ev.invoiced_qty}
                          />
                        </div>

                        {/* Actions Footer */}
                        <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <button
                              type="button"
                              disabled={busyId === `${card.id}-rec`}
                              onClick={() => runCardAction(`${card.id}-rec`, card.recommended_action)}
                              className="gf-btn-primary"
                            >
                              <span>
                                {busyId === `${card.id}-rec` ? 'Updating ERP…' : 'Approve & Update ERP'}
                              </span>
                              <ArrowRight className="h-4 w-4" />
                            </button>
                            {card.alternative_action && (
                              <button
                                type="button"
                                disabled={busyId === `${card.id}-alt`}
                                onClick={() => runCardAction(`${card.id}-alt`, card.alternative_action)}
                                className="gf-btn-secondary"
                              >
                                {card.alternative_action.label}
                              </button>
                            )}
                          </div>
                          <span className="max-w-[280px] text-[12px]" style={{ color: 'var(--text-muted)' }}>
                            {card.recommended_action.confidence_reason}
                          </span>
                        </div>
                      </motion.article>
                    );
                  })}
                </AnimatePresence>
              )}
            </div>
          )}

          {/* TAB 2: Pre-Gate Prevention */}
          {activeTab === 'pre_gate' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {pre_gate.map((card) => {
                const dohVal = Number(card.evidence.doh_days ?? card.evidence.dos_days ?? 0);
                return (
                  <article key={card.id} className="gf-card flex flex-col justify-between gap-4 p-5">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className={`mono-num rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${dohVal < 1.5 ? 'pill-err' : 'pill-warn'}`}>
                          {dohVal.toFixed(1)} DOH
                        </span>
                        <span className="mono-num text-[12px]" style={{ color: 'var(--text-muted)' }}>
                          {card.evidence.commitment}
                        </span>
                      </div>
                      <h3 className="mt-2.5 text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {card.headline}
                      </h3>
                      <p className="mt-1 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                        {card.stakes_summary}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-3 border-t pt-3" style={{ borderColor: 'var(--hairline)' }}>
                      <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                        Owner: {card.evidence.buyer}
                      </span>
                      <button
                        type="button"
                        disabled={busyId === card.id}
                        onClick={() => runCardAction(card.id, card.recommended_action)}
                        className="gf-btn-secondary !h-8 !text-[12px]"
                      >
                        {card.recommended_action.label}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* TAB 3: Autopilot Log */}
          {activeTab === 'autopilot' && (
            <div className="gf-card overflow-hidden">
              {autopilot_log.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                  <Zap className="mb-2 h-7 w-7" style={{ color: 'var(--text-muted)' }} />
                  <div className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    No automated actions yet
                  </div>
                  <div className="mt-1 text-[13px]" style={{ color: 'var(--text-muted)' }}>
                    Enable a rule in Autopilot &amp; Policies and run Autopilot to see live logs here.
                  </div>
                </div>
              ) : (
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="gf-th">
                      <th className="px-4">Time</th>
                      <th className="px-4">Action</th>
                      <th className="px-4">Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {autopilot_log.map((row) => (
                      <tr key={row.id} className="gf-tr text-[13px]">
                        <td className="mono-num px-4 text-[12px] whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                          {new Date(row.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                        </td>
                        <td className="px-4 whitespace-nowrap">
                          <span className="pill-ok rounded-full px-2.5 py-0.5 text-[12px] font-medium">
                            {humanizeAuditAction(row.action)}
                          </span>
                        </td>
                        <td className="mono-num px-4 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                          {row.payload?.asn_number || row.payload?.truck_number || '—'}
                          {row.payload?.estimated_value ? ` · $${row.payload.estimated_value.toLocaleString()}` : ''}
                          {row.payload?.doh_days !== undefined ? ` · ${row.payload.doh_days} DOH` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>

        {/* Right Column (35% ≈ 4/12): Live Policy Simulator Card */}
        <div className="lg:col-span-4">
          <PolicySimulatorCard autopilotData={autopilotData} onRefresh={onRefresh} />
        </div>
      </div>
    </div>
  );
}
