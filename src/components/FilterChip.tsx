import type { ReactNode } from "react";

/** One option of a row of filters where a single one is on. */
export default function FilterChip({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`cursor-pointer rounded-full border px-3 py-1 text-2xs font-semibold transition-colors ${
        pressed
          ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
          : "border-slate-700 bg-slate-800/70 text-slate-300 hover:bg-slate-750"
      }`}
    >
      {children}
    </button>
  );
}
