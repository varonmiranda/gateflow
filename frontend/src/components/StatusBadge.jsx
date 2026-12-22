import { humanizeExceptionStatus, humanizeStatus } from '../utils/format';

export function StatusDotLabel({ status }) {
  const pillClass =
    status === 'CLEARED'
      ? 'pill-ok'
      : status === 'AWAITING_BUYER'
      ? 'pill-warn'
      : status === 'BLOCKED'
      ? 'pill-err'
      : 'pill-neutral';

  const dotColor =
    status === 'CLEARED'
      ? 'var(--ok-solid)'
      : status === 'AWAITING_BUYER'
      ? 'var(--warn-solid)'
      : status === 'BLOCKED'
      ? 'var(--err-solid)'
      : 'var(--text-muted)';

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-medium whitespace-nowrap ${pillClass}`}>
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: dotColor }} />
      {humanizeStatus(status)}
    </span>
  );
}

export function ExceptionStateLabel({ status }) {
  if (!status) return null;
  const pillClass =
    status === 'EXECUTED'
      ? 'pill-ok'
      : status === 'OPEN'
      ? 'pill-warn'
      : status === 'REJECTED'
      ? 'pill-err'
      : 'pill-neutral';

  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${pillClass}`}>
      {humanizeExceptionStatus(status)}
    </span>
  );
}
