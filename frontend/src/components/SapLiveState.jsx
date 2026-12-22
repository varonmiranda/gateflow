import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { TermTooltip } from './TermTooltip';
import { useERPConfig } from '../context/ERPConfigContext';
import { humanizeAuditAction } from '../utils/format';
import { SegmentedControl } from './MotionPrimitives';

export function SapLiveState({ schedulingAgreements, auditLogs }) {
  const { profile } = useERPConfig();
  const [subView, setSubView] = useState('eket');
  const [expandedLogId, setExpandedLogId] = useState(null);

  return (
    <div className="gf-card overflow-hidden">
      <div
        className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3"
        style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}
      >
        <SegmentedControl
          layoutId="erp-live-state-toggle"
          size="sm"
          value={subView}
          onChange={setSubView}
          options={[
            { value: 'eket', label: `${profile.commitment_label} (${schedulingAgreements.length})` },
            { value: 'audit', label: `Audit log (${auditLogs.length})` },
          ]}
        />
        <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
          Active profile: {profile.display_name}
        </span>
      </div>

      <div className="overflow-x-auto">
        {subView === 'eket' ? (
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="gf-th">
                <th className="px-4">
                  <TermTooltip termKey="EKET">Document / Item</TermTooltip>
                </th>
                <th className="px-4">Part</th>
                <th className="px-4">Supplier</th>
                <th className="px-4">
                  <TermTooltip termKey="PURCH_GROUP">{profile.approver_group_label.split(' ')[0]} group</TermTooltip>
                </th>
                <th className="px-4 text-right">
                  <TermTooltip termKey="OPEN_SA_QTY">Open qty</TermTooltip>
                </th>
                <th className="px-4 text-right">
                  <TermTooltip termKey="MRP_DEMAND_QTY">MRP demand</TermTooltip>
                </th>
                <th className="px-4 text-right">Unit price</th>
              </tr>
            </thead>
            <tbody>
              {schedulingAgreements.map((sa) => (
                <tr key={sa.id} className="gf-tr text-[13px]">
                  <td className="mono-num px-4 font-medium whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>
                    {sa.sa_number}/{sa.item_no}
                  </td>
                  <td className="px-4 whitespace-nowrap">
                    <div className="mono-num text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                      {sa.part_number}
                    </div>
                    <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{sa.part_desc}</div>
                  </td>
                  <td className="px-4 whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                    {sa.vendor_name}
                  </td>
                  <td className="px-4 whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                    {sa.purch_group} · {sa.buyer_name}
                  </td>
                  <td className="mono-num px-4 text-right font-semibold" style={{ color: sa.open_qty === 0 ? 'var(--err-text)' : 'var(--ok-text)' }}>
                    {sa.open_qty.toLocaleString()}
                  </td>
                  <td className="mono-num px-4 text-right" style={{ color: 'var(--text-secondary)' }}>
                    {sa.mrp_demand_qty.toLocaleString()}
                  </td>
                  <td className="mono-num px-4 text-right" style={{ color: 'var(--text-secondary)' }}>
                    ${sa.unit_price.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="gf-th">
                <th className="w-10 px-3"></th>
                <th className="px-4">Timestamp</th>
                <th className="px-4">Event</th>
                <th className="px-4">Actor</th>
                <th className="px-4">Summary</th>
              </tr>
            </thead>
            <tbody>
              {auditLogs.map((log) => {
                const expanded = expandedLogId === log.id;
                const pill =
                  log.action.includes('CLEAR') || log.action.includes('UPDATED') || log.action.includes('APPROVED') || log.action.includes('OVERRIDE')
                    ? 'pill-ok'
                    : log.action.includes('BLOCKED') || log.action.includes('REJECTED') || log.action.includes('FAILED')
                    ? 'pill-err'
                    : 'pill-neutral';
                return (
                  <AuditRow
                    key={log.id}
                    log={log}
                    pill={pill}
                    expanded={expanded}
                    onToggle={() => setExpandedLogId(expanded ? null : log.id)}
                  />
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function AuditRow({ log, pill, expanded, onToggle }) {
  return (
    <>
      <tr onClick={onToggle} className="gf-tr cursor-pointer text-[13px]">
        <td className="px-3" style={{ color: 'var(--text-muted)' }}>
          {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </td>
        <td className="mono-num px-4 text-[12px] whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
          {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
        </td>
        <td className="px-4 whitespace-nowrap">
          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-medium ${pill}`}>
            {humanizeAuditAction(log.action)}
          </span>
        </td>
        <td className="px-4 text-[12px] whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
          {log.actor}
        </td>
        <td className="mono-num max-w-[360px] truncate px-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>
          {log.sap_response ? JSON.stringify(log.sap_response) : '—'}
        </td>
      </tr>
      {expanded && (
        <tr style={{ backgroundColor: 'var(--bg-subtle)' }} className="border-b">
          <td colSpan={5} className="p-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <div className="mb-1.5 text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>Payload</div>
                <pre className="mono-num overflow-x-auto rounded-md border p-3 text-[11px]" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}>
                  {JSON.stringify(log.sap_payload, null, 2)}
                </pre>
              </div>
              <div>
                <div className="mb-1.5 text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>Response</div>
                <pre className="mono-num overflow-x-auto rounded-md border p-3 text-[11px]" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}>
                  {JSON.stringify(log.sap_response, null, 2)}
                </pre>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
