import { useMemo, useState } from "react";
import { type Rule, ruleOwner } from "../domain";
import { groupRules } from "../lib/grouping";
import { folderName, type ReviewSort, sortRules } from "../lib/review";
import Icon from "./Icon";
import PageHeading from "./PageHeading";

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR");

export default function Coverage({
  rules,
  groups: categoryOrder,
  excluded,
  onExclude,
}: {
  rules: Rule[];
  /** Category order from the last scan, so the filter follows the review. */
  groups: string[];
  excluded: string[];
  onExclude: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("Todos");
  const [sort, setSort] = useState<ReviewSort>("category");
  const groups = useMemo(
    () => ["Todos", ...groupRules(rules, categoryOrder).map(([group]) => group)],
    [rules, categoryOrder],
  );
  const activeFilter = groups.includes(filter) ? filter : "Todos";
  const needle = fold(query.trim());
  const matched = rules.filter(
    (r) =>
      (activeFilter === "Todos" || r.group === activeFilter) &&
      (!needle || fold(`${r.app} ${r.name} ${r.group} ${folderName(r)}`).includes(needle)),
  );
  const filtered =
    sort === "category"
      ? groupRules(matched, categoryOrder).flatMap(([, members]) => sortRules(members, "name"))
      : sortRules(matched, sort);

  return (
    <div className="flex flex-col gap-6">
      <PageHeading
        title="Cada aplicativo, uma regra."
        lead="O que pode sair, o que fica e por quê. Senhas, dados pessoais e trabalho nunca entram."
      />

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex flex-1 min-w-64 items-center">
          <span className="absolute left-3.5 text-slate-400">
            <Icon name="search" size={16} />
          </span>
          <input
            aria-label="Buscar aplicativo"
            placeholder="Buscar aplicativo ou categoria…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full rounded-xl border border-slate-700/80 bg-slate-900/80 py-2.5 pr-4 pl-10 text-xs text-slate-200 outline-none transition-colors focus:border-amber-500"
          />
        </div>

        <label className="sr-only" htmlFor="group-filter">
          Filtrar por grupo
        </label>
        <select
          id="group-filter"
          value={activeFilter}
          onChange={(e) => setFilter(e.target.value)}
          className="cursor-pointer rounded-xl border border-slate-700/80 bg-slate-900/80 px-4 py-2.5 text-xs font-medium text-slate-200 outline-none transition-colors focus:border-amber-500"
        >
          {groups.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>

        <label className="sr-only" htmlFor="coverage-sort">
          Ordenar regras
        </label>
        <select
          id="coverage-sort"
          value={sort}
          onChange={(e) => setSort(e.target.value as ReviewSort)}
          className="cursor-pointer rounded-xl border border-slate-700/80 bg-slate-900/80 px-4 py-2.5 text-xs font-medium text-slate-200 outline-none transition-colors focus:border-amber-500"
        >
          <option value="category">Categoria</option>
          <option value="size-desc">Tamanho · maior primeiro</option>
          <option value="size-asc">Tamanho · menor primeiro</option>
          <option value="name">Nome do item</option>
          <option value="folder">Nome da pasta</option>
        </select>
      </div>

      <p className="text-xs text-slate-400">
        <strong className="text-slate-200">{filtered.length}</strong> {filtered.length === 1 ? "regra" : "regras"}{" "}
        {activeFilter === "Todos" ? "em todas as categorias" : `em ${activeFilter}`}
        {needle && ` para “${query.trim()}”`}.
      </p>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.map((r) => (
          <article
            key={r.id}
            className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800/80 bg-slate-900/60 p-5 shadow-lg backdrop-blur-md transition-all hover:border-slate-700 hover:bg-slate-850/50"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-slate-700 to-slate-800 font-bold text-sm text-white shadow-xs">
                  {r.app[0]}
                </span>
                {(r.blocked || excluded.includes(r.id)) && (
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-2xs font-semibold ${
                      r.blocked
                        ? "border-amber-500/30 bg-amber-500/10 text-amber-400"
                        : "border-slate-700 bg-slate-800 text-slate-300"
                    }`}
                  >
                    {r.blocked ? "Bloqueado por segurança" : "Fora da sua limpeza"}
                  </span>
                )}
              </div>
              <h2 className="mt-3 text-base font-bold text-white">{r.app}</h2>
              <p className="text-xs font-medium text-slate-400">
                {ruleOwner(r) === r.group ? r.group : `${r.group} · ${r.name}`}
              </p>
              <p className="mt-2 text-xs leading-relaxed text-slate-300">{r.consequence}</p>
            </div>

            <div className="flex flex-col gap-3 pt-3 border-t border-slate-800/60">
              <button
                type="button"
                className="w-full cursor-pointer rounded-xl border border-slate-700 bg-slate-800/80 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-750 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={r.blocked}
                onClick={() => onExclude(r.id)}
              >
                {r.blocked
                  ? "Sempre protegido"
                  : excluded.includes(r.id)
                    ? "Remover exclusão"
                    : "Excluir da minha limpeza"}
              </button>
            </div>
          </article>
        ))}
      </div>

      {!filtered.length && (
        <section className="flex flex-col items-center justify-center gap-4 rounded-3xl border border-slate-800/80 bg-slate-900/60 p-12 text-center shadow-lg backdrop-blur-md">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-700 bg-slate-800 text-amber-400">
            <Icon name="search" size={28} />
          </span>
          <h2 className="text-lg font-bold text-white">Nenhum aplicativo encontrado.</h2>
          <p className="text-sm text-slate-400">Tente outro nome ou grupo.</p>
          <button
            type="button"
            className="cursor-pointer rounded-xl border border-slate-700 bg-slate-800 px-5 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-750"
            onClick={() => {
              setQuery("");
              setFilter("Todos");
            }}
          >
            Limpar filtros
          </button>
        </section>
      )}
    </div>
  );
}
