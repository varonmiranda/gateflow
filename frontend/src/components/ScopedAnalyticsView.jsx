import { useEffect, useState } from 'react';
import { ArrowUpRight, ChevronRight } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { api } from '../api';
import { SegmentedControl, SPRING_DRAWER, STAGGER_CONTAINER, STAGGER_ITEM } from './MotionPrimitives';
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
  const [hoverIdx, setHoverIdx] = useState(null);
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
  const step = Math.max(1, Math.ceil(series.length / 10));
  const last = computed[computed.length - 1];
  const avgFpy = computed.length ? (computed.reduce((a, b) => a + b.fpy, 0) / computed.length).toFixed(1) : '0.0';
  const active = hoverIdx !== null && computed[hoverIdx] ? computed[hoverIdx] : null;
  const gradId = `area-grad-${title.replace(/[^a-zA-Z0-9]/g, '')}`;

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', bounce: 0, duration: 0.4 }}
      className="gf-card p-6"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="mono-num text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--bronze)' }}>
            DOH Runway &amp; Yield Trajectory
          </div>
          <h3 className="display-title mt-0.5 text-[15.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h3>
          <p className="mt-0.5 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
            Warm champagne trajectory across {granularity.toLowerCase()} buckets · Hover to inspect
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="pill-err mono-num rounded-[3px] px-2 py-0.5 text-[10px] font-medium uppercase">
            1.5 DOH Critical Threshold
          </span>
          <span className="pill-neutral mono-num rounded-[3px] px-2 py-0.5 text-[10.5px] font-medium">
            Avg {avgFpy}%
          </span>
          {last && (
            <span className="pill-warn mono-num rounded-[3px] px-2 py-0.5 text-[10.5px] font-semibold">
              Latest {last.fpy.toFixed(1)}%
            </span>
          )}
        </div>
      </div>

      <div className="relative">
        {active && (
          <div
            className="pointer-events-none absolute top-1 z-10 rounded-[4px] border px-3 py-1.5 text-[11.5px]"
            style={{
              left: `${Math.min(82, Math.max(4, (active.x / w) * 100 - 5))}%`,
              backgroundColor: 'var(--chart-tooltip-bg)',
              borderColor: 'var(--hairline-strong)',
              backdropFilter: 'blur(12px)',
              WebkitBackdropFilter: 'blur(12px)',
            }}
          >
            <div className="mono-num text-[10px]" style={{ color: 'var(--text-muted)' }}>{active.label}</div>
            <div className="mono-num font-semibold" style={{ color: 'var(--bronze-bright)' }}>{active.fpy.toFixed(1)}% FPY</div>
          </div>
        )}
        <svg viewBox={`0 0 ${w} ${h}`} className="h-[224px] w-full" onMouseLeave={() => setHoverIdx(null)}>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--bronze)" stopOpacity="0.28" />
              <stop offset="80%" stopColor="var(--bronze)" stopOpacity="0.04" />
              <stop offset="100%" stopColor="var(--bronze)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 25, 50, 75, 100].map((pct) => {
            const y = padT + inH - (pct / 100) * inH;
            return (
              <g key={pct}>
                <line
                  x1={padL}
                  y1={y}
                  x2={w - padR}
                  y2={y}
                  stroke="var(--chart-grid)"
                  strokeWidth="1"
                  strokeDasharray={pct === 0 ? undefined : '2 4'}
                />
                <text x={padL - 8} y={y + 3.5} fill="var(--chart-tick)" fontSize="10" fontFamily="JetBrains Mono" textAnchor="end">{pct}%</text>
              </g>
            );
          })}
          {/* Horizontal dashed muted crimson critical threshold line */}
          <line
            x1={padL}
            y1={padT + inH - 0.55 * inH}
            x2={w - padR}
            y2={padT + inH - 0.55 * inH}
            stroke="var(--err-solid)"
            strokeOpacity="0.65"
            strokeDasharray="5 5"
            strokeWidth="1"
          />
          <text
            x={w - padR - 4}
            y={padT + inH - 0.55 * inH - 5}
            fill="var(--err-text)"
            fontSize="9"
            fontFamily="JetBrains Mono"
            textAnchor="end"
          >
            1.5 DOH CRITICAL THRESHOLD
          </text>
          {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
          {pts && <polyline fill="none" stroke="var(--bronze)" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" points={pts} />}
          {active && (
            <g>
              <line x1={active.x} y1={padT} x2={active.x} y2={padT + inH} stroke="var(--hairline-strong)" strokeDasharray="3 3" strokeWidth="1" />
              <circle cx={active.x} cy={active.y} r="6.5" fill="var(--bronze)" opacity="0.22" />
              <circle cx={active.x} cy={active.y} r="3.4" fill="var(--bronze-bright)" stroke="var(--bg-surface)" strokeWidth="1.6" />
            </g>
          )}
          {!active && last && (
            <g>
              <circle cx={last.x} cy={last.y} r="6" fill="var(--bronze)" opacity="0.2" />
              <circle cx={last.x} cy={last.y} r="3" fill="var(--bronze-bright)" stroke="var(--bg-surface)" strokeWidth="1.5" />
            </g>
          )}
          {computed.map((pt, i) => (
            <rect
              key={`hit-${i}`}
              x={pt.x - Math.max(8, inW / Math.max(2, computed.length * 2))}
              y={padT}
              width={Math.max(16, inW / Math.max(1, computed.length))}
              height={inH}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(i)}
            />
          ))}
          {computed.map((pt, i) => {
            if (i % step !== 0 && i !== computed.length - 1) return null;
            return (
              <text key={pt.label + i} x={pt.x} y={h - 8} fill="var(--chart-tick)" fontSize="10" fontFamily="JetBrains Mono" textAnchor="middle">
                {pt.label}
              </text>
            );
          })}
        </svg>
      </div>
    </motion.section>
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
          <motion.div variants={STAGGER_CONTAINER} initial="hidden" animate="visible" className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {(data.kpis || []).map((k) => (
              <motion.div variants={STAGGER_ITEM} key={k.label} className="gf-card p-5">
                <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>{k.label}</div>
                <div className="kpi-num mt-2 text-[28px] font-semibold" style={{ color: 'var(--text-primary)' }}>{k.value}</div>
                <div className="mt-1 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>{k.sub}</div>
              </motion.div>
            ))}
          </motion.div>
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
          <motion.div variants={STAGGER_CONTAINER} initial="hidden" animate="visible" className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            {[
              { label: 'My Avg Clearance SLA', val: `${data.buyer.avg_sla_mins}m`, sub: 'Target <= 15m', tone: data.buyer.avg_sla_mins > 15 ? 'var(--err-text)' : 'var(--ok-text)' },
              { label: 'First-Pass Yield', val: `${data.buyer.fpy_pct}%`, sub: data.buyer.purch_group, tone: 'var(--ok-text)' },
              { label: 'Bailout Count / Rate', val: `${data.buyer.bailout_count} (${data.buyer.bailout_rate_pct}%)`, sub: 'Escalated resolutions', tone: 'var(--warn-text)' },
              { label: 'Open Cleanup Debt', val: data.buyer.open_cleanup_debt, sub: 'Click to inspect', tone: 'var(--err-text)', click: () => onOpenDrilldown?.('cleanup_debt') },
            ].map((k) => (
              <motion.div
                variants={STAGGER_ITEM}
                key={k.label}
                onClick={k.click}
                className={`${k.click ? 'gf-card-interactive group' : 'gf-card'} p-5`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>{k.label}</div>
                  {k.click && <ArrowUpRight className="h-3.5 w-3.5 opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100" style={{ color: 'var(--apple-blue)' }} />}
                </div>
                <div className="kpi-num mt-2 text-[24px] font-semibold" style={{ color: k.tone }}>{k.val}</div>
                <div className="mt-1 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>{k.sub}</div>
              </motion.div>
            ))}
          </motion.div>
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
          <motion.div variants={STAGGER_CONTAINER} initial="hidden" animate="visible" className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            {(data.kpis || []).map((k) => {
              const isDoh = k.label.includes('DOH');
              return (
                <motion.div
                  variants={STAGGER_ITEM}
                  key={k.label}
                  onClick={isDoh ? () => onOpenDrilldown?.('line_stop_risk') : undefined}
                  className={`${isDoh ? 'gf-card-interactive group' : 'gf-card'} p-5`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>{k.label}</div>
                    {isDoh && <ArrowUpRight className="h-3.5 w-3.5 opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100" style={{ color: 'var(--apple-blue)' }} />}
                  </div>
                  <div className="kpi-num mt-2 text-[26px] font-semibold" style={{ color: isDoh ? 'var(--err-text)' : 'var(--text-primary)' }}>{k.value}</div>
                  <div className="mt-1 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>{k.sub}</div>
                </motion.div>
              );
            })}
          </motion.div>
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
