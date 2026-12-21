import { Suspense, useEffect, useRef, useState } from "react";
import { BlackHole } from "./components/BlackHole";
import type { PaletteCommand } from "./components/CommandPalette";
import ConfirmDialog from "./components/ConfirmDialog";
import DiskMap from "./components/DiskMap";
import Icon from "./components/Icon";
import Orbit from "./components/Orbit";
import Overview from "./components/Overview";
import Rail from "./components/Rail";
import RecycleBinCard from "./components/RecycleBinCard";
import SpaceTabs from "./components/SpaceTabs";
import { createReport, isCleanupDue, recommended, recordsCleanup, totalSize } from "./domain";
import { useCleanupLog } from "./hooks/useCleanupLog";
import { useHole } from "./hooks/useHole";
import { useJunkReview } from "./hooks/useJunkReview";
import { useLowDiskAlerts } from "./hooks/useLowDiskAlerts";
import { useMachine } from "./hooks/useMachine";
import { useNavigation } from "./hooks/useNavigation";
import { useNotice } from "./hooks/useNotice";
import { useOrbitPicks } from "./hooks/useOrbitPicks";
import { useRoutineAlerts } from "./hooks/useRoutineAlerts";
import { useScan } from "./hooks/useScan";
import { api, type DeleteReport } from "./lib/api";
import { trackPointer } from "./lib/fly";
import { countOf, formatBytes } from "./lib/format";
import { lazyPage, whenIdle } from "./lib/lazyPage";
import { getMotionPref, MOTION_LABELS, type MotionPref, setMotionPref } from "./lib/motion";
import { planOrbit, queuedOutsideMarks } from "./lib/orbit";
import { PAGE_COMMANDS, spaceOf } from "./lib/spaces";
import { runSwallow } from "./lib/swallow";
import { undoNotice } from "./lib/undo";

// Every page but the overview and the map ships in its own chunk; all of them load once the window is idle.
const BigFiles = lazyPage(() => import("./components/BigFiles").then((m) => m.BigFiles));
const Search = lazyPage(() => import("./components/Search").then((m) => m.Search));
const Growth = lazyPage(() => import("./components/Growth").then((m) => m.default));
const Review = lazyPage(() => import("./components/Review").then((m) => m.default));
const ReportPanel = lazyPage(() => import("./components/ReportPanel").then((m) => m.default));
const DupesPanel = lazyPage(() => import("./components/DupesPanel").then((m) => m.DupesPanel));
const EmptyPanel = lazyPage(() => import("./components/EmptyPanel").then((m) => m.EmptyPanel));
const WorktreesPanel = lazyPage(() => import("./components/WorktreesPanel").then((m) => m.WorktreesPanel));
const Coverage = lazyPage(() => import("./components/Coverage").then((m) => m.default));
const Routine = lazyPage(() => import("./components/Routine").then((m) => m.default));
const Updates = lazyPage(() => import("./components/Updates").then((m) => m.default));
const CommandPalette = lazyPage(() => import("./components/CommandPalette").then((m) => m.default));
const LAZY_PAGES = [
  BigFiles,
  Search,
  Growth,
  Review,
  ReportPanel,
  DupesPanel,
  EmptyPanel,
  WorktreesPanel,
  Coverage,
  Routine,
  Updates,
  CommandPalette,
];

function PageLoading() {
  return (
    <p role="status" className="py-16 text-center text-sm text-slate-400">
      Carregando…
    </p>
  );
}

