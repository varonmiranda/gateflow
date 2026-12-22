import { useEffect, useState } from 'react';
import { ChevronRight, CheckCircle2, ArrowRight } from 'lucide-react';
import { StatusDotLabel } from './StatusBadge';
import { TermTooltip } from './TermTooltip';
import { useERPConfig } from '../context/ERPConfigContext';
import { SegmentedControl } from './MotionPrimitives';

function formatElapsed(isoString, nowMs) {
  if (!isoString) return '—';
  const start = new Date(isoString).getTime();
  const diffSec = Math.max(0, Math.floor((nowMs - start) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function GateQueue({
  asns,
  summary,
  filter,
  onChangeFilter,
  selectedAsnNumber,
  onSelectAsn,
  lastBatchResult,
  onJumpToInbox,
}) {
  const { profile } = useERPConfig();
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="flex flex-col gap-5">
      {/* Clean 4-Card Summary Row */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {[
          { label: 'Total shipments', value: summary?.total_asns ?? 0, tone: 'var(--text-primary)' },
          { label: 'Cleared for receiving', value: summary?.cleared_asns ?? 0, tone: 'var(--ok-text)' },
          { label: 'Waiting on buyer', value: summary?.awaiting_buyer_asns ?? 0, tone: 'var(--warn-text)' },
          { label: 'Blocked', value: summary?.blocked_asns ?? 0, tone: 'var(--err-text)' },
        ].map((card) => (
          <div key={card.label} className="gf-card px-4 py-3.5">
            <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
              {card.label}
            </div>
            <div className="mono-num mt-1.5 text-[24px] font-semibold tracking-tight" style={{ color: card.tone }}>
              {card.value}
            </div>
          </div>
        ))}
      </div>

      {/* Batch Check Confirmation Banner */}
      {lastBatchResult && (
        <div
          className="gf-card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[13px]"
          style={{ borderLeft: '3px solid var(--ok-text)' }}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--ok-text)' }} />
            <span style={{ color: 'var(--text-primary)' }}>
              Batch check complete for{' '}
              <strong className="mono-num">{lastBatchResult.truck_number}</strong>:{' '}
              {lastBatchResult.evaluated_count} checked,{' '}
              <span className="font-medium" style={{ color: 'var(--ok-text)' }}>
                {lastBatchResult.cleared_count} cleared
              </span>
              ,{' '}
              <span className="font-medium" style={{ color: 'var(--warn-text)' }}>
                {lastBatchResult.exception_count} routed to buyer
              </span>
            </span>
          </div>
          {lastBatchResult.exception_count > 0 && (
            <button
              type="button"
              onClick={() => onJumpToInbox('ALL')}
              className="inline-flex items-center gap-1 text-[13px] font-medium hover:underline"
              style={{ color: 'var(--text-primary)' }}
            >
              Review buyer emails
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Main Queue Table Card */}
      <div className="gf-card overflow-hidden">
        <div
          className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border-color)' }}
        >
          <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            Inbound shipments
          </h2>
          <SegmentedControl
            layoutId="gate-queue-filter"
            size="sm"
            value={filter}
            onChange={onChangeFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'exceptions', label: 'Blocked & waiting' },
              { value: 'cleared', label: 'Cleared' },
            ]}
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="gf-th">
                <th className="px-4">
                  <TermTooltip termKey="ASN">{profile.shipment_label.split(' ')[0]} ID</TermTooltip>
                </th>
                <th className="px-4">Truck</th>
                <th className="px-4">Invoice</th>
                <th className="px-4">
                  <TermTooltip termKey="SA_ME38">{profile.commitment_label.split(' ')[0]}</TermTooltip>
                </th>
                <th className="px-4">Part</th>
                <th className="px-4 text-right">
                  <TermTooltip termKey="INVOICED_QTY">Invoiced qty</TermTooltip>
                </th>
                <th className="px-4 text-right">
                  <TermTooltip termKey="OPEN_SA_QTY">Open qty</TermTooltip>
                </th>
                <th className="px-4">
                  <TermTooltip termKey="GRN">Status</TermTooltip>
                </th>
                <th className="px-4 text-right">Wait time</th>
                <th className="px-4">
                  <TermTooltip termKey="PURCH_GROUP">Buyer</TermTooltip>
                </th>
              </tr>
            </thead>
            <tbody>
              {asns.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
                    No shipments match the selected filter.
                  </td>
                </tr>
              ) : (
                asns.map((asn) => {
                  const selected = selectedAsnNumber === asn.asn_number;
                  const shortfall =
                    asn.open_qty !== null && asn.open_qty < asn.invoiced_qty
                      ? asn.invoiced_qty - asn.open_qty
                      : 0;
                  const partMismatch =
                    asn.sa_part_number &&
                    asn.sa_part_number.toUpperCase() !== asn.part_number.toUpperCase();

                  return (
                    <tr
                      key={asn.asn_number}
                      onClick={() => onSelectAsn(asn.asn_number)}
                      style={{ backgroundColor: selected ? 'var(--bg-hover)' : undefined }}
                      className="gf-tr cursor-pointer text-[13px]"
                    >
                      <td className="mono-num px-4 font-medium whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>
                        {asn.asn_number}
                      </td>
                      <td className="mono-num px-4 whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                        {asn.truck_number}
                      </td>
                      <td className="mono-num px-4 whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                        {asn.invoice_number}
                      </td>
                      <td className="mono-num px-4 text-[12px] whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                        {asn.sa_number}/{asn.item_no}
                      </td>
                      <td className="px-4 whitespace-nowrap">
                        <div
                          className="mono-num text-[12px] font-medium"
                          style={{ color: partMismatch ? 'var(--err-text)' : 'var(--text-primary)' }}
                        >
                          {asn.part_number}
                        </div>
                        {asn.part_desc && (
                          <div className="max-w-[170px] truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
                            {asn.part_desc}
                          </div>
                        )}
                      </td>
                      <td className="mono-num px-4 text-right font-medium whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>
                        {asn.invoiced_qty.toLocaleString()}
                      </td>
                      <td
                        className="mono-num px-4 text-right font-medium whitespace-nowrap"
                        style={{
                          color:
                            asn.open_qty === 0
                              ? 'var(--err-text)'
                              : shortfall > 0
                              ? 'var(--warn-text)'
                              : 'var(--ok-text)',
                        }}
                      >
                        {asn.open_qty !== null ? asn.open_qty.toLocaleString() : '—'}
                      </td>
                      <td className="px-4 whitespace-nowrap">
                        <StatusDotLabel status={asn.status} />
                      </td>
                      <td className="mono-num px-4 text-right text-[12px] whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                        {asn.status === 'CLEARED' ? 'Cleared' : formatElapsed(asn.created_at, nowMs)}
                      </td>
                      <td className="px-4 whitespace-nowrap">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                            {asn.buyer_name || 'Unassigned'}
                          </span>
                          <ChevronRight className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
