import { AnimatePresence, motion } from 'framer-motion';
import { X, AlertTriangle, Clock } from 'lucide-react';
import { SPRING_DRAWER } from './MotionPrimitives';
import { humanizeErrorType } from '../utils/format';

function MiniTrendChart({ points = [], label = 'Trend' }) {
  if (!points.length) return null;
  const w = 440;
  const h = 96;
  const padL = 12;
  const padR = 12;
  const padT = 12;
  const padB = 22;
  const inW = w - padL - padR;
  const inH = h - padT - padB;
  const vals = points.map((p) => Number(p.value || 0));
  const minV = Math.min(...vals, 0);
  const maxV = Math.max(...vals, 100);
  const span = Math.max(1, maxV - minV);
  const pts = points.map((p, i) => ({
    x: padL + (points.length > 1 ? (i / (points.length - 1)) * inW : inW / 2),
    y: padT + inH - ((Number(p.value || 0) - minV) / span) * inH,
    v: Number(p.value || 0),
    label: p.label,
  }));
  const coords = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath =
    pts.length > 1
      ? `M ${pts[0].x.toFixed(1)},${(padT + inH).toFixed(1)} L ${pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L ')} L ${pts[pts.length - 1].x.toFixed(1)},${(padT + inH).toFixed(1)} Z`
      : '';
  const gradId = `mini-grad-${label.replace(/[^a-zA-Z0-9]/g, '')}`;
  const last = pts[pts.length - 1];
  return (
    <div className="gf-subcard p-3.5">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-muted)' }}>
          {label}
        </span>
        {last && (
          <span className="mono-num text-[11.5px] font-semibold" style={{ color: 'var(--apple-blue)' }}>
            {last.v.toFixed(1)}%
          </span>
        )}
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-[92px] w-full">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--apple-blue)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--apple-blue)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line x1={padL} y1={padT + inH * 0.5} x2={w - padR} y2={padT + inH * 0.5} stroke="var(--chart-grid)" strokeDasharray="3 4" strokeWidth="1" />
        <line x1={padL} y1={padT + inH} x2={w - padR} y2={padT + inH} stroke="var(--chart-grid)" strokeWidth="1" />
        {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
        <polyline fill="none" stroke="var(--apple-blue)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" points={coords} />
        {last && (
          <g>
            <circle cx={last.x} cy={last.y} r="6" fill="var(--apple-blue)" opacity="0.2" />
            <circle cx={last.x} cy={last.y} r="3" fill="var(--apple-blue)" stroke="var(--bg-surface)" strokeWidth="1.5" />
          </g>
        )}
        <text x={padL} y={h - 4} fill="var(--text-muted)" fontSize="9.5" fontFamily="JetBrains Mono">
          {points[0]?.label}
        </text>
        <text x={w - padR} y={h - 4} fill="var(--text-muted)" fontSize="9.5" fontFamily="JetBrains Mono" textAnchor="end">
          {points[points.length - 1]?.label}
        </text>
      </svg>
    </div>
  );
}

