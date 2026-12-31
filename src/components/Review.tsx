import { useState } from "react";
import { gb, type Rule, ruleOwner, totalSize, withoutSkipped } from "../domain";
import { useCopy } from "../hooks/useCopy";
import { countOf } from "../lib/format";
import { groupRules } from "../lib/grouping";
import { type ReviewSort, type ReviewStatus, reviewSections } from "../lib/review";
import FilterChip from "./FilterChip";
import Icon from "./Icon";
import PageHeading from "./PageHeading";
import RecycleBinCard from "./RecycleBinCard";
import VirtualDisksCard from "./VirtualDisksCard";

export default function Review({
  rules,
  groups,
  scanned,
  selected,
  skipped = {},
  excluded,
  detail,
  onSelect,
  onSelectMany,
  onLocation,
  onDetail,
  onExclude,
  onConfirm,
  onScan,
  loading = false,
  epoch,
}: {
  rules: Rule[];
  /** Category order from the last scan; items are listed under their category. */
  groups: string[];
  scanned: boolean;
  selected: string[];
  /** Locations left out per cache id. */
  skipped?: Record<string, string[]>;
  excluded: string[];
  detail: Rule;
  onSelect: (id: string) => void;
  /** Select or clear a whole batch, used by each category header. */
  onSelectMany?: (ids: string[], select: boolean) => void;
  onLocation?: (id: string, path: string) => void;
  onDetail: (rule: Rule) => void;
  onExclude: (id: string) => void;
  onConfirm: () => void;
  onScan: () => void;
  loading?: boolean;
  /** Changes when something was removed or restored, so the trash is measured again. */
  epoch?: number;
}) {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("all");
  const [status, setStatus] = useState<ReviewStatus>("all");
  const [sort, setSort] = useState<ReviewSort>("size-desc");
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const { copy, of: copyState } = useCopy();

  const displayRules = rules.filter((r) => r.size > 0 || r.blocked);
  const categoryNames = groupRules(displayRules, groups).map(([name]) => name);
  const activeGroup = group === "all" || categoryNames.includes(group) ? group : "all";
  const picked = displayRules
    .filter((r) => selected.includes(r.id) && !excluded.includes(r.id) && !r.blocked)
    .map((r) => withoutSkipped(r, skipped[r.id]))
    .filter((r): r is Rule => r !== null);
  const pickedIds = picked.map((r) => r.id);
  const statusCounts: Record<ReviewStatus, number> = {
    all: displayRules.length,
    selected: pickedIds.length,
    optin: displayRules.filter((r) => !!r.caution && !r.blocked && !excluded.includes(r.id)).length,
    busy: displayRules.filter((r) => !!r.busy).length,
    protected: displayRules.filter((r) => !!r.blocked || excluded.includes(r.id)).length,
  };
  const sections = reviewSections(
    displayRules,
    groups,
    { query, group: activeGroup, status },
    sort,
    pickedIds,
    excluded,
  );
  const visibleRules = sections.flatMap((section) => section.rules);
  const visibleSize = sections.reduce((sum, section) => sum + section.size, 0);
  const maxSize = visibleRules.reduce((max, rule) => Math.max(max, rule.size), 0);
  const filtersActive = query.trim() !== "" || activeGroup !== "all" || status !== "all";
  const allCollapsed = sections.length > 0 && sections.every((section) => collapsed.has(section.group));

  const pickedOf = (id: string) => picked.find((p) => p.id === id);
  const detailPicked = pickedOf(detail.id);
  const detailLocked = !!detail.blocked || excluded.includes(detail.id);
  const riskBadge = (r: Rule, ignored: boolean) =>
    r.blocked
      ? { label: "Protegido", cls: "border-slate-600/70 bg-slate-800/80 text-slate-300" }
      : ignored
        ? { label: "Ignorado", cls: "border-slate-600/70 bg-slate-800/80 text-slate-300" }
        : r.busy
          ? { label: "Em uso", cls: "border-amber-500/40 bg-amber-500/15 text-amber-300" }
          : r.caution
            ? { label: "Opt-in", cls: "border-amber-500/40 bg-amber-500/15 text-amber-300" }
            : { label: "Seguro", cls: "border-emerald-500/35 bg-emerald-500/10 text-emerald-300" };
  const detailBadge = riskBadge(detail, excluded.includes(detail.id));
  const locations = detail.locations?.length
    ? detail.locations
    : (detail.paths?.length ? detail.paths : [detail.path]).map((path) => ({ path, size: 0, files: 0 }));
  const choosable = !!onLocation && !detailLocked && (detail.locations?.length ?? 0) > 1;

  const resetFilters = () => {
    setQuery("");
    setGroup("all");
    setStatus("all");
  };
  const toggleCollapsed = (name: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  const toggleAllCollapsed = () =>
    setCollapsed(allCollapsed ? new Set() : new Set(sections.map((section) => section.group)));
  /**
   * Opt-in items never ride along with "select all": the warning is the whole point. Neither do
   * caches of a running program, which the cleaner would refuse anyway (same as `recommended`).
   */
  const selectableIds = (items: Rule[]) =>
    items.filter((r) => !r.blocked && !r.busy && !excluded.includes(r.id) && !r.caution).map((r) => r.id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeading
        title="Revise antes de limpar."
        lead="Caches de aplicativos e projetos em todas as unidades. Nada sai sem você ver."
      />

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2 rounded-2xl border border-slate-800/80 bg-slate-900/60 p-1.5 text-xs font-semibold backdrop-blur-md">
          <span className="flex items-center gap-1.5 rounded-xl bg-emerald-500/15 px-3 py-1.5 text-emerald-400">
            <Icon name="check" size={13} />
            Analisar
          </span>
          <span className="h-0.5 w-4 bg-slate-700" />
          <span className="flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/15 px-3 py-1.5 font-bold text-amber-300 shadow-xs">
            2. Revisar
          </span>
          <span className="h-0.5 w-4 bg-slate-700" />
          <span className="flex items-center gap-1.5 px-3 py-1.5 text-slate-400">3. Resultado</span>
        </div>

        {scanned && displayRules.length > 0 && (
          <button
            type="button"
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-850 px-4 py-2 text-xs font-semibold text-slate-200 transition-all hover:border-slate-600 hover:bg-slate-800 disabled:opacity-50"
            disabled={loading}
            onClick={onScan}
          >
            <Icon name="refresh" size={15} />
            <span>{loading ? "Analisando unidades…" : "Analisar novamente todas as unidades"}</span>
          </button>
        )}
      </div>

      <RecycleBinCard key={epoch} />
      <VirtualDisksCard />

      {!scanned || (!displayRules.length && !loading) ? (
        <section className="flex flex-col items-center justify-center gap-4 rounded-3xl border border-slate-800/80 bg-slate-900/60 p-12 text-center shadow-lg backdrop-blur-md">
          <span className="flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-700 bg-slate-800/80 text-amber-400">
            <Icon name="search" size={32} />
          </span>
          <h2 className="text-xl font-bold text-white">
            {loading
              ? "Analisando caches nas unidades…"
              : !scanned
                ? "Primeiro, uma análise."
                : "Nenhum cache encontrado."}
          </h2>
          <p className="max-w-md text-sm text-slate-400">
            {loading
              ? "Buscando caches de aplicativos e projetos em todas as unidades acessíveis. Isso pode levar alguns minutos."
              : !scanned
                ? "Execute a análise para listar os itens que podem ser limpos com segurança."
                : "Nenhum item das regras de limpeza foi encontrado nos locais acessíveis."}
          </p>
          <button
            type="button"
            className="mt-2 inline-flex cursor-pointer items-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 px-6 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 hover:brightness-110 disabled:opacity-50"
            disabled={loading}
            onClick={onScan}
          >
            <Icon name="refresh" size={16} />
            <span>{loading ? "Analisando…" : "Analisar novamente"}</span>
          </button>
        </section>
      ) : (
        <>
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            <section className="flex flex-col gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/60 p-5 shadow-lg backdrop-blur-md lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/60">
                <h2 className="text-base font-bold text-white">Itens encontrados</h2>
                <span className="text-xs font-medium text-slate-400">
                  {visibleRules.length === displayRules.length
                    ? countOf(displayRules.length, "item", "itens")
                    : `${visibleRules.length} de ${countOf(displayRules.length, "item", "itens")}`}{" "}
                  · {countOf(sections.length, "categoria", "categorias")} · {gb(visibleSize)}
                </span>
              </div>

              <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-800/70 bg-slate-950/40 p-3">
                <div className="relative flex w-full items-center">
                  <span className="absolute left-3 text-slate-400">
                    <Icon name="search" size={15} />
                  </span>
                  <input
                    aria-label="Buscar cache por nome, aplicativo, categoria ou pasta"
                    placeholder="Nome, app ou pasta…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    className="w-full rounded-xl border border-slate-700/80 bg-slate-900/80 py-2 pr-9 pl-9 text-xs text-slate-200 outline-none transition-colors focus:border-amber-500"
                  />
                  {query && (
                    <button
                      type="button"
                      aria-label="Limpar busca"
                      onClick={() => setQuery("")}
                      className="absolute right-2 cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                    >
                      <Icon name="close" size={13} />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="sr-only" htmlFor="review-group">
                    Filtrar por categoria
                  </label>
                  <select
                    id="review-group"
                    value={activeGroup}
                    onChange={(e) => setGroup(e.target.value)}
                    className="min-w-0 flex-1 cursor-pointer rounded-xl border border-slate-700/80 bg-slate-900/80 px-2.5 py-2 text-xs font-medium text-slate-200 outline-none transition-colors focus:border-amber-500"
                  >
                    <option value="all">Todas as categorias</option>
                    {categoryNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>

                  <label className="sr-only" htmlFor="review-sort">
                    Ordenar itens
                  </label>
                  <select
                    id="review-sort"
                    value={sort}
                    onChange={(e) => setSort(e.target.value as ReviewSort)}
                    className="min-w-0 flex-1 cursor-pointer rounded-xl border border-slate-700/80 bg-slate-900/80 px-2.5 py-2 text-xs font-medium text-slate-200 outline-none transition-colors focus:border-amber-500"
                  >
                    <option value="size-desc">Tamanho · maior primeiro</option>
                    <option value="size-asc">Tamanho · menor primeiro</option>
                    <option value="name">Nome do item</option>
                    <option value="folder">Nome da pasta</option>
                    <option value="category">Categoria</option>
                  </select>

                  <label className="sr-only" htmlFor="review-status">
                    Filtrar por status
                  </label>
                  <select
                    id="review-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ReviewStatus)}
                    className="sr-only"
                    tabIndex={-1}
                  >
                    <option value="all">Todos os itens</option>
                    <option value="selected">Selecionados</option>
                    <option value="optin">Opt-in</option>
                    <option value="busy">Em uso</option>
                    <option value="protected">Bloqueados ou ignorados</option>
                  </select>
                </div>

                <fieldset
                  className="m-0 flex min-w-0 flex-wrap items-center gap-1.5 border-0 p-0"
                  aria-label="Filtros rápidos"
                >
                  {(
                    [
                      ["all", "Todos"],
                      ["selected", "Selecionados"],
                      ["optin", "Opt-in"],
                      ["busy", "Em uso"],
                      ["protected", "Protegidos"],
                    ] as [ReviewStatus, string][]
                  ).map(([value, label]) => (
                    <FilterChip key={value} pressed={status === value} onClick={() => setStatus(value)}>
                      {label} <span className="ml-0.5 font-mono opacity-75">{statusCounts[value]}</span>
                    </FilterChip>
                  ))}
                </fieldset>

                <div className="flex flex-wrap items-center justify-between gap-2 text-2xs text-slate-400">
                  <span>
                    Mostrando <strong className="text-slate-200">{visibleRules.length}</strong> de{" "}
                    {countOf(displayRules.length, "item", "itens")} ·{" "}
                    <span className="font-mono font-semibold text-amber-300">{gb(visibleSize)}</span>
                  </span>
                  <div className="flex items-center gap-1">
                    {filtersActive && (
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="cursor-pointer rounded-lg px-2 py-1 font-semibold text-amber-300 transition-colors hover:bg-amber-500/10"
                      >
                        Limpar filtros
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={toggleAllCollapsed}
                      className="cursor-pointer rounded-lg px-2 py-1 font-semibold text-slate-300 transition-colors hover:bg-slate-800"
                    >
                      {allCollapsed ? "Expandir tudo" : "Recolher tudo"}
                    </button>
                  </div>
                </div>
              </div>

              {sections.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-700/70 bg-slate-950/30 p-8 text-center">
                  <Icon name="search" size={22} />
                  <p className="text-sm text-slate-300">Nenhum item combina com estes filtros.</p>
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="cursor-pointer rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-750"
                  >
                    Limpar filtros
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-4">
                  {sections.map((section) => {
                    const isCollapsed = collapsed.has(section.group);
                    const eligible = selectableIds(section.rules);
                    const allSelected = eligible.length > 0 && eligible.every((id) => pickedIds.includes(id));

                    return (
                      <section key={section.group} className="flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2 px-1">
                          <button
                            type="button"
                            aria-expanded={!isCollapsed}
                            onClick={() => toggleCollapsed(section.group)}
                            className="flex min-w-0 cursor-pointer items-center gap-1.5 text-left"
                          >
                            <span className={`text-slate-400 transition-transform ${isCollapsed ? "" : "rotate-90"}`}>
                              <Icon name="chevron" size={13} />
                            </span>
                            <h3 className="truncate text-xs font-semibold text-slate-400">{section.group}</h3>
                          </button>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="font-mono text-2xs font-semibold text-slate-400">
                              {section.rules.length} · {gb(section.size)}
                            </span>
                            {onSelectMany && eligible.length > 0 && (
                              <button
                                type="button"
                                onClick={() => onSelectMany(eligible, !allSelected)}
                                className="cursor-pointer rounded-lg border border-slate-700/80 px-2 py-0.5 text-2xs font-semibold text-slate-300 transition-colors hover:border-slate-500 hover:bg-slate-800 hover:text-white"
                              >
                                {allSelected ? "Desmarcar" : "Selecionar"}
                              </button>
                            )}
                          </div>
                        </div>

                        {!isCollapsed &&
                          section.rules.map((r) => {
                            const ignored = excluded.includes(r.id);
                            const pick = pickedOf(r.id);
                            const isSelected = !!pick;
                            const partial = !!pick?.locations && pick.locations.length < (r.locations?.length ?? 0);
                            const isDetail = detail.id === r.id;
                            const share = maxSize > 0 ? Math.max(2, Math.round((r.size / maxSize) * 100)) : 0;

                            return (
                              <div
                                key={r.id}
                                className={`group flex items-center gap-3 rounded-xl border p-3 transition-all ${
                                  isDetail
                                    ? "border-amber-500/40 bg-amber-500/5 shadow-xs"
                                    : isSelected
                                      ? "border-slate-700/80 bg-slate-850/60"
                                      : "border-slate-800/70 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-850/40"
                                } ${r.blocked || ignored ? "opacity-60" : ""}`}
                              >
                                <input
                                  type="checkbox"
                                  aria-label={`Selecionar ${r.app}: ${r.name}`}
                                  checked={isSelected}
                                  disabled={r.blocked || ignored}
                                  onChange={() => onSelect(r.id)}
                                  className="h-4 w-4 cursor-pointer rounded border-slate-700 accent-amber-500 disabled:cursor-not-allowed"
                                />
                                <button
                                  type="button"
                                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                                  onClick={() => onDetail(r)}
                                >
                                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-slate-700 to-slate-800 font-bold text-sm text-white shadow-xs">
                                    {r.app.slice(0, 1)}
                                  </span>
                                  <span className="flex min-w-0 flex-1 flex-col">
                                    <span className="flex items-center gap-2">
                                      <strong className="truncate text-sm font-semibold text-white group-hover:text-amber-300">
                                        {r.name}
                                      </strong>
                                      {(() => {
                                        const badge = riskBadge(r, ignored);
                                        return (
                                          <span
                                            className={`shrink-0 rounded-full border px-2 py-0.5 text-2xs font-semibold leading-none ${badge.cls}`}
                                          >
                                            {badge.label}
                                          </span>
                                        );
                                      })()}
                                    </span>
                                    <span className="text-xs text-slate-400">
                                      {ruleOwner(r)} · {countOf(partial ? pick.files : r.files, "arquivo", "arquivos")}
                                      {partial && ` · ${pick.locations?.length} de ${r.locations?.length} locais`}
                                    </span>
                                    {maxSize > 0 && (
                                      <span
                                        aria-hidden="true"
                                        className="mt-1 block h-0.5 w-full overflow-hidden rounded-full bg-slate-800/80"
                                      >
                                        <span
                                          className="block h-full rounded-full bg-gradient-to-r from-amber-500/80 to-amber-300"
                                          style={{ width: `${share}%` }}
                                        />
                                      </span>
                                    )}
                                    {(r.blocked || ignored || r.busy || r.caution) && (
                                      <span
                                        className={`mt-1 text-2xs font-medium ${
                                          r.blocked || ignored ? "text-slate-400" : "text-amber-400"
                                        }`}
                                      >
                                        {r.blocked
                                          ? "Protegido · dados pessoais"
                                          : ignored
                                            ? "Excluído por você"
                                            : r.busy
                                              ? r.running?.length
                                                ? `Feche ${r.running.join(", ")} para limpar · será ignorado`
                                                : "App aberto · será ignorado se bloqueado"
                                              : r.caution}
                                      </span>
                                    )}
                                  </span>
                                  <b className="font-mono text-sm font-bold text-slate-200">
                                    {gb(partial ? pick.size : r.size)}
                                  </b>
                                  <span className="text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-white">
                                    ›
                                  </span>
                                </button>
                              </div>
                            );
                          })}
                      </section>
                    );
                  })}
                </div>
              )}

              <div className="mt-2 flex items-center gap-2 pt-3 border-t border-slate-800/60 text-xs text-slate-400">
                <Icon name="shield" size={15} />
                <span>Dados pessoais, favoritos e senhas nunca são tocados.</span>
              </div>
            </section>

            <aside className="sticky top-20 flex flex-col gap-4 rounded-2xl border border-slate-800/80 bg-slate-900/80 p-6 shadow-xl backdrop-blur-md lg:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-amber-400">Por dentro do item</span>
                <span className={`rounded-full border px-2.5 py-0.5 text-2xs font-semibold ${detailBadge.cls}`}>
                  {detailBadge.label}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-slate-700 bg-slate-800 text-amber-400 shadow-sm">
                  <Icon name={detail.blocked ? "shield" : "box"} size={24} />
                </span>
                <div className="flex flex-col min-w-0">
                  <h2 className="truncate text-lg font-bold text-white">{detail.name}</h2>
                  <span className="text-xs text-slate-400">
                    {ruleOwner(detail) === detail.group ? detail.group : `${detail.app} · ${detail.group}`}
                  </span>
                </div>
              </div>

              <div className="h-px bg-slate-800" />

              <div>
                <h3 className="text-xs font-semibold text-slate-300">O que acontece ao limpar?</h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-300">{detail.consequence}</p>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-300">
                  {locations.length > 1 ? "Locais no disco" : "Local no disco"}
                </h3>
                {choosable && <p className="mt-0.5 text-xs text-slate-400">Marque só os locais que quer limpar.</p>}
                <div className="mt-1.5 flex flex-col gap-1.5">
                  {locations.map((loc) => {
                    const on = !!detailPicked && !skipped[detail.id]?.includes(loc.path);
                    const copied = copyState(loc.path);
                    const code = (
                      <code
                        key="path"
                        className="min-w-0 flex-1 overflow-x-auto font-mono text-2xs leading-relaxed text-slate-300 select-all"
                      >
                        {loc.path}
                      </code>
                    );
                    const copyBtn = (
                      <button
                        key="copy"
                        type="button"
                        aria-label={`Copiar caminho ${loc.path}`}
                        title={copied === "ok" ? "Copiado!" : copied === "error" ? "Falha ao copiar" : "Copiar caminho"}
                        onClick={(e) => {
                          e.preventDefault();
                          void copy(loc.path, loc.path);
                        }}
                        className="shrink-0 cursor-pointer rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-800 hover:text-amber-300"
                      >
                        <Icon name={copied === "ok" ? "check" : "copy"} size={14} />
                      </button>
                    );
                    return choosable ? (
                      <label
                        key={loc.path}
                        className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2 transition-colors ${
                          on
                            ? "border-amber-500/30 bg-slate-950/70"
                            : "border-slate-800 bg-slate-950/40 opacity-70 hover:opacity-100"
                        }`}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Limpar ${loc.path}`}
                          checked={on}
                          onChange={() => onLocation?.(detail.id, loc.path)}
                          className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-700 accent-amber-500"
                        />
                        {code}
                        <span className="shrink-0 font-mono text-2xs font-semibold text-slate-400">{gb(loc.size)}</span>
                        {copyBtn}
                      </label>
                    ) : (
                      <div
                        key={loc.path}
                        className="flex items-start gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-2"
                      >
                        {code}
                        {copyBtn}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div
                className={`flex items-start gap-3 rounded-xl border p-3.5 text-xs leading-relaxed ${
                  detail.blocked
                    ? "border-amber-500/30 bg-amber-500/10 text-amber-200"
                    : "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                }`}
              >
                <Icon name="shield" size={16} />
                <span>
                  {detail.blocked
                    ? "Este item está protegido por conter dados importantes e não pode ser incluído."
                    : "Esta regra mira apenas arquivos descartáveis. Confira o impacto antes de selecionar."}
                </span>
              </div>

              {!detail.blocked && (
                <button
                  type="button"
                  className="mt-1 w-full cursor-pointer rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-2.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-750"
                  onClick={() => onExclude(detail.id)}
                >
                  {excluded.includes(detail.id) ? "Voltar a incluir nas análises" : "Nunca limpar este item"}
                </button>
              )}
            </aside>
          </div>

          <div className="orbit-clear sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-500/25 bg-slate-950/95 p-4 shadow-2xl backdrop-blur-xl">
            <div className="flex items-center gap-4">
              <span className="font-display text-2xl font-extrabold tabular-nums text-amber-400">
                {gb(totalSize(picked))}
              </span>
              <span className="text-xs text-slate-400 font-medium">
                {countOf(picked.length, "item selecionado", "itens selecionados")}
              </span>
            </div>
            <div className="flex items-center gap-2 rounded-full border border-slate-800 bg-slate-900 px-3 py-1 text-xs text-slate-300">
              <Icon name="trash" size={14} />
              <span>Lixeira por padrão · você confirma a seguir</span>
            </div>
            <button
              type="button"
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 px-6 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition-all hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!picked.length || loading}
              onClick={onConfirm}
            >
              <span>Continuar</span>
              <Icon name="arrow" size={16} />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
