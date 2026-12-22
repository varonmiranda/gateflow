import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';

/**
 * Live MM:SS tabular countdown timer for 15-minute escalation windows.
 * Color shifts: Apple Blue (> 7m) -> Amber (3m-7m) -> System Red (<= 3m).
 */
export function CountdownTimer({ initialSeconds = 900, label = '' }) {
  const [secs, setSecs] = useState(Math.max(0, Math.round(initialSeconds)));

  useEffect(() => {
    setSecs(Math.max(0, Math.round(initialSeconds)));
  }, [initialSeconds]);

  useEffect(() => {
    const id = setInterval(() => {
      setSecs((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const mm = String(Math.floor(secs / 60)).padStart(2, '0');
  const ss = String(secs % 60).padStart(2, '0');

  const tone =
    secs <= 180
      ? { bg: 'var(--err-bg)', color: 'var(--err-text)' }
      : secs <= 420
      ? { bg: 'var(--warn-bg)', color: 'var(--warn-text)' }
      : { bg: 'rgba(0, 113, 227, 0.12)', color: 'var(--apple-blue)' };

  return (
    <span
      className="mono-num inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold whitespace-nowrap"
      style={{ backgroundColor: tone.bg, color: tone.color }}
    >
      <Clock className="h-3 w-3 shrink-0" />
      <span>{label ? `${label} ` : ''}{mm}:{ss}</span>
    </span>
  );
}
