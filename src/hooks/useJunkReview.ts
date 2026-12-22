import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { mergeRulesWithScan, type Rule, recommended, type Settings, skipPairs, withoutSkipped } from "../domain";
import { api } from "../lib/api";
import { flyToOrbit } from "../lib/fly";
import { GROUP_ORDER } from "../lib/grouping";
import { pendingSelection } from "../lib/pending";

interface Deps {
  settings: Settings;
  setSettings: (s: Settings) => void;
  setNotice: (text: string) => void;
}

/** The cache review: the analysis, what is picked for the Órbita and which locations were left out. */
export function useJunkReview({ settings, setSettings, setNotice }: Deps) {
  const [rules, setRules] = useState<Rule[]>(() => mergeRulesWithScan([]));
  const [groups, setGroups] = useState<string[]>(GROUP_ORDER);
  const [scanned, setScanned] = useState(false);
  const [loading, setLoading] = useState(false);
  const [scanError, setScanError] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  /** Locations the review left out, per cache id. They belong to one scan. */
  const [leftOut, setLeftOut] = useState<Record<string, string[]>>({});
  const [detail, setDetail] = useState<Rule>(() => rules[0]);
  /** Folders the running analysis has looked at, so a long one visibly moves. */
  const [folders, setFolders] = useState(0);

  useEffect(() => {
    const un = listen<{ folders: number }>("junk-progress", (e) => setFolders(e.payload.folders));
    return () => {
      un.then((f) => f());
    };
  }, []);

  // Read through a ref so changing a setting does not re-run the whole junk scan.
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Each analysis takes a ticket; cancelling takes a new one, so the abandoned result is dropped.
  const ticket = useRef(0);
  const scanId = useRef<number | null>(null);
  // `quiet` keeps the notice of a just-finished cleanup on screen; it is only passed by that path.
  const load = useCallback(
    async (opts?: { quiet?: boolean }) => {
      const mine = ++ticket.current;
      setLoading(true);
      setScanError(false);
      setFolders(0);
      try {
        const { items, scanId: id, groups: scannedGroups } = await api.junkScan();
        if (mine !== ticket.current) return;
        scanId.current = id;
        if (scannedGroups?.length) setGroups(scannedGroups);
        const merged = mergeRulesWithScan(items);
        setRules(merged);
        setScanned(true);
        const rec = recommended(merged, settingsRef.current).map((r) => r.id);
        // The re-scan after a cleanup keeps what is still pending (a locked file held it back).
        if (opts?.quiet) {
          setSelected((prev) => pendingSelection(prev, merged));
        } else {
          setSelected(rec);
          setLeftOut({});
        }
        const firstActive = merged.find((r) => r.size > 0 && !r.blocked) || merged[0];
        setDetail(firstActive);
        if (opts?.quiet !== true) {
          setNotice(
            rec.length
              ? "Análise concluída. Revise os itens para liberar espaço."
              : "Análise concluída: nada recomendado para limpar.",
          );
        }
      } catch {
        if (mine === ticket.current) setScanError(true);
      } finally {
        if (mine === ticket.current) setLoading(false);
      }
    },
    [setNotice],
  );

  useEffect(() => {
    load();
  }, [load]);

  const cancel = () => {
    ticket.current += 1;
    setLoading(false);
    // Without this the backend kept walking every drive after "Cancelar análise". Its result is
    // already dropped by the ticket, so a failed stop only costs background work.
    api.cancelJunkScan().catch(() => {});
  };

  const picked = useMemo(
    () =>
      rules
        .filter((r) => selected.includes(r.id) && !r.blocked && !settings.excluded.includes(r.id))
        .map((r) => withoutSkipped(r, leftOut[r.id]))
        .filter((r): r is Rule => r !== null),
    [rules, selected, settings.excluded, leftOut],
  );

  const exclude = (id: string) => {
    const wasExcluded = settings.excluded.includes(id);
    const updated = wasExcluded ? settings.excluded.filter((x) => x !== id) : [...settings.excluded, id];
    setSettings({ ...settings, excluded: updated });
    setSelected((s) => s.filter((x) => x !== id));
    setNotice(
      wasExcluded
        ? "Exclusão removida. O item volta a ser considerado."
        : "Item excluído das próximas limpezas recomendadas.",
    );
  };

  const toggleRule = (id: string) => {
    if (picked.some((r) => r.id === id)) {
      setSelected((s) => s.filter((x) => x !== id));
      return;
    }
    flyToOrbit("#ffae4a");
    setSelected((s) => (s.includes(id) ? s : [...s, id]));
    // Ticking the whole item again brings back every location left out before.
    setLeftOut(({ [id]: _, ...rest }) => rest);
  };

  /** Ticks or unticks one location of a cache; ticking one of an unpicked cache picks only it. */
  const toggleLocation = (id: string, path: string) => {
    const rule = rules.find((r) => r.id === id);
    const all = rule?.locations?.map((l) => l.path) ?? [];
    if (!picked.some((r) => r.id === id)) {
      flyToOrbit("#ffae4a");
      setSelected((s) => (s.includes(id) ? s : [...s, id]));
      setLeftOut((prev) => ({ ...prev, [id]: all.filter((p) => p !== path) }));
      return;
    }
    setLeftOut((prev) => {
      const cur = prev[id] ?? [];
      const next = cur.includes(path) ? cur.filter((p) => p !== path) : [...cur, path];
      return { ...prev, [id]: next };
    });
  };

  /** Selects or clears a batch (one category header) in a single state update. */
  const selectRules = (ids: string[], select: boolean) => {
    if (!ids.length) return;
    const wanted = new Set(ids);
    if (select) {
      flyToOrbit("#ffae4a");
      setSelected((s) => [...new Set([...s, ...ids])]);
      // Selecting the whole item again brings back every location left out before.
      setLeftOut((prev) => {
        const next = { ...prev };
        for (const id of ids) delete next[id];
        return next;
      });
      return;
    }
    setSelected((s) => s.filter((id) => !wanted.has(id)));
  };

  const recommendedIds = recommended(rules, settings).map((r) => r.id);
  /** Every recommended cache already sits in the Órbita (the analysis puts them there itself). */
  const recommendedQueued = recommendedIds.length > 0 && recommendedIds.every((id) => selected.includes(id));

  const orbitRecommended = () => {
    if (recommendedIds.some((id) => !selected.includes(id))) flyToOrbit("#ffae4a");
    setSelected((s) => [...new Set([...s, ...recommendedIds])]);
  };

  const unpick = (id: string) => setSelected((s) => s.filter((x) => x !== id));
  const clearPicks = () => {
    setSelected([]);
    setLeftOut({});
  };

  /** The skip pairs `junk_clean`/`junk_preview` take for `ids`. */
  const skipsFor = (ids: string[]) => skipPairs(ids, leftOut);

  return {
    rules,
    groups,
    scanned,
    loading,
    folders,
    scanError,
    selected,
    leftOut,
    detail,
    setDetail,
    scanId,
    load,
    cancel,
    picked,
    exclude,
    toggleRule,
    toggleLocation,
    selectRules,
    orbitRecommended,
    recommendedQueued,
    unpick,
    clearPicks,
    skipsFor,
  };
}
