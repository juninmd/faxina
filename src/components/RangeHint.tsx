/** Says that a list takes ranges; pointless (and hidden) when there is no range to take. */
export default function RangeHint({ rows }: { rows: number }) {
  if (rows < 3) return null;
  return (
    <span className="flex items-center gap-1.5 text-2xs text-slate-400">
      <kbd className="kbd">Shift</kbd> + clique marca um intervalo
    </span>
  );
}
