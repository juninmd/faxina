import { useCallback, useEffect, useRef, useState } from "react";
import { api, type BigFile, type DeleteReport } from "../lib/api";
import { formatAge, formatBytes, formatCount } from "../lib/format";
import { kindColor } from "../lib/kinds";
import type { OrbitItem } from "../lib/orbit";
import { onlyListed, withoutGone } from "../lib/pending";
import OrbitButton from "./OrbitButton";
import type { Swallow } from "./types";

const AGES = [3, 6, 12];
const DEFAULT_AGE = 6;

/**
 * Installers, disk images and archives left in Downloads for months. They are the user's files,
 * so nothing starts ticked and removal goes through `delete_paths` (and its guard) to the trash.
 */
export default function ForgottenDownloads({
  swallow,
  onDeleted,
  onOrbit,
  onRemoved,
}: {
  swallow: Swallow;
  onDeleted: (r: DeleteReport) => void;
  onOrbit?: (items: OrbitItem[]) => void;
  onRemoved: () => void | Promise<void>;
}) {
  const [months, setMonths] = useState(DEFAULT_AGE);
  const [files, setFiles] = useState<BigFile[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");

  // A reply for an age the user already left must not replace the current list.
  const loads = useRef(0);
  const load = useCallback(async (age: number) => {
    const mine = ++loads.current;
    setError("");
    try {
      const found = await api.forgottenDownloads(age);
      if (mine !== loads.current) return;
      setFiles(found);
      setPicked((p) =>
        onlyListed(
          p,
          found.map((f) => f.path),
        ),
      );
    } catch (e) {
      if (mine === loads.current) setError(String(e));
    }
  }, []);

  useEffect(() => {
    load(months);
  }, [load, months]);

  // Nothing to say before the first answer, or when the scan does not cover Downloads (or nothing
  // there is old) at the default age; once the user changes the age, an empty list says so.
  if (!error && (files === null || (files.length === 0 && months === DEFAULT_AGE))) return null;

  const total = (files ?? []).reduce((s, f) => s + f.size, 0);
  const chosen = (files ?? []).filter((f) => picked.has(f.path));
  const chosenSize = chosen.reduce((s, f) => s + f.size, 0);
  const toggle = (path: string) =>
    setPicked((p) => {
      const n = new Set(p);
      n.has(path) ? n.delete(path) : n.add(path);
      return n;
    });

  const toOrbit = () => {
    onOrbit?.(
      chosen.map((f) => ({
        path: f.path,
        name: f.name,
        size: f.size,
        color: kindColor(f.kind),
        route: "path",
        source: "Downloads",
      })),
    );
    setPicked(new Set());
  };

  const remove = () => {
    const paths = chosen.map((f) => f.path);
    swallow(
      paths,
      async () => {
        const r = await api.deletePaths(paths, false);
        const gone = new Set(r.deleted);
        setFiles((f) => (f ?? []).filter((x) => !gone.has(x.path)));
        setPicked((p) => withoutGone(p, gone));
        onDeleted(r);
        // Always the trash here: the space comes back once it is emptied.
        return { freed: r.freed, trashed: r.freed, failed: r.failed.length, reason: r.failed[0]?.error };
      },
      onRemoved,
    );
  };

  return (
    <section
      aria-labelledby="forgotten-downloads"
      className="flex flex-col gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/60 p-5 shadow-lg"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="forgotten-downloads" className="text-base font-bold text-white">
            Esquecidos em Downloads
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Instaladores, imagens de disco e compactados parados. Nada vem marcado: são seus arquivos.
          </p>
        </div>
        <fieldset className="m-0 flex flex-wrap gap-2 border-0 p-0" aria-label="Parados há">
          {AGES.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={m === months}
              onClick={() => setMonths(m)}
              className={`cursor-pointer rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                m === months
                  ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                  : "border-slate-700 bg-slate-800/70 text-slate-300 hover:bg-slate-750"
              }`}
            >
              {m}+ meses
            </button>
          ))}
        </fieldset>
      </div>

      {error && (
        <p role="alert" className="text-xs text-rose-300">
          {error}
        </p>
      )}
      {files?.length === 0 && <p className="text-xs text-slate-400">Nada parado em Downloads há {months}+ meses.</p>}

      <ul className="flex flex-col gap-2">
        {(files ?? []).map((f) => (
          <li key={f.path}>
            <label
              data-path={f.path}
              data-color={kindColor(f.kind)}
              className="group flex cursor-pointer items-center gap-3 rounded-xl border border-slate-800/70 bg-slate-950/40 p-3 hover:border-slate-700"
            >
              <input
                type="checkbox"
                checked={picked.has(f.path)}
                onChange={() => toggle(f.path)}
                className="h-4 w-4 cursor-pointer accent-amber-500"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-white">{f.name}</span>
                <span className="block truncate font-mono text-[11px] text-slate-400" title={f.path}>
                  {f.path}
                </span>
              </span>
              <span className="shrink-0 text-xs text-slate-400">{formatAge(f.modified)}</span>
              <span className="shrink-0 font-mono text-sm font-bold text-amber-400">{formatBytes(f.size)}</span>
            </label>
          </li>
        ))}
      </ul>

      {!!files?.length && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-slate-400">
            {formatCount(files.length)} {files.length === 1 ? "arquivo" : "arquivos"} · {formatBytes(total)} no total
          </span>
          {!!chosen.length && (
            <div className="flex flex-wrap items-center gap-2">
              {onOrbit && <OrbitButton count={chosen.length} onClick={toOrbit} />}
              <button
                type="button"
                onClick={remove}
                className="cursor-pointer rounded-xl bg-gradient-to-r from-rose-500 to-rose-600 px-4 py-2 text-xs font-bold text-white hover:brightness-110"
              >
                Mandar {formatCount(chosen.length)} para a Lixeira ({formatBytes(chosenSize)})
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
