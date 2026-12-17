import type { ReactNode } from "react";
import Icon, { type IconName } from "./Icon";

/** The panel shown when there is nothing to list yet: before a search, or after one that found nothing. */
export default function EmptyState({
  icon,
  title,
  children,
  action,
  tone = "amber",
}: {
  icon: IconName;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  /** Emerald marks a good outcome ("nothing to clean"); amber invites the next step. */
  tone?: "amber" | "emerald";
}) {
  const iconTone =
    tone === "emerald"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
      : "border-slate-700 bg-slate-800 text-amber-400";
  return (
    <section
      role="status"
      className="flex flex-col items-center justify-center gap-4 rounded-3xl border border-slate-800/80 bg-slate-900/60 p-8 text-center sm:p-12 shadow-lg backdrop-blur-md"
    >
      <span className={`flex h-16 w-16 items-center justify-center rounded-2xl border ${iconTone}`}>
        <Icon name={icon} size={30} />
      </span>
      <h2 className="text-xl font-bold text-white">{title}</h2>
      {children && <p className="max-w-md text-sm text-slate-400">{children}</p>}
      {action}
    </section>
  );
}