export function KpiDrilldownDrawer({ isOpen, data, loading, onClose }) {
  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            key="kpi-dd-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-40"
            style={{ backgroundColor: 'var(--overlay)' }}
            onClick={onClose}
          />
          <motion.aside
            key="kpi-dd-panel"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={SPRING_DRAWER}
            className="gf-frosted-drawer fixed inset-y-0 right-0 z-50 flex w-[540px] max-w-full flex-col"
          >
            <div className="flex h-14 shrink-0 items-center justify-between border-b px-5" style={{ borderColor: 'var(--hairline)' }}>
              <div>
                <h2 className="display-title text-[16px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {data?.title || 'Details'}
                </h2>
                <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  Live underlying records
                </div>
              </div>
              <button
                type="button"
                aria-label="Close drilldown drawer"
                onClick={onClose}
                className="rounded-[8px] p-1.5 hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {loading ? (
                <div className="py-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
                  Loading records…
                </div>
              ) : !data ? null : data.kpi_type === 'line_stop_risk' ? (
                <div className="space-y-3">
                  {(data.items || []).map((p) => (
                    <div key={`${p.sa_number}-${p.part_number}`} className="gf-subcard space-y-2 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="mono-num text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {p.part_number} <span className="font-sans font-normal" style={{ color: 'var(--text-secondary)' }}>· {p.part_desc}</span>
                          </div>
                          <div className="mt-0.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                            {p.assembly_line} · {p.vendor_name}
                          </div>
                        </div>
                        <span className="mono-num pill-err rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold whitespace-nowrap">
                          {p.doh.toFixed(1)} DOH
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 border-t pt-2 text-[11.5px]" style={{ borderColor: 'var(--hairline)' }}>
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>Stock / Burn</div>
                          <div className="mono-num font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {p.plant_stock_qty} / {p.daily_consumption_qty}
                          </div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>Truck &amp; ASN</div>
                          <div className="mono-num font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {p.blocking_truck} · {p.blocking_asn}
                          </div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>Owner</div>
                          <div className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                            {p.buyer_name} ({p.purch_group})
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : data.kpi_type === 'detention_exposure' ? (
                <div className="space-y-2.5">
                  {(data.items || []).map((r) => (
                    <div key={`${r.truck_number}-${r.asn_number}`} className="gf-subcard flex items-center justify-between gap-3 p-4">
                      <div>
                        <div className="mono-num text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {r.truck_number} · {r.asn_number}
                        </div>
                        <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                          {r.vendor_name} · {r.purch_group} · Tier {r.escalation_tier}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="mono-num text-[14px] font-semibold" style={{ color: r.detention_usd > 0 ? 'var(--err-text)' : 'var(--ok-text)' }}>
                          ${r.detention_usd.toFixed(2)}
                        </div>
                        <div className="mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {r.wait_mins.toFixed(0)}m · ${r.rate_hr}/hr
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : data.kpi_type === 'agent_failsafe' ? (
                <div className="space-y-2.5">
                  {(data.items || []).map((it) => (
                    <div key={it.id} className="gf-subcard space-y-1.5 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="mono-num text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {it.asn_number} · {it.vendor_name}
                        </span>
                        <span className="pill-neutral rounded-full px-2 py-0.5 text-[10.5px] font-semibold">
                          {it.decision_path === 'AUTO_APPROVE_AND_UPDATE_ERP'
                            ? 'Path A: Approved'
                            : it.decision_path === 'AUTO_QUARANTINE_AND_RELEASE_TRUCK'
                            ? 'Path B: Quarantined'
                            : 'Path C: Rejected'}
                        </span>
                      </div>
                      <div className="text-[12px]" style={{ color: 'var(--err-text)' }}>
                        Missed: {it.missed_chain}
                      </div>
                      <div className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                        {it.action_taken}
                      </div>
                    </div>
                  ))}
                </div>
              ) : data.kpi_type === 'master_data_gaps' ? (
                <div className="space-y-2.5">
                  {(data.items || []).map((h) => (
                    <div key={h.id} className="gf-subcard flex items-center justify-between gap-3 p-4">
                      <div>
                        <div className="mono-num text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {h.part_number}
                        </div>
                        <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                          Stale group: {h.stale_purch_group}
                        </div>
                      </div>
                      <span className="pill-warn rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                        {h.issue_type === 'GHOST_GROUP' ? 'Ghost Group' : 'Wrong Owner Bounce'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : data.kpi_type === 'cleanup_debt' ? (
                <div className="space-y-2.5">
                  {(data.items || []).map((d) => (
                    <div key={d.id} className="gf-subcard space-y-1 p-4">
                      <div className="flex items-center justify-between">
                        <span className="mono-num text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {d.asn_number} · {d.vendor_name}
                        </span>
                        <span className="pill-err rounded-full px-2 py-0.5 text-[10.5px] font-medium">{d.purch_group}</span>
                      </div>
                      <div className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>{d.reason}</div>
                    </div>
                  ))}
                </div>
              ) : data.kpi_type === 'department' ? (
                <div className="space-y-5">
                  <MiniTrendChart points={data.trend || []} label={data.trend_label || '30-Day Trend'} />

                  <div>
                    <h3 className="mb-2 text-[12.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                      Team Breakdown
                    </h3>
                    <div className="space-y-2">
                      {(data.members || []).map((m, idx) => (
                        <div key={idx} className="gf-subcard flex items-center justify-between gap-3 px-4 py-3 text-[12.5px]">
                          <div>
                            <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                              {m.buyer_name || m.name}
                            </div>
                            <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                              {data.department === 'procurement'
                                ? `${m.purch_group} · Cleanup Debt: ${m.open_cleanup_debt}`
                                : data.department === 'logistics'
                                ? `${m.processed} invoices scanned`
                                : `Groups: ${m.purch_groups}`}
                            </div>
                          </div>
                          <div className="mono-num text-right font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {data.department === 'procurement'
                              ? `${m.bailout_rate_pct}% bailout`
                              : data.department === 'logistics'
                              ? `${m.inv_per_hr} inv/hr`
                              : `${m.critical_parts_count} < 1.5 DOH`}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h3 className="mb-2 text-[12.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                      Top Active Bottlenecks
                    </h3>
                    <div className="space-y-2">
                      {(data.bottlenecks || []).length === 0 ? (
                        <div className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                          No active bottlenecks in this department.
                        </div>
                      ) : (
                        data.bottlenecks.map((b) => (
                          <div key={b.asn_number} className="gf-subcard flex items-center justify-between gap-2 px-4 py-2.5 text-[12.5px]">
                            <div className="flex items-center gap-2">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--warn-solid)' }} />
                              <span>
                                <strong className="mono-num">{b.asn_number}</strong> · {b.vendor} ({humanizeErrorType(b.detail)})
                              </span>
                            </div>
                            <span className="mono-num inline-flex items-center gap-1 text-[11.5px]" style={{ color: 'var(--err-text)' }}>
                              <Clock className="h-3 w-3" />
                              {b.elapsed_mins.toFixed(0)}m
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
