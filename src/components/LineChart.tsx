import { useEffect, useId, useRef, useState } from 'react';

/**
 * Single-series line chart (SVG) with a hover crosshair and tooltip.
 * One y-axis; `baseline` draws a reference line (0 for advantage, the average for win rate).
 */
export function LineChart({
  points,
  formatY,
  formatX,
  baseline,
  baselineLabel,
  domain,
  height = 180,
  label,
}: {
  points: Array<{ x: number; y: number; note?: string }>;
  formatY: (v: number) => string;
  formatX: (v: number) => string;
  baseline?: number;
  baselineLabel?: string;
  domain?: [number, number];
  height?: number;
  label: string;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const clip = useId();
  const box = useRef<HTMLElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  // Draw in real pixels so labels keep their size at any panel width.
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    setW(Math.max(240, Math.round(el.getBoundingClientRect().width) || 640));
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [points.length >= 2]);
  if (points.length < 2)
    return (
      <figure ref={box} className="m-0">
        <p className="text-sm text-muted">Недостаточно точек для графика: нужно хотя бы 20 матчей с результатом.</p>
      </figure>
    );
  const H = height;
  const pad = { l: 52, r: 12, t: 10, b: 24 };
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y).concat(baseline ?? []);
  let [y0, y1] = domain ?? [Math.min(...ys), Math.max(...ys)];
  if (y0 === y1) [y0, y1] = [y0 - 1, y1 + 1];
  const span = y1 - y0;
  if (!domain) [y0, y1] = [y0 - span * 0.08, y1 + span * 0.08];
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const sx = (x: number) => pad.l + ((x - x0) / (x1 - x0 || 1)) * (W - pad.l - pad.r);
  const sy = (y: number) => pad.t + (1 - (y - y0) / (y1 - y0)) * (H - pad.t - pad.b);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join('');
  const ticks = [y0 + (y1 - y0) * 0.1, (y0 + y1) / 2, y1 - (y1 - y0) * 0.1];

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = ref.current!.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(sx(points[i].x) - x) < Math.abs(sx(points[best].x) - x)) best = i;
    setHover(best);
  };
  const hp = hover === null ? null : points[hover];

  return (
    <figure ref={box} className="relative m-0">
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full touch-none"
        role="img"
        aria-label={label}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <clipPath id={clip}>
          <rect x={pad.l} y={pad.t} width={W - pad.l - pad.r} height={H - pad.t - pad.b} />
        </clipPath>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={sy(t)} y2={sy(t)} stroke="var(--color-line)" strokeWidth={1} />
            <text x={pad.l - 8} y={sy(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--color-faint)">
              {formatY(t)}
            </text>
          </g>
        ))}
        {baseline !== undefined && (
          <g>
            <line x1={pad.l} x2={W - pad.r} y1={sy(baseline)} y2={sy(baseline)} stroke="var(--color-muted)" strokeWidth={1} strokeDasharray="4 4" />
            {baselineLabel && (
              <text x={W - pad.r} y={sy(baseline) - 5} textAnchor="end" fontSize={11} fill="var(--color-muted)">
                {baselineLabel}
              </text>
            )}
          </g>
        )}
        <text x={pad.l} y={H - 6} fontSize={11} fill="var(--color-faint)">
          {formatX(x0)}
        </text>
        <text x={W - pad.r} y={H - 6} textAnchor="end" fontSize={11} fill="var(--color-faint)">
          {formatX(x1)}
        </text>
        <path d={d} fill="none" stroke="var(--color-sky)" strokeWidth={2} strokeLinejoin="round" clipPath={`url(#${clip})`} />
        {hp && (
          <g>
            <line x1={sx(hp.x)} x2={sx(hp.x)} y1={pad.t} y2={H - pad.b} stroke="var(--color-line-strong)" strokeWidth={1} />
            <circle cx={sx(hp.x)} cy={sy(hp.y)} r={5} fill="var(--color-sky)" stroke="var(--color-panel)" strokeWidth={2} />
          </g>
        )}
      </svg>
      {hp && (
        <div
          className="pointer-events-none absolute top-1 rounded-md border border-line-strong bg-panel-2 px-2.5 py-1.5 text-xs shadow-lg"
          style={{ left: `${(sx(hp.x) / W) * 100}%`, transform: `translateX(${sx(hp.x) > W * 0.7 ? '-105%' : '8px'})` }}
        >
          <div className="text-muted">{formatX(hp.x)}</div>
          <div className="font-semibold tabular-nums text-text">{formatY(hp.y)}</div>
          {hp.note && <div className="text-faint">{hp.note}</div>}
        </div>
      )}
    </figure>
  );
}
