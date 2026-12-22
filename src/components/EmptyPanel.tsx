import { confirm } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { usePicks } from "../hooks/usePicks";
import { api, type DeleteReport, type EmptyItem } from "../lib/api";
import { baseName, countOf, formatCount } from "../lib/format";
import type { OrbitItem } from "../lib/orbit";
import { withoutGone } from "../lib/pending";
import { PRIMARY_BUTTON, SECONDARY_BUTTON, TOOLBAR } from "./controls";
import EmptyState from "./EmptyState";
import ErrorAlert from "./ErrorAlert";
import FolderPicker from "./FolderPicker";
import PageHeading from "./PageHeading";
import PickActions from "./PickActions";
import PickBox, { keepTextUnselected } from "./PickBox";
import RangeHint from "./RangeHint";
import ShowMore from "./ShowMore";
import type { Swallow } from "./types";

const LABEL = { folder: "pasta vazia", link: "link quebrado" } as const;
const PAGE = 50;

export function EmptyPanel({
  swallow,
  defaultRoot,
  onOrbit,
  onDeleted,
}: {
  swallow: Swallow;
  defaultRoot: string;
  onOrbit?: (items: OrbitItem[]) => void;
  /** Records the removal in the history and refreshes the map and the disk cards. */
  onDeleted?: (r: DeleteReport) => void;
}) {
  const [root, setRoot] = useState(defaultRoot);
  const [items, setItems] = useState<EmptyItem[] | null>(null);
  const { picked, setPicked, toggle, clear } = usePicks();
  const [shown, setShown] = useState(PAGE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const epoch = useRef(0);

  useEffect(() => setRoot((r) => r || defaultRoot), [defaultRoot]);

  const reset = () => {
    epoch.current += 1;
    setItems(null);
    clear();
    setBusy(false);
    setError("");
  };

  const search = async () => {
    epoch.current += 1;
    const mine = epoch.current;
    setError("");
    setItems(null);
    clear();
    setBusy(true);
    try {
      const found = await api.findEmpty(root);
      if (mine !== epoch.current) return;
      setItems(found);
      clear();
      setShown(PAGE);
    } catch (e) {
      if (mine === epoch.current) setError(String(e));
    } finally {
      if (mine === epoch.current) setBusy(false);
    }
  };

  const rows = (items ?? []).slice(0, shown);
  const order = rows.map((i) => i.path);

  const toOrbit = () => {
    onOrbit?.(
      (items ?? [])
        .filter((i) => picked.has(i.path))
        .map((i) => ({
          path: i.path,
          name: baseName(i.path),
          size: 0,
          // An empty folder holds no files; a dangling link is the one item it removes.
          files: i.kind === "link" ? 1 : 0,
          color: i.kind === "link" ? "#ffcf5a" : "#76748f",
          route: i.kind === "link" ? "link" : "path",
          source: "Vazios e links",
        })),
    );
    clear();
  };

  const remove = async () => {
    const chosen = (items ?? []).filter((i) => picked.has(i.path));
    const folders = chosen.filter((i) => i.kind === "folder").map((i) => i.path);
    const links = chosen.filter((i) => i.kind === "link").map((i) => i.path);
    const ok = await confirm(
      `${formatCount(folders.length)} ${folders.length === 1 ? "pasta vazia vai" : "pastas vazias vão"} para a Lixeira e ${formatCount(links.length)} ${links.length === 1 ? "link quebrado será removido" : "links quebrados serão removidos"} (só o link, nunca o destino).`,
      { title: "Limpar itens vazios?", kind: "warning", okLabel: "Limpar", cancelLabel: "Cancelar" },
    );
    if (!ok) return;
    const deleted = new Set<string>();
    swallow(
      chosen.map((i) => i.path),
      async () => {
        // Each call is recorded as it returns: a failing second call must not hide what the first removed.
        const failures: DeleteReport["failed"] = [];
        let freed = 0;
        const calls = [
          folders.length ? () => api.deletePaths(folders, false) : null,
          links.length ? () => api.deleteBrokenLinks(links) : null,
        ];
        for (const call of calls) {
          if (!call) continue;
          try {
            const r = await call();
            for (const d of r.deleted) deleted.add(d);
            freed += r.freed;
            failures.push(...r.failed);
          } catch (e) {
            failures.push({ path: "", error: String(e) });
          }
        }
        onDeleted?.({ freed, deleted: [...deleted], failed: failures });
        return { freed: 0, trashed: 0, failed: failures.length, reason: failures[0]?.error };
      },
      () => {
        setItems((is) => (is ?? []).filter((i) => !deleted.has(i.path)));
        setPicked((p) => withoutGone(p, deleted));
      },
    );
  };

  return (
    <div className="flex h-full w-full flex-col gap-6 overflow-y-auto">
      <PageHeading
        title="Pastas vazias e links quebrados"
        lead="Nada vem marcado: algumas pastas vazias são reservadas por programas."
      />

      <div className={TOOLBAR}>
        <FolderPicker
          root={root}
          onPick={(dir) => {
            setRoot(dir);
            reset();
          }}
          onError={setError}
        />

        <button type="button" disabled={!root || busy} onClick={search} className={PRIMARY_BUTTON}>
          {busy ? "Procurando…" : "Procurar"}
        </button>

        {!!items?.length && (
          <button
            type="button"
            onClick={() => setPicked(picked.size === items.length ? new Set() : new Set(items.map((i) => i.path)))}
            className={SECONDARY_BUTTON}
          >
            {picked.size === items.length ? "Desmarcar todos" : "Marcar todos"}
          </button>
        )}

        <PickActions count={picked.size} size={0} onOrbit={onOrbit && toOrbit} onRemove={remove}>
          Limpar {formatCount(picked.size)}
        </PickActions>
      </div>

      <ErrorAlert message={error} />

      {!items && !error && (
        <EmptyState icon={busy ? "refresh" : "folder"} title={busy ? "Procurando…" : "Arrume as sobras de pastas."}>
          {busy
            ? "Percorrendo a pasta escolhida atrás de pastas vazias e atalhos que apontam para o nada."
            : "Escolha a pasta e clique em Procurar. Pastas vazias quase não ocupam espaço, mas deixam a navegação mais limpa."}
        </EmptyState>
      )}

      {items?.length === 0 && (
        <EmptyState icon="check" tone="emerald" title="Nada vazio ou quebrado por aqui.">
          Nenhuma pasta vazia ou link quebrado foi detectado nesta área.
        </EmptyState>
      )}

      {!!items?.length && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-xs text-slate-400 font-medium" role="status">
            {countOf(items.length, "item encontrado", "itens encontrados")}
          </p>
          <RangeHint rows={rows.length} />
        </div>
      )}

      <ul className="flex flex-col gap-2">
        {rows.map((i) => (
          <li key={i.path}>
            <label
              data-path={i.path}
              data-color="#8b5cd6"
              onMouseDown={keepTextUnselected}
              className="group flex cursor-pointer items-center gap-3.5 rounded-xl border border-slate-800/70 bg-slate-900/50 p-3 shadow-xs transition-colors hover:border-slate-700 hover:bg-slate-850/60"
            >
              <PickBox checked={picked.has(i.path)} onToggle={(shift) => toggle(i.path, shift ? order : undefined)} />
              <span
                className="min-w-0 flex-1 truncate font-mono text-2xs text-slate-300 group-hover:text-white"
                title={i.path}
              >
                {i.path}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-2xs font-semibold ${
                  i.kind === "folder"
                    ? "border border-amber-500/30 bg-amber-500/10 text-amber-400"
                    : "border border-rose-500/30 bg-rose-500/10 text-rose-400"
                }`}
              >
                {LABEL[i.kind]}
              </span>
            </label>
          </li>
        ))}
      </ul>

      <ShowMore total={items?.length ?? 0} shown={shown} page={PAGE} onMore={setShown} />
    </div>
  );
}
