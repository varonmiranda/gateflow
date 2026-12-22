import { useState } from 'react';
import { api } from '../api';
import { TermTooltip } from './TermTooltip';
import { useERPConfig } from '../context/ERPConfigContext';

export function MrpView({ data, onRefresh }) {
  const { profile } = useERPConfig();
  const [busyKey, setBusyKey] = useState(null);
  const [feedback, setFeedback] = useState('');

  if (!data) {
    return (
      <div className="gf-card p-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
        Loading inventory coverage...
      </div>
    );
  }

  const handleToggleLineStop = async (saNumber, itemNo) => {
    const key = `${saNumber}-${itemNo}`;
    setBusyKey(key);
    setFeedback('');
    try {
      const res = await api.toggleMrpLineStop(saNumber, itemNo);
      setFeedback(
        `${saNumber}/${itemNo} flagged as ${res.line_stop_critical ? 'Line-stop critical' : 'Normal'} (${res.affected_asns.length} shipment).`
      );
      await onRefresh({ silent: true });
    } catch (err) {
      setFeedback(err.message);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: 'Critical coverage (< 1.5 DOH)', value: data.telemetry?.critical_dos_count ?? 0, color: 'var(--err-text)' },
          { label: 'Warning coverage (< 3.0 DOH)', value: data.telemetry?.warning_dos_count ?? 0, color: 'var(--warn-text)' },
          { label: 'Active commitment lines', value: data.telemetry?.total_lines ?? 0, color: 'var(--text-primary)' },
        ].map((c) => (
          <div key={c.label} className="gf-card px-5 py-4">
            <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>{c.label}</div>
            <div className="kpi-num mt-2 text-[26px] font-semibold" style={{ color: c.color }}>{c.value}</div>
          </div>
        ))}
      </div>

      {feedback && (
        <div className="gf-card pill-warn px-4 py-3 text-[13px]">{feedback}</div>
      )}

      <div className="gf-card overflow-hidden">
        <div className="border-b px-5 py-3.5" style={{ borderColor: 'var(--border-color)' }}>
          <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            Inventory coverage &amp; Days on Hand (DOH)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="gf-th">
                <th className="px-4">
                  <TermTooltip termKey="SA_ME38">{profile.commitment_label.split(' ')[0]}</TermTooltip>
                </th>
                <th className="px-4">Part</th>
                <th className="px-4">Supplier</th>
                <th className="px-4 text-right">
                  <TermTooltip termKey="OPEN_SA_QTY">Open qty</TermTooltip>
                </th>
                <th className="px-4 text-right">
                  <TermTooltip termKey="MRP_DEMAND_QTY">MRP demand</TermTooltip>
                </th>
                <th className="px-4 text-right">
                  <TermTooltip termKey="PLANT_STOCK">Plant stock</TermTooltip>
                </th>
                <th className="px-4 text-right">
                  <TermTooltip termKey="DAILY_BURN">Daily burn</TermTooltip>
                </th>
                <th className="px-4 text-right">
                  <TermTooltip termKey="DOH">DOH</TermTooltip>
                </th>
                <th className="px-4">Risk level</th>
                <th className="px-4 text-right">Escalation</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => {
                const key = `${item.sa_number}-${item.item_no}`;
                const riskPill =
                  item.risk_band === 'CRITICAL'
                    ? 'pill-err'
                    : item.risk_band === 'WARNING'
                    ? 'pill-warn'
                    : 'pill-ok';
                const riskLabel =
                  item.risk_band === 'CRITICAL'
                    ? 'Critical'
                    : item.risk_band === 'WARNING'
                    ? 'Warning'
                    : 'Healthy';

                return (
                  <tr key={key} className="gf-tr text-[13px]">
                    <td className="mono-num px-4 text-[12px] font-medium whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>
                      {item.sa_number}/{item.item_no}
                    </td>
                    <td className="px-4 whitespace-nowrap">
                      <div className="mono-num text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                        {item.part_number}
                      </div>
                      <div className="max-w-[180px] truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
                        {item.part_desc}
                      </div>
                    </td>
                    <td className="px-4 whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                      {item.vendor_name}
                    </td>
                    <td className="mono-num px-4 text-right font-medium" style={{ color: item.open_qty === 0 ? 'var(--err-text)' : 'var(--ok-text)' }}>
                      {item.open_qty.toLocaleString()}
                    </td>
                    <td className="mono-num px-4 text-right" style={{ color: 'var(--text-secondary)' }}>
                      {item.mrp_demand_qty.toLocaleString()}
                    </td>
                    <td className="mono-num px-4 text-right" style={{ color: 'var(--text-primary)' }}>
                      {item.plant_stock_qty.toLocaleString()}
                    </td>
                    <td className="mono-num px-4 text-right" style={{ color: 'var(--text-secondary)' }}>
                      {item.daily_consumption_qty.toLocaleString()}
                    </td>
                    <td className="mono-num px-4 text-right font-semibold" style={{ color: item.dos_days < 1.5 ? 'var(--err-text)' : item.dos_days < 3 ? 'var(--warn-text)' : 'var(--text-primary)' }}>
                      {item.dos_days.toFixed(1)} DOH
                    </td>
                    <td className="px-4 whitespace-nowrap">
                      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-medium ${riskPill}`}>
                        {riskLabel}
                      </span>
                    </td>
                    <td className="px-4 text-right whitespace-nowrap">
                      {item.open_asn_count > 0 ? (
                        <button
                          type="button"
                          disabled={busyKey === key}
                          onClick={() => handleToggleLineStop(item.sa_number, item.item_no)}
                          className={item.line_stop_critical ? 'gf-btn-danger-outline !h-8 !text-[12px]' : 'gf-btn-secondary !h-8 !text-[12px]'}
                        >
                          {item.line_stop_critical ? 'Line-stop active' : 'Flag line-stop'}
                        </button>
                      ) : (
                        <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>No hold</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
