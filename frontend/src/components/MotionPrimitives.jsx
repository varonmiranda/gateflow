import { motion } from 'framer-motion';

export const SPRING_UI = { type: 'spring', bounce: 0, duration: 0.34 };
export const SPRING_SWITCH = { type: 'spring', bounce: 0.16, duration: 0.28 };
export const SPRING_DRAWER = { type: 'spring', bounce: 0.04, duration: 0.34 };

export const STAGGER_CONTAINER = {
  hidden: { opacity: 1 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.045, delayChildren: 0.02 },
  },
};

export const STAGGER_ITEM = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { type: 'spring', bounce: 0, duration: 0.36 },
  },
};

/**
 * Apple-style sliding segmented control with shared-element layoutId pill.
 */
export function SegmentedControl({
  options,
  value,
  onChange,
  layoutId,
  size = 'md',
  mono = false,
  className = '',
}) {
  const heightCls = size === 'sm' ? 'h-8 p-[3px]' : 'h-9 p-[3px]';
  const btnCls = size === 'sm' ? 'h-[26px] px-2.5 text-[12px]' : 'h-[30px] px-3 text-[12.5px]';

  return (
    <div
      className={`inline-flex items-center rounded-[4px] border ${heightCls} ${className}`}
      style={{ backgroundColor: 'var(--bg-segmented)', borderColor: 'var(--hairline)' }}
      role="tablist"
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`relative inline-flex items-center justify-center gap-1.5 rounded-[3px] font-medium whitespace-nowrap transition-colors active:scale-[0.98] ${btnCls} ${
              mono ? 'mono-num' : ''
            }`}
            style={{
              color: active ? 'var(--text-primary)' : 'var(--text-muted)',
            }}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={SPRING_UI}
                className="absolute inset-0 rounded-[3px] border"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--hairline-strong)',
                }}
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {opt.label}
              {opt.badge > 0 && (
                <span
                  className={`mono-num rounded-full px-1.5 py-[1px] text-[10px] font-semibold leading-tight ${
                    opt.badgeClass || 'pill-neutral'
                  }`}
                >
                  {opt.badge}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Underline tab bar with shared-element sliding hairline indicator.
 */
export function UnderlineTabs({ tabs, value, onChange, layoutId }) {
  return (
    <div className="flex items-center gap-6" role="tablist">
      {tabs.map((tab) => {
        const active = value === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className="relative pb-3 text-[13px] font-medium whitespace-nowrap transition-colors active:opacity-80"
            style={{
              color: active ? 'var(--text-primary)' : 'var(--text-muted)',
            }}
          >
            {tab.label}
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={SPRING_UI}
                className="absolute inset-x-0 -bottom-px h-[2px] rounded-full"
                style={{ backgroundColor: 'var(--apple-blue)' }}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Native macOS-style spring toggle switch.
 */
export function SpringToggle({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
  size = 'md',
}) {
  const trackW = size === 'sm' ? 34 : 42;
  const trackH = size === 'sm' ? 20 : 24;
  const knob = size === 'sm' ? 16 : 20;
  const travel = trackW - knob - 4;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className="relative inline-flex shrink-0 cursor-pointer items-center rounded-[3px] border p-[2px] transition-colors duration-150 focus-visible:outline-1 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-45"
      style={{
        width: trackW,
        height: trackH,
        backgroundColor: checked ? 'var(--ok-bg)' : 'var(--bg-subtle)',
        borderColor: checked ? 'var(--ok-border)' : 'var(--hairline)',
      }}
    >
      <motion.span
        animate={{ x: checked ? travel : 0 }}
        transition={SPRING_SWITCH}
        className="block rounded-[2px]"
        style={{
          width: knob,
          height: knob,
          backgroundColor: checked ? 'var(--bronze-bright)' : 'var(--text-muted)',
        }}
      />
    </button>
  );
}
