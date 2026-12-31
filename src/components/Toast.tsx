import type { useNotice } from "../hooks/useNotice";
import Icon from "./Icon";

/** The one status line of the window. It floats above the panels' bottom bars, never over a page title. */
export default function Toast({ notice, action, tone, setNotice }: ReturnType<typeof useNotice>) {
  const failed = tone === "error";
  return (
    <div
      className={`fixed bottom-36 left-1/2 z-50 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-2xl border border-slate-700/80 bg-slate-900/95 px-5 py-3 text-sm font-medium text-slate-100 shadow-2xl backdrop-blur-xl transition-all duration-300 ${
        notice ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-4 opacity-0"
      }`}
      role={failed ? "alert" : "status"}
      aria-live={failed ? "assertive" : "polite"}
    >
      {notice && (
        <>
          <span
            data-tone={tone}
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
              failed ? "bg-rose-500/20 text-rose-300" : "bg-emerald-500/20 text-emerald-400"
            }`}
          >
            <Icon name={failed ? "close" : "check"} size={14} />
          </span>
          <span>{notice}</span>
          {action && (
            <button
              type="button"
              onClick={() => {
                setNotice("");
                action.run();
              }}
              className="cursor-pointer rounded-lg border border-amber-400/40 px-2.5 py-1 text-xs font-semibold text-amber-200 hover:bg-amber-400/10"
            >
              {action.label}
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
  );
}
