import { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { api } from '../api';
import { SpringToggle } from './MotionPrimitives';
import { TermTooltip } from './TermTooltip';

export function DecisionSimulator({ onApplied }) {
  const [targetSla, setTargetSla] = useState(14);
  const [criticalRunway, setCriticalRunway] = useState(1.5);
  const [buyerCeiling, setBuyerCeiling] = useState(10000);
  const [greenChannel, setGreenChannel] = useState(true);
  const [nightRebalance, setNightRebalance] = useState(false);
  const [sim, setSim] = useState(null);
  const [applying, setApplying] = useState(false);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    let active = true;
    api
      .simulatePolicy({
        target_buyer_sla_mins: targetSla,
        enable_top_green_channel: greenChannel,
        night_shift_rebalance: nightRebalance,
      })
      .then((res) => {
        if (active) setSim(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [targetSla, greenChannel, nightRebalance]);

  const handleApply = async () => {
    setApplying(true);
    setFeedback('');
    try {
      const res = await api.applySimulatedPolicy({
        target_buyer_sla_mins: targetSla,
        enable_top_green_channel: greenChannel,
        night_shift_rebalance: nightRebalance,
      });
      setFeedback(res.message);
      if (onApplied) await onApplied();
    } catch (err) {
      setFeedback(err.message);
    } finally {
      setApplying(false);
    }
  };

  const cvp = sim?.current_vs_projected;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Left: Fine-Ruled Policy Engine Crossbars */}
      <section className="gf-card flex flex-col justify-between gap-6 p-6 lg:col-span-5">
        <div className="space-y-5">
          <div>
            <div className="mono-num text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--bronze)' }}>
              Policy Calibration
            </div>
            <h2 className="display-title mt-1 text-[17px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Operational Policy Levers
            </h2>
            <p className="mt-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
              Powered by live OLS and Logistic regression weights
            </p>
          </div>

          <div className="space-y-2">
            <div className="mono-num flex items-center justify-between text-[11px] uppercase tracking-[0.05em]">
              <label htmlFor="runway-slider" style={{ color: 'var(--text-secondary)' }}>
                Critical Runway
              </label>
              <span className="font-semibold" style={{ color: 'var(--err-text)' }}>
                {criticalRunway.toFixed(1)} DOH
              </span>
            </div>
            <input
              id="runway-slider"
              type="range"
              min={0.5}
              max={3.0}
              step={0.1}
              value={criticalRunway}
              onChange={(e) => setCriticalRunway(Number(e.target.value))}
              className="gf-slider"
            />
            <div className="mono-num flex justify-between text-[10px]" style={{ color: 'var(--text-muted)' }}>
              <span>0.5 DOH</span>
              <span>1.5 DOH default</span>
              <span>3.0 DOH</span>
            </div>
          </div>

          <div className="space-y-2">
            <div className="mono-num flex items-center justify-between text-[11px] uppercase tracking-[0.05em]">
              <label htmlFor="ceiling-slider" style={{ color: 'var(--text-secondary)' }}>
                Buyer Ceiling
              </label>
              <span className="font-semibold" style={{ color: 'var(--bronze-bright)' }}>
                ${buyerCeiling.toLocaleString()}
              </span>
            </div>
            <input
              id="ceiling-slider"
              type="range"
              min={2500}
              max={50000}
              step={2500}
              value={buyerCeiling}
              onChange={(e) => setBuyerCeiling(Number(e.target.value))}
              className="gf-slider"
            />
            <div className="mono-num flex justify-between text-[10px]" style={{ color: 'var(--text-muted)' }}>
              <span>$2,500</span>
              <span>$10,000 policy</span>
              <span>$50,000</span>
            </div>
          </div>

          <div className="space-y-2">
            <div className="mono-num flex items-center justify-between text-[11px] uppercase tracking-[0.05em]">
              <label htmlFor="sla-slider" style={{ color: 'var(--text-secondary)' }}>
                <TermTooltip termKey="AVG_BUYER_SLA">Target Buyer SLA</TermTooltip>
              </label>
              <span className="font-semibold" style={{ color: 'var(--bronze-bright)' }}>
                {targetSla} min
              </span>
            </div>
            <input
              id="sla-slider"
              type="range"
              min={5}
              max={40}
              step={1}
              value={targetSla}
              onChange={(e) => setTargetSla(Number(e.target.value))}
              className="gf-slider"
            />
            <div className="mono-num flex justify-between text-[10px]" style={{ color: 'var(--text-muted)' }}>
              <span>5 min</span>
              <span>20 min benchmark</span>
              <span>40 min</span>
            </div>
          </div>

          <div className="gf-subcard flex items-center justify-between gap-3 p-3.5">
            <div>
              <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                Green Channel Priority
              </div>
              <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                Fast-track certified 95%+ clean vendors
              </div>
            </div>
            <SpringToggle
              checked={greenChannel}
              onChange={setGreenChannel}
              ariaLabel="Enable Green Channel Priority"
            />
          </div>

          <div className="gf-subcard flex items-center justify-between gap-3 p-3.5">
            <div>
              <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                Night Shift (Shift C) Rebalancing
              </div>
              <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                Shift senior operator coverage overnight
              </div>
            </div>
            <SpringToggle
              checked={nightRebalance}
              onChange={setNightRebalance}
              ariaLabel="Enable Night Shift Rebalancing"
            />
          </div>
        </div>

        <div className="space-y-3 border-t pt-4" style={{ borderColor: 'var(--hairline)' }}>
          {feedback && (
            <div className="pill-ok flex items-center gap-2 rounded-[4px] px-3 py-2 text-[12px] font-medium">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>{feedback}</span>
            </div>
          )}
          <button type="button" disabled={applying} onClick={handleApply} className="gf-btn-primary w-full">
            <span>{applying ? 'Applying Policy…' : 'Apply Active Policy to Plant'}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      {/* Right: Current vs Projected Outcomes & Plain-English Drivers */}
      <section className="flex flex-col gap-4 lg:col-span-7">
        <div
          className="gf-card flex flex-wrap items-center justify-between gap-3 px-6 py-5"
          style={{ backgroundColor: 'var(--ok-bg)', borderColor: 'var(--ok-border)' }}
        >
          <div>
            <div className="mono-num text-[10.5px] uppercase tracking-[0.07em]" style={{ color: 'var(--ok-text)' }}>
              Projected Monthly Detention Savings
            </div>
            <div className="kpi-num mt-1 text-[34px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              ${(sim?.monthly_savings_usd ?? 0).toLocaleString()}
            </div>
          </div>
          <span className="mono-num rounded-[3px] border px-2.5 py-1 text-[10.5px] uppercase tracking-[0.06em]" style={{ borderColor: 'var(--ok-border)', color: 'var(--ok-text)' }}>
            LIVE REGRESSION WEIGHTS
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[
            {
              label: 'Avg Truck Turnaround',
              curr: cvp ? `${cvp.avg_turnaround_mins.current.toFixed(1)}m` : '—',
              proj: cvp ? `${cvp.avg_turnaround_mins.projected.toFixed(1)}m` : '—',
            },
            {
              label: 'Monthly Detention Cost',
              curr: cvp ? `$${cvp.monthly_detention_cost_usd.current.toLocaleString()}` : '—',
              proj: cvp ? `$${cvp.monthly_detention_cost_usd.projected.toLocaleString()}` : '—',
            },
            {
              label: 'First-Pass Yield',
              curr: cvp ? `${cvp.fpy_pct.current.toFixed(1)}%` : '—',
              proj: cvp ? `${cvp.fpy_pct.projected.toFixed(1)}%` : '—',
            },
          ].map((m) => (
            <div key={m.label} className="gf-card p-5">
              <div className="mono-num text-[10.5px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                {m.label}
              </div>
              <div className="mt-2.5 flex items-baseline gap-2.5">
                <span className="mono-num text-[12.5px] line-through" style={{ color: 'var(--text-muted)' }}>
                  {m.curr}
                </span>
                <span className="kpi-num text-[24px] font-semibold" style={{ color: 'var(--bronze-bright)' }}>
                  {m.proj}
                </span>
              </div>
            </div>
          ))}
        </div>

        <div className="gf-card p-6">
          <div className="mono-num mb-3.5 text-[10.5px] uppercase tracking-[0.07em]" style={{ color: 'var(--text-muted)' }}>
            Regression Driver Attribution
          </div>
          <div className="space-y-2.5">
            {(sim?.drivers || []).map((d) => (
              <div key={d.label} className="gf-subcard flex flex-wrap items-start justify-between gap-2 px-4 py-3">
                <div className="max-w-[440px]">
                  <div className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {d.label}
                  </div>
                  <div className="mt-0.5 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                    {d.detail}
                  </div>
                </div>
                <span className="mono-num pill-warn rounded-[3px] px-2 py-0.5 text-[10.5px] font-medium whitespace-nowrap">
                  {d.impact}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
