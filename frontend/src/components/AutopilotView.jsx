import { useState } from 'react';
import { Play, Zap } from 'lucide-react';
import { api } from '../api';
import { humanizeAuditAction } from '../utils/format';
import { SpringToggle } from './MotionPrimitives';

export function AutopilotView({ data, onRefresh }) {
  const [busy, setBusy] = useState(false);
  const [toggling, setToggling] = useState(null);
  const [feedback, setFeedback] = useState(null);

  if (!data) {
    return (
      <div className="gf-card p-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
        Loading autopilot policies…
      </div>
    );
  }

  const { policies = [], savings = {}, activity_feed = [] } = data;

  const handleToggle = async (policyKey, nextEnabled) => {
    setToggling(policyKey);
    setFeedback(null);
    try {
      await api.patchAutopilotPolicies([{ policy_key: policyKey, enabled: nextEnabled }]);
      await onRefresh({ silent: true });
    } catch (err) {
      setFeedback({ tone: 'err', message: err.message });
    } finally {
      setToggling(null);
    }
  };

  const handleRunNow = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await api.runAutopilot();
      setFeedback({
        tone: 'ok',
        message:
          res.actions_count > 0
            ? `Autopilot executed ${res.actions_count} automated action(s).`
            : 'Autopilot ran — no additional shipments matched enabled rules.',
      });
      await onRefresh({ silent: true });
    } catch (err) {
      setFeedback({ tone: 'err', message: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Savings Summary Row */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="gf-card p-5">
          <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
            Auto-executions logged
          </div>
          <div className="kpi-num mt-2 text-[28px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            {savings.auto_executions ?? 0}
          </div>
        </div>
        <div className="gf-card p-5">
          <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
            Estimated hours saved / week
          </div>
          <div className="kpi-num mt-2 text-[28px] font-semibold" style={{ color: 'var(--ok-text)' }}>
            {(savings.hours_saved_week ?? 0).toFixed(1)} hrs
          </div>
        </div>
        <div className="gf-card flex flex-col justify-between gap-3 p-5 xl:flex-row xl:items-center">
          <div className="min-w-0">
            <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Estimated savings / week
            </div>
            <div className="kpi-num mt-2 text-[28px] font-semibold" style={{ color: 'var(--ok-text)' }}>
              ${(savings.dollars_saved_week ?? 0).toLocaleString()}
            </div>
          </div>
          <button type="button" disabled={busy} onClick={handleRunNow} className="gf-btn-primary w-full shrink-0 xl:w-auto">
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>{busy ? 'Running…' : 'Run Autopilot Now'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className={`gf-card px-4 py-3 text-[13px] font-medium ${feedback.tone === 'ok' ? 'pill-ok' : 'pill-err'}`}>
          {feedback.message}
        </div>
      )}

      {/* 3 Configurable Rule Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {policies.map((p) => (
          <div key={p.policy_key} className="gf-card flex flex-col justify-between gap-5 p-6">
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Zap
                    className="h-4 w-4 shrink-0"
                    style={{ color: p.enabled ? 'var(--ok-solid)' : 'var(--text-muted)' }}
                  />
                  <h3 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {p.name}
                  </h3>
                </div>
                <SpringToggle
                  checked={p.enabled}
                  disabled={toggling === p.policy_key}
                  onChange={(next) => handleToggle(p.policy_key, next)}
                  ariaLabel={p.name}
                  size="sm"
                />
              </div>
              <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {p.description}
              </p>
            </div>
            <div
              className="flex items-center justify-between border-t pt-3 text-[12px]"
              style={{ borderColor: 'var(--hairline)', color: 'var(--text-muted)' }}
            >
              <span className="mono-num">
                {p.policy_key === 'auto_clear_low_value' && `≤ $${p.thresholds.max_value_usd} · ≥ ${p.thresholds.min_supplier_fpy_pct}% FPY`}
                {p.policy_key === 'auto_quarantine_milkrun' && `≥ ${p.thresholds.min_clean_invoices} clean / ≤ ${p.thresholds.max_bad_invoices} bad`}
                {p.policy_key === 'auto_escalate_line_risk' && `< ${p.thresholds.max_dos_days} DOH`}
              </span>
              <span className="mono-num font-semibold" style={{ color: 'var(--text-primary)' }}>
                {p.executions_count} runs
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Live Autopilot Activity Feed */}
      <section className="gf-card overflow-hidden">
        <div className="border-b px-6 py-4" style={{ borderColor: 'var(--hairline)' }}>
          <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            Autopilot Activity Feed
          </h2>
        </div>
        {activity_feed.length === 0 ? (
          <div className="px-4 py-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
            Toggle a rule above and click Run Autopilot Now to see automated executions here.
          </div>
        ) : (
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="gf-th">
                <th className="px-5">Timestamp</th>
                <th className="px-4">Automated action</th>
                <th className="px-4">Shipment / Truck</th>
                <th className="px-5">Details</th>
              </tr>
            </thead>
            <tbody>
              {activity_feed.map((row) => (
                <tr key={row.id} className="gf-tr text-[13px]">
                  <td className="mono-num px-5 text-[12px] whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                    {new Date(row.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                  </td>
                  <td className="px-4 whitespace-nowrap">
                    <span className="pill-ok rounded-full px-2.5 py-0.5 text-[12px] font-medium">
                      {humanizeAuditAction(row.action)}
                    </span>
                  </td>
                  <td className="mono-num px-4 font-medium" style={{ color: 'var(--text-primary)' }}>
                    {row.payload?.asn_number || row.payload?.truck_number || '—'}
                  </td>
                  <td className="mono-num px-5 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                    {row.payload?.estimated_value !== undefined
                      ? `$${Number(row.payload.estimated_value).toLocaleString()} · FPY ${row.payload.supplier_fpy}%`
                      : (row.payload?.doh_days ?? row.payload?.dos_days) !== undefined
                      ? `${row.payload.doh_days ?? row.payload.dos_days} DOH`
                      : 'Completed'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
