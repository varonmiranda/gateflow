import { useEffect, useState } from 'react';
import { Calendar, Download, CheckCircle2, Trash2, AlertTriangle } from 'lucide-react';
import { api } from '../api';
import { SegmentedControl } from './MotionPrimitives';
import { TermTooltip } from './TermTooltip';

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function TeamRoutingView({ buyers = [], onMutated }) {
  const [subTab, setSubTab] = useState('leave');
  const [leaves, setLeaves] = useState([]);
  const [overrides, setOverrides] = useState([]);
  const [hygiene, setHygiene] = useState([]);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  const [buyerEmail, setBuyerEmail] = useState('buyer@plant.local');
  const [delegateEmail, setDelegateEmail] = useState('k.mehta@plant.local');
  const [startDate, setStartDate] = useState(todayIso());
  const [endDate, setEndDate] = useState(addDaysIso(3));
  const [reason, setReason] = useState('Annual Leave');

  const refresh = async () => {
    try {
      const [lv, ov, hy] = await Promise.all([
        api.getLeaveSchedules(),
        api.getRoutingOverrides(),
        api.getHygieneDebt(),
      ]);
      setLeaves(lv || []);
      setOverrides(ov || []);
      setHygiene(hy || []);
    } catch (err) {
      setMsg({ tone: 'err', text: err.message });
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  const handleScheduleLeave = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await api.createLeaveSchedule({
        buyer_email: buyerEmail,
        delegate_buyer_email: delegateEmail,
        start_date: startDate,
        end_date: endDate,
        reason,
      });
      setMsg({
        tone: res.warning ? 'warn' : 'ok',
        text: res.warning ? `${res.message} ${res.warning}` : res.message,
      });
      await refresh();
      if (onMutated) await onMutated();
    } catch (err) {
      setMsg({ tone: 'err', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleCancelLeave = async (id) => {
    await api.cancelLeaveSchedule(id);
    setMsg({ tone: 'ok', text: 'Leave delegation cancelled.' });
    await refresh();
    if (onMutated) await onMutated();
  };

  const handleRevokeOverride = async (id) => {
    await api.revokeRoutingOverride(id);
    setMsg({ tone: 'ok', text: 'Shadow override revoked.' });
    await refresh();
    if (onMutated) await onMutated();
  };

  const handleResolveHygiene = async (id) => {
    await api.resolveHygieneDebt(id, true);
    setMsg({ tone: 'ok', text: 'Marked fixed in ERP and deactivated matching temporary override.' });
    await refresh();
    if (onMutated) await onMutated();
  };

  const handleExportCsv = async () => {
    try {
      const csv = await api.exportHygieneDebtCsv();
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'gateflow-master-data-hygiene.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setMsg({ tone: 'ok', text: 'Exported Master Data Hygiene CSV for ERP team.' });
    } catch (err) {
      setMsg({ tone: 'err', text: err.message });
    }
  };

  const buyerOptions = buyers.length
    ? buyers
    : [
        { buyer_name: 'S. Rao', buyer_email: 'buyer@plant.local', purch_group: 'PG-02' },
        { buyer_name: 'K. Mehta', buyer_email: 'k.mehta@plant.local', purch_group: 'PG-01' },
        { buyer_name: 'D. Nair', buyer_email: 'd.nair@plant.local', purch_group: 'PG-03' },
      ];

  const openHygieneCount = hygiene.filter((h) => h.status === 'OPEN').length;
  const activeOverrideCount = overrides.filter((o) => o.active).length;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-full overflow-x-auto pb-1">
          <SegmentedControl
            layoutId="team-routing-subtabs"
            value={subTab}
            onChange={setSubTab}
            options={[
              { value: 'leave', label: 'Buyer Leave' },
              { value: 'overrides', label: 'Shadow Overrides', badge: activeOverrideCount },
              { value: 'hygiene', label: 'Hygiene Debt', badge: openHygieneCount, badgeClass: 'pill-warn' },
            ]}
          />
        </div>
      </div>

      {msg && (
        <div
          className={`gf-card flex items-center gap-2 px-4 py-3 text-[13px] font-medium ${
            msg.tone === 'ok' ? 'pill-ok' : msg.tone === 'warn' ? 'pill-warn' : 'pill-err'
          }`}
        >
          {msg.tone === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
          <span>{msg.text}</span>
        </div>
      )}

      {/* TAB 1: Buyer Leave & Delegation */}
      {subTab === 'leave' && (
        <div className="flex flex-col gap-5">
          <form onSubmit={handleScheduleLeave} className="gf-card p-6">
            <div className="mb-4 flex items-center gap-2">
              <Calendar className="h-4 w-4" style={{ color: 'var(--apple-blue)' }} />
              <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                <TermTooltip termKey="LEAVE_DELEGATION">Add Buyer Leave</TermTooltip>
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-5">
              <label className="space-y-1.5">
                <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>Buyer</span>
                <select value={buyerEmail} onChange={(e) => setBuyerEmail(e.target.value)} className="gf-input w-full">
                  {buyerOptions.map((b) => (
                    <option key={b.buyer_email} value={b.buyer_email}>
                      {b.buyer_name} ({b.purch_group})
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>Delegate / Backup Buyer</span>
                <select value={delegateEmail} onChange={(e) => setDelegateEmail(e.target.value)} className="gf-input w-full">
                  {buyerOptions.map((b) => (
                    <option key={b.buyer_email} value={b.buyer_email}>
                      {b.buyer_name} ({b.purch_group})
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>Start Date</span>
                <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className="gf-input mono-num w-full" />
              </label>

              <label className="space-y-1.5">
                <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>End Date</span>
                <input type="date" required value={endDate} onChange={(e) => setEndDate(e.target.value)} className="gf-input mono-num w-full" />
              </label>

              <label className="space-y-1.5">
                <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>Reason</span>
                <input type="text" required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Annual Leave" className="gf-input w-full" />
              </label>
            </div>

            <div className="mt-4 flex justify-end">
              <button type="submit" disabled={busy} className="gf-btn-primary">
                {busy ? 'Scheduling…' : 'Schedule Leave & Route Emails'}
              </button>
            </div>
          </form>

          <section className="gf-card overflow-hidden">
            <div className="border-b px-5 py-3.5" style={{ borderColor: 'var(--hairline)' }}>
              <h3 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Active &amp; Upcoming Leave
              </h3>
            </div>
            {leaves.length === 0 ? (
              <div className="p-10 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
                No leave delegations scheduled.
              </div>
            ) : (
              <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-left">
                <thead>
                  <tr className="gf-th">
                    <th className="px-5">Buyer</th>
                    <th className="px-4">Covering Delegate</th>
                    <th className="px-4">Dates</th>
                    <th className="px-4">Reason</th>
                    <th className="px-4">Status</th>
                    <th className="px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {leaves.map((l) => {
                    const pill =
                      l.status === 'ACTIVE'
                        ? { cls: 'pill-warn', label: 'On Leave Now' }
                        : l.status === 'SCHEDULED'
                        ? { cls: 'pill-neutral', label: 'Scheduled' }
                        : { cls: 'pill-neutral', label: l.status === 'CANCELLED' ? 'Cancelled' : 'Expired' };
                    return (
                      <tr key={l.id} className="gf-tr text-[13px]">
                        <td className="px-5 font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {l.buyer_name} <span className="mono-num text-[11.5px] font-normal" style={{ color: 'var(--text-muted)' }}>({l.purch_group})</span>
                        </td>
                        <td className="px-4" style={{ color: 'var(--text-secondary)' }}>
                          {l.delegate_buyer_name} <span className="mono-num text-[11.5px]" style={{ color: 'var(--text-muted)' }}>({l.delegate_purch_group})</span>
                        </td>
                        <td className="mono-num px-4 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                          {l.start_date} → {l.end_date}
                        </td>
                        <td className="px-4" style={{ color: 'var(--text-secondary)' }}>{l.reason}</td>
                        <td className="px-4">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-medium ${pill.cls}`}
                            style={l.status === 'SCHEDULED' ? { backgroundColor: 'rgba(0,113,227,0.12)', color: 'var(--apple-blue)' } : undefined}
                          >
                            {pill.label}
                          </span>
                        </td>
                        <td className="px-5 text-right whitespace-nowrap">
                          {(l.status === 'ACTIVE' || l.status === 'SCHEDULED') && (
                            <button
                              type="button"
                              onClick={() => handleCancelLeave(l.id)}
                              className="gf-btn-secondary !h-8 whitespace-nowrap !text-[12px]"
                            >
                              End Early
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: Active Shadow Overrides */}
      {subTab === 'overrides' && (
        <section className="gf-card overflow-hidden">
          <div className="border-b px-5 py-3.5" style={{ borderColor: 'var(--hairline)' }}>
            <h3 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              <TermTooltip termKey="SHADOW_OVERRIDE">Active Shadow Overrides</TermTooltip>
            </h3>
          </div>
          {overrides.length === 0 ? (
            <div className="p-10 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
              No shadow routing overrides created yet. Use Reassign &amp; Set Routing Override on an escalated card.
            </div>
          ) : (
            <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left">
              <thead>
                <tr className="gf-th">
                  <th className="px-5">Scope</th>
                  <th className="px-4">Value</th>
                  <th className="px-4">Redirected Buyer</th>
                  <th className="px-4">Reason</th>
                  <th className="px-4">Status</th>
                  <th className="px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {overrides.map((o) => (
                  <tr key={o.id} className="gf-tr text-[13px]">
                    <td className="px-5 text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                      {o.scope_type === 'PART_NUMBER' ? 'Part Number' : 'Purchasing Group'}
                    </td>
                    <td className="mono-num px-4 font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {o.scope_value}
                    </td>
                    <td className="px-4" style={{ color: 'var(--text-secondary)' }}>
                      {o.override_buyer_name} ({o.override_purch_group})
                    </td>
                    <td className="px-4 text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>{o.reason}</td>
                    <td className="px-4">
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${o.active ? 'pill-ok' : 'pill-neutral'}`}>
                        {o.active ? 'Active' : 'Revoked'}
                      </span>
                    </td>
                    <td className="px-5 text-right whitespace-nowrap">
                      {o.active && (
                        <button type="button" onClick={() => handleRevokeOverride(o.id)} className="gf-btn-secondary !h-8 whitespace-nowrap !text-[12px]">
                          <Trash2 className="h-3.5 w-3.5 shrink-0" />
                          <span>Revoke</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: Master Data Hygiene Debt */}
      {subTab === 'hygiene' && (
        <section className="gf-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5" style={{ borderColor: 'var(--hairline)' }}>
            <h3 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              <TermTooltip termKey="HYGIENE_DEBT">Master Data Hygiene Debt</TermTooltip>
            </h3>
            <button type="button" onClick={handleExportCsv} className="gf-btn-secondary !h-8 whitespace-nowrap !text-[12px]">
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>Export CSV for ERP Team</span>
            </button>
          </div>
          {hygiene.length === 0 ? (
            <div className="p-10 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
              No stale ERP purchasing groups or bounced records detected.
            </div>
          ) : (
            <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] border-collapse text-left">
              <thead>
                <tr className="gf-th">
                  <th className="px-5">Part Number</th>
                  <th className="px-4">Stale Group</th>
                  <th className="px-4">Issue Type</th>
                  <th className="px-4">Status</th>
                  <th className="px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {hygiene.map((h) => (
                  <tr key={h.id} className="gf-tr text-[13px]">
                    <td className="mono-num px-5 font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {h.part_number}
                    </td>
                    <td className="mono-num px-4" style={{ color: 'var(--err-text)' }}>
                      {h.stale_purch_group}
                    </td>
                    <td className="px-4">
                      <span className="pill-warn rounded-full px-2.5 py-0.5 text-[11.5px] font-medium">
                        {h.issue_type === 'GHOST_GROUP' ? 'Ghost Purchasing Group' : 'Wrong Owner Bounce'}
                      </span>
                    </td>
                    <td className="px-4">
                      <span className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-medium ${h.status === 'OPEN' ? 'pill-err' : 'pill-ok'}`}>
                        {h.status === 'OPEN' ? 'Open' : 'Fixed in ERP'}
                      </span>
                    </td>
                    <td className="px-5 text-right whitespace-nowrap">
                      {h.status === 'OPEN' && (
                        <button type="button" onClick={() => handleResolveHygiene(h.id)} className="gf-btn-secondary !h-8 whitespace-nowrap !text-[12px]">
                          Mark Fixed in ERP
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
