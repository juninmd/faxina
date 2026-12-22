import { useCallback, useEffect, useRef, useState } from "react";
import { useFilePicks } from "../hooks/useFilePicks";
import { api, type BigFile, type DeleteReport } from "../lib/api";
import { countOf, formatBytes } from "../lib/format";
import type { OrbitItem } from "../lib/orbit";
import { onlyListed } from "../lib/pending";
import FileRow from "./FileRow";
import FilterChip from "./FilterChip";
import PickActions from "./PickActions";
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
  const [error, setError] = useState("");
  const picks = useFilePicks({
    files,
    source: "Downloads",
    swallow,
    onGone: (gone) => setFiles((f) => (f ?? []).filter((x) => !gone.has(x.path))),
    onDeleted,
    onOrbit,
    after: onRemoved,
  });
  const { picked, setPicked } = picks;

  // A reply for an age the user already left must not replace the current list.
  const loads = useRef(0);
  const load = useCallback(
    async (age: number) => {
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
    },
    [setPicked],
  );

  useEffect(() => {
    load(months);
  }, [load, months]);

  // Nothing to say before the first answer, or when the scan does not cover Downloads (or nothing
  // there is old) at the default age; once the user changes the age, an empty list says so.
  if (!error && (files === null || (files.length === 0 && months === DEFAULT_AGE))) return null;

  const total = (files ?? []).reduce((s, f) => s + f.size, 0);
  const order = (files ?? []).map((f) => f.path);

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
            <FilterChip key={m} pressed={m === months} onClick={() => setMonths(m)}>
              {m}+ meses
            </FilterChip>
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
          <FileRow
            key={f.path}
            file={f}
            checked={picked.has(f.path)}
            onToggle={(shift) => picks.toggle(f.path, shift ? order : undefined)}
          />
        ))}
      </ul>

      {!!files?.length && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-slate-400">
            {countOf(files.length, "arquivo", "arquivos")} · {formatBytes(total)} no total
          </span>
          <PickActions count={picks.count} size={picks.size} onOrbit={picks.toOrbit} onRemove={picks.remove} />
        </div>
      )}
    </section>
  );
}
