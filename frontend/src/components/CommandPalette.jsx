import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, ArrowRight } from 'lucide-react';
import { humanizeStatus } from '../utils/format';

/**
 * Keyboard-initiated Command Palette (Cmd+K).
 * Per emil-design-eng: zero sluggish animation on high-frequency keyboard actions.
 */
export function CommandPalette({
  isOpen,
  onClose,
  asns = [],
  suppliers = [],
  onSelectAsn,
  onSelectView,
  onSelectAnalyticsSubTab,
  onRunBatchCheck,
  onRetrainRegressions,
  onOpenConnector,
  onToggleTheme,
  theme,
}) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIdx(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [isOpen]);

  const items = useMemo(() => {
    const list = [];
    const roles = [
      { id: 'decisions', label: 'Decisions Home', group: 'View' },
      { id: 'autopilot', label: 'Autopilot & Policies', group: 'View' },
      { id: 'analytics', label: 'Intelligence & Simulator', group: 'View' },
      { id: 'deo', label: 'Gate Queue (DEO)', group: 'View' },
      { id: 'buyer', label: 'Approvals & Comms (Buyer)', group: 'View' },
      { id: 'mrp', label: 'MRP Planning', group: 'View' },
      { id: 'gate_mgr', label: 'Gate Manager', group: 'Role' },
      { id: 'proc_mgr', label: 'Procurement Manager', group: 'Role' },
      { id: 'sc_head', label: 'Supply Chain Head', group: 'Role' },
      { id: 'sap', label: 'ERP Live State', group: 'View' },
    ];
    roles.forEach((r) => list.push({ key: `role-${r.id}`, group: r.group, label: r.label, hint: 'Open', action: () => onSelectView(r.id) }));

    list.push(
      { key: 'act-batch', group: 'Action', label: 'Run batch gate check (TRK-1042)', hint: 'Run', action: () => onRunBatchCheck('TRK-1042') },
      { key: 'act-retrain', group: 'Action', label: 'Retrain regression models', hint: 'Run', action: () => onRetrainRegressions() },
      { key: 'act-erp', group: 'Action', label: 'Open ERP connector settings', hint: 'Open', action: () => onOpenConnector() },
      { key: 'act-theme', group: 'Action', label: `Switch to ${theme === 'light' ? 'Pro Dark' : 'Apple Light'} mode`, hint: 'Theme', action: () => onToggleTheme() }
    );

    asns.slice(0, 30).forEach((a) =>
      list.push({
        key: `asn-${a.asn_number}`,
        group: 'Shipment',
        label: `${a.asn_number} · ${a.truck_number} · ${a.part_number}`,
        hint: humanizeStatus(a.status),
        action: () => onSelectAsn(a.truck_number, a.asn_number),
      })
    );

    suppliers.forEach((v) =>
      list.push({
        key: `sup-${v}`,
        group: 'Supplier',
        label: v,
        hint: 'Analytics',
        action: () => {
          onSelectView('analytics');
          onSelectAnalyticsSubTab('accountability');
        },
      })
    );
    return list;
  }, [asns, suppliers, theme, onSelectAsn, onSelectView, onSelectAnalyticsSubTab, onRunBatchCheck, onRetrainRegressions, onOpenConnector, onToggleTheme]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 12);
    return items.filter((it) => `${it.group} ${it.label} ${it.hint}`.toLowerCase().includes(q)).slice(0, 14);
  }, [items, query]);

  useEffect(() => { setActiveIdx(0); }, [query]);

  if (!isOpen) return null;

  const runItem = (item) => {
    if (!item) return;
    onClose();
    item.action();
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center px-4 pt-[12vh]"
      style={{ backgroundColor: 'var(--overlay)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-[560px] overflow-hidden rounded-[16px]"
        style={{ backgroundColor: 'var(--bg-surface)', boxShadow: 'var(--tip-shadow)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex h-[52px] items-center gap-3 border-b px-4" style={{ borderColor: 'var(--hairline)' }}>
          <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIdx((i) => Math.min(filtered.length - 1, i + 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIdx((i) => Math.max(0, i - 1)); }
              else if (e.key === 'Enter') { e.preventDefault(); runItem(filtered[activeIdx]); }
              else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
            }}
            placeholder="Search shipments, suppliers, views, or actions…"
            className="h-full w-full bg-transparent text-[14px] focus:outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
          <span
            className="mono-num rounded-[6px] px-1.5 py-0.5 text-[10px] font-medium"
            style={{ backgroundColor: 'var(--bg-segmented)', color: 'var(--text-muted)' }}
          >
            ESC
          </span>
        </div>
        <div className="max-h-[360px] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
              No results found for &ldquo;{query}&rdquo;
            </div>
          ) : (
            filtered.map((item, idx) => {
              const active = idx === activeIdx;
              return (
                <button
                  key={item.key}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => runItem(item)}
                  style={{
                    backgroundColor: active ? 'var(--bg-hover)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                  className="flex h-10 w-full items-center justify-between rounded-[8px] px-3 text-left text-[13px]"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="w-[62px] shrink-0 text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                      {item.group}
                    </span>
                    <span className="truncate font-medium">{item.label}</span>
                  </span>
                  <span className="ml-2 flex shrink-0 items-center gap-1.5 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                    {item.hint}
                    {active && <ArrowRight className="h-3.5 w-3.5" />}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
