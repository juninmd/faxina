import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFilePicks } from "../hooks/useFilePicks";
import { api, type BigFile, type DeleteReport, type Kind } from "../lib/api";
import { activeKind, kindCounts, SORT_OPTIONS, type SortKey, sortFiles } from "../lib/bigfiles";
import { countOf, formatBytes, formatCount } from "../lib/format";
import { KIND_ORDER, KINDS } from "../lib/kinds";
import type { OrbitItem } from "../lib/orbit";
import { onlyListed } from "../lib/pending";
import { PRIMARY_BUTTON, SECONDARY_BUTTON, SELECT, TOOLBAR } from "./controls";
import EmptyState from "./EmptyState";
import ErrorAlert from "./ErrorAlert";
import FileRow from "./FileRow";
import FilterChip from "./FilterChip";
import ForgottenDownloads from "./ForgottenDownloads";
import Icon from "./Icon";
import PageHeading from "./PageHeading";
import PickActions from "./PickActions";
import RangeHint from "./RangeHint";
import ShowMore from "./ShowMore";
import type { Swallow } from "./types";

const MIN_SIZES = [100 * 1024 * 1024, 500 * 1024 * 1024, 1024 * 1024 * 1024];
const PAGE = 100;

/**
 * Files the scan tracked individually, biggest first. The scan folds tiny files into per-folder
 * buckets, so this is exactly the "what is eating my disk" list.
 */
export function BigFiles({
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
  const [files, setFiles] = useState<BigFile[] | null>(null);
  const [minSize, setMinSize] = useState(MIN_SIZES[0]);
  const [shown, setShown] = useState(PAGE);
  const [kind, setKind] = useState<Kind | null>(null);
  const [sort, setSort] = useState<SortKey>("size");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Reloads after a removal too, so a row the disk refused stays on the list.
  const reload = useRef<() => Promise<void>>(async () => {});
  const picks = useFilePicks({
    files,
    source: "Grandes",
    swallow,
    onGone: (gone) => setFiles((f) => (f ?? []).filter((x) => !gone.has(x.path))),
    onDeleted,
    onOrbit,
    after: () => reload.current(),
  });
  const { picked, setPicked } = picks;

  // A refresh clicked while the post-delete reload runs must not be overwritten by the older answer.
  const loads = useRef(0);
  const load = useCallback(async () => {
    const mine = ++loads.current;
    setError("");
    setBusy(true);
    try {
      const found = await api.largestFiles(1000);
      if (mine !== loads.current) return;
      setFiles(found);
      // Reloads after a removal too: a file that could not be removed stays picked.
      setPicked((p) =>
        onlyListed(
          p,
          found.map((f) => f.path),
        ),
      );
    } catch (e) {
      if (mine === loads.current) setError(String(e));
    } finally {
      if (mine === loads.current) setBusy(false);
    }
  }, [setPicked]);
  reload.current = load;

  useEffect(() => {
    load();
  }, [load]);

  const bySize = useMemo(() => (files ?? []).filter((f) => f.size >= minSize), [files, minSize]);
  const counts = useMemo(() => kindCounts(bySize), [bySize]);
  const currentKind = activeKind(kind, counts);
  const listed = useMemo(
    () => sortFiles(currentKind ? bySize.filter((f) => f.kind === currentKind) : bySize, sort),
    [bySize, currentKind, sort],
  );
  const totalBytes = useMemo(() => listed.reduce((sum, f) => sum + f.size, 0), [listed]);
  const rows = listed.slice(0, shown);
  const order = rows.map((f) => f.path);

  return (
    <div className="flex h-full w-full flex-col gap-6 overflow-y-auto">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageHeading
          title="Arquivos grandes"
          lead={`Os maiores arquivos${root ? ` de ${root}` : " da área analisada"}, por tamanho, idade ou nome.`}
        />
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-300">
          <span>Ordem</span>
          <select
            value={sort}
            aria-label="Ordenar arquivos grandes por"
            onChange={(e) => {
              setSort(e.target.value as SortKey);
              setShown(PAGE);
            }}
            className={SELECT}
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-300">
          <span>Mostrar</span>
          <select
            value={minSize}
            aria-label="Tamanho mínimo dos arquivos"
            onChange={(e) => {
              setMinSize(Number(e.target.value));
              setShown(PAGE);
              setPicked(new Set());
            }}
            className={SELECT}
          >
            {MIN_SIZES.map((s) => (
              <option key={s} value={s}>
                ≥ {formatBytes(s)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <ForgottenDownloads swallow={swallow} onDeleted={onDeleted} onOrbit={onOrbit} onRemoved={load} />

      {!!bySize.length && (
        <fieldset className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0" aria-label="Filtrar por tipo">
          {[null, ...KIND_ORDER.filter((k) => counts.has(k))].map((k) => (
            <FilterChip
              key={k ?? "all"}
              pressed={currentKind === k}
              onClick={() => {
                setKind(k);
                setShown(PAGE);
                setPicked(new Set());
              }}
            >
              {k ? `${KINDS[k].label} · ${formatCount(counts.get(k) ?? 0)}` : `Todos · ${formatCount(bySize.length)}`}
            </FilterChip>
          ))}
        </fieldset>
      )}

      <div className={TOOLBAR}>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={load} disabled={busy} className={SECONDARY_BUTTON}>
            <Icon name="refresh" size={15} />
            <span>{busy ? "Atualizando…" : "Atualizar lista"}</span>
          </button>
          {!!listed.length && (
            <span className="text-xs text-slate-400 font-medium">
              {countOf(listed.length, "arquivo", "arquivos")} · {formatBytes(totalBytes)} no total
            </span>
          )}
          <RangeHint rows={rows.length} />
        </div>

        <PickActions count={picks.count} size={picks.size} onOrbit={picks.toOrbit} onRemove={picks.remove} />
      </div>

      <ErrorAlert message={error} />

      {files === null && !error && (
        <p className="text-xs text-slate-400" role="status">
          Carregando a lista de arquivos…
        </p>
      )}

      {files?.length === 0 && (
        <EmptyState
          icon="folder"
          title={root ? "Nenhum arquivo grande por aqui." : "Analise uma pasta primeiro."}
          action={
            <button type="button" className={PRIMARY_BUTTON} onClick={onAnalyze}>
              {root ? "Voltar ao mapa" : "Abrir o mapa do disco"}
            </button>
          }
        >
          {root
            ? "Esta análise não rastreou nenhum arquivo acima de 512 KB. Os menores ficam agrupados por pasta no mapa."
            : "A lista de arquivos grandes sai do mapa do disco."}
        </EmptyState>
      )}

      {!!files?.length && listed.length === 0 && (
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
          <span>Nenhum arquivo acima de {formatBytes(minSize)}.</span>
          <button
            type="button"
            className={SECONDARY_BUTTON}
            onClick={() => {
              setMinSize(MIN_SIZES[0]);
              setKind(null);
              setShown(PAGE);
              setPicked(new Set());
            }}
          >
            Redefinir filtros
          </button>
        </div>
      )}

      <ul className="flex flex-col gap-2">
        {rows.map((f) => (
          <FileRow
            key={f.path}
            file={f}
            checked={picked.has(f.path)}
            onToggle={(shift) => picks.toggle(f.path, shift ? order : undefined)}
          />
        ))}
      </ul>

      <ShowMore total={listed.length} shown={shown} page={PAGE} onMore={setShown} />
    </div>
  );
}
