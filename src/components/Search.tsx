import { save } from "@tauri-apps/plugin-dialog";
import { useEffect, useMemo, useState } from "react";
import { useFilePicks } from "../hooks/useFilePicks";
import { api, type DeleteReport, type ExportFormat, type SearchHit } from "../lib/api";
import { countOf, formatBytes } from "../lib/format";
import { KIND_ORDER, KINDS } from "../lib/kinds";
import type { OrbitItem } from "../lib/orbit";
import {
  AGE_STEPS,
  EMPTY_FORM,
  EXPORT_FORMATS,
  exportName,
  isBlank,
  type SearchForm,
  SIZE_STEPS,
  toQuery,
} from "../lib/search";
import { PRIMARY_BUTTON, SELECT, TOOLBAR } from "./controls";
import EmptyState from "./EmptyState";
import ErrorAlert from "./ErrorAlert";
import FileRow from "./FileRow";
import FilterChip from "./FilterChip";
import PageHeading from "./PageHeading";
import PickActions from "./PickActions";
import RangeHint from "./RangeHint";
import ShowMore from "./ShowMore";
import type { Swallow } from "./types";

const PAGE = 100;
const PRESETS = [
  { label: "ISOs", text: "*.iso" },
  { label: "Compactados", text: "*.zip" },
  { label: "Logs", text: "*.log" },
  { label: "Vídeos", text: "*.mkv" },
  { label: "Discos virtuais", text: "*.vhdx" },
  { label: "Tudo (*)", text: "*" },
];

/**
 * Instant search over the scanned map: name (with `*` and `?`), size, kind and "untouched for N
 * months". Only files the scan tracked individually show up; the results can be exported or sent
 * to the Órbita like any other list.
 */
