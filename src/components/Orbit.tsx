import { useEffect, useRef, useState } from "react";
import { type Rule, ruleOwner } from "../domain";
import { countOf, formatBytes } from "../lib/format";
import { kindColor } from "../lib/kinds";
import type { Mark } from "../lib/marks";
import type { MotionPref } from "../lib/motion";
import { groupBySource, type OrbitItem, queuedOutsideMarks } from "../lib/orbit";
import CountUp from "./CountUp";
import HoleCanvas from "./HoleCanvas";
import Icon from "./Icon";

const GB = 1024 ** 3;
const JUNK_COLOR = "#ffae4a";
/** Mirrors the breakpoint in orbit.css where the tray stops being a sliding drawer. */
const DOCKED = "(min-width: 1280px)";

function useDocked() {
  const [docked, setDocked] = useState(() => window.matchMedia(DOCKED).matches);
  useEffect(() => {
    const mq = window.matchMedia(DOCKED);
    const on = () => setDocked(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return docked;
}

/**
 * The Órbita: one tray for everything waiting to leave the disk, from any space. Map marks and
 * cache categories sit side by side; "Engolir" opens the single confirmation for all of them.
 */
export default function Orbit({
  marks,
  queued,
  junk,
  eating,
  motion,
  onUnmark,
  onUnqueue,
  onUnpick,
  onClear,
  onSwallow,
}: {
  marks: Mark[];
  queued: OrbitItem[];
  junk: Rule[];
  eating: boolean;
  motion: MotionPref;
  onUnmark: (path: string) => void;
  onUnqueue: (path: string) => void;
  onUnpick: (id: string) => void;
  onClear: () => void;
  onSwallow: () => void;
}) {
  const [open, setOpen] = useState(false);
  const docked = useDocked();
  const fab = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const tray = useRef<HTMLElement>(null);
  const wasOpen = useRef(false);
  // The drawer takes focus when it slides in and hands it back to its button when it leaves.
  useEffect(() => {
    if (open) close.current?.focus();
    else if (wasOpen.current) {
      // Only when focus was in the drawer (or fell to the page with it), never away from a dialog.
      const at = document.activeElement;
      if (!at || at === document.body || tray.current?.contains(at)) fab.current?.focus();
    }
    wasOpen.current = open;
  }, [open]);
  const panelItems = queuedOutsideMarks(
    queued,
    marks.map((m) => m.path),
  );
  const count = marks.length + panelItems.length + junk.length;
  const total =
    marks.reduce((s, m) => s + m.size, 0) +
    panelItems.reduce((s, q) => s + q.size, 0) +
    junk.reduce((s, r) => s + r.size, 0);
  const [pulse, setPulse] = useState(0);
  const last = useRef(count);
  useEffect(() => {
    if (count > last.current) setPulse((p) => p + 1);
    last.current = count;
  }, [count]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        ref={fab}
        className="orbit-fab"
        onClick={() => setOpen(true)}
        data-orbit-target={open ? undefined : ""}
        aria-label={`Abrir Órbita: ${countOf(count, "item", "itens")}, ${formatBytes(total)}`}
      >
        <span className="orbit-fab-hole" aria-hidden="true" />
        <span className="orbit-fab-label">Órbita</span>
        <span className="font-mono text-sm font-semibold">{formatBytes(total)}</span>
        {count > 0 && <span className="rail-badge static">{count}</span>}
      </button>
      {open && (
        <button type="button" className="orbit-scrim" aria-label="Fechar Órbita" onClick={() => setOpen(false)} />
      )}
      {/* A drawer slid out of view keeps its controls out of the Tab order too. */}
      <aside ref={tray} aria-label="Órbita" className={`orbit-tray ${open ? "is-open" : ""}`} inert={!docked && !open}>
        <div className="relative h-48 shrink-0 overflow-hidden border-b border-slate-800" data-orbit-target="">
          <HoleCanvas mass={Math.min(1, total / (60 * GB))} pulse={pulse} eating={eating} motion={motion} />
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-transparent"
            aria-hidden="true"
          />
          <div className="absolute top-3 left-4">
            <h2 className="text-lg font-semibold text-white">Órbita</h2>
            <p className="text-xs text-slate-400">
              {count ? `${countOf(count, "item", "itens")} esperando` : "nada marcado ainda"}
            </p>
          </div>
          <button
            ref={close}
            type="button"
            className="orbit-close absolute top-3 right-3 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Fechar Órbita"
            onClick={() => setOpen(false)}
          >
            <Icon name="close" size={16} />
          </button>
          <div className="absolute right-4 bottom-2.5 font-display text-2xl font-extrabold tracking-tight text-white tabular-nums drop-shadow">
            <CountUp value={total} format={formatBytes} />
          </div>
        </div>

        {/* Rows slide in from the right; clipping x keeps that entrance from adding a horizontal scrollbar. */}
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-x-hidden overflow-y-auto p-3">
          {!count && (
            <div className="rounded-2xl border border-dashed border-slate-700 p-6 text-center text-sm leading-relaxed text-slate-400">
              Marque pastas no <strong className="text-slate-200">Mapa</strong>, caches em{" "}
              <strong className="text-slate-200">Limpar</strong> ou use "Pôr na Órbita" nos outros painéis. Tudo espera
              aqui até você decidir.
            </div>
          )}
          {junk.length > 0 && (
            <Group title="Caches" total={junk.reduce((s, r) => s + r.size, 0)}>
              {junk.map((r) => (
                <Row
                  key={r.id}
                  dataPath={`junk:${r.id}`}
                  color={JUNK_COLOR}
                  name={r.name}
                  sub={ruleOwner(r)}
                  size={r.size}
                  onRemove={() => onUnpick(r.id)}
                />
              ))}
            </Group>
          )}
          {marks.length > 0 && (
            <Group title="Do mapa" total={marks.reduce((s, m) => s + m.size, 0)}>
              {marks.map((m) => (
                <Row
                  key={m.path}
                  dataPath={m.path}
                  color={kindColor(m.kind)}
                  name={m.name}
                  sub={m.path}
                  size={m.size}
                  onRemove={() => onUnmark(m.path)}
                />
              ))}
            </Group>
          )}
          {groupBySource(panelItems).map(([source, items]) => (
            <Group key={source} title={source} total={items.reduce((s, q) => s + q.size, 0)}>
              {items.map((q) => (
                <Row
                  key={q.path}
                  dataPath={q.path}
                  color={q.color}
                  name={q.name}
                  sub={q.path}
                  size={q.size}
                  onRemove={() => onUnqueue(q.path)}
                />
              ))}
            </Group>
          ))}
        </div>

        <div className="grid gap-2 border-t border-slate-800 p-3">
          <p className="flex items-center gap-2 text-2xs text-slate-400">
            <Icon name="shield" size={14} />
            <span>Lixeira por padrão · confirmação antes de limpar.</span>
          </p>
          <div className="grid grid-cols-[auto_1fr] gap-2">
            {/* Not "Esvaziar": the trash card's "Esvaziar" sits on the same screen and deletes for good. */}
            <button type="button" className="btn" disabled={!count} onClick={onClear} aria-label="Tirar tudo da Órbita">
              Tirar tudo
            </button>
            <button type="button" className="btn btn-hot" disabled={!count} onClick={onSwallow}>
              Engolir {count > 0 && formatBytes(total)}
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}

function Group({ title, total, children }: { title: string; total: number; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="flex justify-between px-1 text-xs font-semibold text-slate-400">
        <span>{title}</span>
        <span className="font-mono">{formatBytes(total)}</span>
      </h3>
      {children}
    </section>
  );
}

function Row({
  dataPath,
  color,
  name,
  sub,
  size,
  onRemove,
}: {
  dataPath: string;
  color: string;
  name: string;
  sub: string;
  size: number;
  onRemove: () => void;
}) {
  return (
    <div className="orbit-row" data-path={dataPath} data-color={color} title={sub}>
      <i style={{ background: color }} />
      <span className="min-w-0">
        <span className="block truncate text-slate-100">{name}</span>
        <span className="block truncate font-mono text-2xs text-slate-400">{sub}</span>
      </span>
      <span className="font-mono text-2xs text-slate-300">{formatBytes(size)}</span>
      <button type="button" aria-label={`Tirar ${name} da Órbita`} onClick={onRemove}>
        <Icon name="close" size={13} />
      </button>
    </div>
  );
}
