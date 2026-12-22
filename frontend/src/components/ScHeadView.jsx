import { useState } from 'react';
import { api } from '../api';
import { TermTooltip } from './TermTooltip';
import { ScKpiRibbon } from './ScKpiRibbon';
import { humanizeErrorType } from '../utils/format';

const ERROR_COLORS = {
  ZERO_SCHEDULE_QTY: 'var(--err-solid)',
  MISSING_ASN: 'var(--warn-solid)',
  PART_MISMATCH: 'var(--apple-blue)',
  QTY_VARIANCE: 'var(--text-muted)',
};

export function ScHeadView({ data, scMetrics, onRefresh }) {
  const [busyId, setBusyId] = useState(null);
  const [feedback, setFeedback] = useState(null);

  if (!data) {
    return (
      <div className="gf-card p-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
        Loading executive overview...
      </div>
    );
  }

  const {
    exec_override_queue = [],
    bottleneck_attribution = {},
    issue_breakdown = [],
    suppliers_at_risk = [],
    telemetry = {},
  } = data;

  const maxIssueCount = Math.max(1, ...issue_breakdown.map((i) => i.count));
  const totalDelayMins = Math.max(
    1,
    (bottleneck_attribution.gate_deo_mins || 0) +
      (bottleneck_attribution.procurement_buyer_mins || 0) +
      (bottleneck_attribution.mrp_planning_mins || 0)
  );

  const handleOverride = async (excId) => {
    setBusyId(excId);
    setFeedback(null);
    try {
      const res = await api.scHeadOverride(excId);
      setFeedback({ tone: 'ok', text: res.message });
      await onRefresh({ silent: true });
    } catch (err) {
      setFeedback({ tone: 'err', text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <ScKpiRibbon kpis={scMetrics?.kpis} />

      {feedback && (
        <div className={`gf-card px-4 py-3 text-[13px] ${feedback.tone === 'ok' ? 'pill-ok' : 'pill-err'}`}>
          {feedback.text}
        </div>
      )}

      {/* Executive Override Queue */}
      <section className="gf-card overflow-hidden">
        <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--border-color)' }}>
          <div>
            <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              <TermTooltip termKey="VALUE_CAP_POLICY">Executive override queue</TermTooltip>
            </h2>
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              Critical exceptions over $50,000 or flagged line-stop critical by MRP
            </p>
          </div>
          <span className="pill-err rounded-full px-2.5 py-0.5 text-[12px] font-medium">
            {exec_override_queue.length} critical
          </span>
        </div>

        {exec_override_queue.length === 0 ? (
          <div className="px-4 py-10 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
            No critical high-value or line-stop exceptions active.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="gf-th">
                  <th className="px-4"><TermTooltip termKey="ASN">Shipment</TermTooltip></th>
                  <th className="px-4">Supplier</th>
                  <th className="px-4">Part</th>
                  <th className="px-4 text-right">Value</th>
                  <th className="px-4 text-right"><TermTooltip termKey="DOH">DOH</TermTooltip></th>
                  <th className="px-4">Reason</th>
                  <th className="px-4 text-right">Override</th>
                </tr>
              </thead>
              <tbody>
                {exec_override_queue.map((row) => (
                  <tr key={row.exception_id} className="gf-tr text-[13px]">
                    <td className="mono-num px-4 font-semibold whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>
                      {row.asn_number}
                    </td>
                    <td className="px-4 whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                      {row.vendor_name}
                    </td>
                    <td className="mono-num px-4 text-[12px] whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                      {row.part_number}
                    </td>
                    <td className="mono-num px-4 text-right font-semibold" style={{ color: 'var(--err-text)' }}>
                      ${row.estimated_value.toLocaleString()}
                    </td>
                    <td className="mono-num px-4 text-right font-semibold" style={{ color: row.dos_days < 1.5 ? 'var(--err-text)' : 'var(--warn-text)' }}>
                      {row.dos_days.toFixed(1)} DOH
                    </td>
                    <td className="px-4 whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                      {row.line_stop_critical ? 'Line-stop critical' : 'Exceeds $50k cap'}
                    </td>
                    <td className="px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={busyId === row.exception_id}
                        onClick={() => handleOverride(row.exception_id)}
                        className="gf-btn-primary !h-8 !text-[12px]"
                      >
                        {busyId === row.exception_id ? 'Overriding...' : 'Override & clear'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Cross-Functional Bottleneck Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {[
          { label: 'Gate & DEO', sub: 'Physical check-in & dock handling', mins: bottleneck_attribution.gate_deo_mins || 0, color: '#6B7280' },
          { label: 'Procurement & buyers', sub: 'Variance, mismatch & missing ASN reviews', mins: bottleneck_attribution.procurement_buyer_mins || 0, color: '#D97706' },
          { label: 'MRP & planning', sub: 'Zero open schedule releases', mins: bottleneck_attribution.mrp_planning_mins || 0, color: '#DC2626' },
        ].map((col) => {
          const share = (col.mins / totalDelayMins) * 100;
          return (
            <div key={col.label} className="gf-card p-5">
              <div className="flex items-center justify-between text-[13px]">
                <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{col.label}</span>
                <span className="mono-num text-[12px]" style={{ color: 'var(--text-muted)' }}>{share.toFixed(1)}%</span>
              </div>
              <div className="mono-num mt-2 text-[26px] font-semibold" style={{ color: col.color }}>
                {col.mins.toFixed(1)}
                <span className="ml-1 text-[13px] font-normal" style={{ color: 'var(--text-muted)' }}>min</span>
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-hover)' }}>
                <div className="h-full rounded-full" style={{ width: `${share}%`, backgroundColor: col.color }} />
              </div>
              <div className="mt-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>{col.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Bottom 2-Col: Root Cause Pareto + Systemic Supplier Risk */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="gf-card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              <TermTooltip termKey="PARETO_HEADER">Root cause breakdown</TermTooltip>
            </h2>
            <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              <TermTooltip termKey="PARETO_SHARE">Share of total</TermTooltip>
            </span>
          </div>
          <div className="space-y-3.5">
            {issue_breakdown.map((item) => (
              <div key={item.error_type} className="space-y-1.5">
                <div className="flex items-baseline justify-between text-[13px]">
                  <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                    {humanizeErrorType(item.error_type)}
                  </span>
                  <span className="mono-num text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    {item.count} ({item.share_pct.toFixed(1)}%)
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-hover)' }}>
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${(item.count / maxIssueCount) * 100}%`,
                      backgroundColor: ERROR_COLORS[item.error_type] || '#6B7280',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="gf-card overflow-hidden">
          <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--border-color)' }}>
            <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>Top supplier risk</h2>
            <span className="pill-ok rounded-full px-2.5 py-0.5 text-[11px] font-medium">
              <TermTooltip termKey="GREEN_CHANNEL_SHARE" underline={false}>
                Green Channel: {(telemetry.green_channel_share_pct ?? 0).toFixed(1)}%
              </TermTooltip>
            </span>
          </div>
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="gf-th">
                <th className="px-4">Supplier</th>
                <th className="px-4 text-right">Blocked / total</th>
                <th className="px-4 text-right"><TermTooltip termKey="RISK_RATE">Risk rate</TermTooltip></th>
                <th className="px-4">Primary cause</th>
              </tr>
            </thead>
            <tbody>
              {suppliers_at_risk.slice(0, 5).map((s) => (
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
      </div>
    </div>
  );
}
