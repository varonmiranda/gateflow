import { AnimatePresence, motion } from 'framer-motion';
import { X, ArrowUpRight, AlertTriangle } from 'lucide-react';
import { StatusDotLabel, ExceptionStateLabel } from './StatusBadge';
import { humanizeAuditAction, humanizeErrorType } from '../utils/format';
import { SPRING_DRAWER } from './MotionPrimitives';

export function InspectorDrawer({
  asn,
  auditLogs,
  onClose,
  onJumpToBuyerInbox,
  autoApproveLimit = 10000,
}) {
  const openQty = asn?.open_qty ?? 0;
  const mrpQty = asn?.mrp_demand_qty ?? 0;
  const shortfall = asn && openQty < asn.invoiced_qty ? asn.invoiced_qty - openQty : 0;
  const unitPrice = asn?.unit_price ?? 0;
  const estValue = shortfall * unitPrice;
  const exceedsGuardrail = estValue > autoApproveLimit;
  const partMismatch = Boolean(
    asn?.sa_part_number && asn.sa_part_number.toUpperCase() !== asn.part_number.toUpperCase()
  );

  const relatedLogs = asn
    ? auditLogs.filter((log) => {
        if (asn.exception_id && log.exception_id === asn.exception_id) return true;
        if (log.sap_payload && log.sap_payload.asn_number === asn.asn_number) return true;
        return false;
      })
    : [];

  return (
    <AnimatePresence>
      {asn && (
        <>
          <motion.div
            key="inspector-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-30"
            style={{ backgroundColor: 'var(--overlay)' }}
            onClick={onClose}
          />
          <motion.aside
            key="inspector-panel"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={SPRING_DRAWER}
            className="gf-frosted-drawer fixed inset-y-0 right-0 z-40 flex w-[430px] max-w-full flex-col"
          >
      <div
        className="flex h-14 shrink-0 items-center justify-between border-b px-5"
        style={{ borderColor: 'var(--border-color)' }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="mono-num text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            {asn.asn_number}
          </span>
          <StatusDotLabel status={asn.status} />
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="rounded-md p-1.5 hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-muted)' }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 divide-y overflow-y-auto" style={{ borderColor: 'var(--border-color)' }}>
        <section className="space-y-3.5 p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Discrepancy summary
            </h3>
            {asn.exception_status && <ExceptionStateLabel status={asn.exception_status} />}
          </div>

          {asn.block_reason ? (
            <div className="pill-warn rounded-lg px-3.5 py-3 text-[13px] leading-relaxed">
              <div className="mb-1 flex items-center gap-1.5 text-[12px] font-semibold">
                <AlertTriangle className="h-3.5 w-3.5" />
                {humanizeErrorType(asn.exception_error_type)}
              </div>
              {asn.block_reason}
            </div>
          ) : (
            <div
              className="rounded-lg px-3.5 py-2.5 text-[13px]"
              style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
            >
              {asn.status === 'CLEARED'
                ? 'Schedule agreement covers invoiced quantity. Ready for receiving.'
                : 'Awaiting batch gate check against the ERP.'}
            </div>
          )}

          <div className="grid grid-cols-3 gap-2.5">
            {[
              { label: 'Invoiced', val: asn.invoiced_qty.toLocaleString(), color: 'var(--text-primary)' },
              {
                label: 'Open qty',
                val: asn.open_qty !== null ? openQty.toLocaleString() : '—',
                color: openQty === 0 ? 'var(--err-text)' : shortfall > 0 ? 'var(--warn-text)' : 'var(--ok-text)',
              },
              {
                label: 'MRP demand',
                val: asn.mrp_demand_qty !== null ? mrpQty.toLocaleString() : '—',
                color: 'var(--text-secondary)',
              },
            ].map((c) => (
              <div
                key={c.label}
                className="rounded-lg border px-3 py-2.5"
                style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}
              >
                <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  {c.label}
                </div>
                <div className="mono-num mt-0.5 text-[16px] font-semibold" style={{ color: c.color }}>
                  {c.val}
                </div>
              </div>
            ))}
          </div>

          {partMismatch && (
            <div className="pill-err rounded-lg px-3 py-2 text-[12px] font-medium">
              Part mismatch: Shipment lists {asn.part_number}, ERP expects {asn.sa_part_number}.
            </div>
          )}

          {shortfall > 0 && !partMismatch && (
            <div
              className="flex items-center justify-between rounded-lg border px-3 py-2 text-[12px]"
              style={{ borderColor: 'var(--border-color)' }}
            >
              <span style={{ color: 'var(--text-secondary)' }}>
                Delta +{shortfall.toLocaleString()} EA @ ${unitPrice.toFixed(2)}
              </span>
              <span
                className="mono-num font-semibold"
                style={{ color: exceedsGuardrail ? 'var(--warn-text)' : 'var(--ok-text)' }}
              >
                ${estValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          )}
        </section>

        <section className="space-y-3 p-5">
          <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            Shipment details
          </h3>
          <dl className="space-y-2 text-[13px]">
            {[
              ['Truck', asn.truck_number, true],
              ['Invoice', asn.invoice_number, true],
              ['Commitment', `${asn.sa_number} / ${asn.item_no}`, true],
              ['Part', asn.part_number, true],
              ['Description', asn.part_desc || '—', false],
              ['Vendor', asn.vendor_name || '—', false],
              ['Assigned buyer', asn.buyer_name ? `${asn.buyer_name} (${asn.purch_group})` : 'Unassigned', false],
              ['Email', asn.buyer_email || '—', false],
            ].map(([label, val, isMono]) => (
              <div key={label} className="flex items-baseline justify-between gap-4">
                <dt className="shrink-0 text-[12px]" style={{ color: 'var(--text-muted)' }}>{label}</dt>
                <dd
                  className={`truncate text-right ${isMono ? 'mono-num text-[12px]' : 'text-[13px]'}`}
                  style={{ color: 'var(--text-primary)' }}
                >
                  {val}
                </dd>
              </div>
            ))}
          </dl>

          {asn.buyer_email && (asn.status === 'AWAITING_BUYER' || asn.status === 'BLOCKED') && (
            <button
              type="button"
              onClick={() => onJumpToBuyerInbox(asn.buyer_email)}
              className="gf-btn-primary mt-2 w-full"
            >
              <span>Open in Approvals &amp; Comms</span>
              <ArrowUpRight className="h-4 w-4" />
            </button>
          )}
        </section>

        <section className="space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Activity log
            </h3>
            <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {relatedLogs.length} events
            </span>
          </div>

          {relatedLogs.length === 0 ? (
            <div className="rounded-lg border px-3 py-4 text-center text-[12px]" style={{ borderColor: 'var(--border-color)', color: 'var(--text-muted)' }}>
              No events recorded yet.
            </div>
          ) : (
            <div className="space-y-2">
              {relatedLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-lg border px-3 py-2.5 text-[12px]"
                  style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                      {humanizeAuditAction(log.action)}
                    </span>
                    <span className="mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>{log.actor}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
