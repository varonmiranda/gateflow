import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { api } from '../api';
import { SPRING_UI } from './MotionPrimitives';

export function NewAsnModal({ isOpen, onClose, schedulingAgreements, onCreated }) {
  const [truckNumber, setTruckNumber] = useState('TRK-1049');
  const [invoiceNumber, setInvoiceNumber] = useState(() => `INV-${Math.floor(55000 + Math.random() * 40000)}`);
  const [saKey, setSaKey] = useState('5500001004|00010');
  const [partNumber, setPartNumber] = useState('STR-BRK-118');
  const [invoicedQty, setInvoicedQty] = useState('250');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSaChange = (val) => {
    setSaKey(val);
    const [saNo, itemNo] = val.split('|');
    const found = schedulingAgreements.find((s) => s.sa_number === saNo && s.item_no === itemNo);
    if (found) setPartNumber(found.part_number);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const [sa_number, item_no] = saKey.split('|');
      const created = await api.createAsn({
        truck_number: truckNumber.trim(),
        invoice_number: invoiceNumber.trim(),
        sa_number,
        item_no,
        part_number: partNumber.trim(),
        invoiced_qty: Number(invoicedQty),
      });
      setInvoiceNumber(`INV-${Math.floor(55000 + Math.random() * 40000)}`);
      onCreated(created);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="new-asn-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'var(--overlay)', backdropFilter: 'blur(4px)' }}
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 4 }}
            transition={SPRING_UI}
            className="gf-card w-full max-w-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
        <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--border-color)' }}>
          <h3 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            Add inbound shipment
          </h3>
          <button type="button" onClick={onClose} aria-label="Close modal" className="rounded-md p-1 hover:bg-[var(--bg-hover)]" style={{ color: 'var(--text-muted)' }}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5 text-[13px]">
          {error && <div className="pill-err rounded-md px-3 py-2 text-[12px]">{error}</div>}

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1.5">
              <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>Truck number</span>
              <input type="text" required value={truckNumber} onChange={(e) => setTruckNumber(e.target.value)} className="gf-input mono-num w-full" />
            </label>
            <label className="space-y-1.5">
              <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>Invoice number</span>
              <input type="text" required value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} className="gf-input mono-num w-full" />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>Purchase commitment</span>
            <select value={saKey} onChange={(e) => handleSaChange(e.target.value)} className="gf-input mono-num w-full text-[12px]">
              {schedulingAgreements.map((sa) => (
                <option key={`${sa.sa_number}|${sa.item_no}`} value={`${sa.sa_number}|${sa.item_no}`}>
                  {sa.sa_number}/{sa.item_no} · {sa.part_number} (Open {sa.open_qty})
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1.5">
              <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>Part number</span>
              <input type="text" required value={partNumber} onChange={(e) => setPartNumber(e.target.value)} className="gf-input mono-num w-full" />
            </label>
            <label className="space-y-1.5">
              <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>Invoiced qty</span>
              <input type="number" required min="1" step="any" value={invoicedQty} onChange={(e) => setInvoicedQty(e.target.value)} className="gf-input mono-num w-full" />
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 border-t pt-4" style={{ borderColor: 'var(--border-color)' }}>
            <button type="button" onClick={onClose} className="gf-btn-secondary">Cancel</button>
            <button type="submit" disabled={submitting} className="gf-btn-primary">
              {submitting ? 'Adding...' : 'Add to Gate Queue'}
            </button>
          </div>
        </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