export default function App() {
  const { notice, action: noticeAction, setNotice } = useNotice();
  const { page, setPage, goSpace, palette, setPalette } = useNavigation();
  const { settings, setSettings, history, totals, storageError, record } = useCleanupLog();
  // Hook order is effect order: the scan listener, then home and disks, then the cache analysis.
  const scan = useScan();
  const { home, disks, primaryDisk, setDiskMount, refreshDisks, updateReady } = useMachine();
  const junk = useJunkReview({ settings, setSettings, setNotice });
  const { rules, groups, scanned, picked, scanError } = junk;
  const orbit = useOrbitPicks();
  const { marked, queued } = orbit;
  const [confirm, setConfirm] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const [motion, setMotion] = useState<MotionPref>(getMotionPref);

  const { hole, swallow, finish } = useHole();
  const main = useRef<HTMLElement>(null);

  const chooseMotion = (next: MotionPref) => {
    setMotionPref(next);
    setMotion(next);
  };
  const cycleMotion = () => chooseMotion(motion === "system" ? "always" : motion === "always" ? "never" : "system");

  useEffect(() => trackPointer(), []);
  useEffect(() => whenIdle(() => LAZY_PAGES.forEach((p) => void p.preload())), []);
  useEffect(() => {
    if (page) main.current?.focus({ preventScroll: true });
  }, [page]);

  // Brings back what the last removal to the trash took; the rescan shows it on the map again.
  const undoLast = async () => {
    setNotice("Restaurando da Lixeira…");
    try {
      const r = await api.restoreLast();
      setNotice(undoNotice(r));
      setEpoch((n) => n + 1);
      if (r.restored.length && scan.root) scan.scan(scan.root);
      refreshDisks();
    } catch (e) {
      setNotice(String(e));
    }
  };
  const undo = { label: "Desfazer", run: () => void undoLast() };
  // Caches, links and worktrees have no undo: the button names the part it brings back.
  const undoFiles = { ...undo, label: "Desfazer arquivos" };

  // Deletions made outside the map still land in the history and refresh the map's totals.
  const recordDeleted = (r: DeleteReport) => {
    const failed = r.failed.length;
    record(createReport([], "trash", r.freed, 0, r.deleted.length, 0, { failed, reason: r.failed[0]?.error }));
    setNotice(
      failed
        ? `${formatBytes(r.freed)} enviados à Lixeira, ${countOf(failed, "item mantido", "itens mantidos")}: ${r.failed[0].error}.`
        : `${formatBytes(r.freed)} enviados à Lixeira.`,
      r.deleted.length ? undo : null,
    );
    scan.refresh();
    refreshDisks();
  };

  const swallowOrbit = (destination: "trash" | "permanent") => {
    const plan = planOrbit(marked.keys(), queued.values());
    const batch = picked;
    const ids = batch.map((r) => r.id);
    swallow(
      [...plan.paths, ...plan.links, ...plan.worktrees.map((w) => w.path), ...ids.map((id) => `junk:${id}`)],
      async () => {
        const input = {
          plan,
          marked,
          queued,
          batch,
          destination,
          scanId: () => junk.scanId.current,
          skips: junk.skipsFor,
          forget: orbit.forget,
        };
        const { report, notice: done, ...result } = await runSwallow(input, api);
        record(report);
        // The report page shows the latest recorded cleanup; with nothing removed it would show an older one.
        if (ids.length && recordsCleanup(report)) setPage("report");
        setNotice(done, result.undoable ? (result.partialUndo ? undoFiles : undo) : null);
        return result;
      },
      async () => {
        // Panels showing removed rows start over, so nothing deleted stays listed.
        setEpoch((n) => n + 1);
        // Caches can sit inside the mapped folder too, so the sidebar's disk card is re-read either way.
        await Promise.all([scan.refresh(), refreshDisks()]);
        if (ids.length) await junk.load({ quiet: true });
      },
    );
  };

  const mapFolder = (path: string) => {
    orbit.clearMarks();
    scan.scan(path);
    setPage("map");
  };

  const commands: PaletteCommand[] = [
    ...PAGE_COMMANDS.map((c) => ({ ...c, run: () => setPage(c.page) })),
    { id: "scan-junk", label: "Analisar caches de novo", hint: "ação", keywords: "varrer escanear", run: junk.load },
    {
      id: "undo-last",
      label: "Desfazer a última remoção de arquivos para a Lixeira",
      hint: "ação",
      keywords: "restaurar voltar lixeira",
      run: () => void undoLast(),
    },
    ...(home
      ? [
          {
            id: "map-home",
            label: "Mapear pasta pessoal",
            hint: "ação",
            keywords: "scan home",
            run: () => mapFolder(home),
          },
        ]
      : []),
    ...disks.map((d) => ({
      id: `map-${d.mount}`,
      label: `Mapear disco ${d.mount}`,
      hint: "ação",
      keywords: "unidade drive",
      run: () => mapFolder(d.mount),
    })),
    {
      id: "orbit-rec",
      label: "Pôr recomendados na Órbita",
      hint: "ação",
      keywords: "caches",
      run: junk.orbitRecommended,
    },
    {
      id: "orbit-swallow",
      label: "Engolir a Órbita",
      hint: "ação",
      keywords: "excluir apagar limpar",
      run: () => {
        if (marked.size || queued.size || picked.length) setConfirm(true);
      },
    },
    {
      id: "motion",
      label: `Animações: trocar (agora ${MOTION_LABELS[motion]})`,
      hint: "preferência",
      run: cycleMotion,
    },
  ];

  const reclaimableAmount = totalSize(recommended(rules, settings));
  // The routine is local: the app opens, looks at the history and nudges; with the login start on,
  // `useRoutineAlerts` also sends a system notification while the window is closed.
  const cleanupDue = settings.reminder && isCleanupDue(settings, history);
  useLowDiskAlerts(settings.lowDisk, reclaimableAmount);
  const routine = useRoutineAlerts({
    settings,
    setSettings,
    history,
    reclaimable: reclaimableAmount,
    loading: junk.loading,
    scanned: junk.scanned,
    refresh: junk.load,
  });

  const orbitMarks = [...marked.values()];
  // A path both marked on the map and queued from a panel is deleted once (`planOrbit`), so it counts once.
  const queuedOnly = [...queued.entries()].filter(([path]) => !marked.has(path)).map(([, q]) => q);
  const otherSize =
    orbitMarks.reduce((n, m) => n + m.size, 0) +
    queuedOutsideMarks(queuedOnly, marked.keys()).reduce((n, q) => n + q.size, 0);
  const space = spaceOf(page);

  return (
    <div className="shell">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-amber-500 focus:px-4 focus:py-2 focus:font-semibold focus:text-slate-950"
      >
        Pular para o conteúdo
      </a>
      <Rail
        space={space.id}
        badges={{ limpar: scanned ? picked.length : 0 }}
        dots={{ ajustes: updateReady }}
        onSpace={goSpace}
      />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="stage-head">
          <SpaceTabs space={space} page={page} onPage={setPage} />
          <button type="button" className="kbtn ml-auto" onClick={() => setPalette(true)} aria-keyshortcuts="Control+K">
            <Icon name="search" size={15} />
            <span>Comandos</span>
            <kbd className="kbd">Ctrl K</kbd>
          </button>
        </header>

        <main id="main" ref={main} tabIndex={-1} className="stage">
          <div
            className={`mx-auto flex w-full max-w-7xl flex-1 flex-col p-4 sm:p-8 ${page === "map" ? "max-w-none p-0 sm:p-0" : ""}`}
          >
            {storageError && (
              <div
                className="mb-6 flex items-center gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200"
                role="alert"
              >
                <Icon name="file" size={20} />
                <span>
                  O armazenamento local não pôde ser gravado. Suas preferências não serão persistidas nesta sessão.
                </span>
              </div>
            )}
            {scanError && (
              <div
                className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200"
                role="alert"
              >
                <div className="flex items-center gap-3">
                  <Icon name="close" size={20} />
                  <span>
                    <strong>Não foi possível concluir a análise de caches.</strong> Tente novamente.
                  </span>
                </div>
                <button
                  type="button"
                  className="cursor-pointer rounded-xl border border-rose-500/40 bg-rose-500/20 px-4 py-2 text-xs font-semibold text-rose-100 hover:bg-rose-500/30"
                  onClick={() => junk.load()}
                >
                  Tentar de novo
                </button>
              </div>
            )}

            {page === "overview" && (
              <Overview
                disk={primaryDisk}
                disks={disks}
                onSelectDisk={setDiskMount}
                onMapDisk={mapFolder}
                reclaimable={reclaimableAmount}
                scanned={scanned}
                loading={junk.loading}
                folders={junk.folders}
                due={cleanupDue}
                onScan={junk.load}
                onCancel={junk.cancel}
                navigate={setPage}
                rules={rules}
                onOrbit={junk.orbitRecommended}
                queued={junk.recommendedQueued}
                onSwallow={() => setConfirm(true)}
                root={scan.root}
              />
            )}
            {/* What the black hole sent to the trash still takes space: emptying it sits right here. */}
            {page === "overview" && <RecycleBinCard key={epoch} />}

            <DiskMap
              active={page === "map"}
              scan={scan}
              home={home}
              disks={disks}
              marked={marked}
              onToggleMark={orbit.toggleMark}
              onClearMarked={orbit.clearMarks}
            />

            <Suspense fallback={<PageLoading />}>
              {page === "bigfiles" && (
                <BigFiles
                  key={epoch}
                  swallow={swallow}
                  root={scan.root}
                  onAnalyze={() => setPage("map")}
                  onDeleted={recordDeleted}
                  onOrbit={orbit.addToOrbit}
                />
              )}

              {page === "search" && (
                <Search
                  key={epoch}
                  swallow={swallow}
                  root={scan.root}
                  onAnalyze={() => setPage("map")}
                  onDeleted={recordDeleted}
                  onOrbit={orbit.addToOrbit}
                />
              )}

              {page === "growth" && <Growth root={scan.root} onAnalyze={() => setPage("map")} />}

              {page === "review" && (
                <Review
                  rules={rules}
                  groups={groups}
                  scanned={scanned}
                  selected={junk.selected}
                  skipped={junk.leftOut}
                  excluded={settings.excluded}
                  detail={junk.detail}
                  onSelect={junk.toggleRule}
                  onSelectMany={junk.selectRules}
                  onLocation={junk.toggleLocation}
                  onDetail={junk.setDetail}
                  onExclude={junk.exclude}
                  onConfirm={() => setConfirm(true)}
                  onScan={junk.load}
                  loading={junk.loading}
                />
              )}

              {page === "report" && (
                <ReportPanel report={history[0] ?? null} history={history} totals={totals} navigate={setPage} />
              )}

              {page === "dupes" && (
                <DupesPanel
                  key={epoch}
                  swallow={swallow}
                  defaultRoot={scan.root || home}
                  onOrbit={orbit.addToOrbit}
                  onDeleted={recordDeleted}
                />
              )}
              {page === "empty" && (
                <EmptyPanel
                  key={epoch}
                  swallow={swallow}
                  defaultRoot={scan.root || home}
                  onOrbit={orbit.addToOrbit}
                  onDeleted={recordDeleted}
                />
              )}
              {page === "worktrees" && (
                <WorktreesPanel
                  key={epoch}
                  swallow={swallow}
                  defaultRoot={scan.root || home}
                  onOrbit={orbit.addToOrbit}
                  onDeleted={recordDeleted}
                />
              )}

              {page === "coverage" && (
                <Coverage rules={rules} groups={groups} excluded={settings.excluded} onExclude={junk.exclude} />
              )}

              {page === "routine" && (
                <Routine
                  settings={settings}
                  rules={rules}
                  history={history}
                  update={setSettings}
                  onBackground={routine.setBackground}
                  backgroundError={routine.backgroundError}
                  storageError={storageError}
                  motion={motion}
                  onMotion={chooseMotion}
                />
              )}

              {page === "updates" && <Updates />}
            </Suspense>
          </div>
        </main>
      </div>

      <Orbit
        marks={orbitMarks}
        junk={scanned ? picked : []}
        eating={hole !== null}
        motion={motion}
        onUnmark={orbit.unmark}
        onUnpick={junk.unpick}
        queued={[...queued.values()]}
        onUnqueue={orbit.unqueue}
        onClear={() => {
          orbit.clear();
          junk.clearPicks();
        }}
        onSwallow={() => setConfirm(true)}
      />

      {palette && (
        <Suspense fallback={null}>
          <CommandPalette commands={commands} onClose={() => setPalette(false)} />
        </Suspense>
      )}

      <div
        className={`fixed top-20 left-1/2 -translate-x-1/2 z-50 flex w-max max-w-[calc(100vw-2rem)] items-center gap-3 rounded-2xl border border-slate-700/80 bg-slate-900/95 px-5 py-3 text-sm font-medium text-slate-100 shadow-2xl backdrop-blur-xl transition-all duration-300 ${
          notice ? "translate-y-0 opacity-100" : "pointer-events-none -translate-y-4 opacity-0"
        }`}
        role="status"
      >
        {notice && (
          <>
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400">
              <Icon name="check" size={14} />
            </span>
            <span>{notice}</span>
            {noticeAction && (
              <button
                type="button"
                onClick={() => {
                  setNotice("");
                  noticeAction.run();
                }}
                className="cursor-pointer rounded-lg border border-amber-400/40 px-2.5 py-1 text-xs font-semibold text-amber-200 hover:bg-amber-400/10"
              >
                {noticeAction.label}
              </button>
            )}
            <button
              type="button"
              aria-label="Dispensar aviso"
              onClick={() => setNotice("")}
              className="ml-2 cursor-pointer text-slate-400 hover:text-white"
            >
              <Icon name="close" size={15} />
            </button>
          </>
        )}
      </div>

      {confirm && (
        <ConfirmDialog
          amount={totalSize(picked) + otherSize}
          caches={picked.length}
          marks={{ count: orbitMarks.length + queuedOnly.length, size: otherSize }}
          trashOnly={queuedOnly.filter((q) => q.route !== "path").length}
          onPreview={() => {
            const scanId = junk.scanId.current;
            if (scanId === null) throw new Error("Analise novamente antes de simular.");
            const ids = picked.map((r) => r.id);
            return api.junkPreview(ids, junk.skipsFor(ids), scanId);
          }}
          onClose={() => setConfirm(false)}
          onConfirm={(destination) => {
            setConfirm(false);
            swallowOrbit(destination);
          }}
        />
      )}

      {hole && (
        <BlackHole
          sources={hole.sources}
          freed={hole.freed}
          trashed={hole.trashed}
          failed={hole.failed}
          reason={hole.reason}
          onDone={finish}
        />
      )}
    </div>
  );
}
