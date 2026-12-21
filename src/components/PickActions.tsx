import type { ReactNode } from "react";
import { formatBytes, formatCount } from "../lib/format";
import Icon from "./Icon";
import OrbitButton from "./OrbitButton";

/** What can be done with a panel's picks: queue them in the Órbita or remove them now. */
export default function PickActions({
  count,
  size,
  onOrbit,
  onRemove,
  children,
}: {
  count: number;
  size: number;
  onOrbit?: () => void;
  onRemove: () => void;
  /** Replaces the usual "send to the trash" label. */
  children?: ReactNode;
}) {
  if (!count) return null;
  return (
    <div className="ml-auto flex flex-wrap items-center gap-2">
      {onOrbit && <OrbitButton count={count} onClick={onOrbit} />}
      <button
        type="button"
        onClick={onRemove}
        className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-gradient-to-r from-rose-500 to-rose-600 px-5 py-2 text-xs font-bold text-white shadow-lg shadow-rose-500/25 transition-all hover:brightness-110 active:scale-[0.98]"
      >
        <Icon name="trash" size={14} />
        <span>
          {children ?? (
            <>
              Mandar {formatCount(count)} para a Lixeira ({formatBytes(size)})
            </>
          )}
        </span>
      </button>
    </div>
  );
}
