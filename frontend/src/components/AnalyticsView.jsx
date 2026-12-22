import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../api';
import { TermTooltip, InteractiveAxisLabel } from './TermTooltip';
import { ScKpiRibbon } from './ScKpiRibbon';
import { Sparkline } from './Sparkline';
import { DecisionSimulator } from './DecisionSimulator';
import { SegmentedControl, SpringToggle, UnderlineTabs } from './MotionPrimitives';
import {
  humanizeErrorType,
  humanizeFeature,
  humanizeGranularity,
  humanizeShift,
} from '../utils/format';

const ERROR_COLORS = {
  ZERO_SCHEDULE_QTY: 'var(--err-solid)',
  MISSING_ASN: 'var(--warn-solid)',
  PART_MISMATCH: 'var(--apple-blue)',
  QTY_VARIANCE: 'var(--text-muted)',
};

const MODEL_LABELS = {
  gate_turnaround_driver: { text: 'Turnaround (OLS)', term: 'OLS_REGRESSION' },
  detention_cost_driver: { text: 'Detention Cost (OLS)', term: 'OLS_REGRESSION' },
  asn_block_risk: { text: 'Block Risk (Logistic)', term: 'LOGISTIC_REGRESSION' },
};

function buyerBarColor(avgMins, slaMins) {
  if (avgMins <= slaMins) return '#059669';
  if (avgMins <= slaMins + 10) return '#D97706';
  return '#DC2626';
}

