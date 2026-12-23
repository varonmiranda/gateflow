import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';

/**
 * Live MM:SS tabular countdown timer for 15-minute escalation windows.
 * Styled with uniform razor-thin 1px borders and muted Atelier tones.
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

  const cls = secs <= 180 ? 'pill-err' : secs <= 420 ? 'pill-warn' : 'pill-neutral';

  return (
    <span
      className={`mono-num inline-flex items-center gap-1.5 rounded-[3px] px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${cls}`}
    >
      <Clock className="h-3 w-3 shrink-0" />
      <span>{label ? `${label} ` : ''}{mm}:{ss} remaining</span>
    </span>
  );
}
