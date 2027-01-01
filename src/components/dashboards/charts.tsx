/**
 * A dashboard's two drawings, as its own screen (components/dashboards/dashboards-shell.tsx) and the page
 * behind its link (components/client-link/shared-view.tsx) show them: the same points, the same picture.
 */
const SHADE = ["rgb(var(--chart-1))", "rgb(var(--chart-2))", "rgb(var(--chart-4))", "rgb(var(--chart-3))", "rgb(var(--chart-5))"];

export function LineChart({ points, format }: { points: { label: string; value: number }[]; format: (v: number) => string }) {
  const W = 560, H = 180, P = 28;
  const max = Math.max(1, ...points.map((p) => p.value)), min = Math.min(0, ...points.map((p) => p.value));
  const x = (i: number) => P + (points.length < 2 ? (W - 2 * P) / 2 : (i * (W - 2 * P)) / (points.length - 1));
  const y = (v: number) => H - P - ((v - min) / (max - min || 1)) * (H - 2 * P);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 h-44 w-full" style={{ direction: "ltr" }} role="img" aria-label={points.map((p) => `${p.label}: ${format(p.value)}`).join(", ")}>
      <line x1={P} y1={H - P} x2={W - P} y2={H - P} stroke="rgb(var(--border))" />
      <polyline points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ")} fill="none" stroke={SHADE[0]} strokeWidth={2.5} strokeLinejoin="round" />
      {points.map((p, i) => (
        <g key={p.label}>
          <circle cx={x(i)} cy={y(p.value)} r={3.5} fill={SHADE[0]}>
            <title>{`${p.label}: ${format(p.value)}`}</title>
          </circle>
          {points.length <= 12 || i % Math.ceil(points.length / 12) === 0 ? (
            <text x={x(i)} y={H - 8} textAnchor="middle" fontSize={10} fill="rgb(var(--muted))">{p.label}</text>
          ) : null}
        </g>
      ))}
      <text x={P} y={14} fontSize={10} fill="rgb(var(--muted))">{format(max)}</text>
    </svg>
  );
}

export function BarChart({ points, format }: { points: { label: string; value: number }[]; format: (v: number) => string }) {
  const max = Math.max(1, ...points.map((p) => Math.abs(p.value)));
  return (
    <ul className="mt-2 space-y-1.5" aria-label={points.map((p) => `${p.label}: ${format(p.value)}`).join(", ")}>
      {points.map((p, i) => (
        <li key={p.label} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-2 text-xs">
          <span className="truncate text-foreground" dir="auto" title={p.label}>{p.label}</span>
          <span className="h-3 rounded-full bg-border/30">
            <span className="block h-3 rounded-full" style={{ width: `${(Math.abs(p.value) / max) * 100}%`, background: SHADE[i % 2 === 0 ? 0 : 1] }} />
          </span>
          <span className="tabular-nums text-foreground">{format(p.value)}</span>
        </li>
      ))}
    </ul>
  );
}
