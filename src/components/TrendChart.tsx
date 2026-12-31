import { useEffect, useState } from "react";
import { api, type Trend } from "../lib/api";
import { baseName, formatBytes } from "../lib/format";

const DAY_MONTH = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" });
const W = 600;
const H = 140;

const when = (secs: number) => DAY_MONTH.format(new Date(secs * 1000));

/**
 * The scanned folder across every scan the history keeps (up to 8). Shown only from the third scan
 * on: with two, the comparison below already says everything.
 */
export default function TrendChart({ root }: { root: string }) {
  const [trend, setTrend] = useState<Trend | null>(null);
  const [step, setStep] = useState(0);

  useEffect(() => {
    // A reply for a folder the user already left must not replace the current one.
    let current = true;
    api.trend().then(
      (t) => {
        if (!current) return;
        setTrend(t?.root === root ? t : null);
        setStep(Math.max(0, (t?.steps.length ?? 1) - 1));
      },
      () => current && setTrend(null),
    );
    return () => {
      current = false;
    };
  }, [root]);

  if (!trend || trend.points.length < 3) return null;
  const totals = trend.points.map((p) => p.total);
  const lo = Math.min(...totals);
  const span = Math.max(...totals) - lo || 1;
  const x = (i: number) => (i * W) / (trend.points.length - 1);
  const y = (v: number) => H - 12 - ((v - lo) / span) * (H - 24);
  const line = trend.points.map((p, i) => `${x(i)},${y(p.total)}`).join(" ");
  const area = `M ${x(0)},${H} L ${trend.points.map((p, i) => `${x(i)},${y(p.total)}`).join(" L ")} L ${x(trend.points.length - 1)},${H} Z`;
  const picked = trend.steps[step];
  const steady = new Set(trend.steady);

  return (
    <section
      aria-label="Tamanho ao longo das análises"
      className="flex flex-col gap-4 rounded-2xl border border-slate-800/80 bg-slate-900/60 p-6 shadow-lg backdrop-blur-md"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-800/60 pb-3">
        <h2 className="text-base font-bold text-white">Ao longo das últimas {trend.points.length} análises</h2>
        <span className="font-mono text-xs text-slate-400">
          {formatBytes(totals[0])} → {formatBytes(totals[totals.length - 1])}
        </span>
      </div>
      <div className="flex flex-col gap-1.5">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-40 w-full overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id="trend-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffae4a" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#ffae4a" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0.2, 0.5, 0.8].map((t) => (
            <line
              key={t}
              x1={0}
              x2={W}
              y1={H * t}
              y2={H * t}
              stroke="rgb(148 163 184 / 0.14)"
              strokeDasharray="4 6"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <rect x={x(step)} y={4} width={x(step + 1) - x(step)} height={H - 4} rx={8} fill="rgb(255 174 74 / 0.08)" />
          <path d={area} fill="url(#trend-area)" />
          <polyline
            points={line}
            fill="none"
            stroke="#ffae4a"
            strokeWidth={2.5}
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
          {trend.points.map((p, i) => {
            const active = i === step || i === step + 1;
            return (
              <circle
                key={p.takenAt}
                cx={x(i)}
                cy={y(p.total)}
                r={active ? 5 : 3.5}
                fill={active ? "#ffae4a" : "#141522"}
                stroke="#ffae4a"
                strokeWidth={2}
              />
            );
          })}
        </svg>
        <div className="flex justify-between font-mono text-2xs text-slate-400">
          <span>{when(trend.points[0].takenAt)}</span>
          <span>{when(trend.points[trend.points.length - 1].takenAt)}</span>
        </div>
      </div>
      <fieldset className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0" aria-label="Intervalo entre análises">
        {trend.steps.map((s, i) => (
          <button
            key={trend.points[i].takenAt}
            type="button"
            aria-pressed={i === step}
            onClick={() => setStep(i)}
            className={`cursor-pointer rounded-full border px-3 py-1 text-2xs font-semibold transition-colors ${
              i === step
                ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                : "border-slate-700 bg-slate-800/70 text-slate-300 hover:bg-slate-750"
            }`}
          >
            {when(trend.points[i].takenAt)} → {when(trend.points[i + 1].takenAt)} · {s.delta >= 0 ? "+" : "−"}
            {formatBytes(Math.abs(s.delta))}
          </button>
        ))}
      </fieldset>
      {picked && (
        <ul className="flex flex-col gap-2">
          {picked.grown.length ? (
            picked.grown.map((g) => (
              <li
                key={g.path}
                className="flex items-baseline justify-between gap-4 rounded-xl border border-slate-800/60 bg-slate-950/40 p-3"
              >
                <span className="min-w-0">
                  <span className="block truncate font-mono text-xs text-slate-300" title={g.path}>
                    {baseName(g.path)}
                  </span>
                  {steady.has(g.path) && (
                    <small className="text-xs text-amber-300">
                      Cresceu em todos os {trend.steps.length} intervalos
                    </small>
                  )}
                </span>
                <strong className="font-mono text-xs font-bold text-amber-400 tabular-nums">
                  +{formatBytes(g.growth)}
                </strong>
              </li>
            ))
          ) : (
            <li className="text-xs text-slate-400">Nenhuma pasta cresceu mais de 100 MB neste intervalo.</li>
          )}
        </ul>
      )}
    </section>
  );
}
