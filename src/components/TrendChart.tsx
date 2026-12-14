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
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-36 w-full" aria-hidden="true">
        <rect x={x(step)} y={0} width={x(step + 1) - x(step)} height={H} rx={6} fill="rgb(255 174 74 / 0.12)" />
        <polyline points={line} fill="none" stroke="#ff8c3a" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
      </svg>
      <fieldset className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0" aria-label="Intervalo entre análises">
        {trend.steps.map((s, i) => (
          <button
            key={trend.points[i].takenAt}
            type="button"
            aria-pressed={i === step}
            onClick={() => setStep(i)}
            className={`cursor-pointer rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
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
                    <small className="text-[11px] text-amber-300">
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
