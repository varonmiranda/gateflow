export function Sparkline({ points = [], higherIsWorse = true }) {
  const safe = Array.isArray(points) && points.length >= 2 ? points : [0, 0];
  const w = 56;
  const h = 18;
  const min = Math.min(...safe);
  const max = Math.max(...safe);
  const span = Math.max(1e-6, max - min);

  const coords = safe
    .map((val, i) => {
      const x = 2 + (i / (safe.length - 1)) * (w - 4);
      const y = h - 3 - ((val - min) / span) * (h - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const delta = safe[safe.length - 1] - safe[0];
  const worsening = higherIsWorse ? delta > 0 : delta < 0;
  const stroke = delta === 0 ? 'var(--text-muted)' : worsening ? 'var(--err-solid)' : 'var(--ok-solid)';

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="inline-block align-middle">
      <polyline fill="none" stroke={stroke} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" points={coords} />
    </svg>
  );
}
