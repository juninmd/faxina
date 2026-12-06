import { open } from "@tauri-apps/plugin-dialog";
import Icon from "./Icon";

/** The folder a panel searches, shown as a button that opens the system folder picker. */
export default function FolderPicker({
  root,
  onPick,
  onError,
}: {
  root: string;
  onPick: (dir: string) => void;
  onError: (message: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          const dir = await open({ directory: true, defaultPath: root });
          if (typeof dir === "string") onPick(dir);
        } catch (e) {
          onError(String(e));
        }
      }}
      className="flex max-w-md cursor-pointer items-center gap-2 truncate rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-750"
      title={root}
      aria-label={root ? `Trocar pasta: ${root}` : "Escolher pasta"}
    >
      <Icon name="folder" size={15} />
      <span className="truncate">{root || "Escolher pasta"}</span>
    </button>
  );
}
