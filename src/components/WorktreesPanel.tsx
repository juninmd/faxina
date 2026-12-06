import { listen } from "@tauri-apps/api/event";
import { confirm, open } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { api, type Worktree, type WorktreeTick } from "../lib/api";
import { formatAge, formatBytes, formatCount } from "../lib/format";
import type { OrbitItem } from "../lib/orbit";
import { withoutGone } from "../lib/pending";
import { byOptIn, canPick, isCurrentTick, optInFor } from "../lib/worktrees";
import OrbitButton from "./OrbitButton";
import type { Swallow } from "./types";

const PAGE = 50;

// Module-level so ids stay unique when the panel remounts while an older search still runs.
let searchIds = 0;

/**
 * Linked git worktrees under a folder. The backend marks each checkout with how far an explicit
 * opt-in can go: `synced` is removable right away, `recoverable` needs a confirmation because the
 * files go to the trash and the commits stay in the repository, `definitive` only unlocks with the
 * "perda definitiva" switch, and `never` stays listed with the reason to fix.
 */
export function WorktreesPanel({
  swallow,
  defaultRoot,
  onOrbit,
}: {
  swallow: Swallow;
  defaultRoot: string;
  onOrbit?: (items: OrbitItem[]) => void;
}) {
  const [root, setRoot] = useState(defaultRoot);
  const [items, setItems] = useState<Worktree[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [damage, setDamage] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tick, setTick] = useState<WorktreeTick | null>(null);

  // Results belong to the folder they were searched with: a new folder makes them stale, and a
  // search still running when that happens must not write its results under the new folder.
  const epoch = useRef(0);

  useEffect(() => setRoot((r) => r || defaultRoot), [defaultRoot]);

  useEffect(() => {
    const un = listen<WorktreeTick>("worktrees-progress", (e) => {
      if (isCurrentTick(e.payload, epoch.current)) setTick(e.payload);
    });
    return () => {
      un.then((f) => f());
    };
  }, []);

  const pickable = (items ?? []).filter((w) => canPick(w, damage));
  const definitive = (items ?? []).filter((w) => w.allowance === "definitive");
  const chosen = (items ?? []).filter((w) => picked.has(w.path));
  const chosenSize = chosen.reduce((s, w) => s + w.size, 0);
  const chosenIgnored = chosen.reduce((s, w) => s + w.ignored, 0);
  const found = (items ?? []).reduce((s, w) => s + w.size, 0);
  const synced = (items ?? []).filter((w) => w.allowance === "synced").length;
  const local = (items ?? []).filter((w) => w.allowance === "recoverable").length;

  const reset = () => {
    epoch.current += 1;
    setItems(null);
    setPicked(new Set());
    setDamage(false);
    setBusy(false);
    setError("");
    setNotice("");
  };

  const search = async () => {
    const mine = ++searchIds;
    epoch.current = mine;
    setError("");
    setNotice("");
    setItems(null);
    setPicked(new Set());
    setDamage(false);
    setTick(null);
    setBusy(true);
    try {
      const list = await api.findWorktrees(root, mine);
      if (mine !== epoch.current) return;
      setItems(list);
      setPicked(new Set(list.filter((w) => w.allowance === "synced").map((w) => w.path)));
      setShown(PAGE);
    } catch (e) {
      if (mine === epoch.current) setError(String(e));
    } finally {
      if (mine === epoch.current) {
        setBusy(false);
        setTick(null);
      }
    }
  };

  const toggle = (path: string) =>
    setPicked((p) => {
      const next = new Set(p);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  const toggleAll = () => setPicked(picked.size === pickable.length ? new Set() : new Set(pickable.map((w) => w.path)));

  // Turning the switch off drops the rows it had unlocked, so nothing keeps a grant that is gone.
  const toggleDamage = () => {
    if (damage) {
      const locked = new Set(definitive.map((w) => w.path));
      setPicked((p) => new Set([...p].filter((path) => !locked.has(path))));
    }
    setDamage(!damage);
  };

  // `delete_worktrees` re-runs the git check per path when the Órbita is swallowed.
  const toOrbit = () => {
    onOrbit?.(
      chosen.map((w) => ({
        path: w.path,
        name: `${w.path.split(/[\\/]/).filter(Boolean).pop() ?? w.path}${w.branch ? ` · ${w.branch}` : ""}`,
        size: w.size,
        files: w.files,
        color: "#5fd3b5",
        route: "worktree",
        source: "Repositórios",
        optIn: optInFor([w]),
      })),
    );
    setPicked(new Set());
  };

  const remove = async () => {
    const ignored =
      chosenIgnored > 0
        ? ` Inclui ${formatCount(chosenIgnored)} itens ignorados (build, dependências, .env) que só existem nesse checkout.`
        : "";
    const repos = chosen.filter((w) => w.kind === "repository").length;
    const keep = repos
      ? ` ${formatCount(repos)} ${repos === 1 ? "repositório inteiro (com o .git)" : "repositórios inteiros (com o .git)"}: o histórico volta restaurando a Lixeira.`
      : " Os commits e as branches das worktrees continuam no repositório principal.";
    const withLocal = chosen.filter((w) => w.allowance === "recoverable").length;
    const localText = withLocal
      ? ` ${formatCount(withLocal)} ${withLocal === 1 ? "item tem" : "itens têm"} trabalho local (não commitado ou fora do remoto): os arquivos vão para a Lixeira e nada é enviado ao remoto.`
      : "";
    const lost = chosen.filter((w) => w.allowance === "definitive").length;
    const lostText = lost
      ? ` Atenção: ${formatCount(lost)} ${lost === 1 ? "item tem" : "itens têm"} commits que não existem em outro lugar (HEAD destacado ou submódulos) — esses podem se perder de vez.`
      : "";
    const ok = await confirm(
      `${formatCount(chosen.length)} itens (${formatBytes(chosenSize)}) vão para a Lixeira.${keep}${localText}${lostText}${ignored}`,
      {
        title: "Remover repositórios e worktrees?",
        kind: "warning",
        okLabel: "Mandar para a Lixeira",
        cancelLabel: "Cancelar",
      },
    );
    if (!ok) return;
    // Each row travels with its own level: one definitive pick must not widen the grant of a
    // recoverable one that gained unpushed commits after the search.
    const levels = byOptIn(chosen.map((w) => ({ path: w.path, optIn: optInFor([w]) })));
    let removed: string[] = [];
    swallow(
      chosen.map((w) => w.path),
      async () => {
        let freed = 0;
        const failed: { error: string }[] = [];
        const warnings: string[] = [];
        for (const [optIn, paths] of levels) {
          // One level failing must not stop the next one or hide what the earlier ones removed.
          try {
            const report = await api.deleteWorktrees(paths, optIn);
            removed = [...removed, ...report.removed];
            freed += report.freed;
            failed.push(...report.failed);
            warnings.push(...report.warnings);
          } catch (e) {
            failed.push(...paths.map(() => ({ error: String(e) })));
          }
        }
        setNotice(warnings.join(" "));
        return { freed, failed: failed.length, reason: failed[0]?.error };
      },
      () => {
        setItems((list) => (list ?? []).filter((w) => !removed.includes(w.path)));
        setPicked((p) => withoutGone(p, removed));
      },
    );
  };

  return (
    <div className="flex h-full w-full flex-col gap-6 overflow-y-auto">
      <div>
        <p className="text-[11px] font-bold tracking-widest text-amber-400 uppercase">Higiene do repositório</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">Repositórios e worktrees</h1>
        <p className="mt-1 text-sm text-slate-400">
          Clones e worktrees (<code className="font-mono text-slate-300">git worktree add</code>). Entram na seleção os
          que já têm todas as branches, tags e commits no remoto; o resto aparece com o motivo e continua removível —
          trabalho local vira uma confirmação explícita, e só o que existe em outro lugar nenhum pede o aviso de perda
          definitiva.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4 shadow-md backdrop-blur-md">
        <button
          type="button"
          onClick={async () => {
            try {
              const dir = await open({ directory: true, defaultPath: root });
              if (typeof dir === "string") {
                setRoot(dir);
                reset();
              }
            } catch (e) {
              setError(String(e));
            }
          }}
          className="flex max-w-md cursor-pointer items-center gap-2 truncate rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-750"
          title={root}
        >
          <span aria-hidden="true">📁</span>
          <span className="truncate">{root || "Escolher pasta"}</span>
        </button>

        <button
          type="button"
          disabled={!root || busy}
          onClick={search}
          className="cursor-pointer rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 px-5 py-2 text-xs font-bold text-slate-950 shadow-lg shadow-amber-500/20 hover:brightness-110 disabled:opacity-50"
        >
          {busy ? "Verificando com o git…" : "Procurar repositórios"}
        </button>

        {!!pickable.length && (
          <button
            type="button"
            onClick={toggleAll}
            className="cursor-pointer rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-750"
          >
            {picked.size === pickable.length ? "Desmarcar todos" : "Marcar todos os elegíveis"}
          </button>
        )}

        {!!definitive.length && (
          <label
            className="flex cursor-pointer items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-200"
            title="Casos em que os commits não existem em outro lugar: HEAD destacado e submódulos inicializados."
          >
            <input
              type="checkbox"
              checked={damage}
              onChange={toggleDamage}
              className="h-4 w-4 cursor-pointer rounded border-rose-400 accent-rose-500"
            />
            Incluir {formatCount(definitive.length)} com perda definitiva
          </label>
        )}

        {!!picked.size && onOrbit && (
          <span className="ml-auto">
            <OrbitButton count={picked.size} onClick={toOrbit} />
          </span>
        )}
        {!!picked.size && (
          <button
            type="button"
            onClick={remove}
            className=" inline-flex cursor-pointer items-center gap-2 rounded-xl bg-gradient-to-r from-rose-500 to-rose-600 px-5 py-2 text-xs font-bold text-white shadow-lg shadow-rose-500/25 transition-all hover:brightness-110 active:scale-[0.98]"
          >
            <span aria-hidden="true">🕳️</span>
            <span>
              Remover {formatCount(picked.size)} ({formatBytes(chosenSize)})
            </span>
          </button>
        )}
      </div>

      <p className="flex items-start gap-2 rounded-xl border border-slate-800/70 bg-slate-950/40 p-3 text-xs leading-relaxed text-slate-400">
        <span aria-hidden="true">🔎</span>
        <span>
          A conferência usa o <code className="font-mono text-slate-300">git</code> instalado no PATH e os refs remotos
          do último fetch — nada é enviado à rede. Pastas ignoradas (build, dependências, <code>.env</code>) vão junto
          com o checkout e a Lixeira continua sendo o caminho de volta; só commits de HEAD destacado e de submódulos não
          existem em outro lugar.
        </span>
      </p>

      {busy && <SearchProgress tick={tick} />}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-300"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs font-medium text-amber-200"
        >
          {notice}
        </div>
      )}

      {items?.length === 0 && (
        <div
          role="status"
          className="flex flex-col items-center justify-center gap-3 rounded-3xl border border-slate-800/80 bg-slate-900/60 p-12 text-center shadow-lg backdrop-blur-md"
        >
          <span className="text-4xl" aria-hidden="true">
            🎉
          </span>
          <h2 className="text-sm font-semibold text-white">Nenhum repositório ou worktree nesta pasta.</h2>
          <p className="max-w-md text-xs text-slate-400">
            Só aparecem repositórios Git e worktrees <em>dentro</em> da pasta escolhida.
          </p>
        </div>
      )}

      {!!items?.length && (
        <p className="text-xs font-medium text-slate-400" role="status">
          {formatCount(items.length)} itens · {formatBytes(found)} no total · {formatCount(synced)} sincronizados ·{" "}
          {formatCount(local)} com trabalho local
        </p>
      )}

      <ul className="flex flex-col gap-2">
        {items?.slice(0, shown).map((w) => {
          const disabled = !canPick(w, damage);
          return (
            <li key={w.path}>
              <label
                data-path={w.path}
                data-color={w.allowance === "never" ? "#8b5cd6" : w.allowance === "definitive" ? "#f0647a" : "#e3b341"}
                className={`group flex cursor-pointer items-start gap-3.5 rounded-xl border p-3 shadow-xs transition-colors ${
                  disabled
                    ? "cursor-not-allowed border-slate-800/60 bg-slate-950/30 opacity-70"
                    : w.allowance === "definitive"
                      ? "border-rose-500/30 bg-rose-500/5 hover:border-rose-500/50"
                      : "border-slate-800/70 bg-slate-900/50 hover:border-slate-700 hover:bg-slate-850/60"
                }`}
              >
                <input
                  type="checkbox"
                  checked={picked.has(w.path)}
                  disabled={disabled}
                  onChange={() => toggle(w.path)}
                  className="mt-0.5 h-4 w-4 cursor-pointer rounded border-slate-700 accent-amber-500 disabled:cursor-not-allowed"
                />
                <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <code className="truncate font-mono text-[11px] text-slate-300 group-hover:text-white" title={w.path}>
                    {w.path}
                  </code>
                  <span className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                    <span className="rounded-full border border-slate-700 px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase">
                      {w.kind === "repository" ? "repositório" : "worktree"}
                    </span>
                    {w.branch && (
                      <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2 py-0.5 font-mono text-[10px] text-slate-200">
                        {w.branch}
                      </span>
                    )}
                    {w.head && <span className="font-mono text-slate-400">{w.head}</span>}
                    <span>{formatBytes(w.size)}</span>
                    <span>{formatCount(w.files)} arquivos</span>
                    {!!w.ignored && <span>{formatCount(w.ignored)} ignorados</span>}
                    {!!w.ahead && <span>{formatCount(w.ahead)} fora do remoto</span>}
                    {!!w.changes && (
                      <span>
                        {formatCount(w.changes)} {w.changes === 1 ? "alteração" : "alterações"}
                      </span>
                    )}
                    <span>último commit {formatAge(w.modified)}</span>
                  </span>
                  {w.allowance === "synced" ? (
                    <span className="w-fit rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold tracking-wider text-emerald-400 uppercase">
                      tudo no remoto · pode remover
                    </span>
                  ) : (
                    <span
                      className={`w-fit rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase ${
                        w.allowance === "never"
                          ? "border-slate-600 bg-slate-800/60 text-slate-300"
                          : w.allowance === "definitive"
                            ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
                            : "border-amber-500/40 bg-amber-500/10 text-amber-300"
                      }`}
                    >
                      {w.allowance === "never"
                        ? "não removível"
                        : w.allowance === "definitive"
                          ? "só com perda definitiva"
                          : "trabalho local · confirmar"}
                    </span>
                  )}
                  {w.allowance !== "synced" && !!w.reason && (
                    <span
                      className={`w-fit text-[11px] font-medium break-words ${
                        w.allowance === "never" ? "text-slate-400" : "text-amber-400"
                      }`}
                    >
                      {w.allowance === "never" ? "Mantido: " : ""}
                      {w.reason}
                    </span>
                  )}
                </span>
              </label>
            </li>
          );
        })}
      </ul>

      {items && items.length > shown && (
        <button
          type="button"
          onClick={() => setShown((n) => n + PAGE)}
          className="self-center cursor-pointer rounded-xl border border-slate-700 bg-slate-800/80 px-5 py-2.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-750"
        >
          Mostrar mais {Math.min(PAGE, items.length - shown)} (faltam {formatCount(items.length - shown)})
        </button>
      )}
    </div>
  );
}

function SearchProgress({ tick }: { tick: WorktreeTick | null }) {
  const checking = tick?.phase === "check" && tick.total > 0;
  const pct = checking ? Math.min(100, Math.round((tick.done / tick.total) * 100)) : 0;
  const label = !tick
    ? "Iniciando a busca…"
    : checking
      ? `Verificando com o git: ${formatCount(tick.done)} de ${formatCount(tick.total)} worktrees`
      : `Procurando pastas… ${formatCount(tick.done)} visitadas${tick.found ? ` · ${formatCount(tick.found)} worktrees` : ""}`;
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3"
    >
      <div className="flex items-center justify-between gap-3 text-xs font-semibold text-amber-200">
        <span>{label}</span>
        {checking && <span className="font-mono">{pct}%</span>}
      </div>
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={checking ? pct : undefined}
      >
        <div
          className={`h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-300 transition-[width] duration-200 ${checking ? "" : "w-1/3 animate-pulse"}`}
          style={checking ? { width: `${pct}%` } : undefined}
        />
      </div>
      {tick?.current && (
        <code className="truncate font-mono text-[10px] text-slate-400" title={tick.current}>
          {tick.current}
        </code>
      )}
    </div>
  );
}
