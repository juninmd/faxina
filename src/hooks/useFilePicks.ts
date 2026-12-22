import type { Swallow } from "../components/types";
import type { DeleteReport, Kind } from "../lib/api";
import { fileItem, type OrbitItem } from "../lib/orbit";
import { withoutGone } from "../lib/pending";
import { trashPaths } from "../lib/trashPaths";
import { usePicks } from "./usePicks";

/** The picks of a list of files and the two ways out of it: the Órbita, or straight to the trash. */
export function useFilePicks<T extends { path: string; name: string; size: number; kind: Kind }>({
  files,
  source,
  swallow,
  onGone,
  onDeleted,
  onOrbit,
  after = () => {},
}: {
  files: T[] | null;
  /** The panel's name, shown as the group title in the Órbita. */
  source: string;
  swallow: Swallow;
  /** Takes the removed rows off the list while the animation still runs. */
  onGone: (gone: ReadonlySet<string>) => void;
  onDeleted: (r: DeleteReport) => void;
  onOrbit?: (items: OrbitItem[]) => void;
  after?: () => void | Promise<void>;
}) {
  const picks = usePicks();
  const chosen = (files ?? []).filter((f) => picks.picked.has(f.path));

  const toOrbit = onOrbit
    ? () => {
        onOrbit(chosen.map((f) => fileItem(f, source)));
        picks.clear();
      }
    : undefined;

  const remove = () => {
    const paths = chosen.map((f) => f.path);
    swallow(
      paths,
      async () => {
        const { report, result } = await trashPaths(paths);
        const gone = new Set(report.deleted);
        onGone(gone);
        picks.setPicked((p) => withoutGone(p, gone));
        onDeleted(report);
        return result;
      },
      after,
    );
  };

  return { ...picks, count: chosen.length, size: chosen.reduce((sum, f) => sum + f.size, 0), toOrbit, remove };
}
