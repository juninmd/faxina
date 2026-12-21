import type { BigFile } from "../lib/api";
import { baseName, formatAge, formatBytes } from "../lib/format";
import { kindColor } from "../lib/kinds";
import Icon from "./Icon";
import PickBox, { keepTextUnselected } from "./PickBox";

/** A file (or folder) of the scan as a pickable row: name, path, age and size. */
export default function FileRow({
  file,
  checked,
  onToggle,
}: {
  file: BigFile & { isDir?: boolean };
  checked: boolean;
  onToggle: (shift: boolean) => void;
}) {
  const color = kindColor(file.kind);
  return (
    <li>
      <label
        data-path={file.path}
        data-color={color}
        onMouseDown={keepTextUnselected}
        className="group flex cursor-pointer items-center gap-3.5 rounded-2xl border border-slate-800/70 bg-slate-900/50 p-3.5 shadow-xs transition-all hover:border-slate-700 hover:bg-slate-850/60"
      >
        <PickBox checked={checked} onToggle={onToggle} />
        <span className="h-7 w-1 shrink-0 rounded-full" style={{ background: color }} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-sm font-semibold text-white group-hover:text-amber-300">
            {file.isDir && <Icon name="folder" size={14} />}
            <span className="truncate">{baseName(file.path)}</span>
          </span>
          <span className="block truncate font-mono text-2xs text-slate-400" title={file.path}>
            {file.path}
          </span>
        </span>
        <span className="shrink-0 text-xs text-slate-400">{formatAge(file.modified)}</span>
        <span className="shrink-0 font-mono text-sm font-bold text-amber-400">{formatBytes(file.size)}</span>
      </label>
    </li>
  );
}
