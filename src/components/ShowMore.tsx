import { formatCount } from "../lib/format";

/** Reveals the next page of a long list; renders nothing once every row is on screen. */
export default function ShowMore({
  total,
  shown,
  page,
  onMore,
  compact = false,
}: {
  total: number;
  shown: number;
  page: number;
  onMore: (next: number) => void;
  /** The full-width, flatter look of the map's sidebar. */
  compact?: boolean;
}) {
  const left = total - shown;
  if (left <= 0) return null;
  return (
    <button
      type="button"
      onClick={() => onMore(shown + page)}
      className={
        compact
          ? "mt-2 w-full rounded-md border border-[var(--color-line)] px-3 py-1.5 text-sm hover:bg-[var(--color-panel-2)]"
          : "self-center cursor-pointer rounded-xl border border-slate-700 bg-slate-800/80 px-5 py-2.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-750"
      }
    >
      Mostrar mais {Math.min(page, left)} (faltam {formatCount(left)})
    </button>
  );
}