export function AnalyticsView({
  data,
  scMetrics,
  regressions,
  loading,
  error,
  subTab,
  onChangeSubTab,
  onRefresh,
}) {
  const [togglingVendor, setTogglingVendor] = useState(null);
  const [toggleErr, setToggleErr] = useState('');
  const [selectedModel, setSelectedModel] = useState('gate_turnaround_driver');
  const [retraining, setRetraining] = useState(false);

  if (loading && !data) {
    return (
      <div className="gf-card p-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
        Loading analytics...
      </div>
    );
  }

  if (error) {
    return (
      <div className="gf-card pill-err px-4 py-3 text-[13px]">
        Unable to load analytics: {error}
      </div>
    );
  }

  if (!data) return null;

  const {
    summary,
    suppliers_at_risk = [],
    green_channel_viable = [],
    buyer_clearance_timeline = [],
    buyer_accountability = [],
    deo_capacity = [],
    issue_breakdown = [],
  } = data;

  const buyersList =
    buyer_accountability.length > 0 ? buyer_accountability : buyer_clearance_timeline;

  const granularityLabel = humanizeGranularity(scMetrics?.granularity || data?.granularity || 'DAILY');
  const trendSeries = scMetrics?.trend_series || scMetrics?.daily_trend_14d || [];
  const heatmap = scMetrics?.shift_error_heatmap || { columns: [], max_cell: 1, rows: [] };
  const scatter = scMetrics?.supplier_risk_scatter || [];
  const models = regressions?.models || [];
  const activeModel = models.find((m) => m.model_name === selectedModel) || models[0] || null;

  const slaTarget = summary?.sla_target_mins ?? 20;
  const maxBuyerMins = Math.max(slaTarget + 15, ...buyersList.map((b) => b.avg_clearance_mins), 50);
  const slaLinePct = Math.min(92, (slaTarget / maxBuyerMins) * 100);
  const maxDeoVelocity = Math.max(1, ...deo_capacity.map((d) => d.invoices_per_hour));
  const fastestDeoName = deo_capacity[0]?.deo_name;
  const maxIssueCount = Math.max(1, ...issue_breakdown.map((i) => i.count));

  const handleToggleGreenChannel = async (vendorName, nextVal) => {
    setTogglingVendor(vendorName);
    setToggleErr('');
    try {
      await api.toggleSupplierGreenChannel(vendorName, nextVal);
      await onRefresh({ silent: true });
    } catch (err) {
      setToggleErr(err.message);
    } finally {
      setTogglingVendor(null);
    }
  };

  const handleRetrain = async () => {
    setRetraining(true);
    try {
      await api.runRegressions();
      await onRefresh({ silent: true });
    } finally {
      setRetraining(false);
    }
  };

  // Dual-Axis Trend SVG
  const tW = 960;
  const tH = 220;
  const tPadL = 40;
  const tPadR = 18;
  const tPadT = 16;
  const tPadB = 28;
  const innerW = tW - tPadL - tPadR;
  const innerH = tH - tPadT - tPadB;
  const maxExc = Math.max(3, ...trendSeries.map((d) => d.exceptions));
  const tickStep = Math.max(1, Math.ceil(trendSeries.length / 10));
  const barWidth = Math.max(4, Math.min(20, (innerW / Math.max(1, trendSeries.length)) * 0.52));

  const trendLinePoints = trendSeries
    .map((d, i) => {
      const x = tPadL + (trendSeries.length > 1 ? (i / (trendSeries.length - 1)) * innerW : innerW / 2);
      const y = tPadT + innerH - (d.fpy_pct / 100) * innerH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  // Supplier Risk vs Volume Scatter SVG
  const sW = 520;
  const sH = 220;
  const sPadL = 42;
  const sPadR = 26;
  const sPadT = 16;
  const sPadB = 26;
  const sInW = sW - sPadL - sPadR;
  const sInH = sH - sPadT - sPadB;
  const maxVol = Math.max(14, ...scatter.map((p) => p.volume + 2));
  const yLabelOffsets = { Endurance: -10, Motherson: 12, Sundram: -10, Bosch: 12, Gabriel: -9 };

  // Regression Fit Scatter SVG
  const rPoints = activeModel?.scatter_points || [];
  const rW = 460;
  const rH = 256;
  const rPadL = 42;
  const rPadR = 18;
  const rPadT = 16;
  const rPadB = 28;
  const rInW = rW - rPadL - rPadR;
  const rInH = rH - rPadT - rPadB;
  const rxVals = rPoints.map((p) => p.x);
  const ryVals = rPoints.map((p) => (activeModel?.model_type === 'LOGISTIC' ? p.predicted : p.y));
  const rMinX = rxVals.length ? Math.min(...rxVals) : 0;
  const rMaxX = rxVals.length ? Math.max(...rxVals, rMinX + 1) : 1;
  const rMinY = ryVals.length ? Math.min(...ryVals) : 0;
  const rMaxY = ryVals.length ? Math.max(...ryVals, rMinY + 1) : 1;

  return (
    <div className="flex flex-col gap-5">
      {toggleErr && (
        <div className="gf-card pill-err px-4 py-3 text-[13px]">{toggleErr}</div>
      )}

      {/* 5-Card Supply Chain KPI Row */}
      <ScKpiRibbon kpis={scMetrics?.kpis} />

      {/* Clean Horizontal Sub-Tabs with sliding layoutId underline */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b" style={{ borderColor: 'var(--hairline)' }}>
        <UnderlineTabs
          layoutId="analytics-subtabs"
          value={subTab}
          onChange={onChangeSubTab}
          tabs={[
            { id: 'simulator', label: 'Decision Simulator' },
            { id: 'overview', label: 'Overview & Trends' },
            { id: 'accountability', label: 'Accountability & Capacity' },
            { id: 'regression', label: 'Regression Studio' },
          ]}
        />
        <span className="pb-3 text-[12px]" style={{ color: 'var(--text-muted)' }}>
          {trendSeries.length} {granularityLabel.toLowerCase()} intervals
        </span>
      </div>

      {/* TAB 0: Decision Simulator (Default Sub-Tab) */}
      {subTab === 'simulator' && (
        <DecisionSimulator onApplied={() => onRefresh({ silent: true })} />
      )}

      {/* TAB 1: Trends & Risk */}
      {subTab === 'overview' && (
        <div className="flex flex-col gap-5">
          <section className="gf-card p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  <TermTooltip termKey="TREND_14D_HEADER">Performance Trend</TermTooltip>
                </h2>
                <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  {granularityLabel} first-pass yield alongside exception volume
                </p>
              </div>
              <div className="flex items-center gap-4 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                <TermTooltip termKey="AXIS_FPY_PCT">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-0.5 w-3.5 rounded-full" style={{ backgroundColor: 'var(--chart-line)' }} />
                    First-pass yield %
                  </span>
                </TermTooltip>
                <TermTooltip termKey="ESCALATIONS">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: 'var(--chart-bar)', opacity: 0.6 }} />
                    Exceptions
                  </span>
                </TermTooltip>
              </div>
            </div>

            <div className="mb-1 flex items-center justify-between px-1">
              <InteractiveAxisLabel termKey="AXIS_FPY_PCT">First-pass yield (0–100%)</InteractiveAxisLabel>
              <InteractiveAxisLabel termKey="GRANULARITY_BUCKET">{granularityLabel} buckets</InteractiveAxisLabel>
            </div>
            <svg viewBox={`0 0 ${tW} ${tH}`} className="h-[224px] w-full">
              {[0, 25, 50, 75, 100].map((pct) => {
                const y = tPadT + innerH - (pct / 100) * innerH;
                return (
                  <g key={pct}>
                    <line x1={tPadL} y1={y} x2={tW - tPadR} y2={y} stroke="var(--chart-grid)" strokeWidth="1" />
                    <text x={tPadL - 8} y={y + 4} fill="var(--chart-tick)" fontSize="10" fontFamily="JetBrains Mono" textAnchor="end">
                      {pct}%
                    </text>
                  </g>
                );
              })}

              {trendSeries.map((d, i) => {
                const x = tPadL + (trendSeries.length > 1 ? (i / (trendSeries.length - 1)) * innerW : innerW / 2);
                const bh = (d.exceptions / maxExc) * innerH * 0.62;
                return (
                  <rect
                    key={d.bucket || d.date}
                    x={x - barWidth / 2}
                    y={tPadT + innerH - bh}
                    width={barWidth}
                    height={bh}
                    rx="2"
                    fill="var(--chart-bar)"
                    fillOpacity="0.38"
                  >
                    <title>{`${d.label}: ${d.fpy_pct}% yield · ${d.exceptions} exceptions · ${d.total_asns} shipments`}</title>
                  </rect>
                );
              })}

              {trendLinePoints && (
                <polyline fill="none" stroke="var(--chart-line)" strokeWidth="2.2" strokeLinejoin="round" points={trendLinePoints} />
              )}

              {trendSeries.map((d, i) => {
                const x = tPadL + (trendSeries.length > 1 ? (i / (trendSeries.length - 1)) * innerW : innerW / 2);
                const y = tPadT + innerH - (d.fpy_pct / 100) * innerH;
                const showTick = i % tickStep === 0 || i === trendSeries.length - 1;
                return (
                  <g key={`tk-${d.bucket || i}`}>
                    {trendSeries.length <= 32 && (
                      <circle cx={x} cy={y} r="3" fill="var(--chart-line)" />
                    )}
                    {showTick && (
                      <text x={x} y={tH - 8} fill="var(--chart-tick)" fontSize="10" fontFamily="JetBrains Mono" textAnchor="middle">
                        {d.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </section>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Shift x Root Cause Heatmap */}
            <section className="gf-card p-5">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    <TermTooltip termKey="SHIFT_HEATMAP_HEADER">Shift &amp; Root Cause Heatmap</TermTooltip>
                  </h2>
                  <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    Exception frequency by shift and failure mode
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-center">
                  <thead>
                    <tr className="h-8 text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                      <th className="w-[76px] text-left">
                        <TermTooltip termKey="AXIS_SHIFT">Shift</TermTooltip>
                      </th>
                      {heatmap.columns.map((col) => (
                        <th key={col} className="px-1">
                          <TermTooltip termKey="AXIS_ERROR_TYPE">{humanizeErrorType(col)}</TermTooltip>
                        </th>
                      ))}
                      <th className="w-[52px] text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {heatmap.rows.map((r) => (
                      <tr key={r.shift} className="h-12">
                        <td className="text-left text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                          {humanizeShift(r.shift)}
                        </td>
                        {r.cells.map((c) => {
                          const ratio = c.count / (heatmap.max_cell || 1);
                          const bg =
                            c.count === 0
                              ? 'var(--bg-subtle)'
                              : ratio >= 0.7
                              ? 'rgba(220, 38, 38, 0.22)'
                              : ratio >= 0.35
                              ? 'rgba(217, 119, 6, 0.20)'
                              : 'rgba(217, 119, 6, 0.09)';
                          const textCol =
                            c.count === 0
                              ? 'var(--text-muted)'
                              : ratio >= 0.7
                              ? 'var(--err-text)'
                              : 'var(--text-primary)';
                          return (
                            <td key={c.error_type} className="p-1">
                              <div
                                style={{ backgroundColor: bg, color: textCol, borderColor: 'var(--border-color)' }}
                                className="mono-num flex h-10 items-center justify-center rounded-md border text-[13px] font-semibold"
                              >
                                {c.count}
                              </div>
                            </td>
                          );
                        })}
                        <td className="mono-num text-right text-[13px] font-semibold" style={{ color: 'var(--warn-text)' }}>
                          {r.row_total}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Supplier Volume vs Risk Quadrant */}
            <section className="gf-card p-5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    <TermTooltip termKey="SUPPLIER_QUADRANT_HEADER">Supplier Volume vs. Risk</TermTooltip>
                  </h2>
                  <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    Green markers indicate active Express Lane suppliers
                  </p>
                </div>
              </div>
              <div className="mb-1 flex items-center justify-between px-1">
                <InteractiveAxisLabel termKey="AXIS_BLOCK_RATE">Block rate (%)</InteractiveAxisLabel>
                <InteractiveAxisLabel termKey="AXIS_INVOICE_VOLUME">Shipment volume</InteractiveAxisLabel>
              </div>
              <svg viewBox={`0 0 ${sW} ${sH}`} className="h-[208px] w-full">
                {[0, 25, 50, 75, 100].map((pct) => {
                  const y = sPadT + sInH - (pct / 100) * sInH;
                  return (
                    <g key={pct}>
                      <line x1={sPadL} y1={y} x2={sW - sPadR} y2={y} stroke="var(--chart-grid)" strokeWidth="1" />
                      <text x={sPadL - 6} y={y + 3} fill="var(--chart-tick)" fontSize="9.5" fontFamily="JetBrains Mono" textAnchor="end">
                        {pct}%
                      </text>
                    </g>
                  );
                })}
                <line
                  x1={sPadL}
                  y1={sPadT + sInH - 0.4 * sInH}
                  x2={sW - sPadR}
                  y2={sPadT + sInH - 0.4 * sInH}
                  stroke="#DC2626"
                  strokeWidth="1"
                  strokeDasharray="4 3"
                  strokeOpacity="0.6"
                />
                {scatter.map((p) => {
                  const shortName = p.vendor_name.split(' ')[0];
                  const x = sPadL + (p.volume / maxVol) * sInW;
                  const y = sPadT + sInH - (p.risk_rate_pct / 100) * sInH;
                  const fill = p.green_channel_enabled
                    ? '#059669'
                    : p.risk_rate_pct >= 40
                    ? '#DC2626'
                    : p.risk_rate_pct > 0
                    ? '#D97706'
                    : '#6B7280';
                  const anchor = x > sW - 110 ? 'end' : 'start';
                  const dx = anchor === 'end' ? -8 : 8;
                  const dy = yLabelOffsets[shortName] ?? 3;
                  return (
                    <g key={p.vendor_name}>
                      <circle cx={x} cy={y} r="5" fill={fill} stroke="var(--bg-surface)" strokeWidth="1.5">
                        <title>{`${p.vendor_name}: ${p.volume} shipments · ${p.risk_rate_pct}% risk`}</title>
                      </circle>
                      <text x={x + dx} y={y + dy} fill="var(--chart-tick)" fontSize="10" fontFamily="Inter" textAnchor={anchor}>
                        {shortName}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: Accountability & Capacity */}
      {subTab === 'accountability' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Buyer Accountability Scorecard */}
          <section className="gf-card overflow-hidden">
            <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--border-color)' }}>
              <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                <TermTooltip termKey="BUYER_TIMELINE_HEADER">Buyer accountability</TermTooltip>
              </h2>
              <span className="pill-neutral rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                <TermTooltip termKey="AXIS_SLA_TARGET_20M" underline={false}>SLA: {slaTarget}m</TermTooltip>
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="gf-th">
                    <th className="px-4"><TermTooltip termKey="PURCH_GROUP">Buyer</TermTooltip></th>
                    <th className="px-3 text-right"><TermTooltip termKey="BAILOUT_RATE">Bailout %</TermTooltip></th>
                    <th className="px-3 text-right"><TermTooltip termKey="CLEANUP_DEBT">Debt</TermTooltip></th>
                    <th className="px-3 text-right"><TermTooltip termKey="AVG_BUYER_SLA">Avg time</TermTooltip></th>
                    <th className="px-4 text-center"><TermTooltip termKey="TREND_SPARKLINE">Trend</TermTooltip></th>
                  </tr>
                </thead>
                <tbody>
                  {buyersList.map((b) => {
                    const color = buyerBarColor(b.avg_clearance_mins, slaTarget);
                    return (
                      <tr key={b.buyer_email} className="gf-tr text-[13px]">
                        <td className="px-4 font-medium whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>
                          {b.buyer_name}
                        </td>
                        <td className="mono-num px-3 text-right" style={{ color: 'var(--warn-text)' }}>
                          {(b.bailout_rate_pct ?? 0).toFixed(1)}%
                        </td>
                        <td className="mono-num px-3 text-right font-medium" style={{ color: (b.cleanup_debt ?? 0) > 0 ? 'var(--err-text)' : 'var(--ok-text)' }}>
                          {b.cleanup_debt ?? 0}
                        </td>
                        <td className="mono-num px-3 text-right font-semibold" style={{ color }}>
                          {b.avg_clearance_mins.toFixed(1)}m
                        </td>
                        <td className="px-4 text-center">
                          <Sparkline points={b.trend_sparkline} higherIsWorse={true} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Buyer Clearance Timeline */}
          <section className="gf-card p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                <TermTooltip termKey="BUYER_TIMELINE_HEADER">Buyer approval time</TermTooltip>
              </h2>
              <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>Target: {slaTarget}m SLA</span>
            </div>
            <div className="space-y-4">
              {buyersList.map((b) => {
                const widthPct = Math.min(100, (b.avg_clearance_mins / maxBuyerMins) * 100);
                const color = buyerBarColor(b.avg_clearance_mins, slaTarget);
                return (
                  <div key={b.buyer_email} className="space-y-1.5">
                    <div className="flex items-baseline justify-between text-[13px]">
                      <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{b.buyer_name}</span>
                      <span className="mono-num font-semibold" style={{ color }}>{b.avg_clearance_mins.toFixed(1)}m</span>
                    </div>
                    <div className="relative h-4 w-full overflow-hidden rounded" style={{ backgroundColor: 'var(--bg-hover)' }}>
                      <div className="h-full rounded" style={{ width: `${widthPct}%`, backgroundColor: color }} />
                      <div
                        className="pointer-events-none absolute inset-y-0 border-l-2 border-dashed"
                        style={{ left: `${slaLinePct}%`, borderColor: 'var(--text-muted)' }}
                      />
                    </div>
                  </div>
                );
              })}
              <div className="relative h-4 border-t pt-1" style={{ borderColor: 'var(--border-color)' }}>
                <span className="mono-num absolute left-0 text-[11px]" style={{ color: 'var(--text-muted)' }}>0m</span>
                <span className="absolute -translate-x-1/2 text-[11px] font-medium" style={{ left: `${slaLinePct}%` }}>
                  <InteractiveAxisLabel termKey="AXIS_SLA_TARGET_20M">{slaTarget}m SLA</InteractiveAxisLabel>
                </span>
                <span className="mono-num absolute right-0 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  <InteractiveAxisLabel termKey="AXIS_CLEARANCE_MINS">{Math.round(maxBuyerMins)}m</InteractiveAxisLabel>
                </span>
              </div>
            </div>
          </section>

          {/* Suppliers at Risk */}
          <section className="gf-card overflow-hidden">
            <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--border-color)' }}>
              <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>Suppliers at risk</h2>
              <span className="pill-err rounded-full px-2.5 py-0.5 text-[11px] font-medium">{suppliers_at_risk.length} flagged</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="gf-th">
                    <th className="px-4">Supplier</th>
                    <th className="px-3 text-right"><TermTooltip termKey="RISK_RATE">Risk rate</TermTooltip></th>
                    <th className="px-3">Top issue</th>
                    <th className="px-4 text-center"><TermTooltip termKey="TREND_SPARKLINE">Trend</TermTooltip></th>
                  </tr>
                </thead>
                <tbody>
                  {suppliers_at_risk.map((row) => (
                    <tr key={row.vendor_name} className="gf-tr text-[13px]">
                      <td className="px-4 font-medium" style={{ color: 'var(--text-primary)' }}>{row.vendor_name}</td>
                      <td className="mono-num px-3 text-right font-semibold" style={{ color: 'var(--err-text)' }}>
                        {row.risk_rate_pct.toFixed(1)}%
                      </td>
                      <td className="px-3 whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                        {humanizeErrorType(row.top_issue)}
                      </td>
                      <td className="px-4 text-center">
                        <Sparkline points={row.trend_sparkline} higherIsWorse={true} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Green Channel Viable */}
          <section className="gf-card overflow-hidden">
            <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--border-color)' }}>
              <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                <TermTooltip termKey="GREEN_CHANNEL">Green Channel viable</TermTooltip>
              </h2>
              <span className="pill-ok rounded-full px-2.5 py-0.5 text-[11px] font-medium">95%+ clean</span>
            </div>
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="gf-th">
                  <th className="px-4">Supplier</th>
                  <th className="px-4 text-right"><TermTooltip termKey="CLEAN_PCT">Clean rate</TermTooltip></th>
                  <th className="px-4 text-right">Deliveries</th>
                  <th className="px-4 text-right"><TermTooltip termKey="GREEN_CHANNEL">Express lane</TermTooltip></th>
                </tr>
              </thead>
              <tbody>
                {green_channel_viable.map((row) => {
                  const enabled = row.green_channel_enabled;
                  return (
                    <tr key={row.vendor_name} className="gf-tr text-[13px]">
                      <td className="px-4 font-medium" style={{ color: 'var(--text-primary)' }}>{row.vendor_name}</td>
                      <td className="mono-num px-4 text-right font-semibold" style={{ color: 'var(--ok-text)' }}>{row.clean_rate_pct.toFixed(1)}%</td>
                      <td className="mono-num px-4 text-right" style={{ color: 'var(--text-secondary)' }}>{row.total_count}</td>
                      <td className="px-4 text-right">
                        <div className="flex justify-end">
                          <SpringToggle
                            checked={enabled}
                            disabled={togglingVendor === row.vendor_name}
                            onChange={(next) => handleToggleGreenChannel(row.vendor_name, next)}
                            ariaLabel={`Express Lane for ${row.vendor_name}`}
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

          {/* DEO Capacity */}
          <section className="gf-card overflow-hidden">
            <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--border-color)' }}>
              <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                <TermTooltip termKey="DEO_CAPACITY_HEADER">DEO capacity &amp; velocity</TermTooltip>
              </h2>
              {fastestDeoName && (
                <span className="pill-ok rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                  Fastest: {fastestDeoName}
                </span>
              )}
            </div>
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="gf-th">
                  <th className="px-4">Operator</th>
                  <th className="px-3 text-right">Processed</th>
                  <th className="px-3 text-right"><TermTooltip termKey="AVG_SEC_PER_INV">Sec/inv</TermTooltip></th>
                  <th className="px-3 text-right"><TermTooltip termKey="INV_PER_HR">Inv/hr</TermTooltip></th>
                  <th className="px-4">Velocity</th>
                </tr>
              </thead>
              <tbody>
                {deo_capacity.map((row, idx) => (
                  <tr key={row.deo_name} className="gf-tr text-[13px]">
                    <td className="px-4 font-medium" style={{ color: 'var(--text-primary)' }}>{row.deo_name}</td>
                    <td className="mono-num px-3 text-right" style={{ color: 'var(--text-secondary)' }}>{row.total_processed}</td>
                    <td className="mono-num px-3 text-right" style={{ color: 'var(--text-secondary)' }}>{row.avg_seconds_per_invoice.toFixed(1)}s</td>
                    <td className="mono-num px-3 text-right font-semibold" style={{ color: idx === 0 ? 'var(--ok-text)' : 'var(--text-primary)' }}>
                      {row.invoices_per_hour.toFixed(1)}
                    </td>
                    <td className="px-4">
                      <div className="h-2 w-24 rounded-full" style={{ backgroundColor: 'var(--bg-hover)' }}>
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${(row.invoices_per_hour / maxDeoVelocity) * 100}%`,
                            backgroundColor: idx === 0 ? '#059669' : '#9CA3AF',
                          }}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* Root Cause Pareto */}
          <section className="gf-card p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                <TermTooltip termKey="PARETO_HEADER">Root cause Pareto</TermTooltip>
              </h2>
              <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {summary?.total_exceptions ?? 0} total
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
        </div>
      )}

      {/* Optional direct access to Regression Studio when triggered via Command Palette */}
      {subTab === 'regression' && (
        <section className="gf-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4" style={{ borderColor: 'var(--border-color)' }}>
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                <TermTooltip termKey="REGRESSION_STUDIO_HEADER">Regression Studio</TermTooltip>
              </h2>
              <SegmentedControl
                layoutId="regression-model-picker"
                size="sm"
                value={activeModel?.model_name || selectedModel}
                onChange={setSelectedModel}
                options={models.map((m) => {
                  const meta = MODEL_LABELS[m.model_name] || { text: m.model_name, term: 'OLS_REGRESSION' };
                  return {
                    value: m.model_name,
                    label: (
                      <TermTooltip termKey={meta.term} underline={false}>
                        {meta.text}
                      </TermTooltip>
                    ),
                  };
                })}
              />
            </div>
            <button type="button" disabled={retraining} onClick={handleRetrain} className="gf-btn-secondary !h-8 !text-[12px]">
              <RefreshCw className={`h-3.5 w-3.5 ${retraining ? 'animate-spin' : ''}`} />
              <span>{retraining ? 'Retraining...' : 'Retrain models'}</span>
            </button>
          </div>

          {!activeModel ? (
            <div className="px-4 py-16 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
              No regression models available yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12">
              <div className="border-b lg:col-span-6 lg:border-r lg:border-b-0" style={{ borderColor: 'var(--border-color)' }}>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3 text-[12px]" style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>
                    Target: <strong style={{ color: 'var(--text-primary)' }}>{humanizeFeature(activeModel.target_metric)}</strong>
                  </span>
                  <span className="flex items-center gap-3 mono-num">
                    <span>
                      <TermTooltip termKey="R_SQUARED">R²</TermTooltip>:{' '}
                      <strong style={{ color: activeModel.r_squared >= 0.5 ? 'var(--ok-text)' : 'var(--warn-text)' }}>
                        {activeModel.r_squared.toFixed(3)}
                      </strong>
                    </span>
                    <TermTooltip termKey="SAMPLE_SIZE_N">n={activeModel.sample_size}</TermTooltip>
                    <TermTooltip termKey="STAT_SIGNIFICANCE">
                      <span className="pill-ok rounded-full px-2 py-0.5 text-[11px] font-medium">p &lt; 0.05</span>
                    </TermTooltip>
                  </span>
                </div>
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="gf-th">
                      <th className="px-4">Feature</th>
                      <th className="px-4 text-right"><TermTooltip termKey="BETA_COEFFICIENT">Beta</TermTooltip></th>
                      <th className="px-4 text-right"><TermTooltip termKey="P_VALUE">p-value</TermTooltip></th>
                      <th className="px-4 text-center"><TermTooltip termKey="SLOPE_EQUATION">Impact</TermTooltip></th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeModel.coefficients.map((c) => {
                      const sig = c.p_value < 0.05;
                      return (
                        <tr key={c.feature} className="gf-tr text-[13px]">
                          <td className="px-4 font-medium" style={{ color: 'var(--text-primary)' }}>
                            {humanizeFeature(c.feature)}
                          </td>
                          <td className="mono-num px-4 text-right font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {c.beta > 0 ? `+${c.beta.toFixed(3)}` : c.beta.toFixed(3)}
                          </td>
                          <td className="mono-num px-4 text-right" style={{ color: sig ? 'var(--ok-text)' : 'var(--text-muted)', fontWeight: sig ? 600 : 400 }}>
                            {c.p_value.toFixed(3)}
                          </td>
                          <td className="px-4 text-center">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                c.direction === 'positive'
                                  ? 'pill-err'
                                  : c.direction === 'negative'
                                  ? 'pill-ok'
                                  : 'pill-neutral'
                              }`}
                            >
                              {c.direction === 'positive' ? 'Increases' : c.direction === 'negative' ? 'Reduces' : 'Neutral'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-col justify-center p-5 lg:col-span-6">
                <div className="mb-1 flex items-center justify-between px-1">
                  <InteractiveAxisLabel termKey={activeModel.model_type === 'LOGISTIC' ? 'AXIS_BLOCK_RATE' : 'AXIS_TAT_MINS'}>
                    {activeModel.model_type === 'LOGISTIC' ? 'Predicted block probability' : 'Actual value'}
                  </InteractiveAxisLabel>
                  <InteractiveAxisLabel termKey="AXIS_STD_BETA">
                    {activeModel.model_type === 'LOGISTIC' ? 'Supplier block rate' : 'Predicted fit'}
                  </InteractiveAxisLabel>
                </div>
                <svg viewBox={`0 0 ${rW} ${rH}`} className="h-[268px] w-full">
                  <line x1={rPadL} y1={rPadT} x2={rPadL} y2={rH - rPadB} stroke="var(--chart-grid)" strokeWidth="1" />
                  <line x1={rPadL} y1={rH - rPadB} x2={rW - rPadR} y2={rH - rPadB} stroke="var(--chart-grid)" strokeWidth="1" />
                  {activeModel.model_type === 'OLS_LINEAR' && (
                    <line x1={rPadL} y1={rH - rPadB} x2={rW - rPadR} y2={rPadT} stroke="var(--chart-tick)" strokeWidth="1" strokeDasharray="4 4" strokeOpacity="0.6" />
                  )}
                  {rPoints.slice(0, 75).map((pt, i) => {
                    const yVal = activeModel.model_type === 'LOGISTIC' ? pt.predicted : pt.y;
                    const x = rPadL + ((pt.x - rMinX) / Math.max(1e-6, rMaxX - rMinX)) * rInW;
                    const y = rPadT + rInH - ((yVal - rMinY) / Math.max(1e-6, rMaxY - rMinY)) * rInH;
                    const color =
                      activeModel.model_type === 'LOGISTIC'
                        ? pt.y >= 0.5
                          ? '#DC2626'
                          : '#059669'
                        : 'var(--apple-blue)';
                    return (
                      <circle key={`${pt.label}-${i}`} cx={x} cy={y} r="4" fill={color} fillOpacity="0.72">
                        <title>{`${pt.label}: x=${pt.x}, y=${yVal}`}</title>
                      </circle>
                    );
                  })}
                  <text x={rPadL - 6} y={rPadT + 8} fill="var(--chart-tick)" fontSize="9.5" fontFamily="JetBrains Mono" textAnchor="end">
                    {rMaxY.toFixed(1)}
                  </text>
                  <text x={rPadL - 6} y={rH - rPadB} fill="var(--chart-tick)" fontSize="9.5" fontFamily="JetBrains Mono" textAnchor="end">
                    {rMinY.toFixed(1)}
                  </text>
                </svg>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
