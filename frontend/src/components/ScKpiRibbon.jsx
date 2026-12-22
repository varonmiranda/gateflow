import { TermTooltip } from './TermTooltip';

const CLEAN_LABELS = {
  gate_to_grn: 'Gate-to-GRN Cycle',
  truck_turnaround: 'Truck Turnaround',
  asn_fpy: 'First-Pass Yield',
  supplier_otif: 'Supplier OTIF',
  dock_to_stock: 'Dock-to-Stock Delay',
};

export function ScKpiRibbon({ kpis = [] }) {
  if (!kpis || kpis.length === 0) return null;

  return (
    <section
      aria-label="Supply Chain KPI Summary"
      className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5"
    >
      {kpis.map((kpi) => {
        const pillClass = kpi.is_good ? 'pill-ok' : 'pill-err';
        const suffix = kpi.display?.endsWith('%') ? '%' : 'm';
        const deltaStr =
          kpi.delta_label ||
          `${kpi.delta > 0 ? '+' : ''}${Number(kpi.delta ?? 0).toFixed(1)}${suffix}`;

        return (
          <div key={kpi.id} className="gf-card flex flex-col justify-between p-5">
            <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
              <TermTooltip termKey={kpi.tooltip_key}>
                {CLEAN_LABELS[kpi.id] || kpi.label}
              </TermTooltip>
            </div>
            <div className="mt-3 flex items-baseline justify-between gap-2">
              <span
                className="kpi-num text-[28px] font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                {kpi.display}
              </span>
              <span
                title="Change versus prior 7 days"
                className={`mono-num rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${pillClass}`}
              >
                {deltaStr}
              </span>
            </div>
            <div className="mt-1.5 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              vs. prior 7 days
            </div>
          </div>
        );
      })}
    </section>
  );
}
