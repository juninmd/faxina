import { useRef, useState } from "react";
import { gb, type Report } from "../domain";
import { useModalDialog } from "../hooks/useModalDialog";
import type { CleanReport } from "../lib/api";
import { countOf, formatBytes } from "../lib/format";
import Icon from "./Icon";

export default function ConfirmDialog({
  amount,
  marks = { count: 0, size: 0 },
  caches = 0,
  links = 0,
  worktrees = 0,
  onPreview,
  onClose,
  onConfirm,
}: {
  amount: number;
  /** Folders and files marked in the map that go along with the caches. */
  marks?: { count: number; size: number };
  /** Number of cache categories in the batch. */
  caches?: number;
  /** Dangling links in the batch: they are removed directly, whatever the destination. */
  links?: number;
  /** Repositories and worktrees in the batch: they always go to the trash. */
  worktrees?: number;
  /** Dry run: asks the backend what the cache cleanup would do, without removing anything. */
  onPreview: () => Promise<CleanReport>;
  onClose: () => void;
  onConfirm: (destination: Report["destination"]) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useModalDialog(ref);
  const [destination, setDestination] = useState<Report["destination"]>("trash");
  const [acknowledged, setAcknowledged] = useState(false);
  // Tagged with the destination it was simulated for, so a switch (even mid-request) hides it.
  const [preview, setPreview] = useState<{ text: string; ok: boolean; for: string } | null>(null);
  const [previewing, setPreviewing] = useState(false);

  const marksLine = () =>
    marks.count
      ? `${countOf(marks.count, "item marcado iria", "itens marcados iriam")} ${
          destination === "trash" ? "para a Lixeira" : "embora sem Lixeira"
        } (${formatBytes(marks.size)}).`
      : "";

  const simulate = async () => {
    if (!caches) {
      setPreview({ ok: true, text: `${marksLine()} Nada foi removido.`, for: destination });
      return;
    }
    setPreviewing(true);
    try {
      const r = await onPreview();
      const notes = [
        r.skipped ? countOf(r.skipped, "recente seria mantido", "recentes seriam mantidos") : "",
        r.failed ? `${countOf(r.failed, "seria recusado", "seriam recusados")}${r.reason ? `: ${r.reason}` : ""}` : "",
      ].filter(Boolean);
      setPreview({
        for: destination,
        ok: r.failed === 0,
        text: `Caches: liberaria ${formatBytes(r.freed)} em ${countOf(r.removed, "arquivo", "arquivos")}${notes.length ? ` · ${notes.join(" · ")}` : ""}. ${marksLine()} Nada foi removido.`,
      });
    } catch (e) {
      setPreview({ ok: false, text: String(e), for: destination });
    } finally {
      setPreviewing(false);
    }
  };

  // Every switch needs a fresh acknowledgement, so an earlier tick never carries over.
  const choose = (next: Report["destination"]) => {
    setDestination(next);
    setAcknowledged(false);
  };

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      aria-labelledby="confirm-title"
      className="m-auto w-full max-w-lg rounded-3xl border border-slate-700/80 bg-slate-900/95 p-7 text-slate-100 shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-md backdrop-blur-xl animate-in fade-in zoom-in-95 duration-200"
    >
      <div className="flex items-center justify-between">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/15 text-amber-400 shadow-sm">
          <Icon name="trash" size={24} />
        </span>
        <button
          type="button"
          className="cursor-pointer rounded-xl p-2 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
          aria-label="Fechar confirmação"
          onClick={onClose}
        >
          <Icon name="close" size={18} />
        </button>
      </div>

      <p className="mt-4 text-xs font-semibold text-amber-400">Última revisão</p>
      <h2 id="confirm-title" className="mt-1 text-2xl font-bold tracking-tight text-white">
        Para onde vai o que está na Órbita?
      </h2>
      <p className="mt-1 mb-3 text-sm text-slate-400">
        <strong className="font-mono text-slate-200">{gb(amount)}</strong> no total
        {caches > 0 && ` · ${countOf(caches, "categoria de cache", "categorias de cache")}`}
        {marks.count > 0 && ` · ${countOf(marks.count, "item marcado", "itens marcados")}`}.
      </p>
      {(caches > 0 || marks.count > 0 || links > 0 || worktrees > 0) && (
        <ul className="m-0 mb-4 flex list-none flex-wrap gap-1.5 p-0" aria-label="Resumo do lote">
          {caches > 0 && (
            <li className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-2xs font-semibold text-amber-300">
              {countOf(caches, "cache", "caches")}
            </li>
          )}
          {marks.count > 0 && (
            <li className="rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 text-2xs font-semibold text-slate-300">
              {countOf(marks.count, "item marcado", "itens marcados")}
            </li>
          )}
          {worktrees > 0 && (
            <li className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-2xs font-semibold text-emerald-300">
              {countOf(worktrees, "worktree (Lixeira)", "worktrees (Lixeira)")}
            </li>
          )}
          {links > 0 && (
            <li className="rounded-full border border-slate-600 bg-slate-800/70 px-2.5 py-0.5 text-2xs font-semibold text-slate-300">
              {countOf(links, "link quebrado", "links quebrados")}
            </li>
          )}
        </ul>
      )}

      <fieldset className="flex flex-col gap-3 border-0 p-0 m-0" aria-label="Destino da limpeza">
        <label
          className={`flex cursor-pointer items-start gap-4 rounded-2xl border p-4 transition-all ${
            destination === "trash"
              ? "border-emerald-500/50 bg-emerald-500/10 shadow-sm shadow-emerald-500/10"
              : "border-slate-800 bg-slate-850/50 hover:border-slate-700"
          }`}
        >
          <input
            type="radio"
            name="destination"
            checked={destination === "trash"}
            onChange={() => choose("trash")}
            className="mt-1 h-4 w-4 cursor-pointer accent-emerald-500"
          />
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <strong className="text-sm font-semibold text-white">Enviar à Lixeira</strong>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/20 px-2 py-0.5 text-2xs font-semibold text-emerald-300">
                Recomendado
              </span>
            </div>
            <span className="mt-1 text-xs leading-relaxed text-slate-400">
              Você pode restaurar pelo sistema quando a Lixeira aceitar o item. O espaço ainda não fica disponível de
              imediato.
            </span>
          </div>
        </label>

        <label
          className={`flex cursor-pointer items-start gap-4 rounded-2xl border p-4 transition-all ${
            destination === "permanent"
              ? "border-rose-500/50 bg-rose-500/10 shadow-sm shadow-rose-500/10"
              : "border-slate-800 bg-slate-850/50 hover:border-slate-700"
          }`}
        >
          <input
            type="radio"
            name="destination"
            checked={destination === "permanent"}
            onChange={() => choose("permanent")}
            className="mt-1 h-4 w-4 cursor-pointer accent-rose-500"
          />
          <div className="flex flex-col">
            <strong className="text-sm font-semibold text-white">Excluir permanentemente</strong>
            <span className="mt-1 text-xs leading-relaxed text-slate-400">
              Sem restauração pela Lixeira. Libera espaço imediato de armazenamento no disco.
            </span>
          </div>
        </label>
      </fieldset>

      {destination === "permanent" && worktrees > 0 && (
        <p className="mt-3 text-xs text-slate-400">
          {countOf(worktrees, "repositório vai", "repositórios vão")} para a Lixeira mesmo assim: esses itens nunca são
          apagados direto.
        </p>
      )}
      {destination === "trash" && links > 0 && (
        <p className="mt-3 text-xs text-slate-400">
          {countOf(links, "link quebrado sai", "links quebrados saem")} direto, sem passar pela Lixeira: só o link, que
          já não leva a lugar nenhum.
        </p>
      )}

      {destination === "permanent" && (
        <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs leading-relaxed text-rose-200">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(e) => setAcknowledged(e.target.checked)}
            className="mt-0.5 h-4 w-4 cursor-pointer accent-rose-500"
          />
          <span>Entendo que a exclusão permanente não pode ser desfeita pela Lixeira do sistema.</span>
        </label>
      )}

      {preview?.for === destination && (
        <p
          role="status"
          className={`mt-3 rounded-xl border p-3 text-xs leading-relaxed ${
            preview.ok
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
              : "border-amber-500/30 bg-amber-500/10 text-amber-200"
          }`}
        >
          {preview.text}
        </p>
      )}

      <div className="mt-6 flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
        <button
          type="button"
          className="mr-auto cursor-pointer rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-750 disabled:opacity-50"
          disabled={previewing}
          onClick={simulate}
        >
          {previewing ? "Simulando…" : "Simular"}
        </button>
        <button
          type="button"
          className="cursor-pointer rounded-xl border border-slate-700 bg-slate-800 px-5 py-2.5 text-xs font-semibold text-slate-300 transition-colors hover:bg-slate-750"
          onClick={onClose}
        >
          Voltar
        </button>
        <button
          type="button"
          className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 px-6 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition-all hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
          disabled={destination === "permanent" && !acknowledged}
          onClick={() => onConfirm(destination)}
        >
          <span>Engolir agora</span>
          <Icon name="arrow" size={15} />
        </button>
      </div>
    </dialog>
  );
}