export function Search({
  swallow,
  root,
  onAnalyze,
  onDeleted,
  onOrbit,
}: {
  swallow: Swallow;
  root: string;
  onAnalyze: () => void;
  onDeleted: (r: DeleteReport) => void;
  onOrbit?: (items: OrbitItem[]) => void;
}) {
  const [form, setForm] = useState<SearchForm>(EMPTY_FORM);
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const picks = useFilePicks({
    files: hits,
    source: "Buscar",
    swallow,
    onGone: (gone) => setHits((h) => (h ?? []).filter((x) => !gone.has(x.path))),
    onDeleted,
    onOrbit,
  });
  const { picked, setPicked } = picks;

  const blank = isBlank(form);
  const query = useMemo(() => toQuery(form), [form]);

  // Debounced: the backend answers from memory, so typing feels live without a request per key.
  useEffect(() => {
    // The export note named the previous results.
    setNote("");
    if (!root || blank) {
      setHits(null);
      setError("");
      return;
    }
    let live = true;
    const t = setTimeout(async () => {
      try {
        const r = await api.searchFiles(query);
        if (!live) return;
        setHits(r);
        setPicked(new Set());
        setShown(PAGE);
        setError("");
      } catch (e) {
        if (!live) return;
        // The old list answered other filters: keeping it ticked would remove files this query never matched.
        setHits(null);
        setPicked(new Set());
        setError(String(e));
      }
    }, 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query, blank, root, setPicked]);

  const patch = (p: Partial<SearchForm>) => setForm((f) => ({ ...f, ...p }));
  const list = hits ?? [];
  const total = list.reduce((n, h) => n + h.size, 0);
  const rows = list.slice(0, shown);
  const order = rows.map((h) => h.path);

  const exportAs = async (format: ExportFormat) => {
    setNote("");
    try {
      const path = await save({
        defaultPath: exportName(format),
        filters: [{ name: format.toUpperCase(), extensions: [format] }],
      });
      if (!path) return;
      const n = await api.exportReport(query, format, path);
      setNote(`${countOf(n, "item salvo", "itens salvos")} em ${path}`);
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <div className="flex h-full w-full flex-col gap-6 overflow-y-auto">
      <PageHeading
        title="Buscar arquivos"
        lead={
          <>
            Por nome, tamanho, tipo ou tempo parado. Use * e ? como curingas, como{" "}
            <span className="font-mono text-slate-300">*.mkv</span>. Arquivos pequenos ficam agrupados por pasta.
          </>
        }
      />

      {!root ? (
        <EmptyState
          icon="search"
          title="Analise uma pasta primeiro."
          action={
            <button type="button" className={PRIMARY_BUTTON} onClick={onAnalyze}>
              Abrir o mapa do disco
            </button>
          }
        >
          A busca responde na hora porque usa o mapa do disco.
        </EmptyState>
      ) : (
        <>
          <div className={`${TOOLBAR} flex-col items-stretch gap-3`}>
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="search"
                value={form.text}
                onChange={(e) => patch({ text: e.target.value })}
                placeholder="Nome ou padrão (*.log, backup*)"
                aria-label="Nome do arquivo"
                className="min-w-56 flex-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100 outline-none focus:border-amber-500"
              />
              <select
                className={SELECT}
                aria-label="Tamanho mínimo"
                value={form.minSize}
                onChange={(e) => patch({ minSize: Number(e.target.value) })}
              >
                {SIZE_STEPS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
              <select
                className={SELECT}
                aria-label="Tempo sem alteração"
                value={form.ageMonths}
                onChange={(e) => patch({ ageMonths: Number(e.target.value) })}
              >
                {AGE_STEPS.map((s) => (
                  <option key={s.months} value={s.months}>
                    {s.label}
                  </option>
                ))}
              </select>
              <select
                className={SELECT}
                aria-label="Tipo"
                value={form.kind ?? ""}
                onChange={(e) => patch({ kind: (e.target.value || null) as SearchForm["kind"] })}
              >
                <option value="">Todos os tipos</option>
                {KIND_ORDER.map((k) => (
                  <option key={k} value={k}>
                    {KINDS[k].label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-3">
              <fieldset
                className="m-0 flex min-w-0 flex-wrap items-center gap-1.5 border-0 p-0"
                aria-label="Atalhos de busca"
              >
                <span className="mr-1 text-2xs font-semibold text-slate-400">Atalhos:</span>
                {PRESETS.map((p) => (
                  <FilterChip key={p.text} pressed={form.text === p.text} onClick={() => patch({ text: p.text })}>
                    {p.label}
                  </FilterChip>
                ))}
              </fieldset>
              <label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs font-semibold text-slate-300">
                <input
                  type="checkbox"
                  checked={form.includeDirs && form.ageMonths === 0}
                  disabled={form.ageMonths > 0}
                  onChange={(e) => patch({ includeDirs: e.target.checked })}
                  className="h-4 w-4 cursor-pointer accent-amber-500"
                />
                Incluir pastas
              </label>
            </div>
          </div>

          {blank && (
            <p className="text-xs text-slate-400" role="status">
              Digite um nome ou escolha um filtro para começar.
            </p>
          )}

          {!blank && hits && (
            <div className={TOOLBAR}>
              <span className="text-xs font-medium text-slate-400" role="status">
                {countOf(list.length, "resultado", "resultados")} · {formatBytes(total)}
              </span>
              <RangeHint rows={rows.length} />
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-400">Exportar</span>
                {EXPORT_FORMATS.map((f) => (
                  <button
                    key={f.value}
                    type="button"
                    disabled={!list.length}
                    onClick={() => exportAs(f.value)}
                    className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-2xs font-semibold text-slate-200 hover:bg-slate-750 disabled:opacity-40"
                  >
                    {f.label}
                  </button>
                ))}
                <PickActions count={picks.count} size={picks.size} onOrbit={picks.toOrbit} onRemove={picks.remove} />
              </div>
            </div>
          )}

          {note && (
            <p className="text-xs font-semibold text-emerald-300" role="status">
              {note}
            </p>
          )}
          <ErrorAlert message={error} />

          {!blank && hits?.length === 0 && <p className="text-xs text-slate-400">Nada encontrado com esses filtros.</p>}

          <ul className="flex flex-col gap-2">
            {rows.map((h) => (
              <FileRow
                key={h.path}
                file={h}
                checked={picked.has(h.path)}
                onToggle={(shift) => picks.toggle(h.path, shift ? order : undefined)}
              />
            ))}
          </ul>

          <ShowMore total={list.length} shown={shown} page={PAGE} onMore={setShown} />
        </>
      )}
    </div>
  );
}
