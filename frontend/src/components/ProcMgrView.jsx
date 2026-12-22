import { useState } from 'react';
import { api } from '../api';
import { TermTooltip } from './TermTooltip';
import { humanizeErrorType } from '../utils/format';
import { SpringToggle } from './MotionPrimitives';

export function ProcMgrView({ data, onRefresh }) {
  const [busyId, setBusyId] = useState(null);
  const [togglingVendor, setTogglingVendor] = useState(null);
  const [feedback, setFeedback] = useState(null);

  if (!data) {
    return (
      <div className="gf-card p-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
        Loading procurement manager workspace...
      </div>
    );
  }

  const {
    telemetry = {},
    mid_tier_queue = [],
    buyer_clearance_timeline = [],
    suppliers_at_risk = [],
    green_channel_viable = [],
    buyers = [],
  } = data;

  const maxBuyerMins = Math.max(35, ...buyer_clearance_timeline.map((b) => b.avg_clearance_mins), 50);
  const slaLinePct = Math.min(92, (20 / maxBuyerMins) * 100);

  const handleApprove = async (excId) => {
    setBusyId(`app-${excId}`);
    setFeedback(null);
    try {
      const res = await api.procApproveException(excId);
      setFeedback({ tone: 'ok', text: res.message });
      await onRefresh({ silent: true });
    } catch (err) {
      setFeedback({ tone: 'err', text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  const handleReassign = async (excId, currentEmail) => {
    if (!buyers.length) return;
    const idx = buyers.findIndex((b) => b.buyer_email === currentEmail);
    const nextBuyer = buyers[(idx + 1) % buyers.length];
    setBusyId(`rea-${excId}`);
    setFeedback(null);
    try {
      const res = await api.reassignExceptionBuyer(excId, nextBuyer.buyer_email);
      setFeedback({ tone: 'warn', text: res.message });
      await onRefresh({ silent: true });
    } catch (err) {
      setFeedback({ tone: 'err', text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleGreen = async (vendorName, nextVal) => {
    setTogglingVendor(vendorName);
    try {
      await api.toggleSupplierGreenChannel(vendorName, nextVal);
      await onRefresh({ silent: true });
    } finally {
      setTogglingVendor(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {[
          { label: 'Buyer SLA breaches', tip: 'SLA_BREACHES', value: telemetry.buyer_sla_breaches ?? 0, color: 'var(--err-text)' },
          { label: 'Mid-tier escalations', tip: 'MID_TIER_ESC', value: telemetry.mid_tier_escalations ?? 0, color: 'var(--warn-text)' },
          { label: 'Suppliers at risk', tip: 'RISK_RATE', value: telemetry.suppliers_at_risk_count ?? 0, color: 'var(--err-text)' },
          { label: 'Green Channel eligible', tip: 'GREEN_CHANNEL_SHARE', value: telemetry.green_channel_eligible ?? 0, color: 'var(--ok-text)' },
        ].map((c) => (
          <div key={c.label} className="gf-card px-4 py-3.5">
            <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
              <TermTooltip termKey={c.tip}>{c.label}</TermTooltip>
            </div>
            <div className="mono-num mt-1.5 text-[24px] font-semibold" style={{ color: c.color }}>
              {c.value}
            </div>
          </div>
        ))}
      </div>

      {feedback && (
        <div className={`gf-card px-4 py-3 text-[13px] ${feedback.tone === 'ok' ? 'pill-ok' : feedback.tone === 'warn' ? 'pill-warn' : 'pill-err'}`}>
          {feedback.text}
        </div>
      )}

      {/* Mid-Tier Escalation Queue */}
      <section className="gf-card overflow-hidden">
        <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--border-color)' }}>
          <div>
            <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Mid-tier escalation queue
            </h2>
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              Exceptions between $10k and $50k or waiting past the 20-minute SLA
            </p>
          </div>
          <span className="pill-warn rounded-full px-2.5 py-0.5 text-[12px] font-medium">
            {mid_tier_queue.length} pending
          </span>
        </div>

        {mid_tier_queue.length === 0 ? (
          <div className="px-4 py-10 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
            No mid-tier or SLA-breached escalations pending.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="gf-th">
                  <th className="px-4">Shipment</th>
                  <th className="px-4">Supplier</th>
                  <th className="px-4">Root cause</th>
                  <th className="px-4 text-right">Value</th>
                  <th className="px-4 text-right">Age</th>
                  <th className="px-4">Assigned buyer</th>
                  <th className="px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {mid_tier_queue.map((row) => (
                  <tr key={row.exception_id} className="gf-tr text-[13px]">
                    <td className="mono-num px-4 font-medium whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>
                      {row.asn_number}
                    </td>
                    <td className="px-4 whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                      {row.vendor_name}
                    </td>
                    <td className="px-4 whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                      {humanizeErrorType(row.error_type)}
                    </td>
                    <td className="mono-num px-4 text-right font-semibold" style={{ color: 'var(--text-primary)' }}>
                      ${row.estimated_value.toLocaleString()}
                    </td>
                    <td className="mono-num px-4 text-right font-medium" style={{ color: row.sla_breached ? 'var(--err-text)' : 'var(--warn-text)' }}>
                      {row.age_mins.toFixed(0)}m
                    </td>
                    <td className="px-4 whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                      {row.buyer_name}
                    </td>
                    <td className="px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === `app-${row.exception_id}`}
                          onClick={() => handleApprove(row.exception_id)}
                          className="gf-btn-primary !h-8 !text-[12px]"
                        >
                          Approve &amp; update
                        </button>
                        <button
                          type="button"
                          disabled={busyId === `rea-${row.exception_id}`}
                          onClick={() => handleReassign(row.exception_id, row.assigned_buyer_email)}
                          className="gf-btn-secondary !h-8 !text-[12px]"
                        >
                          Reassign
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Buyer Clearance & Accountability */}
      <section className="gf-card overflow-hidden">
        <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--border-color)' }}>
          <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            <TermTooltip termKey="BUYER_TIMELINE_HEADER">Buyer clearance &amp; accountability</TermTooltip>
          </h2>
          <span className="pill-neutral rounded-full px-2.5 py-0.5 text-[12px] font-medium">
            <TermTooltip termKey="AXIS_SLA_TARGET_20M" underline={false}>Target: 20m SLA</TermTooltip>
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="gf-th">
                <th className="px-4"><TermTooltip termKey="PURCH_GROUP">Buyer</TermTooltip></th>
                <th className="px-4 text-right"><TermTooltip termKey="BAILOUT_COUNT">Bailouts</TermTooltip></th>
                <th className="px-4 text-right"><TermTooltip termKey="BAILOUT_RATE">Bailout rate</TermTooltip></th>
                <th className="px-4 text-right"><TermTooltip termKey="CLEANUP_DEBT">Cleanup debt</TermTooltip></th>
                <th className="px-4 text-right"><TermTooltip termKey="AVG_BUYER_SLA">Avg time</TermTooltip></th>
                <th className="w-[34%] px-4"><TermTooltip termKey="AXIS_CLEARANCE_MINS">Clearance vs. 20m SLA</TermTooltip></th>
              </tr>
            </thead>
            <tbody>
              {buyer_clearance_timeline.map((b) => {
                const widthPct = Math.min(100, (b.avg_clearance_mins / maxBuyerMins) * 100);
                const color = b.avg_clearance_mins <= 20 ? '#059669' : b.avg_clearance_mins <= 30 ? '#D97706' : '#DC2626';
                const totalBuyerExc = b.resolved_count + b.currently_pending_count;
                const bailoutRate = totalBuyerExc > 0 ? (b.resolved_count / totalBuyerExc) * 100 : 0;
                const cleanupDebt = b.currently_pending_count + (b.avg_clearance_mins > 20 ? 1 : 0);

                return (
                  <tr key={b.buyer_email} className="gf-tr text-[13px]">
                    <td className="px-4 font-medium whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>
                      {b.buyer_name}{' '}
                      <span className="ml-1 text-[12px] font-normal" style={{ color: 'var(--text-muted)' }}>
                        {b.purch_group}
                      </span>
                    </td>
                    <td className="mono-num px-4 text-right" style={{ color: 'var(--text-secondary)' }}>{b.resolved_count}</td>
                    <td className="mono-num px-4 text-right" style={{ color: 'var(--warn-text)' }}>{bailoutRate.toFixed(1)}%</td>
                    <td className="mono-num px-4 text-right font-medium" style={{ color: cleanupDebt > 0 ? 'var(--err-text)' : 'var(--ok-text)' }}>
                      {cleanupDebt}
                    </td>
                    <td className="mono-num px-4 text-right font-semibold" style={{ color }}>
                      {b.avg_clearance_mins.toFixed(1)}m
                    </td>
                    <td className="px-4">
                      <div className="relative h-3.5 w-full overflow-hidden rounded" style={{ backgroundColor: 'var(--bg-hover)' }}>
                        <div className="h-full rounded" style={{ width: `${widthPct}%`, backgroundColor: color }} />
                        <div
                          className="pointer-events-none absolute inset-y-0 border-l-2 border-dashed"
                          style={{ left: `${slaLinePct}%`, borderColor: 'var(--text-muted)' }}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="gf-card overflow-hidden">
          <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--border-color)' }}>
            <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>Suppliers at risk</h2>
            <span className="pill-err rounded-full px-2.5 py-0.5 text-[11px] font-medium">{suppliers_at_risk.length} flagged</span>
          </div>
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="gf-th">
                <th className="px-4">Supplier</th>
                <th className="px-4 text-right">Blocked / total</th>
                <th className="px-4 text-right"><TermTooltip termKey="RISK_RATE">Risk rate</TermTooltip></th>
                <th className="px-4">Top issue</th>
              </tr>
            </thead>
            <tbody>
              {suppliers_at_risk.map((s) => (
                <tr key={s.vendor_name} className="gf-tr text-[13px]">
                  <td className="px-4 font-medium" style={{ color: 'var(--text-primary)' }}>{s.vendor_name}</td>
                  <td className="mono-num px-4 text-right" style={{ color: 'var(--text-secondary)' }}>{s.blocked_count}/{s.total_count}</td>
                  <td className="mono-num px-4 text-right font-semibold" style={{ color: 'var(--err-text)' }}>{s.risk_rate_pct.toFixed(1)}%</td>
                  <td className="px-4" style={{ color: 'var(--text-secondary)' }}>{humanizeErrorType(s.top_issue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="gf-card overflow-hidden">
          <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--border-color)' }}>
            <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>Green Channel governance</h2>
            <span className="pill-ok rounded-full px-2.5 py-0.5 text-[11px] font-medium">
              <TermTooltip termKey="GREEN_CHANNEL_SHARE" underline={false}>
                Share: {(telemetry.green_channel_share_pct ?? 0).toFixed(1)}%
              </TermTooltip>
            </span>
          </div>
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="gf-th">
                <th className="px-4">Supplier</th>
                <th className="px-4 text-right"><TermTooltip termKey="CLEAN_PCT">Clean rate</TermTooltip></th>
                <th className="px-4 text-right">Volume</th>
                <th className="px-4 text-right"><TermTooltip termKey="GREEN_CHANNEL">Express lane</TermTooltip></th>
              </tr>
            </thead>
            <tbody>
              {green_channel_viable.map((g) => {
                const enabled = g.green_channel_enabled;
                return (
                  <tr key={g.vendor_name} className="gf-tr text-[13px]">
                    <td className="px-4 font-medium" style={{ color: 'var(--text-primary)' }}>{g.vendor_name}</td>
                    <td className="mono-num px-4 text-right font-semibold" style={{ color: 'var(--ok-text)' }}>{g.clean_rate_pct.toFixed(1)}%</td>
                    <td className="mono-num px-4 text-right" style={{ color: 'var(--text-secondary)' }}>{g.total_count}</td>
                    <td className="px-4 text-right">
                      <div className="flex justify-end">
                        <SpringToggle
                          checked={enabled}
                          disabled={togglingVendor === g.vendor_name}
                          onChange={(next) => handleToggleGreen(g.vendor_name, next)}
                          ariaLabel={`Express Lane for ${g.vendor_name}`}
                          size="sm"
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}
