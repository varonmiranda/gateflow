import { useEffect, useRef, useState } from 'react';
import { Inbox } from 'lucide-react';
import { api } from '../api';
import { ExceptionStateLabel } from './StatusBadge';
import { TermTooltip } from './TermTooltip';
import { useERPConfig } from '../context/ERPConfigContext';
import { humanizeErrorType } from '../utils/format';
import { SegmentedControl } from './MotionPrimitives';

function formatClock(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function MockInbox({
  emails,
  buyers,
  mailboxRole,
  onChangeMailboxRole,
  buyerEmailFilter,
  onChangeBuyerEmailFilter,
  selectedEmailId,
  onSelectEmail,
  onActionComplete,
}) {
  const { profile } = useERPConfig();
  const [actionBusy, setActionBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const markedReadRef = useRef(new Set());

  const roleFiltered = emails.filter((e) => {
    if (mailboxRole === 'BUYER') {
      if (e.recipient_role !== 'BUYER') return false;
      if (buyerEmailFilter !== 'ALL' && e.recipient_email !== buyerEmailFilter) return false;
      return true;
    }
    return e.recipient_role === 'DEO';
  });

  const selectedEmail =
    roleFiltered.find((e) => e.id === selectedEmailId) || roleFiltered[0] || null;

  useEffect(() => {
    setFeedback(null);
  }, [selectedEmail?.id]);

  useEffect(() => {
    if (
      selectedEmail &&
      !selectedEmail.is_read &&
      !markedReadRef.current.has(selectedEmail.id)
    ) {
      markedReadRef.current.add(selectedEmail.id);
      api
        .markEmailRead(selectedEmail.id)
        .then(() => onActionComplete({ silent: true }))
        .catch(() => {
          markedReadRef.current.delete(selectedEmail.id);
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedEmail?.id]);

  const handleAction = async (type) => {
    if (!selectedEmail) return;
    const url = type === 'approve' ? selectedEmail.approve_url : selectedEmail.reject_url;
    if (!url) return;

    setActionBusy(true);
    setFeedback(null);
    try {
      const res = await api.postActionUrl(url, {
        actor_email: selectedEmail.recipient_email,
      });
      setFeedback({
        tone:
          res.status === 'EXECUTED'
            ? 'ok'
            : res.status === 'ESCALATED' || res.status === 'APPROVED_ESCALATED'
            ? 'warn'
            : 'err',
        title:
          res.status === 'EXECUTED'
            ? 'Schedule updated in ERP'
            : res.status === 'ESCALATED'
            ? 'Escalated to manager'
            : 'Exception rejected',
        message: res.message,
      });
      await onActionComplete({ silent: false });
    } catch (err) {
      setFeedback({
        tone: err.status === 409 ? 'warn' : 'err',
        title: err.status === 409 ? 'Already processed (409 Conflict)' : 'Action failed',
        message: err.message,
      });
      await onActionComplete({ silent: true });
    } finally {
      setActionBusy(false);
    }
  };

  const unreadBuyer = emails.filter((e) => e.recipient_role === 'BUYER' && !e.is_read).length;
  const unreadDeo = emails.filter((e) => e.recipient_role === 'DEO' && !e.is_read).length;
  const meta = selectedEmail?.metadata || {};
  const isBuyerAction = selectedEmail?.recipient_role === 'BUYER' && selectedEmail?.approve_url;

  return (
    <div className="gf-card flex min-h-[580px] flex-col overflow-hidden">
      {/* Top Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3"
        style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}
      >
        <SegmentedControl
          layoutId="inbox-role-toggle"
          size="sm"
          value={mailboxRole}
          onChange={onChangeMailboxRole}
          options={[
            { value: 'BUYER', label: 'Buyer inbox', badge: unreadBuyer, badgeClass: 'pill-warn' },
            { value: 'DEO', label: 'DEO alerts', badge: unreadDeo, badgeClass: 'pill-ok' },
          ]}
        />

        {mailboxRole === 'BUYER' && (
          <SegmentedControl
            layoutId="inbox-buyer-filter"
            size="sm"
            value={buyerEmailFilter}
            onChange={onChangeBuyerEmailFilter}
            options={[
              { value: 'ALL', label: 'All buyers' },
              ...buyers.map((b) => ({ value: b.buyer_email, label: b.buyer_name.split(' ')[0] })),
            ]}
          />
        )}
      </div>

      {/* 2-Column Split Pane */}
      <div className="grid flex-1 grid-cols-1 lg:grid-cols-12">
        <div
          className="max-h-[600px] divide-y overflow-y-auto border-b lg:col-span-5 lg:border-r lg:border-b-0"
          style={{ borderColor: 'var(--border-color)' }}
        >
          {roleFiltered.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <Inbox className="mb-2 h-7 w-7" style={{ color: 'var(--text-muted)' }} />
              <div className="text-[13px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                No messages in this inbox
              </div>
              <div className="mt-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                Run a batch gate check to route exceptions to buyers.
              </div>
            </div>
          ) : (
            roleFiltered.map((email) => {
              const active = selectedEmail?.id === email.id;
              return (
                <button
                  key={email.id}
                  type="button"
                  onClick={() => onSelectEmail(email.id)}
                  style={{
                    backgroundColor: active ? 'var(--bg-hover)' : 'transparent',
                    borderColor: 'var(--border-color)',
                  }}
                  className="w-full px-5 py-3.5 text-left transition-colors hover:bg-[var(--bg-subtle)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">
                      {!email.is_read && (
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{
                            backgroundColor:
                              email.recipient_role === 'DEO' ? 'var(--ok-text)' : 'var(--warn-text)',
                          }}
                        />
                      )}
                      <span className="truncate text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        {email.recipient_email}
                      </span>
                    </span>
                    <span className="mono-num shrink-0 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {formatClock(email.sent_at)}
                    </span>
                  </div>
                  <div
                    className={`mt-1 line-clamp-1 text-[13px] ${email.is_read ? 'font-normal' : 'font-semibold'}`}
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {email.subject}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="mono-num text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      {email.metadata?.asn_number || '—'}
                    </span>
                    {email.exception_status && email.recipient_role === 'BUYER' && (
                      <ExceptionStateLabel status={email.exception_status} />
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Reading Pane */}
        <div className="flex flex-col lg:col-span-7">
          {!selectedEmail ? (
            <div className="flex flex-1 items-center justify-center p-10 text-[13px]" style={{ color: 'var(--text-muted)' }}>
              Select a message to inspect details and approval actions.
            </div>
          ) : (
            <div className="flex flex-1 flex-col">
              <div className="border-b px-6 py-4" style={{ borderColor: 'var(--border-color)' }}>
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {selectedEmail.subject}
                  </h3>
                  {selectedEmail.exception_status && (
                    <ExceptionStateLabel status={selectedEmail.exception_status} />
                  )}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  <span>To: {selectedEmail.recipient_email}</span>
                  <span className="mono-num">
                    {new Date(selectedEmail.sent_at).toLocaleString()}
                  </span>
                </div>
              </div>

              <div className="flex-1 space-y-5 p-6">
                {feedback && (
                  <div
                    className={`rounded-lg px-4 py-3 text-[13px] ${
                      feedback.tone === 'ok'
                        ? 'pill-ok'
                        : feedback.tone === 'warn'
                        ? 'pill-warn'
                        : 'pill-err'
                    }`}
                  >
                    <div className="font-semibold">{feedback.title}</div>
                    <div className="mt-0.5">{feedback.message}</div>
                  </div>
                )}

                {isBuyerAction && (
                  <>
                    <div className="grid grid-cols-3 gap-4">
                      <div className="rounded-lg border p-4" style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}>
                        <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                          <TermTooltip termKey="INVOICED_QTY">Invoiced qty</TermTooltip>
                        </div>
                        <div className="mono-num mt-1 text-[22px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {Number(meta.invoiced_qty).toLocaleString()}
                        </div>
                      </div>
                      <div className="rounded-lg border p-4" style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}>
                        <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                          <TermTooltip termKey="OPEN_SA_QTY">Open schedule qty</TermTooltip>
                        </div>
                        <div className="mono-num mt-1 text-[22px] font-semibold" style={{ color: 'var(--err-text)' }}>
                          {Number(meta.open_qty).toLocaleString()}
                        </div>
                      </div>
                      <div className="rounded-lg border p-4" style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}>
                        <div className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                          <TermTooltip termKey="MRP_DEMAND_QTY">MRP demand</TermTooltip>
                        </div>
                        <div className="mono-num mt-1 text-[22px] font-semibold" style={{ color: 'var(--ok-text)' }}>
                          {Number(meta.mrp_demand_qty).toLocaleString()}
                        </div>
                      </div>
                    </div>

                    <dl
                      className="grid grid-cols-2 gap-4 rounded-lg border p-4 text-[13px]"
                      style={{ borderColor: 'var(--border-color)' }}
                    >
                      <div>
                        <dt className="text-[12px]" style={{ color: 'var(--text-muted)' }}>Vendor</dt>
                        <dd className="mt-0.5 font-medium" style={{ color: 'var(--text-primary)' }}>{meta.vendor_name}</dd>
                      </div>
                      <div>
                        <dt className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{profile.commitment_label}</dt>
                        <dd className="mono-num mt-0.5 font-medium" style={{ color: 'var(--text-primary)' }}>
                          {meta.sa_number}/{meta.item_no}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[12px]" style={{ color: 'var(--text-muted)' }}>Reason</dt>
                        <dd className="mt-0.5 font-medium" style={{ color: 'var(--text-primary)' }}>
                          {humanizeErrorType(meta.error_type)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[12px]" style={{ color: 'var(--text-muted)' }}>Estimated delta</dt>
                        <dd className="mono-num mt-0.5 font-medium" style={{ color: 'var(--text-primary)' }}>
                          {meta.add_qty > 0
                            ? `+${meta.add_qty} EA ($${Number(meta.estimated_value).toLocaleString()})`
                            : 'No qty update'}
                        </dd>
                      </div>
                    </dl>

                    <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {meta.error_detail}
                    </p>

                    <div className="flex flex-wrap items-center gap-3 border-t pt-4" style={{ borderColor: 'var(--border-color)' }}>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => handleAction('approve')}
                        className="gf-btn-primary"
                      >
                        {actionBusy ? 'Updating...' : `Approve & update ${profile.short_tag}`}
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => handleAction('reject')}
                        className="gf-btn-danger-outline"
                      >
                        Reject
                      </button>
                      {selectedEmail.exception_status !== 'OPEN' && (
                        <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                          Already processed — clicking again verifies idempotency (409).
                        </span>
                      )}
                    </div>
                  </>
                )}

                {selectedEmail.recipient_role === 'DEO' && meta.kind === 'DEO_CLEARED' && (
                  <div className="rounded-lg p-5 pill-ok space-y-2 text-[13px]">
                    <div className="text-[14px] font-semibold">
                      Cleared for {profile.receipt_label}
                    </div>
                    <p>
                      Shipment <strong className="mono-num">{meta.asn_number}</strong> on truck{' '}
                      <strong className="mono-num">{meta.truck_number}</strong> is ready to receive.
                      Open quantity updated from <strong className="mono-num">{meta.previous_open_qty}</strong> to{' '}
                      <strong className="mono-num">{meta.new_open_qty}</strong> EA.
                    </p>
                  </div>
                )}

                {selectedEmail.recipient_role === 'DEO' &&
                  (meta.kind === 'DEO_ESCALATION' || meta.kind === 'DEO_REJECTED') && (
                    <div
                      className={`rounded-lg p-5 text-[13px] ${
                        meta.kind === 'DEO_REJECTED' ? 'pill-err' : 'pill-warn'
                      }`}
                    >
                      <div className="text-[14px] font-semibold">
                        {meta.kind === 'DEO_REJECTED'
                          ? 'Blocked at gate — buyer rejected'
                          : 'Hold shipment — escalation required'}
                      </div>
                      <p className="mt-1">{meta.reason}</p>
                    </div>
                  )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
