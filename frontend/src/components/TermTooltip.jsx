import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { GLOSSARY } from '../data/glossary';
import { useERPConfig } from '../context/ERPConfigContext';

// Track last close time so adjacent tooltip hovers feel instant (emil-design-eng)
let lastTooltipClosedAt = 0;

function maskErpTerms(text, profile) {
  if (!text || !profile || profile.profile_id === 'SAP_ECC_S4') return text;
  const commit = profile.commitment_label || 'Purchase Commitment';
  const ship = profile.shipment_label || 'Inbound Shipment';
  const grp = profile.approver_group_label || 'Buyer Group';
  const rcpt = profile.receipt_label || 'Goods Receipt';
  const qLoc = profile.quarantine_loc || 'HOLD-ZONE';

  return text
    .replaceAll('Scheduling Agreement (ME38)', commit)
    .replaceAll('SA / ME38 (SCHEDULE MAINTAIN)', commit)
    .replaceAll('SA / ME38', commit)
    .replaceAll('ME38', commit)
    .replaceAll('Open Schedule Table (EKET)', commit)
    .replaceAll('Purchasing Group (T024)', grp)
    .replaceAll('PURCHASING GROUP (T024)', grp)
    .replaceAll('T024', grp)
    .replaceAll('GRN (Goods Receipt Note)', rcpt)
    .replaceAll('GRN (GOODS RECEIPT NOTE)', rcpt)
    .replaceAll('GRN (MIGO)', rcpt)
    .replaceAll('GRN', rcpt)
    .replaceAll('ASN (Advance Shipping Notice)', ship)
    .replaceAll('ASN (ADVANCE SHIPPING NOTICE)', ship)
    .replaceAll('SLOC-Q001', qLoc);
}

export function TermTooltip({
  termKey,
  label,
  meaning,
  formula,
  children,
  className = '',
  underline = true,
}) {
  const { profile } = useERPConfig();
  const entry = termKey ? GLOSSARY[termKey] : null;
  const resolvedLabel = maskErpTerms(label || entry?.label || termKey, profile);
  const resolvedMeaning = maskErpTerms(meaning || entry?.meaning, profile);
  const resolvedFormula = maskErpTerms(formula || entry?.formula, profile);

  const triggerRef = useRef(null);
  const tipRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [instant, setInstant] = useState(false);
  const [coords, setCoords] = useState({ top: 0, left: 0, originY: 'top', ready: false });

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const tipRect = tipRef.current?.getBoundingClientRect() || { width: 280, height: 96 };
    const margin = 12;

    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    if (left < margin) left = margin;
    if (left + tipRect.width > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - margin - tipRect.width);
    }

    let top = rect.bottom + 8;
    let originY = 'top';
    if (top + tipRect.height > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - tipRect.height - 8);
      originY = 'bottom';
    }

    setCoords({ top, left, originY, ready: true });
  }, [open]);

  if (!resolvedMeaning) {
    return <span className={className}>{children}</span>;
  }

  const handleOpen = () => {
    setInstant(Date.now() - lastTooltipClosedAt < 350);
    setOpen(true);
  };

  const handleClose = () => {
    lastTooltipClosedAt = Date.now();
    setOpen(false);
    setCoords((c) => ({ ...c, ready: false }));
  };

  return (
    <>
      <span
        ref={triggerRef}
        tabIndex={0}
        onMouseEnter={handleOpen}
        onMouseLeave={handleClose}
        onFocus={handleOpen}
        onBlur={handleClose}
        className={`inline-flex cursor-help items-center transition-colors focus:outline-none ${
          underline
            ? 'border-b border-dotted border-[var(--hairline-strong)] pb-[1px] hover:border-[var(--text-secondary)]'
            : ''
        } ${className}`}
      >
        {children}
      </span>

      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={tipRef}
              role="tooltip"
              initial={instant ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.96, y: coords.originY === 'bottom' ? 4 : -4 }}
              animate={{ opacity: coords.ready ? 1 : 0, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={instant ? { duration: 0 } : { duration: 0.15, ease: [0.23, 1, 0.32, 1] }}
              style={{
                position: 'fixed',
                top: `${coords.top}px`,
                left: `${coords.left}px`,
                maxWidth: '284px',
                transformOrigin: `center ${coords.originY}`,
                zIndex: 9999,
                backgroundColor: 'var(--bg-surface)',
                boxShadow: 'var(--tip-shadow)',
              }}
              className="pointer-events-none rounded-[12px] px-3.5 py-2.5 text-left"
            >
              {resolvedLabel && (
                <div className="text-[12px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {resolvedLabel}
                </div>
              )}
              <div className="mt-1 text-[12px] font-normal leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {resolvedMeaning}
              </div>
              {resolvedFormula && (
                <div
                  className="mono-num mt-2 border-t pt-1.5 text-[11px] font-normal leading-snug"
                  style={{ borderColor: 'var(--hairline)', color: 'var(--text-muted)' }}
                >
                  {resolvedFormula}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
}

export function InteractiveAxisLabel({ termKey, children, className = '' }) {
  return (
    <TermTooltip termKey={termKey} className={`text-[11px] font-medium ${className}`}>
      <span style={{ color: 'var(--text-muted)' }}>{children}</span>
    </TermTooltip>
  );
}
