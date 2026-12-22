import { useState } from 'react';
import { api } from '../api';
import { TermTooltip } from './TermTooltip';
import { useERPConfig } from '../context/ERPConfigContext';
import { humanizeErrorType, humanizeShift } from '../utils/format';

const ERROR_COLORS = {
  ZERO_SCHEDULE_QTY: 'var(--err-solid)',
  MISSING_ASN: 'var(--warn-solid)',
  PART_MISMATCH: 'var(--apple-blue)',
  QTY_VARIANCE: 'var(--text-muted)',
};

export function GateMgrView({ data, onRefresh }) {
  const { profile } = useERPConfig();
  const [busyTruck, setBusyTruck] = useState(null);
  const [feedback, setFeedback] = useState(null);

  if (!data) {
    return (
      <div className="gf-card p-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
        Loading gate manager workspace...
      </div>
    );
  }

  const { telemetry = {}, yard_watchlist = [], deo_capacity = [], issues_by_shift = [], peak_shift } = data;
  const maxDeoVelocity = Math.max(1, ...deo_capacity.map((d) => d.invoices_per_hour));
  const maxShiftTotal = Math.max(1, ...issues_by_shift.map((s) => s.total));

  const handleProvisionalGateIn = async (truckNumber) => {
    setBusyTruck(truckNumber);
    setFeedback(null);
    try {
      const res = await api.provisionalGateIn(truckNumber);
      setFeedback({ tone: 'ok', text: res.message });
      await onRefresh({ silent: true });
    } catch (err) {
      setFeedback({ tone: 'err', text: err.message });
    } finally {
      setBusyTruck(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {[
          { label: 'Avg truck turnaround', tip: 'AVG_TURNAROUND', value: `${(telemetry.avg_truck_turnaround_mins ?? 0).toFixed(1)}m`, color: 'var(--warn-text)' },
          { label: 'Active yard queue', tip: 'ACTIVE_YARD_QUEUE', value: telemetry.active_yard_queue ?? 0, color: 'var(--text-primary)' },
          { label: 'Peak bottleneck shift', tip: 'PEAK_SHIFT', value: humanizeShift(telemetry.peak_bottleneck_shift), color: 'var(--warn-text)' },
          { label: 'Est. detention cost', tip: 'DETENTION_COST_PER_TRUCK', value: `$${(telemetry.total_detention_cost_usd ?? 0).toFixed(2)}`, color: 'var(--err-text)' },
        ].map((c) => (
          <div key={c.label} className="gf-card px-4 py-3.5">
            <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
              <TermTooltip termKey={c.tip}>{c.label}</TermTooltip>
            </div>
            <div className="mono-num mt-1.5 text-[22px] font-semibold" style={{ color: c.color }}>
              {c.value}
            </div>
          </div>
        ))}
      </div>

      {feedback && (
        <div className={`gf-card px-4 py-3 text-[13px] ${feedback.tone === 'ok' ? 'pill-ok' : 'pill-err'}`}>
          {feedback.text}
        </div>
      )}

      {/* Live Yard & Detention Watchlist */}
      <section className="gf-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3.5" style={{ borderColor: 'var(--border-color)' }}>
          <div>
            <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Live yard &amp; detention watchlist
            </h2>
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              Trucks waiting more than 20 minutes · Hold location: {profile.quarantine_loc}
            </p>
          </div>
          <span className="pill-warn rounded-full px-2.5 py-0.5 text-[12px] font-medium">
            {yard_watchlist.length} trucks
          </span>
        </div>

        {yard_watchlist.length === 0 ? (
          <div className="px-4 py-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
            No trucks currently exceeding the 20-minute gate wait threshold.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="gf-th">
                  <th className="px-4">Truck</th>
                  <th className="px-4">Suppliers &amp; operators</th>
                  <th className="px-4 text-right">Wait time</th>
                  <th className="px-4 text-right">
                    <TermTooltip termKey="DETENTION_COST_PER_TRUCK">Detention cost</TermTooltip>
                  </th>
                  <th className="px-4">Disputed / clean</th>
                  <th className="px-4">
                    <TermTooltip termKey="PROVISIONAL_QUARANTINE">Status</TermTooltip>
                  </th>
                  <th className="px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {yard_watchlist.map((t) => {
                  const isQuarantined = t.status === 'PROVISIONAL_QUARANTINED';
                  return (
                    <tr key={t.truck_number} className="gf-tr text-[13px]">
                      <td className="mono-num px-4 font-semibold whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>
                        {t.truck_number}
                      </td>
                      <td className="px-4" style={{ color: 'var(--text-secondary)' }}>
                        {t.vendors.join(', ')} ({t.total_count} shipments · {t.primary_deo})
                      </td>
                      <td className="mono-num px-4 text-right font-medium" style={{ color: 'var(--warn-text)' }}>
                        {t.wait_mins.toFixed(0)}m
                      </td>
                      <td className="mono-num px-4 text-right font-semibold" style={{ color: t.detention_cost_usd > 0 ? 'var(--err-text)' : 'var(--text-muted)' }}>
                        ${t.detention_cost_usd.toFixed(2)}
                      </td>
                      <td className="mono-num px-4 text-[12px] whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                        {t.disputed_count} disputed / {t.clean_count} clean
                      </td>
                      <td className="px-4 whitespace-nowrap">
                        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-medium ${isQuarantined ? 'pill-ok' : 'pill-err'}`}>
                          {isQuarantined ? 'Quarantined' : 'Delayed'}
                        </span>
                      </td>
                      <td className="px-4 text-right whitespace-nowrap">
                        {t.status === 'DELAYED_AT_GATE' ? (
                          <button
                            type="button"
                            disabled={busyTruck === t.truck_number}
                            onClick={() => handleProvisionalGateIn(t.truck_number)}
                            className="gf-btn-primary !h-8 !text-[12px]"
                          >
                            {busyTruck === t.truck_number ? 'Releasing...' : 'Provisional gate-in'}
                          </button>
                        ) : (
                          <span className="text-[12px] font-medium" style={{ color: 'var(--ok-text)' }}>
                            Truck released
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* DEO Capacity */}
        <section className="gf-card overflow-hidden">
          <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--border-color)' }}>
            <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              <TermTooltip termKey="DEO_CAPACITY_HEADER">DEO capacity &amp; velocity</TermTooltip>
            </h2>
            {deo_capacity[0] && (
              <span className="pill-ok rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                Fastest: {deo_capacity[0].deo_name}
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="gf-th">
                  <th className="px-4">Operator</th>
                  <th className="px-4 text-right">Processed</th>
                  <th className="px-4 text-right">
                    <TermTooltip termKey="AVG_SEC_PER_INV">Avg sec/inv</TermTooltip>
                  </th>
                  <th className="px-4 text-right">
                    <TermTooltip termKey="INV_PER_HR">Inv/hr</TermTooltip>
                  </th>
                  <th className="px-4">Velocity</th>
                </tr>
              </thead>
              <tbody>
                {deo_capacity.map((row, idx) => {
                  const isFastest = idx === 0;
                  return (
                    <tr key={row.deo_name} className="gf-tr text-[13px]">
                      <td className="px-4 font-medium" style={{ color: 'var(--text-primary)' }}>{row.deo_name}</td>
                      <td className="mono-num px-4 text-right" style={{ color: 'var(--text-secondary)' }}>{row.total_processed}</td>
                      <td className="mono-num px-4 text-right" style={{ color: 'var(--text-secondary)' }}>{row.avg_seconds_per_invoice.toFixed(1)}s</td>
                      <td className="mono-num px-4 text-right font-semibold" style={{ color: isFastest ? 'var(--ok-text)' : 'var(--text-primary)' }}>
                        {row.invoices_per_hour.toFixed(1)}
                      </td>
                      <td className="px-4">
                        <div className="h-2 w-24 rounded-full" style={{ backgroundColor: 'var(--bg-hover)' }}>
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${(row.invoices_per_hour / maxDeoVelocity) * 100}%`,
                              backgroundColor: isFastest ? '#059669' : '#9CA3AF',
                            }}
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

        {/* Issues by Shift */}
        <section className="gf-card flex flex-col p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              <TermTooltip termKey="AXIS_SHIFT">Issues by shift</TermTooltip>
            </h2>
            {peak_shift && (
              <span className="pill-warn rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                Peak: {humanizeShift(peak_shift)}
              </span>
            )}
          </div>
          <div className="mb-3 flex flex-wrap gap-3 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            {Object.entries(ERROR_COLORS).map(([key, color]) => (
              <span key={key} className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: color }} />
                {humanizeErrorType(key)}
              </span>
            ))}
          </div>
          <div className="relative h-[180px] border-b border-l" style={{ borderColor: 'var(--border-color)' }}>
            {[0.25, 0.5, 0.75, 1].map((frac) => (
              <div
                key={frac}
                className="pointer-events-none absolute inset-x-0 border-t"
                style={{ bottom: `${frac * 100}%`, borderColor: 'var(--chart-grid)' }}
              />
            ))}
            <div className="absolute inset-0 grid grid-cols-3 items-end gap-8 px-8">
              {issues_by_shift.map((s) => {
                const stackPct = (s.total / maxShiftTotal) * 100;
                return (
                  <div key={s.shift} className="flex h-full flex-col items-center justify-end">
                    <span className="mono-num mb-1 text-[12px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {s.total}
                    </span>
                    <div
                      className="flex w-full max-w-[64px] flex-col-reverse overflow-hidden rounded-t"
                      style={{ height: `${s.total > 0 ? Math.max(8, stackPct * 0.82) : 0}%` }}
                    >
                      {Object.entries(ERROR_COLORS).map(([errKey, color]) => {
                        const cnt = s.by_type?.[errKey] || 0;
                        if (!cnt || s.total === 0) return null;
                        return (
                          <div
                            key={errKey}
                            title={`${humanizeErrorType(errKey)}: ${cnt}`}
                            style={{ height: `${(cnt / s.total) * 100}%`, backgroundColor: color }}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-8 px-8 text-center">
            {issues_by_shift.map((s) => (
              <div key={s.shift}>
                <div className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                  {humanizeShift(s.shift)}
                </div>
                <div className="mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {s.window}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
