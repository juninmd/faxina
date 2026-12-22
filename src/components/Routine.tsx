import { nextCleanup, type Report, type Rule, ruleOwner, type Settings } from "../domain";
import { countOf } from "../lib/format";
import { LOW_DISK_LIMITS } from "../lib/lowDisk";
import { MOTION_LABELS, type MotionPref } from "../lib/motion";
import Icon from "./Icon";
import PageHeading from "./PageHeading";

const MOTION_PREFS: MotionPref[] = ["system", "always", "never"];

const DATE = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "long", hour: "2-digit", minute: "2-digit" });

export default function Routine({
  settings,
  rules,
  history,
  update,
  onBackground,
  backgroundError,
  storageError,
  motion,
  onMotion,
}: {
  settings: Settings;
  rules: Rule[];
  history: Report[];
  update: (s: Settings) => void;
  onBackground: (on: boolean) => void | Promise<void>;
  backgroundError: string;
  storageError: boolean;
  motion: MotionPref;
  onMotion: (p: MotionPref) => void;
}) {
  const next = nextCleanup(settings, history);
  return (
    <div className="flex flex-col gap-6">
      <PageHeading
        title="Uma rotina do seu jeito."
        lead="Suas preferências ficam salvas neste computador."
        action={
          storageError && (
            <span className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-300">
              <Icon name="file" size={15} />
              <span>Não foi possível salvar</span>
            </span>
          )
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="flex flex-col gap-5 rounded-2xl border border-slate-800/80 bg-slate-900/60 p-6 shadow-lg backdrop-blur-md lg:col-span-7">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800/60">
            <h2 className="text-base font-bold text-white">Planejar uma limpeza</h2>
            <span className="text-amber-400">
              <Icon name="clock" size={20} />
            </span>
          </div>

          <RoutineSwitch
            title="Lembrete de limpeza"
            hint="Avisar quando o intervalo escolhido passar desde a sua última limpeza registrada."
            label="Ativar lembrete de limpeza"
            checked={settings.schedule}
            onChange={(on) => update({ ...settings, schedule: on })}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-slate-300">
              <span>Frequência</span>
              <select
                id="routine-frequency"
                aria-label="Frequência do lembrete"
                disabled={!settings.schedule}
                value={settings.frequency}
                onChange={(e) => update({ ...settings, frequency: e.target.value })}
                className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-200 outline-none focus:border-amber-500 disabled:opacity-50"
              >
                <option>Semanal</option>
                <option>Mensal</option>
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-slate-300">
              <span>Horário</span>
              <input
                id="routine-time"
                aria-label="Horário do lembrete"
                type="time"
                disabled={!settings.schedule}
                value={settings.time}
                onChange={(e) => {
                  if (e.target.value) update({ ...settings, time: e.target.value });
                }}
                className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-200 outline-none focus:border-amber-500 disabled:opacity-50"
              />
            </label>
          </div>

          <RoutineSwitch
            title="Avisar na tela inicial"
            hint="Mostrar o lembrete na visão geral quando a rotina estiver na hora de revisar."
            label="Avisar na tela inicial"
            checked={settings.reminder}
            onChange={(on) => update({ ...settings, reminder: on })}
          />

          <label className="flex flex-col gap-1.5 text-xs font-semibold text-slate-300">
            <span>Disco quase cheio</span>
            <select
              id="routine-low-disk"
              aria-label="Avisar quando um disco ficar com pouco espaço"
              value={settings.lowDisk}
              onChange={(e) => update({ ...settings, lowDisk: Number(e.target.value) })}
              className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-200 outline-none focus:border-amber-500"
            >
              {LOW_DISK_LIMITS.map((n) => (
                <option key={n} value={n}>
                  {n ? `Avisar quando sobrar menos de ${n}%` : "Não avisar"}
                </option>
              ))}
            </select>
            <span className="font-normal text-slate-400">
              Uma notificação quando um disco cruza o limite; volta a avisar só depois que ele se recuperar.
            </span>
          </label>

          <RoutineSwitch
            title="Avisar mesmo com o Faxina fechado"
            hint="Abre com o sistema, fica na bandeja e manda as notificações da rotina e do disco quase cheio. Só mede: nada é apagado sem você."
            label="Avisar mesmo com o Faxina fechado"
            checked={settings.background}
            disabled={!settings.background && !settings.schedule && !settings.lowDisk}
            onChange={(on) => void onBackground(on)}
          />
          {backgroundError && (
            <p role="alert" className="text-xs text-rose-300">
              {backgroundError}
            </p>
          )}

          <div className="flex items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs leading-relaxed text-amber-200">
            <Icon name="clock" size={18} />
            <span>
              {!settings.schedule ? (
                "Lembrete desativado."
              ) : (
                <>
                  {next
                    ? `Próximo lembrete: ${DATE.format(next)}. `
                    : "O primeiro lembrete será agendado após a sua próxima limpeza. "}
                  {settings.background
                    ? "Com o Faxina fechado, a notificação chega no horário escolhido."
                    : settings.reminder
                      ? "Sem o aviso com o app fechado, o lembrete aparece quando você abrir o Faxina depois do horário."
                      : "Os dois avisos estão desligados: ligue um deles para ser lembrado."}
                </>
              )}
            </span>
          </div>
        </section>

        <section className="flex flex-col gap-4 rounded-2xl border border-slate-800/80 bg-slate-900/60 p-6 lg:col-span-5 lg:self-start">
          <div>
            <h2 className="text-base font-bold text-white">Animações</h2>
            <p className="mt-1 text-xs text-slate-400">
              O buraco negro e as transições. "Sistema" segue a preferência de movimento do computador.
            </p>
          </div>
          <div role="radiogroup" aria-label="Animações" className="seg w-fit">
            {MOTION_PREFS.map((p) => (
              <label key={p} className={motion === p ? "seg-item seg-on" : "seg-item"}>
                <input
                  type="radio"
                  name="motion"
                  className="sr-only"
                  checked={motion === p}
                  onChange={() => onMotion(p)}
                />
                <span className="capitalize">{MOTION_LABELS[p]}</span>
              </label>
            ))}
          </div>
        </section>
      </div>

      <section className="flex flex-col gap-4 rounded-2xl border border-slate-800/80 bg-slate-900/60 p-6 shadow-lg backdrop-blur-md">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800/60">
          <div>
            <h2 className="text-base font-bold text-white">Suas exclusões</h2>
            <p className="text-xs text-slate-400">Estes itens ficam fora da seleção recomendada.</p>
          </div>
          <span className="rounded-full border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-300">
            {countOf(settings.excluded.length, "item", "itens")}
          </span>
        </div>

        {settings.excluded.length ? (
          <div className="flex flex-col gap-2">
            {settings.excluded.map((id) => {
              const r = rules.find((rule) => rule.id === id);
              return (
                <div
                  key={id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/70 bg-slate-950/40 p-3 transition-colors hover:border-slate-700"
                >
                  <span className="flex flex-col min-w-0">
                    <strong className="text-sm font-semibold text-white">
                      {r ? `${ruleOwner(r)} · ${r.name}` : id}
                    </strong>
                    {r && <code className="mt-0.5 font-mono text-xs text-slate-400 break-all">{r.path}</code>}
                  </span>
                  <button
                    type="button"
                    className="cursor-pointer text-xs font-semibold text-rose-400 hover:text-rose-300"
                    onClick={() => update({ ...settings, excluded: settings.excluded.filter((x) => x !== id) })}
                  >
                    Remover exclusão
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-400">
            Você ainda não excluiu nenhum item. Adicione exclusões em Limpar › Caches ou em Ajustes › Aplicativos.
          </p>
        )}
      </section>
    </div>
  );
}

function RoutineSwitch({
  title,
  hint,
  label,
  checked,
  disabled = false,
  onChange,
}: {
  title: string;
  hint: string;
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-800/70 bg-slate-950/40 p-4">
      <div className="flex flex-col">
        <strong className="text-sm font-semibold text-white">{title}</strong>
        <p className="text-xs text-slate-400 mt-0.5">{hint}</p>
      </div>
      <label
        className={`relative inline-flex items-center ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
      >
        <input
          type="checkbox"
          role="switch"
          aria-checked={checked}
          aria-label={label}
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="peer sr-only"
        />
        <div className="peer h-6 w-11 rounded-full bg-slate-700 peer-checked:bg-amber-500 peer-focus-visible:ring-2 peer-focus-visible:ring-amber-500 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-slate-900 after:absolute after:top-[2px] after:left-[2px] after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-all after:content-[''] peer-checked:after:translate-x-full peer-checked:after:border-white" />
      </label>
    </div>
  );
}
