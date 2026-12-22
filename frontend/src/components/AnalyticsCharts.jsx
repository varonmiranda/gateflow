import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../api';
import { TermTooltip, InteractiveAxisLabel } from './TermTooltip';

const HEATMAP_SHORT = {
  ZERO_SCHEDULE_QTY: 'ZERO_SCHED',
  QTY_VARIANCE: 'QTY_VAR',
  PART_MISMATCH: 'PART_MIS',
  MISSING_ASN: 'MISS_ASN',
};

const MODEL_LABELS = {
  gate_turnaround_driver: { text: 'TURNAROUND OLS', term: 'OLS_REGRESSION' },
  detention_cost_driver: { text: 'DETENTION OLS', term: 'OLS_REGRESSION' },
  asn_block_risk: { text: 'BLOCK RISK LOGIT', term: 'LOGISTIC_REGRESSION' },
};

export function AnalyticsCharts({ scMetrics, regressions, onRetrained }) {
  const [selectedModel, setSelectedModel] = useState('gate_turnaround_driver');
  const [retraining, setRetraining] = useState(false);

  const daily = scMetrics?.daily_trend_14d || [];
  const heatmap = scMetrics?.shift_error_heatmap || { columns: [], max_cell: 1, rows: [] };
  const scatter = scMetrics?.supplier_risk_scatter || [];
  const models = regressions?.models || [];
  const activeModel =
    models.find((m) => m.model_name === selectedModel) || models[0] || null;

  const handleRetrain = async () => {
    setRetraining(true);
    try {
      await api.runRegressions();
      await onRetrained();
    } finally {
      setRetraining(false);
    }
  };

  // --- SVG helpers: 14-day Trend ---
  const tW = 520;
  const tH = 148;
  const tPadL = 32;
  const tPadR = 12;
  const tPadT = 12;
  const tPadB = 22;
  const innerW = tW - tPadL - tPadR;
  const innerH = tH - tPadT - tPadB;
  const maxExc = Math.max(3, ...daily.map((d) => d.exceptions));

  const trendLinePoints = daily
    .map((d, i) => {
      const x = tPadL + (daily.length > 1 ? (i / (daily.length - 1)) * innerW : innerW / 2);
      const y = tPadT + innerH - (d.fpy_pct / 100) * innerH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  // --- SVG helpers: Supplier Risk vs Volume Scatter (with smart label offset to avoid overlap) ---
  const sW = 520;
  const sH = 182;
  const sPadL = 38;
  const sPadR = 26;
  const sPadT = 16;
  const sPadB = 24;
  const sInW = sW - sPadL - sPadR;
  const sInH = sH - sPadT - sPadB;
  const maxVol = Math.max(14, ...scatter.map((p) => p.volume + 2));

  // Hand-tuned vertical nudges for overlapping close-X supplier dots
  const yLabelOffsets = {
    Endurance: -9,
    Motherson: 11,
    Sundram: -10,
    Bosch: 11,
    Gabriel: -8,
  };

  // --- SVG helpers: Regression Actual vs Predicted ---
  const rPoints = activeModel?.scatter_points || [];
  const rW = 340;
  const rH = 156;
  const rPadL = 34;
  const rPadR = 14;
  const rPadT = 10;
  const rPadB = 20;
  const rInW = rW - rPadL - rPadR;
  const rInH = rH - rPadT - rPadB;
  const rxVals = rPoints.map((p) => p.x);
  const ryVals = rPoints.map((p) => (activeModel?.model_type === 'LOGISTIC' ? p.predicted : p.y));
  const rMinX = rxVals.length ? Math.min(...rxVals) : 0;
  const rMaxX = rxVals.length ? Math.max(...rxVals, rMinX + 1) : 1;
  const rMinY = ryVals.length ? Math.min(...ryVals) : 0;
  const rMaxY = ryVals.length ? Math.max(...ryVals, rMinY + 1) : 1;

  return (
    <div className="border-b border-[#22262E]">
      {/* Row A: 14-Day Daily Trend + Shift x Error Heatmap */}
      <div className="grid grid-cols-1 border-b border-[#22262E] lg:grid-cols-2">
        {/* VIZ 1: 14-Day Daily Trend */}
        <section className="flex flex-col border-b border-[#22262E] lg:border-r lg:border-b-0">
          <div className="flex h-9 items-center justify-between border-b border-[#22262E] bg-[#111317] px-4">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#F3F4F6]">
              <TermTooltip termKey="TREND_14D_HEADER">
                V1 // 14-Day Daily Trend (FPY % vs Exceptions)
              </TermTooltip>
            </h2>
            <div className="mono flex items-center gap-3 text-[10px] text-[#8A92A0]">
              <TermTooltip termKey="AXIS_FPY_PCT">
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-3 bg-[#10B981]" /> FPY %
                </span>
              </TermTooltip>
              <TermTooltip termKey="ESCALATIONS">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 bg-[#F59E0B]/70" /> EXC
                </span>
              </TermTooltip>
            </div>
          </div>
          <div className="bg-[#0A0B0D] px-3 py-2.5">
            <div className="mb-1 flex items-center justify-between px-1">
              <InteractiveAxisLabel termKey="AXIS_FPY_PCT">Y: FPY % (0-100)</InteractiveAxisLabel>
              <InteractiveAxisLabel termKey="TREND_14D_HEADER">X: 14D DATE WINDOW</InteractiveAxisLabel>
            </div>
            <svg viewBox={`0 0 ${tW} ${tH}`} className="h-[154px] w-full">
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const y = tPadT + innerH - frac * innerH;
                return (
                  <g key={frac}>
                    <line x1={tPadL} y1={y} x2={tW - tPadR} y2={y} stroke="#22262E" strokeWidth="1" />
                    <text x={tPadL - 5} y={y + 3} fill="#555D6B" fontSize="9" fontFamily="JetBrains Mono" textAnchor="end">
                      {Math.round(frac * 100)}
                    </text>
                  </g>
                );
              })}

              {daily.map((d, i) => {
                const x = tPadL + (daily.length > 1 ? (i / (daily.length - 1)) * innerW : innerW / 2);
                const bh = (d.exceptions / maxExc) * innerH * 0.65;
                return (
                  <rect
                    key={d.date}
                    x={x - 5}
                    y={tPadT + innerH - bh}
                    width="10"
                    height={bh}
                    fill="#F59E0B"
                    fillOpacity="0.45"
                  >
                    <title>{`${d.label}: ${d.exceptions} exc | ${d.fpy_pct}% FPY | ${d.total_asns} ASNs`}</title>
                  </rect>
                );
              })}

              {trendLinePoints && (
                <polyline fill="none" stroke="#10B981" strokeWidth="1.75" points={trendLinePoints} />
              )}
              {daily.map((d, i) => {
                const x = tPadL + (daily.length > 1 ? (i / (daily.length - 1)) * innerW : innerW / 2);
                const y = tPadT + innerH - (d.fpy_pct / 100) * innerH;
                return (
                  <g key={`pt-${d.date}`}>
                    <circle cx={x} cy={y} r="2.5" fill="#10B981" />
                    {i % 2 === 0 && (
                      <text x={x} y={tH - 5} fill="#555D6B" fontSize="8.5" fontFamily="JetBrains Mono" textAnchor="middle">
                        {d.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        </section>

        {/* VIZ 2: Shift x Error Heatmap Matrix */}
        <section className="flex flex-col">
          <div className="flex h-9 items-center justify-between border-b border-[#22262E] bg-[#111317] px-4">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#F3F4F6]">
              <TermTooltip termKey="SHIFT_HEATMAP_HEADER">
                V2 // Shift × Error Heatmap Matrix
              </TermTooltip>
            </h2>
            <span className="mono text-[10px] text-[#8A92A0]">
              INTENSITY: 0 → {heatmap.max_cell}
            </span>
          </div>
          <div className="flex flex-1 flex-col justify-center bg-[#0A0B0D] px-4 py-3">
            <table className="w-full table-fixed border-collapse text-center">
              <thead>
                <tr className="h-7 text-[10px] font-semibold uppercase tracking-wider text-[#555D6B]">
                  <th className="w-[84px] text-left">
                    <TermTooltip termKey="AXIS_SHIFT">SHIFT</TermTooltip>
                  </th>
                  {heatmap.columns.map((col) => (
                    <th key={col} className="mono px-1">
                      <TermTooltip termKey="AXIS_ERROR_TYPE">
                        {HEATMAP_SHORT[col] || col}
                      </TermTooltip>
                    </th>
                  ))}
                  <th className="w-[54px] text-right">SUM</th>
                </tr>
              </thead>
              <tbody>
                {heatmap.rows.map((r) => (
                  <tr key={r.shift} className="h-11">
                    <td className="mono text-left text-[11px] font-semibold text-[#F3F4F6]">
                      {r.shift.replace('_', ' ')}
                    </td>
                    {r.cells.map((c) => {
                      const ratio = c.count / (heatmap.max_cell || 1);
                      const bg =
                        c.count === 0
                          ? '#111317'
                          : ratio >= 0.7
                          ? 'rgba(239, 68, 68, 0.45)'
                          : ratio >= 0.35
                          ? 'rgba(245, 158, 11, 0.32)'
                          : 'rgba(245, 158, 11, 0.14)';
                      const textCol =
                        c.count === 0 ? '#555D6B' : ratio >= 0.7 ? '#F3F4F6' : '#E5E7EB';
                      return (
                        <td key={c.error_type} className="p-0.5">
                          <div
                            style={{ backgroundColor: bg, color: textCol }}
                            className="mono flex h-9 items-center justify-center border border-[#22262E] text-[12px] font-semibold"
                          >
                            {c.count}
                          </div>
                        </td>
                      );
                    })}
                    <td className="mono text-right text-[12px] font-semibold text-[#F59E0B]">
                      {r.row_total}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Row B: Supplier Risk vs Volume Scatter + Regression Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* VIZ 3: Supplier Risk vs Volume Scatter */}
        <section className="flex flex-col border-b border-[#22262E] lg:col-span-5 lg:border-r lg:border-b-0">
          <div className="flex h-9 items-center justify-between border-b border-[#22262E] bg-[#111317] px-4">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#F3F4F6]">
              <TermTooltip termKey="SUPPLIER_QUADRANT_HEADER">
                V3 // Supplier Risk vs. Volume
              </TermTooltip>
            </h2>
            <InteractiveAxisLabel termKey="GREEN_CHANNEL">
              GREEN = EXPRESS LANE
            </InteractiveAxisLabel>
          </div>
          <div className="bg-[#0A0B0D] px-3 py-2.5">
            <div className="mb-1 flex items-center justify-between px-1">
              <InteractiveAxisLabel termKey="AXIS_BLOCK_RATE">Y: BLOCK RATE %</InteractiveAxisLabel>
              <InteractiveAxisLabel termKey="AXIS_INVOICE_VOLUME">X: ASN VOLUME</InteractiveAxisLabel>
            </div>
            <svg viewBox={`0 0 ${sW} ${sH}`} className="h-[178px] w-full">
              {[0, 25, 50, 75, 100].map((pct) => {
                const y = sPadT + sInH - (pct / 100) * sInH;
                return (
                  <g key={pct}>
                    <line x1={sPadL} y1={y} x2={sW - sPadR} y2={y} stroke="#22262E" strokeWidth="1" />
                    <text x={sPadL - 5} y={y + 3} fill="#555D6B" fontSize="9" fontFamily="JetBrains Mono" textAnchor="end">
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
                stroke="#EF4444"
                strokeWidth="1"
                strokeDasharray="3 3"
                strokeOpacity="0.55"
              />
              {scatter.map((p) => {
                const shortName = p.vendor_name.split(' ')[0];
                const x = sPadL + (p.volume / maxVol) * sInW;
                const y = sPadT + sInH - (p.risk_rate_pct / 100) * sInH;
                const fill = p.green_channel_enabled
                  ? '#10B981'
                  : p.risk_rate_pct >= 40
                  ? '#EF4444'
                  : p.risk_rate_pct > 0
                  ? '#F59E0B'
                  : '#8A92A0';
                const anchor = x > sW - 110 ? 'end' : 'start';
                const dx = anchor === 'end' ? -7 : 7;
                const dy = yLabelOffsets[shortName] ?? 3;
                return (
                  <g key={p.vendor_name}>
                    <circle cx={x} cy={y} r="4" fill={fill} stroke="#0A0B0D" strokeWidth="1">
                      <title>{`${p.vendor_name}: ${p.volume} ASNs, ${p.risk_rate_pct}% risk`}</title>
                    </circle>
                    <text
                      x={x + dx}
                      y={y + dy}
                      fill="#8A92A0"
                      fontSize="8.5"
                      fontFamily="JetBrains Mono"
                      textAnchor={anchor}
                    >
                      {shortName}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </section>

        {/* VIZ 4: Regression Studio */}
        <section className="flex flex-col lg:col-span-7">
          <div className="flex h-9 items-center justify-between border-b border-[#22262E] bg-[#111317] px-4">
            <div className="flex items-center gap-3">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#F3F4F6]">
                <TermTooltip termKey="REGRESSION_STUDIO_HEADER">
                  V4 // Regression Studio
                </TermTooltip>
              </h2>
              <div className="flex items-center border border-[#22262E] bg-[#0A0B0D]">
                {models.map((m) => {
                  const meta = MODEL_LABELS[m.model_name] || { text: m.model_name, term: 'OLS_REGRESSION' };
                  return (
                    <button
                      key={m.model_name}
                      type="button"
                      onClick={() => setSelectedModel(m.model_name)}
                      className={`mono h-6 border-r border-[#22262E] px-2 text-[9px] font-semibold tracking-wider last:border-r-0 ${
                        activeModel?.model_name === m.model_name
                          ? 'bg-[#E5E7EB] text-[#0A0B0D]'
                          : 'text-[#8A92A0] hover:text-[#F3F4F6]'
                      }`}
                    >
                      <TermTooltip termKey={meta.term} underline={false}>
                        {meta.text}
                      </TermTooltip>
                    </button>
                  );
                })}
              </div>
            </div>
            <button
              type="button"
              disabled={retraining}
              onClick={handleRetrain}
              className="mono inline-flex h-6 items-center gap-1 rounded-[2px] border border-[#22262E] bg-[#0A0B0D] px-2 text-[9px] font-semibold tracking-wider text-[#8A92A0] hover:border-[#8A92A0] hover:text-[#F3F4F6] disabled:opacity-50"
            >
              <RefreshCw className={`h-2.5 w-2.5 ${retraining ? 'animate-spin' : ''}`} />
              <span>{retraining ? 'TRAINING...' : 'RETRAIN'}</span>
            </button>
          </div>

          {!activeModel ? (
            <div className="mono px-4 py-12 text-center text-[11px] text-[#555D6B]">
              NO TRAINED REGRESSION RUNS AVAILABLE
            </div>
          ) : (
            <div className="grid flex-1 grid-cols-1 divide-y divide-[#22262E] bg-[#0A0B0D] md:grid-cols-12 md:divide-x md:divide-y-0">
              {/* Beta Coefficient Table */}
              <div className="flex flex-col md:col-span-7">
                <div className="mono flex items-center justify-between border-b border-[#22262E] px-3 py-1.5 text-[10px] text-[#8A92A0]">
                  <span>
                    TARGET:{' '}
                    <strong className="text-[#F3F4F6]">
                      <TermTooltip
                        termKey={
                          activeModel.model_type === 'LOGISTIC' ? 'LOGISTIC_REGRESSION' : 'AXIS_TAT_MINS'
                        }
                      >
                        {activeModel.target_metric}
                      </TermTooltip>
                    </strong>
                  </span>
                  <span className="flex items-center gap-2">
                    <span>
                      <TermTooltip termKey="R_SQUARED">R²</TermTooltip>:{' '}
                      <strong className={activeModel.r_squared >= 0.5 ? 'text-[#10B981]' : 'text-[#F59E0B]'}>
                        {activeModel.r_squared.toFixed(3)}
                      </strong>
                    </span>
                    <span className="text-[#22262E]">|</span>
                    <TermTooltip termKey="SAMPLE_SIZE_N">n={activeModel.sample_size}</TermTooltip>
                    <span className="text-[#22262E]">|</span>
                    <TermTooltip termKey="STAT_SIGNIFICANCE">
                      <span className="text-[#10B981]">p &lt; 0.05</span>
                    </TermTooltip>
                  </span>
                </div>
                <table className="w-full table-fixed border-collapse text-left">
                  <colgroup>
                    <col />
                    <col className="w-[70px]" />
                    <col className="w-[66px]" />
                    <col className="w-[40px]" />
                  </colgroup>
                  <thead>
                    <tr className="h-7 border-b border-[#22262E] text-[9px] font-semibold uppercase tracking-wider text-[#555D6B]">
                      <th className="px-3">FEATURE</th>
                      <th className="px-2 text-right">
                        <TermTooltip termKey="BETA_COEFFICIENT">BETA</TermTooltip>
                      </th>
                      <th className="px-2 text-right">
                        <TermTooltip termKey="P_VALUE">P-VAL</TermTooltip>
                      </th>
                      <th className="px-2 text-center">
                        <TermTooltip termKey="SLOPE_EQUATION">DIR</TermTooltip>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeModel.coefficients.map((c) => {
                      const sig = c.p_value < 0.05;
                      return (
                        <tr key={c.feature} className="h-8 border-b border-[#22262E]/70 hover:bg-[#181B21]">
                          <td className="mono truncate px-3 text-[10px] text-[#E5E7EB]">
                            {c.feature}
                          </td>
                          <td className="mono px-2 text-right text-[10px] font-semibold text-[#F3F4F6]">
                            {c.beta > 0 ? `+${c.beta.toFixed(3)}` : c.beta.toFixed(3)}
                          </td>
                          <td className={`mono px-2 text-right text-[10px] ${sig ? 'font-semibold text-[#10B981]' : 'text-[#555D6B]'}`}>
                            {c.p_value.toFixed(3)}
                          </td>
                          <td
                            className={`mono px-2 text-center text-[11px] font-bold ${
                              c.direction === 'positive'
                                ? 'text-[#EF4444]'
                                : c.direction === 'negative'
                                ? 'text-[#10B981]'
                                : 'text-[#555D6B]'
                            }`}
                          >
                            {c.direction === 'positive' ? '+' : c.direction === 'negative' ? '-' : '·'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Regression Fit Scatter Plot with Interactive Axis Labels */}
              <div className="flex flex-col justify-between px-2 py-2 md:col-span-5">
                <div className="flex items-center justify-between px-1">
                  <InteractiveAxisLabel
                    termKey={activeModel.model_type === 'LOGISTIC' ? 'AXIS_BLOCK_RATE' : 'AXIS_TAT_MINS'}
                  >
                    {activeModel.model_type === 'LOGISTIC' ? 'Y: BLOCK PROB' : 'Y: ACTUAL'}
                  </InteractiveAxisLabel>
                  <InteractiveAxisLabel termKey="AXIS_STD_BETA">
                    {activeModel.model_type === 'LOGISTIC' ? 'X: BLOCK RATE' : 'X: PREDICTED'}
                  </InteractiveAxisLabel>
                </div>
                <svg viewBox={`0 0 ${rW} ${rH}`} className="h-[154px] w-full">
                  <line x1={rPadL} y1={rPadT} x2={rPadL} y2={rH - rPadB} stroke="#22262E" strokeWidth="1" />
                  <line x1={rPadL} y1={rH - rPadB} x2={rW - rPadR} y2={rH - rPadB} stroke="#22262E" strokeWidth="1" />
                  {activeModel.model_type === 'OLS_LINEAR' && (
                    <line
                      x1={rPadL}
                      y1={rH - rPadB}
                      x2={rW - rPadR}
                      y2={rPadT}
                      stroke="#555D6B"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                  )}
                  {rPoints.slice(0, 60).map((pt, i) => {
                    const yVal = activeModel.model_type === 'LOGISTIC' ? pt.predicted : pt.y;
                    const x = rPadL + ((pt.x - rMinX) / Math.max(1e-6, rMaxX - rMinX)) * rInW;
                    const y = rPadT + rInH - ((yVal - rMinY) / Math.max(1e-6, rMaxY - rMinY)) * rInH;
                    const color =
                      activeModel.model_type === 'LOGISTIC'
                        ? pt.y >= 0.5
                          ? '#EF4444'
                          : '#10B981'
                        : '#E5E7EB';
                    return (
                      <circle key={`${pt.label}-${i}`} cx={x} cy={y} r="3" fill={color} fillOpacity="0.8">
                        <title>{`${pt.label}: x=${pt.x}, y=${yVal}`}</title>
                      </circle>
                    );
                  })}
                  <text x={rPadL - 5} y={rPadT + 8} fill="#555D6B" fontSize="8.5" fontFamily="JetBrains Mono" textAnchor="end">
                    {rMaxY.toFixed(1)}
                  </text>
                  <text x={rPadL - 5} y={rH - rPadB} fill="#555D6B" fontSize="8.5" fontFamily="JetBrains Mono" textAnchor="end">
                    {rMinY.toFixed(1)}
                  </text>
                </svg>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
