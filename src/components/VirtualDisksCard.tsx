import { confirm } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { api, type Compacted, type VDisk } from "../lib/api";
import { formatBytes } from "../lib/format";
import { platformName } from "../lib/platform";
import Icon from "./Icon";

type Row = { busy?: boolean; done?: Compacted; error?: string };

/**
 * WSL and Docker disks only grow. Compacting gives the free space inside back to Windows without
 * deleting anything; the opt-in "Disco do Docker" cache is the one that deletes.
 */
export default function VirtualDisksCard() {
  const [disks, setDisks] = useState<VDisk[]>([]);
  const [rows, setRows] = useState<Record<string, Row>>({});

  useEffect(() => {
    if (platformName() === "Windows") api.findVdisks().then(setDisks, () => setDisks([]));
  }, []);

  if (!disks.length) return null;
  const busy = Object.values(rows).some((r) => r.busy);

  const compact = async (path: string) => {
    // `wsl --shutdown` closes every open distribution, shells and editors included.
    const ok = await confirm(
      "Todas as distribuições do WSL abertas serão desligadas: salve o que estiver aberto nelas. Depois, o Windows pede permissão de administrador.",
      {
        title: "Compactar o disco virtual?",
        kind: "warning",
        okLabel: "Desligar o WSL e compactar",
        cancelLabel: "Cancelar",
      },
    );
    if (!ok) return;
    setRows((r) => ({ ...r, [path]: { busy: true } }));
    try {
      const done = await api.compactVdisk(path);
      setRows((r) => ({ ...r, [path]: { done } }));
    } catch (e) {
      setRows((r) => ({ ...r, [path]: { error: String(e) } }));
    }
  };

  return (
    <section
      aria-label="Discos virtuais"
      className="flex flex-col gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/60 p-5 shadow-lg"
    >
      <div className="flex items-center gap-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-amber-400">
          <Icon name="box" size={21} />
        </span>
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-white">Discos virtuais do WSL e do Docker</h2>
          <p className="mt-1 text-xs text-slate-400">
            Compactar devolve o espaço vazio de dentro do disco. Nada é apagado. Desliga o WSL e pede permissão de
            administrador uma vez.
          </p>
        </div>
      </div>
      {disks.map((d) => {
        const row = rows[d.path] ?? {};
        return (
          <div
            key={d.path}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/70 bg-slate-950/40 p-3"
          >
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white">{d.label}</p>
              <p className="truncate font-mono text-xs text-slate-400" title={d.path}>
                {d.path}
              </p>
              {row.done && (
                <p className="mt-1 text-xs text-emerald-300" role="status">
                  {formatBytes(row.done.before)} → {formatBytes(row.done.after)} ·{" "}
                  {formatBytes(Math.max(0, row.done.before - row.done.after))} devolvidos, nada apagado.
                </p>
              )}
              {row.error && (
                <p className="mt-1 text-xs text-rose-300" role="alert">
                  {row.error}
                </p>
              )}
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-400">{formatBytes(row.done?.after ?? d.size)}</span>
              <button
                type="button"
                className="cursor-pointer rounded-xl border border-slate-700/80 bg-slate-850 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={busy}
                onClick={() => void compact(d.path)}
              >
                {row.busy ? "Compactando…" : "Compactar"}
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
