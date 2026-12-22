import { useEffect, useState } from "react";
import type { Page, Rule } from "../domain";
import { gb } from "../domain";
import type { DiskInfo } from "../lib/api";
import { api, type FolderGrowth } from "../lib/api";
import { countOf } from "../lib/format";
import CountUp from "./CountUp";
import Icon from "./Icon";
import PageHeading from "./PageHeading";
import Planet, { type Ring } from "./Planet";

const GROUP_COLORS = ["#ffae4a", "#7aa8ff", "#b79cff", "#5fd3b5", "#f38fb8", "#ffcf5a", "#ff6a3d"];

export default function Overview({
  disk,
  disks,
  onSelectDisk,
  onMapDisk,
  reclaimable,
  scanned,
  loading,
  folders,
  due,
  onScan,
  onCancel,
  navigate,
  rules,
  optional,
  onOrbit,
  queued,
  onSwallow,
  root,
}: {
  disk: DiskInfo | null;
  disks: DiskInfo[];
  onSelectDisk: (mount: string) => void;
  onMapDisk: (mount: string) => void;
  reclaimable: number;
  scanned: boolean;
  loading: boolean;
  /** Folders the running cache analysis has looked at. */
  folders: number;
  due: boolean;
  onScan: () => void;
  onCancel: () => void;
  navigate: (page: Page) => void;
  /** The recommended caches: the rings add up to `reclaimable`. */
  rules: Rule[];
  /** Bytes that only leave by choice (models, builds): never part of `reclaimable`. */
  optional: number;
  /** Puts the recommended cache categories in the Órbita. */
  onOrbit: () => void;
  /** The recommended caches are already in the Órbita: the next step is swallowing it. */
  queued: boolean;
  /** Opens the Órbita's confirmation. */
  onSwallow: () => void;
  /** Last mapped folder; growth is compared against its previous scan. */
  root: string;
}) {
  const [grown, setGrown] = useState<FolderGrowth[]>([]);
  useEffect(() => {
    if (!root) {
      setGrown([]);
      return;
    }
    let current = true;
    api.growth().then(
      (g) => {
        if (current)
          setGrown(g ? [...g.grown].sort((a, b) => Math.abs(b.growth) - Math.abs(a.growth)).slice(0, 3) : []);
      },
      () => {
        if (current) setGrown([]);
      },
    );
    return () => {
      current = false;
    };
  }, [root]);

  // Without a reading, show placeholders rather than invented capacity.
  const known = !!disk;
  const total = disk?.total ?? 0;
  const free = disk?.free ?? 0;
  const used = Math.max(0, total - free);
  const usedPct = Math.round((used / (total || 1)) * 100);

  const groups = new Map<string, number>();
  for (const r of rules) if (r.size > 0) groups.set(r.group, (groups.get(r.group) ?? 0) + r.size);
  const top = [...groups].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const biggest = top[0]?.[1] ?? 1;
  // The value sits apart from the name so a long category name never truncates the size away.
  const rings: (Ring & { value: string })[] = [
    { label: "Ocupado", value: `${usedPct}%`, share: known ? used / (total || 1) : 0, color: "#ff8c3a" },
    ...top.map(([label, size], i) => ({
      label,
      value: gb(size),
      share: (size / biggest) * 0.85,
      color: GROUP_COLORS[(i + 1) % GROUP_COLORS.length],
    })),
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeading
        title={
          <>
            Seu computador,{" "}
            <span className="bg-gradient-to-r from-amber-400 via-amber-300 to-amber-500 bg-clip-text text-transparent">
              mais leve.
            </span>
          </>
        }
        lead="Entenda o que ocupa espaço. Decida o que fica."
      />

      {due && (
        <div
          className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200"
          role="status"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-400">
              <Icon name="clock" size={18} />
            </span>
            <span>
              <strong>Sua limpeza de rotina está na hora.</strong> O lembrete que você configurou em Ajustes › Rotina
              pediu uma revisão.
            </span>
          </div>
          <button
            type="button"
            className="cursor-pointer rounded-xl border border-amber-500/40 bg-amber-500/20 px-4 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/30"
            onClick={() => navigate("routine")}
          >
            Ver rotina
          </button>
        </div>
      )}

      <section
        className="grain aurora relative flex flex-col items-center gap-10 overflow-hidden rounded-3xl border border-slate-800/80 bg-gradient-to-br from-slate-900/90 via-panel-deep to-slate-950 p-5 shadow-2xl backdrop-blur-xl sm:p-10 md:flex-row md:items-stretch"
        aria-label="Diagnóstico do disco"
      >
        <div className="flex w-full max-w-72 shrink-0 flex-col items-center justify-center">
          <div className="relative w-full">
            <Planet
              rings={rings}
              label={
                known
                  ? `Disco ${disk?.mount ?? ""}: ${gb(used)} ocupados de ${gb(total)}; anéis internos mostram caches por grupo`
                  : "Lendo o disco"
              }
            />
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-xs font-semibold text-slate-400">
                Disco {disk?.mount ? `· ${disk.mount}` : "local"}
              </span>
              <span className="mt-1 font-display text-3xl font-extrabold tracking-tight text-white tabular-nums">
                {known ? <CountUp value={free} format={gb} /> : "—"}
              </span>
              <span className="mt-0.5 text-xs text-slate-400">
                {known ? `livres de ${gb(total)}` : "lendo o disco…"}
              </span>
            </div>
          </div>
          <ul className="mt-3 grid w-full gap-y-1 text-2xs text-slate-400">
            {rings.map((r) => (
              <li key={r.label} className="flex min-w-0 items-center gap-1.5">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: r.color }} />
                <span className="truncate" title={r.label}>
                  {r.label}
                </span>
                <span className="ml-auto shrink-0 tabular-nums">{r.value}</span>
              </li>
            ))}
          </ul>
          {disk && (
            <div className="mt-4 flex w-full flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              {disks.length > 1 ? (
                <select
                  aria-label="Escolher unidade de disco"
                  value={disk.mount}
                  onChange={(e) => onSelectDisk(e.target.value)}
                  className="max-w-full rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 outline-none focus:border-amber-500"
                >
                  {disks.map((d) => (
                    <option key={d.mount} value={d.mount}>
                      Unidade {d.mount} ({gb(d.free)} livres de {gb(d.total)})
                    </option>
                  ))}
                </select>
              ) : (
                <span>Unidade {disk.mount}</span>
              )}
              <button
                type="button"
                className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-amber-400 hover:text-amber-300"
                onClick={() => onMapDisk(disk.mount)}
              >
                <Icon name="grid" size={14} />
                <span>Ver no mapa</span>
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-1 flex-col justify-between">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
              {loading
                ? "Olhando cada cantinho…"
                : scanned
                  ? reclaimable === 0
                    ? optional > 0
                      ? "O recomendado já está limpo."
                      : "Tudo em ordem por aqui."
                    : "Tem espaço para respirar."
                  : "Vamos encontrar o que sobra?"}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              {loading
                ? "A análise de caches vasculha apenas pastas descartáveis com segurança."
                : scanned
                  ? reclaimable === 0
                    ? optional > 0
                      ? `Restam ${gb(optional)} em itens opcionais, como modelos e builds. Eles só saem se você escolher.`
                      : "Nenhum arquivo desnecessário detectado neste momento."
                    : "Encontramos arquivos temporários e caches. Você revisa tudo antes de limpar."
                  : "Uma análise rápida encontra caches e temporários. Seus arquivos pessoais continuam no lugar."}
            </p>
            <div className="mt-5 flex flex-col">
              <div className="font-display text-5xl font-extrabold tracking-tight text-amber-400 tabular-nums sm:text-6xl">
                {loading ? "…" : scanned ? <CountUp value={reclaimable} format={gb} /> : "—"}
              </div>
              <span className="mt-1 text-xs font-semibold text-slate-400">
                {loading
                  ? folders > 0
                    ? `procurando caches · ${countOf(folders, "pasta", "pastas")}`
                    : "analisando caches do sistema"
                  : scanned
                    ? "para revisar · tamanho estimado"
                    : "sua próxima análise começa aqui"}
              </span>
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-4">
            {loading ? (
              <div className="flex items-center gap-3">
                <button type="button" className="btn px-5 py-3 text-sm" onClick={onCancel}>
                  Cancelar análise
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                {scanned && reclaimable > 0 ? (
                  <>
                    {/* The analysis already queues the recommended caches; adding them again did nothing. */}
                    <button
                      type="button"
                      className="btn btn-hot glow-button px-6 py-3.5 text-sm"
                      onClick={queued ? onSwallow : onOrbit}
                    >
                      <Icon name="orbit" size={16} />
                      <span>{queued ? "Engolir a Órbita" : `Pôr ${gb(reclaimable)} na Órbita`}</span>
                    </button>
                    <button type="button" className="btn px-4 py-3 text-sm" onClick={() => navigate("review")}>
                      Revisar item a item
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn btn-hot glow-button px-6 py-3.5 text-sm" onClick={onScan}>
                    <Icon name="search" size={16} />
                    <span>Analisar meu computador</span>
                  </button>
                )}
                {scanned && reclaimable === 0 && optional > 0 && (
                  <button type="button" className="btn px-4 py-3 text-sm" onClick={() => navigate("review")}>
                    Ver opcionais
                  </button>
                )}
                {scanned && (
                  <button
                    type="button"
                    className="inline-flex cursor-pointer items-center gap-2 rounded-xl px-3 py-3 text-sm font-medium text-slate-400 transition-colors hover:text-white"
                    onClick={onScan}
                  >
                    <Icon name="refresh" size={16} />
                    <span>Analisar novamente</span>
                  </button>
                )}
              </div>
            )}
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Icon name="shield" size={15} />
              <span>Você decide. Proteção total a arquivos de trabalho.</span>
            </div>
            {grown.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {grown.map((g) => (
                  <span key={g.path} className={`chip ${g.growth > 0 ? "chip-up" : "chip-down"}`} title={g.path}>
                    <span className="max-w-40 truncate">{g.path.split(/[\\/]/).filter(Boolean).pop()}</span>
                    <b>
                      {g.growth > 0 ? "+" : "−"}
                      {gb(Math.abs(g.growth))}
                    </b>
                  </span>
                ))}
                <button
                  type="button"
                  className="chip cursor-pointer hover:text-white"
                  onClick={() => navigate("growth")}
                >
                  ver o que cresceu →
                </button>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
