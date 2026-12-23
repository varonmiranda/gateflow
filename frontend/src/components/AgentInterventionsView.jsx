import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, ShieldAlert, ChevronRight } from 'lucide-react';
import { TermTooltip } from './TermTooltip';
import { SegmentedControl, SPRING_DRAWER, STAGGER_CONTAINER, STAGGER_ITEM } from './MotionPrimitives';
import { humanizeErrorType } from '../utils/format';

const PATH_LABELS = {
  AUTO_APPROVE_AND_UPDATE_ERP: { label: 'Path A: Auto-Approved', pill: 'pill-ok' },
  AUTO_QUARANTINE_AND_RELEASE_TRUCK: { label: 'Path B: Quarantined', pill: 'pill-warn' },
  HARD_REJECT_AND_HOLD: { label: 'Path C: Hard Rejected', pill: 'pill-err' },
};

export function AgentInterventionsView({ data }) {
  const [filter, setFilter] = useState('ALL');
  const [selected, setSelected] = useState(null);

  if (!data) {
    return (
      <div className="gf-card p-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
        Loading Agent Interventions Ledger…
      </div>
    );
  }

  const { kpis = {}, items = [] } = data;
  const filtered = filter === 'ALL' ? items : items.filter((it) => it.decision_path === filter);

  return (
    <div className="flex flex-col gap-5">
      {/* KPI Cards */}
      <motion.div variants={STAGGER_CONTAINER} initial="hidden" animate="visible" className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {[
          { label: 'Total Agent Interventions', value: kpis.total_interventions ?? 0, sub: 'T+45m failsafe triggers', tone: 'var(--text-primary)' },
          { label: 'Auto-Approved / Quarantined', value: `${kpis.auto_approved ?? 0} / ${kpis.auto_quarantined ?? 0}`, sub: `${kpis.hard_rejected ?? 0} hard rejected`, tone: 'var(--apple-blue)' },
          { label: 'Line-Stops Prevented', value: kpis.line_stops_prevented ?? 0, sub: 'Parts below 1.5 DOH', tone: 'var(--ok-text)' },
          { label: 'Avg Response Breach', value: `${(kpis.avg_response_breach_mins ?? 0).toFixed(0)}m`, sub: '3 × 15m missed windows', tone: 'var(--err-text)' },
        ].map((c) => (
          <motion.div variants={STAGGER_ITEM} key={c.label} className="gf-card p-5">
            <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
              {c.label}
            </div>
            <div className="kpi-num mt-2 text-[26px] font-semibold" style={{ color: c.tone }}>
              {c.value}
            </div>
            <div className="mt-1 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              {c.sub}
            </div>
          </motion.div>
        ))}
      </motion.div>

      {/* Filterable Ledger Table */}
      <section className="gf-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5" style={{ borderColor: 'var(--hairline)' }}>
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4" style={{ color: 'var(--err-solid)' }} />
            <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Agent Interventions Ledger
            </h2>
          </div>
          <SegmentedControl
            layoutId="interventions-filter"
            size="sm"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'ALL', label: 'All' },
              { value: 'AUTO_APPROVE_AND_UPDATE_ERP', label: 'Approved' },
              { value: 'AUTO_QUARANTINE_AND_RELEASE_TRUCK', label: 'Quarantined' },
              { value: 'HARD_REJECT_AND_HOLD', label: 'Rejected' },
            ]}
          />
        </div>

        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
            No autonomous interventions match this filter yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="gf-th">
                  <th className="px-5">Shipment</th>
                  <th className="px-4">Vendor</th>
                  <th className="px-4">Group</th>
                  <th className="px-4">Missed Chain</th>
                  <th className="px-4 text-right"><TermTooltip termKey="DOH">DOH</TermTooltip></th>
                  <th className="px-4">Decision Path</th>
                  <th className="px-5 text-right">Time</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => {
                  const meta = PATH_LABELS[row.decision_path] || { label: row.decision_path, pill: 'pill-neutral' };
                  const doh = Number(row.parameters_snapshot?.doh ?? 0);
                  return (
                    <tr
                      key={row.id}
                      onClick={() => setSelected(row)}
                      className="gf-tr cursor-pointer text-[13px]"
                    >
                      <td className="mono-num px-5 font-semibold whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>
                        {row.asn_number}
                      </td>
                      <td className="px-4 whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                        {row.vendor_name}
                      </td>
                      <td className="mono-num px-4 text-[12px] whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                        {row.purch_group}
                      </td>
                      <td className="px-4 text-[12px] whitespace-nowrap" style={{ color: 'var(--err-text)' }}>
                        {row.missed_chain}
                      </td>
                      <td className="mono-num px-4 text-right font-semibold" style={{ color: doh < 1.5 ? 'var(--err-text)' : 'var(--text-primary)' }}>
                        {doh.toFixed(1)} DOH
                      </td>
                      <td className="px-4 whitespace-nowrap">
                        <span className={`mono-num inline-flex rounded-[3px] px-2 py-0.5 text-[10.5px] font-medium ${meta.pill}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="px-5 text-right whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="mono-num text-[12px]" style={{ color: 'var(--text-muted)' }}>
                            {new Date(row.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                          <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Spring Slide-Over Snapshot Drawer */}
      <AnimatePresence>
        {selected && (
          <>
            <motion.div
              key="ai-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="fixed inset-0 z-40"
              style={{ backgroundColor: 'var(--overlay)' }}
              onClick={() => setSelected(null)}
            />
            <motion.aside
              key="ai-drawer"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={SPRING_DRAWER}
              className="gf-frosted-drawer fixed inset-y-0 right-0 z-50 flex w-[440px] max-w-full flex-col"
            >
              <div className="flex h-14 items-center justify-between border-b px-5" style={{ borderColor: 'var(--hairline)' }}>
                <div>
                  <div className="display-title text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Decision Parameters Snapshot
                  </div>
                  <div className="mono-num text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                    {selected.asn_number} · {selected.truck_number}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close snapshot drawer"
                  onClick={() => setSelected(null)}
                  className="rounded-[8px] p-1.5 hover:bg-[var(--bg-hover)]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 space-y-5 overflow-y-auto p-5">
                <div className="gf-subcard space-y-1.5 p-4">
                  <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                    Action Executed
                  </div>
                  <div className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {selected.action_taken}
                  </div>
                  <div className="pt-1 text-[12px]" style={{ color: 'var(--err-text)' }}>
                    Missed escalation chain: <strong>{selected.missed_chain}</strong>
                  </div>
                </div>

                <div>
                  <div className="mb-2.5 text-[12px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Live ERP Parameters at T+45m
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {[
                      ['Days on Hand (DOH)', `${Number(selected.parameters_snapshot?.doh ?? 0).toFixed(1)} DOH`],
                      ['Error Type', humanizeErrorType(selected.parameters_snapshot?.error_type)],
                      ['Invoiced Qty', `${Number(selected.parameters_snapshot?.invoiced_qty ?? 0).toLocaleString()} EA`],
                      ['MRP Demand Qty', `${Number(selected.parameters_snapshot?.mrp_demand_qty ?? 0).toLocaleString()} EA`],
                      ['Open Qty', `${Number(selected.parameters_snapshot?.open_qty ?? 0).toLocaleString()} EA`],
                      ['Variance %', `${Number(selected.parameters_snapshot?.variance_pct ?? 0).toFixed(1)}%`],
                      ['Invoice Value', `$${Number(selected.parameters_snapshot?.invoice_value ?? 0).toLocaleString()}`],
                      ['Supplier FPY %', `${Number(selected.parameters_snapshot?.supplier_fpy ?? 0).toFixed(1)}%`],
                    ].map(([k, v]) => (
                      <div key={k} className="gf-subcard p-3">
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{k}</div>
                        <div className="mono-num mt-0.5 text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {v}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 text-[12px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    ERP Response Payload
                  </div>
                  <pre className="mono-num overflow-x-auto rounded-[10px] p-3 text-[11px]" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)', boxShadow: '0 0 0 1px var(--hairline)' }}>
                    {JSON.stringify(selected.erp_response, null, 2)}
                  </pre>
                </div>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
