import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { api } from '../api';
import { SegmentedControl, SPRING_DRAWER } from './MotionPrimitives';
import { TermTooltip } from './TermTooltip';

const TIMEFRAMES = [
  { value: 7, label: '7D' },
  { value: 14, label: '14D' },
  { value: 30, label: '30D' },
  { value: 90, label: '3M' },
  { value: 365, label: '1Y' },
  { value: 1825, label: '5Y' },
];

function TrendChart({ series = [], title = 'Performance Trend', granularity = 'DAILY' }) {
  const w = 960;
  const h = 210;
  const pad = 34;
  const inW = w - pad * 2;
  const inH = h - 46;
  const pts = series
    .map((pt, i) => {
      const x = pad + (series.length > 1 ? (i / (series.length - 1)) * inW : inW / 2);
      const y = 16 + inH - (Number(pt.fpy_pct || 0) / 100) * inH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const step = Math.max(1, Math.ceil(series.length / 10));

  return (
    <section className="gf-card p-6">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h3>
          <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
            First-pass yield across {granularity.toLowerCase()} buckets
          </p>
        </div>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-[200px] w-full">
        {[0, 25, 50, 75, 100].map((pct) => {
          const y = 16 + inH - (pct / 100) * inH;
          return (
            <g key={pct}>
              <line x1={pad} y1={y} x2={w - pad} y2={y} stroke="var(--chart-grid)" strokeWidth="1" />
              <text x={pad - 8} y={y + 4} fill="var(--chart-tick)" fontSize="10" fontFamily="JetBrains Mono" textAnchor="end">{pct}%</text>
            </g>
          );
        })}
        {pts && <polyline fill="none" stroke="var(--ok-solid)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" points={pts} />}
        {series.map((pt, i) => {
          if (i % step !== 0 && i !== series.length - 1) return null;
          const x = pad + (series.length > 1 ? (i / (series.length - 1)) * inW : inW / 2);
          return (
            <text key={pt.label + i} x={x} y={h - 6} fill="var(--chart-tick)" fontSize="10" fontFamily="JetBrains Mono" textAnchor="middle">
              {pt.label}
            </text>
          );
        })}
      </svg>
    </section>
  );
}

export function ScopedAnalyticsView({ user, onOpenDrilldown }) {
  const [days, setDays] = useState(14);
  const [scopeId, setScopeId] = useState('');
  const [data, setData] = useState(null);
  const [buyerDrawer, setBuyerDrawer] = useState(null);

  useEffect(() => {
    let active = true;
    api
      .getScopedAnalytics(user.role, scopeId, days)
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user.role, scopeId, days]);

  if (!data) {
    return <div className="gf-card p-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>Loading analytics…</div>;
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="display-title text-[18px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            {data.title}
          </h2>
          {/* Interactive Hierarchy Breadcrumb (SC_HEAD / PLANT_HEAD) */}
          {(user.role === 'SC_HEAD' || user.role === 'PLANT_HEAD') && (
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12.5px]">
              <button
                type="button"
                onClick={() => setScopeId('')}
                className="font-medium hover:underline"
                style={{ color: !scopeId ? 'var(--text-primary)' : 'var(--apple-blue)' }}
              >
                All Supply Chain
              </button>
              {data.selected_team && (
                <>
                  <ChevronRight className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                  <button
                    type="button"
                    onClick={() => setScopeId(data.selected_team.team_id)}
                    className="font-medium hover:underline"
                    style={{ color: !data.selected_buyer ? 'var(--text-primary)' : 'var(--apple-blue)' }}
                  >
                    {data.selected_team.name}
                  </button>
                </>
              )}
              {data.selected_buyer && (
                <>
                  <ChevronRight className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                  <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {data.selected_buyer.buyer_name} ({data.selected_buyer.purch_group})
                  </span>
                </>
              )}
            </div>
          )}
        </div>
        <SegmentedControl
          layoutId={`scoped-tf-${user.role}`}
          size="sm"
          mono
          value={days}
          onChange={setDays}
          options={TIMEFRAMES}
        />
      </div>

      {/* DEO Analytics */}
      {user.role === 'DEO' && (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {(data.kpis || []).map((k) => (
              <div key={k.label} className="gf-card p-5">
                <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>{k.label}</div>
                <div className="kpi-num mt-2 text-[28px] font-semibold" style={{ color: 'var(--text-primary)' }}>{k.value}</div>
                <div className="mt-1 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>{k.sub}</div>
              </div>
            ))}
          </div>
          <div className="gf-card p-5">
            <h3 className="mb-3 text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>My Shift Volume</h3>
            <div className="grid grid-cols-3 gap-4">
              {(data.shift_breakdown || []).map((s) => (
                <div key={s.shift} className="gf-subcard p-4 text-center">
                  <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{s.shift}</div>
                  <div className="kpi-num mt-1 text-[24px] font-semibold" style={{ color: 'var(--text-primary)' }}>{s.count}</div>
                </div>
              ))}
            </div>
          </div>
          <TrendChart series={data.trend_series} title="Gate Throughput Trend" granularity={data.granularity} />
        </>
      )}

      {/* BUYER Analytics */}
      {user.role === 'BUYER' && data.buyer && (
        <>
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            {[
              { label: 'My Avg Clearance SLA', val: `${data.buyer.avg_sla_mins}m`, sub: 'Target <= 15m', tone: data.buyer.avg_sla_mins > 15 ? 'var(--err-text)' : 'var(--ok-text)' },
              { label: 'First-Pass Yield', val: `${data.buyer.fpy_pct}%`, sub: data.buyer.purch_group, tone: 'var(--ok-text)' },
              { label: 'Bailout Count / Rate', val: `${data.buyer.bailout_count} (${data.buyer.bailout_rate_pct}%)`, sub: 'Escalated resolutions', tone: 'var(--warn-text)' },
              { label: 'Open Cleanup Debt', val: data.buyer.open_cleanup_debt, sub: 'Click to inspect', tone: 'var(--err-text)', click: () => onOpenDrilldown?.('cleanup_debt') },
            ].map((k) => (
              <div
                key={k.label}
                onClick={k.click}
                className={`gf-card p-5 ${k.click ? 'cursor-pointer transition-transform hover:-translate-y-0.5' : ''}`}
              >
                <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>{k.label}</div>
                <div className="kpi-num mt-2 text-[24px] font-semibold" style={{ color: k.tone }}>{k.val}</div>
                <div className="mt-1 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>{k.sub}</div>
              </div>
            ))}
          </div>
          <section className="gf-card overflow-hidden">
            <div className="border-b px-5 py-3.5" style={{ borderColor: 'var(--hairline)' }}>
              <h3 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>Top Blocking Suppliers ({data.buyer.purch_group})</h3>
            </div>
            <table className="w-full border-collapse text-left">
              <thead><tr className="gf-th"><th className="px-5">Supplier</th><th className="px-5 text-right">Blocked Count</th></tr></thead>
              <tbody>
                {(data.buyer.top_vendors || []).map((v) => (
                  <tr key={v.vendor_name} className="gf-tr text-[13px]">
                    <td className="px-5 font-medium" style={{ color: 'var(--text-primary)' }}>{v.vendor_name}</td>
                    <td className="mono-num px-5 text-right font-semibold" style={{ color: 'var(--err-text)' }}>{v.blocked_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <TrendChart series={data.trend_series} title="Personal Yield Trend" granularity={data.granularity} />
        </>
      )}

      {/* LOGISTICS_MGR Analytics */}
      {user.role === 'LOGISTICS_MGR' && (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {(data.kpis || []).map((k) => (
              <div key={k.label} className="gf-card p-5">
                <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>{k.label}</div>
                <div className="kpi-num mt-2 text-[26px] font-semibold" style={{ color: 'var(--text-primary)' }}>{k.value}</div>
                <div className="mt-1 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>{k.sub}</div>
              </div>
            ))}
          </div>
          <section className="gf-card overflow-hidden">
            <div className="border-b px-5 py-3.5" style={{ borderColor: 'var(--hairline)' }}>
              <h3 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>DEO Velocity Leaderboard</h3>
            </div>
            <table className="w-full border-collapse text-left">
              <thead><tr className="gf-th"><th className="px-5">Operator</th><th className="px-4 text-right">Processed</th><th className="px-4 text-right">Avg Sec</th><th className="px-5 text-right"><TermTooltip termKey="INV_PER_HR">Inv/Hr</TermTooltip></th></tr></thead>
              <tbody>
                {(data.deo_leaderboard || []).map((d) => (
                  <tr key={d.deo_name} className="gf-tr text-[13px]">
                    <td className="px-5 font-semibold" style={{ color: 'var(--text-primary)' }}>{d.deo_name}</td>
                    <td className="mono-num px-4 text-right" style={{ color: 'var(--text-secondary)' }}>{d.processed}</td>
                    <td className="mono-num px-4 text-right" style={{ color: 'var(--text-secondary)' }}>{d.avg_sec}s</td>
                    <td className="mono-num px-5 text-right font-semibold" style={{ color: 'var(--ok-text)' }}>{d.inv_per_hr}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <TrendChart series={data.trend_series} title="Yard Clearance Trend" granularity={data.granularity} />
        </>
      )}

      {/* MRPC Team Analytics (Clickable Buyers -> Drawer) */}
      {user.role === 'MRPC' && (
        <>
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            {(data.kpis || []).map((k) => {
              const isDoh = k.label.includes('DOH');
              return (
                <div
                  key={k.label}
                  onClick={isDoh ? () => onOpenDrilldown?.('line_stop_risk') : undefined}
                  className={`gf-card p-5 ${isDoh ? 'cursor-pointer transition-transform hover:-translate-y-0.5' : ''}`}
                >
                  <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>{k.label}</div>
                  <div className="kpi-num mt-2 text-[26px] font-semibold" style={{ color: isDoh ? 'var(--err-text)' : 'var(--text-primary)' }}>{k.value}</div>
                  <div className="mt-1 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>{k.sub}</div>
                </div>
              );
            })}
          </div>
          <section className="gf-card overflow-hidden">
            <div className="border-b px-5 py-3.5" style={{ borderColor: 'var(--hairline)' }}>
              <h3 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Team Buyers (Click a Buyer to Drill Down)
              </h3>
            </div>
            <table className="w-full border-collapse text-left">
              <thead><tr className="gf-th"><th className="px-5">Buyer</th><th className="px-4">Group</th><th className="px-4 text-right">Avg SLA</th><th className="px-4 text-right">Bailout %</th><th className="px-4 text-right">Detention $</th><th className="px-5 text-right">Cleanup Debt</th></tr></thead>
              <tbody>
                {(data.buyers || []).map((b) => (
                  <tr key={b.buyer_email} onClick={() => setBuyerDrawer(b)} className="gf-tr cursor-pointer text-[13px]">
                    <td className="px-5 font-semibold" style={{ color: 'var(--text-primary)' }}>{b.buyer_name}</td>
                    <td className="mono-num px-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>{b.purch_group}</td>
                    <td className="mono-num px-4 text-right font-semibold" style={{ color: b.avg_sla_mins > 15 ? 'var(--err-text)' : 'var(--ok-text)' }}>{b.avg_sla_mins}m</td>
                    <td className="mono-num px-4 text-right" style={{ color: 'var(--warn-text)' }}>{b.bailout_rate_pct}%</td>
                    <td className="mono-num px-4 text-right font-semibold" style={{ color: b.detention_usd > 0 ? 'var(--err-text)' : 'var(--text-secondary)' }}>${b.detention_usd.toFixed(2)}</td>
                    <td className="mono-num px-5 text-right font-semibold" style={{ color: b.open_cleanup_debt > 0 ? 'var(--err-text)' : 'var(--ok-text)' }}>
                      <span className="inline-flex items-center gap-1">{b.open_cleanup_debt}<ChevronRight className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} /></span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <TrendChart series={data.trend_series} title="Team First-Pass Yield Trend" granularity={data.granularity} />
        </>
      )}

      {/* SC_HEAD & PLANT_HEAD Full Multi-Level Roll-Up */}
      {(user.role === 'SC_HEAD' || user.role === 'PLANT_HEAD') && (
        <>
          {!data.selected_team ? (
            <section className="gf-card overflow-hidden">
              <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--hairline)' }}>
                <h3 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  MRPC Performance Roll-Up (Click Team to Drill Down)
                </h3>
                <button
                  type="button"
                  onClick={() => onOpenDrilldown?.('line_stop_risk')}
                  className="pill-err rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold"
                >
                  {data.line_stop_count} parts &lt; 1.5 DOH
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] border-collapse text-left">
                  <thead><tr className="gf-th"><th className="px-5">MRPC Team</th><th className="px-4">Groups</th><th className="px-4 text-right">Avg SLA</th><th className="px-4 text-right">Bailout %</th><th className="px-4 text-right">Detention $</th><th className="px-5 text-right">&lt; 1.5 DOH</th></tr></thead>
                  <tbody>
                    {(data.team_rollups || []).map((t) => (
                      <tr key={t.team_id} onClick={() => setScopeId(t.team_id)} className="gf-tr cursor-pointer text-[13px]">
                        <td className="px-5 font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {t.name} <span className="font-normal" style={{ color: 'var(--text-muted)' }}>({t.lead_name})</span>
                        </td>
                        <td className="mono-num px-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>{t.purch_groups.join(', ')}</td>
                        <td className="mono-num px-4 text-right font-semibold" style={{ color: t.avg_sla_mins > 15 ? 'var(--err-text)' : 'var(--ok-text)' }}>{t.avg_sla_mins}m</td>
                        <td className="mono-num px-4 text-right" style={{ color: 'var(--warn-text)' }}>{t.bailout_rate_pct}%</td>
                        <td className="mono-num px-4 text-right font-semibold" style={{ color: t.detention_usd > 0 ? 'var(--err-text)' : 'var(--text-secondary)' }}>${t.detention_usd.toFixed(2)}</td>
                        <td className="mono-num px-5 text-right font-semibold" style={{ color: t.critical_parts > 0 ? 'var(--err-text)' : 'var(--ok-text)' }}>
                          <span className="inline-flex items-center gap-1">{t.critical_parts}<ChevronRight className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} /></span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : !data.selected_buyer ? (
            <section className="gf-card overflow-hidden">
              <div className="border-b px-5 py-3.5" style={{ borderColor: 'var(--hairline)' }}>
                <h3 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {data.selected_team.name} Buyers (Click Buyer to Drill Down)
                </h3>
              </div>
              <table className="w-full border-collapse text-left">
                <thead><tr className="gf-th"><th className="px-5">Buyer</th><th className="px-4">Group</th><th className="px-4 text-right">Avg SLA</th><th className="px-4 text-right">Bailout %</th><th className="px-4 text-right">Open Tickets</th><th className="px-5 text-right">Cleanup Debt</th></tr></thead>
                <tbody>
                  {(data.selected_team.buyers || []).map((b) => (
                    <tr key={b.purch_group} onClick={() => setScopeId(b.purch_group)} className="gf-tr cursor-pointer text-[13px]">
                      <td className="px-5 font-semibold" style={{ color: 'var(--text-primary)' }}>{b.buyer_name}</td>
                      <td className="mono-num px-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>{b.purch_group}</td>
                      <td className="mono-num px-4 text-right font-semibold" style={{ color: b.avg_sla_mins > 15 ? 'var(--err-text)' : 'var(--ok-text)' }}>{b.avg_sla_mins}m</td>
                      <td className="mono-num px-4 text-right">{b.bailout_rate_pct}%</td>
                      <td className="mono-num px-4 text-right">{b.open_tickets_count}</td>
                      <td className="mono-num px-5 text-right font-semibold">{b.open_cleanup_debt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : (
            <section className="gf-card space-y-4 p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="display-title text-[17px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {data.selected_buyer.buyer_name} ({data.selected_buyer.purch_group})
                  </h3>
                  <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    {data.selected_buyer.buyer_email} · {data.selected_team.name}
                  </div>
                </div>
                <span className="pill-ok rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold">
                  FPY: {data.selected_buyer.fpy_pct}%
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="gf-subcard p-3"><div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Avg SLA</div><div className="mono-num text-[18px] font-semibold">{data.selected_buyer.avg_sla_mins}m</div></div>
                <div className="gf-subcard p-3"><div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Bailout Rate</div><div className="mono-num text-[18px] font-semibold">{data.selected_buyer.bailout_rate_pct}%</div></div>
                <div className="gf-subcard p-3"><div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Detention $</div><div className="mono-num text-[18px] font-semibold">${data.selected_buyer.detention_usd.toFixed(2)}</div></div>
                <div className="gf-subcard p-3"><div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Cleanup Debt</div><div className="mono-num text-[18px] font-semibold">{data.selected_buyer.open_cleanup_debt}</div></div>
              </div>
              <div className="space-y-2">
                <div className="text-[12.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>Open Tickets</div>
                {(data.selected_buyer.open_tickets || []).length === 0 ? (
                  <div className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>No open tickets for this buyer.</div>
                ) : (
                  data.selected_buyer.open_tickets.map((t) => (
                    <div key={t.exception_id} className="gf-subcard flex items-center justify-between px-4 py-2.5 text-[12.5px]">
                      <span><strong className="mono-num">{t.asn_number}</strong> · {t.vendor_name}</span>
                      <span className="pill-warn rounded-full px-2 py-0.5 text-[11px] font-medium">Tier {t.escalation_tier} · {t.elapsed_minutes}m</span>
                    </div>
                  ))
                )}
              </div>
            </section>
          )}
          <TrendChart series={data.trend_series} title="Supply Chain First-Pass Yield Trend" granularity={data.granularity} />
        </>
      )}

      {/* Buyer Drill-Down Drawer (for MRPC Team Analytics) */}
      <AnimatePresence>
        {buyerDrawer && (
          <>
            <motion.div
              key="bd-bg"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="fixed inset-0 z-40"
              style={{ backgroundColor: 'var(--overlay)' }}
              onClick={() => setBuyerDrawer(null)}
            />
            <motion.aside
              key="bd-panel"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={SPRING_DRAWER}
              className="gf-frosted-drawer fixed inset-y-0 right-0 z-50 flex w-[460px] max-w-full flex-col p-6"
            >
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h3 className="display-title text-[17px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {buyerDrawer.buyer_name} ({buyerDrawer.purch_group})
                  </h3>
                  <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{buyerDrawer.buyer_email}</div>
                </div>
                <button type="button" onClick={() => setBuyerDrawer(null)} className="gf-btn-secondary !h-8 !text-[12px]">Close</button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="gf-subcard p-3.5"><div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Avg SLA</div><div className="mono-num text-[20px] font-semibold">{buyerDrawer.avg_sla_mins}m</div></div>
                <div className="gf-subcard p-3.5"><div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>First-Pass Yield</div><div className="mono-num text-[20px] font-semibold">{buyerDrawer.fpy_pct}%</div></div>
                <div className="gf-subcard p-3.5"><div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Bailout Rate</div><div className="mono-num text-[20px] font-semibold">{buyerDrawer.bailout_rate_pct}%</div></div>
                <div className="gf-subcard p-3.5"><div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Open Cleanup Debt</div><div className="mono-num text-[20px] font-semibold">{buyerDrawer.open_cleanup_debt}</div></div>
              </div>
              <div className="mt-5 space-y-2">
                <div className="text-[12.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>Open Tickets</div>
                {(buyerDrawer.open_tickets || []).length === 0 ? (
                  <div className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>No open tickets.</div>
                ) : (
                  buyerDrawer.open_tickets.map((t) => (
                    <div key={t.exception_id} className="gf-subcard flex items-center justify-between px-3.5 py-2.5 text-[12.5px]">
                      <span><strong className="mono-num">{t.asn_number}</strong> · {t.vendor_name}</span>
                      <span className="pill-warn rounded-full px-2 py-0.5 text-[11px]">Tier {t.escalation_tier}</span>
                    </div>
                  ))
                )}
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
