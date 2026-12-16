import { getVersion } from "@tauri-apps/api/app";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { useEffect, useState } from "react";
import Icon from "./Icon";
import PageHeading from "./PageHeading";

export default function Updates() {
  const [state, setState] = useState<"idle" | "checking" | "ready" | "downloading" | "uptodate" | "error">("idle");
  const [update, setUpdate] = useState<Update | null>(null);
  const [pct, setPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const [version, setVersion] = useState("");

  useEffect(() => {
    let live = true;
    getVersion().then(
      (v) => live && setVersion(v),
      () => live && setVersion(""),
    );
    return () => {
      live = false;
    };
  }, []);

  const checkForUpdates = async () => {
    setState("checking");
    setErrorMsg("");
    try {
      const found = await check({ timeout: 15000 });
      if (found?.available) {
        setUpdate(found);
        setState("ready");
      } else {
        setState("uptodate");
      }
    } catch (e) {
      setErrorMsg(String(e));
      setState("error");
    }
  };

  const install = async () => {
    if (!update) return;
    setState("downloading");
    setPct(0);
    let total = 0;
    let got = 0;
    try {
      await update.downloadAndInstall((ev) => {
        if (ev.event === "Started") total = ev.data.contentLength ?? 0;
        if (ev.event === "Progress") {
          got += ev.data.chunkLength;
          setPct(total > 0 ? Math.min(100, Math.round((got / total) * 100)) : 0);
        }
      });
      await relaunch();
    } catch (e) {
      setErrorMsg(String(e));
      setState("error");
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeading title="Uma origem. Tudo verificável." lead="Atualizações assinadas. Você escolhe quando instalar." />

      <section className="flex flex-col items-start gap-6 rounded-3xl border border-slate-800/80 bg-gradient-to-br from-slate-900/90 via-panel-deep to-slate-950 p-6 shadow-xl backdrop-blur-xl sm:p-8 md:flex-row md:items-center">
        <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-3xl border border-slate-700 bg-slate-800/80 text-amber-400 shadow-md">
          <Icon name="download" size={40} />
        </span>
        <div className="flex flex-1 flex-col">
          <span className="text-xs text-slate-400">{version ? `Versão instalada: ${version}` : "Faxina"}</span>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            {state === "checking"
              ? "Verificando se há atualizações…"
              : state === "ready"
                ? `Nova versão ${update?.version} disponível!`
                : state === "downloading"
                  ? `Baixando atualização (${pct}%)…`
                  : state === "uptodate"
                    ? "Você está usando a versão mais recente."
                    : state === "error"
                      ? "Não foi possível verificar atualizações."
                      : "Procure uma versão nova."}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">
            {state === "ready"
              ? update?.body || "Melhorias de desempenho, regras de limpeza atualizadas e correções de estabilidade."
              : state === "uptodate"
                ? "Nenhuma atualização pendente no momento. As assinaturas criptográficas garantem a integridade dos pacotes."
                : state === "error"
                  ? `Erro: ${errorMsg}. Verifique sua conexão com a internet.`
                  : "Cada pacote é assinado e verificado antes de instalar. Nada é instalado sem você pedir. Suas exclusões, rotina e histórico continuam."}
          </p>

          {state === "downloading" && (
            <div className="mt-4 flex w-full flex-col gap-1.5">
              <div
                role="progressbar"
                aria-label="Progresso do download da atualização"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct}
                className="h-3 w-full overflow-hidden rounded-full border border-slate-700 bg-slate-800"
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-400 transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="text-right font-mono text-xs text-amber-400">{pct}%</span>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-3">
            {state === "ready" ? (
              <button
                type="button"
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 px-6 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 hover:brightness-110 active:scale-[0.98]"
                onClick={install}
              >
                <Icon name="download" size={16} />
                <span>Baixar e instalar agora</span>
              </button>
            ) : (
              <button
                type="button"
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 px-6 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                disabled={state === "checking" || state === "downloading"}
                onClick={checkForUpdates}
              >
                <Icon name="refresh" size={16} />
                <span>
                  {state === "checking"
                    ? "Verificando…"
                    : state === "downloading"
                      ? "Baixando…"
                      : "Verificar atualizações"}
                </span>
              </button>
            )}
          </div>
          {state === "ready" && (
            <p className="mt-3 text-xs text-slate-400" role="status">
              Ao concluir o download, o aplicativo será reiniciado automaticamente.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
