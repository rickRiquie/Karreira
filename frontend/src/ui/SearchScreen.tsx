import { AlertTriangle, ArrowLeft, Check, CircleStop, Clock, Lock, RefreshCw, Search, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import type { Job, SearchRun } from "../types";
import { DEFAULT_SEARCH_SOURCES, DIRECT_SEARCH_SOURCES, formatElapsed, formatRelativeDate, SOURCE_LABELS } from "../utils";
import { CapyMascot } from "./CapyMascot";

interface SearchScreenProps {
  running: boolean;
  startedAt?: number | null;
  sources: string[];
  runs: SearchRun[];
  onBack: () => void;
  onRefresh: () => void;
  summary?: string;
  /** Busca web com IA (grounding) disponível: chave da Gemini API + Gemini como IA ativa. */
  geminiConfigured?: boolean;
  /** Por que a fonte Glassdoor & Indeed está bloqueada (texto visível, começa em minúscula). */
  groundingHint?: string;
  /** Algum provedor de IA pronto (health.ai_active); liga a análise das vagas. Padrão: geminiConfigured. */
  aiActive?: boolean;
  /** Rótulo do provedor ativo ("Claude", "Gemini"…). */
  aiLabel?: string;
  useAi?: boolean;
  onToggleAi?: (v: boolean) => void;
  onToggleSource?: (src: string) => void;
  onStartSearch?: () => void;
  /** Para a busca em andamento (POST /api/search/cancel). */
  onCancelSearch?: () => void;
  /** Cancelamento pedido e ainda em curso. */
  cancelling?: boolean;
  recentJobs?: Job[];
  onOpenJob?: (jobId: number) => void;
}

export function SearchScreen({
  running,
  startedAt = null,
  sources,
  runs,
  onBack,
  onRefresh,
  summary,
  geminiConfigured = false,
  groundingHint = "requer chave da Gemini API",
  aiActive,
  aiLabel,
  useAi = false,
  onToggleAi,
  onToggleSource,
  onStartSearch,
  onCancelSearch,
  cancelling = false,
  recentJobs = [],
  onOpenJob,
}: SearchScreenProps) {
  const aiOn = aiActive ?? geminiConfigured;
  const aiName = aiLabel?.trim() && aiLabel.trim().toLowerCase() !== "local" ? aiLabel.trim() : "Gemini";
  const last = runs[0] ?? null;
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [effectiveStart, setEffectiveStart] = useState<number>(() => startedAt ?? Date.now());

  // Atualiza relógio de segundos a 1 Hz apenas enquanto a busca está rodando (zero loop 60fps!)
  useEffect(() => {
    if (!running) return;
    const baseStart = startedAt ?? Date.now();
    setEffectiveStart(baseStart);
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, startedAt]);

  const activeSources = sources.length > 0 ? sources : [...DEFAULT_SEARCH_SOURCES];
  const elapsedText = formatElapsed(effectiveStart, nowMs);

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      {/* Cabeçalho do Radar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="k-press min-h-10 px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)]"
          >
            <ArrowLeft size={14} strokeWidth={1.9} aria-hidden="true" /> Voltar às vagas
          </button>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-[1.375rem] font-bold text-[var(--k-ink)] leading-tight m-0">
              {running ? "A capivara saiu para buscar vagas" : "Radar e histórico de buscas"}
            </h1>
            <p className="text-xs text-[var(--k-ink-muted)] mt-0.5 mb-0 truncate">
              {running
                ? summary ||
                  "A coleta continua em segundo plano se você voltar para a lista de vagas."
                : summary || "Escolha quais portais consultar e acompanhe o resultado de cada rodada."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            className="k-press min-h-10 px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)]"
          >
            <RefreshCw
              size={14}
              strokeWidth={1.85}
              aria-hidden="true"
              className={running ? "animate-spin" : ""}
            />
            Atualizar
          </button>
          {!running && onStartSearch && (
            <button
              type="button"
              onClick={onStartSearch}
              className="k-press min-h-10 px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)]"
            >
              <Search size={14} strokeWidth={1.9} aria-hidden="true" />
              Buscar agora
            </button>
          )}
          {running && onCancelSearch && (
            <button
              type="button"
              data-cancel-search
              onClick={onCancelSearch}
              disabled={cancelling}
              aria-describedby="k-cancel-search-status"
              className="k-press min-h-11 sm:min-h-10 px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-strong)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)] disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <CircleStop size={14} strokeWidth={1.9} aria-hidden="true" />
              {cancelling ? "Cancelando…" : "Cancelar busca"}
            </button>
          )}
          <span id="k-cancel-search-status" role="status" aria-live="polite" className="sr-only">
            {running && cancelling ? "Cancelando a busca. As vagas já coletadas ficam salvas." : ""}
          </span>
        </div>
      </div>

      {/* Painel de Coleta em Andamento (Telemetria Honesta + Compositor-Only) */}
      {running && (
        <section aria-label="Busca em andamento" className="space-y-4">
          <div className="k-panel p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-14 h-14 rounded-2xl bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)] p-1.5 flex items-center justify-center shrink-0">
                  <CapyMascot pose="searching" alt="Capivara correndo e farejando vagas com a lupa" size={44} />
                </div>
                <div>
                  <p className="text-sm font-bold text-[var(--k-ink)] m-0">
                    Consultando {activeSources.length}{" "}
                    {activeSources.length === 1 ? "plataforma" : "plataformas"} e aplicando filtros do perfil
                  </p>
                  <p className="text-xs text-[var(--k-ink-2)] m-0 mt-0.5">
                    {useAi && aiOn
                      ? `As vagas mais aderentes serão lidas pelo ${aiName} ao final da coleta.`
                      : "Pontuação calculada localmente pelas habilidades das suas trilhas."}
                  </p>
                </div>
              </div>

              <span
                aria-label={`Tempo decorrido: ${elapsedText}`}
                className="k-mono inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)] text-[var(--k-primary-text)]"
              >
                <Clock size={13} strokeWidth={1.9} aria-hidden="true" />
                {elapsedText}
              </span>
            </div>

            {/* Barra indeterminada leve apenas em transform (zero layout recalc por frame) */}
            <div
              role="progressbar"
              aria-label="Coleta em andamento"
              className="w-full h-2 rounded-full overflow-hidden bg-[var(--k-surface-2)] relative"
            >
              <div className="k-radar-sweep w-2/5 h-full rounded-full bg-[var(--k-primary-bright)]" />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-6 k-panel p-5 space-y-3">
              <h2 className="text-sm font-bold text-[var(--k-ink)] m-0">
                Fontes incluídas nesta busca
              </h2>
              <ul aria-label="Fontes desta busca" className="flex flex-wrap gap-2 list-none p-0 m-0">
                {activeSources.map((s) => {
                  const skipped = s === "gemini_search" && !geminiConfigured;
                  return (
                    <li
                      key={s}
                      data-source-skipped={skipped ? "true" : undefined}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)] ${
                        skipped ? "text-[var(--k-ink-muted)]" : "text-[var(--k-ink)]"
                      }`}
                    >
                      {skipped ? (
                        <Lock size={12} strokeWidth={1.9} aria-hidden="true" />
                      ) : (
                        <span className="k-pulse w-2 h-2 rounded-full bg-[var(--k-primary-bright)]" aria-hidden="true" />
                      )}
                      <span>{SOURCE_LABELS[s] || s}</span>
                      {skipped && <span className="font-normal">· pulada: {groundingHint}</span>}
                    </li>
                  );
                })}
              </ul>
              <p className="text-xs text-[var(--k-ink-muted)] m-0">
                O resumo consolidado aparece assim que todas as fontes selecionadas responderem.
              </p>
            </div>

            <div className="lg:col-span-6 k-panel p-5 space-y-3">
              <h2 className="text-sm font-bold text-[var(--k-ink)] m-0">
                Vagas já salvas antes desta rodada
              </h2>
              {recentJobs.length > 0 ? (
                <div className="space-y-2">
                  {recentJobs.slice(0, 4).map((j) => (
                    <button
                      key={j.id}
                      type="button"
                      onClick={() => onOpenJob?.(j.id)}
                      className="k-press w-full text-left flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)] hover:border-[var(--k-border-strong)] cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate text-[var(--k-ink)]">
                          {j.title}
                        </div>
                        <div className="text-[0.6875rem] mt-0.5 truncate text-[var(--k-ink-muted)]">
                          {j.company} · via {SOURCE_LABELS[j.source] || j.source}
                        </div>
                      </div>
                      <span className="k-mono px-2 py-1 rounded-lg text-xs font-bold shrink-0 bg-[var(--k-primary-soft)] text-[var(--k-primary-text)]">
                        {Math.round(j.match_score)}%
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="p-5 rounded-xl bg-[var(--k-surface-2)] border border-dashed border-[var(--k-border-control)] text-center text-xs text-[var(--k-ink-muted)]">
                  As novas vagas compatíveis entram automaticamente na lista quando a busca concluir.
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Configuração da próxima rodada quando parada */}
      {!running && onToggleSource && (
        <section aria-label="Configurar nova busca" className="k-panel p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[var(--k-ink)] m-0">
                Fontes da próxima busca
              </h2>
              <p className="text-xs text-[var(--k-ink-muted)] m-0 mt-0.5">
                Marque quais plataformas consultar na próxima rodada.
              </p>
            </div>
            {onToggleAi && (
              <button
                type="button"
                role="switch"
                aria-checked={useAi}
                disabled={!aiOn}
                onClick={() => onToggleAi(!useAi)}
                className={`k-press min-h-9 px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 border cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
                  useAi && aiOn
                    ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-primary-text)]"
                    : "bg-[var(--k-surface-2)] border-[var(--k-border-control)] text-[var(--k-ink-2)]"
                }`}
              >
                <Sparkles size={13} strokeWidth={1.9} aria-hidden="true" />
                {aiOn
                  ? useAi
                    ? `Leitura ${aiName} ativa`
                    : "Apenas filtro local"
                  : "IA não configurada"}
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {DIRECT_SEARCH_SOURCES.map((src) => {
              const active = sources.includes(src);
              return (
                <button
                  key={src}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onToggleSource(src)}
                  className={`k-press min-h-9 px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border ${
                    active
                      ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-primary-text)]"
                      : "bg-[var(--k-surface-2)] border-[var(--k-border-control)] text-[var(--k-ink-2)] hover:text-[var(--k-ink)]"
                  }`}
                >
                  {active && <Check size={13} strokeWidth={2.1} aria-hidden="true" />}
                  {SOURCE_LABELS[src] || src}
                </button>
              );
            })}
            {(() => {
              const active = geminiConfigured && sources.includes("gemini_search");
              return (
                <button
                  key="gemini_search"
                  type="button"
                  aria-pressed={active}
                  disabled={!geminiConfigured}
                  title={
                    geminiConfigured
                      ? "Buscar vagas indexadas do Glassdoor e Indeed via Gemini API"
                      : `Glassdoor e Indeed: ${groundingHint}`
                  }
                  onClick={() => onToggleSource("gemini_search")}
                  className={`k-press min-h-9 px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 border disabled:opacity-55 disabled:cursor-not-allowed ${
                    active
                      ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-primary-text)] cursor-pointer"
                      : "bg-[var(--k-surface-2)] border-[var(--k-border-control)] text-[var(--k-ink-2)] hover:text-[var(--k-ink)] cursor-pointer"
                  }`}
                >
                  {active ? (
                    <Check size={13} strokeWidth={2.1} aria-hidden="true" />
                  ) : (
                    <Sparkles size={13} strokeWidth={1.9} aria-hidden="true" />
                  )}
                  {SOURCE_LABELS.gemini_search}
                  {!geminiConfigured && (
                    <span className="font-normal" data-grounding-hint>
                      · {groundingHint}
                    </span>
                  )}
                </button>
              );
            })()}
          </div>
        </section>
      )}

      {/* Resumo da última busca */}
      {!running && last && (
        <section aria-label="Última busca" className="k-panel p-4 sm:p-5 space-y-2">
          <p className="text-xs sm:text-sm text-[var(--k-ink-2)] m-0">
            Última busca {formatRelativeDate(last.finished_at || last.started_at)}:{" "}
            <strong className="k-mono text-[var(--k-ink)]">{last.total_fetched}</strong> vagas lidas ·{" "}
            <span className="k-mono">{last.filtered_out}</span> descartadas pelos filtros ·{" "}
            <strong className="k-mono text-[var(--k-primary-text)]">
              {last.new_jobs} novas para você
            </strong>
          </p>
          {last.errors && last.errors.length > 0 && (
            <div className="px-3 py-2 rounded-xl bg-[var(--k-warm-soft)] text-xs text-[var(--k-warm-text)] space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle size={13} strokeWidth={2} aria-hidden="true" />
                <span>Avisos parciais na última coleta ({last.errors.length})</span>
              </div>
              <ul className="list-disc pl-4 m-0 space-y-0.5 text-[var(--k-ink-2)]">
                {last.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* Histórico de execuções */}
      <section aria-label="Buscas anteriores" className="k-panel overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--k-border-subtle)] flex items-center justify-between">
          <h2 className="text-base font-bold text-[var(--k-ink)] m-0">
            Buscas anteriores
          </h2>
          {runs.length > 0 && (
            <span className="k-mono text-xs text-[var(--k-ink-muted)]">{runs.length} registros</span>
          )}
        </div>

        {runs.length === 0 ? (
          <div className="p-10 flex flex-col items-center text-center gap-3">
            <CapyMascot pose="waving" size={84} />
            <p className="text-sm text-[var(--k-ink-muted)] m-0">
              Nenhuma busca feita ainda.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--k-border-subtle)]">
            {runs.map((r) => (
              <div key={r.id} className="px-5 py-3.5 space-y-1.5 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-12 gap-2 sm:gap-3 items-center">
                  <div className="col-span-2 sm:col-span-6 min-w-0">
                    <strong className="text-sm text-[var(--k-ink)] block">
                      {formatRelativeDate(r.started_at)}
                    </strong>
                    <span className="text-[var(--k-ink-muted)] truncate block">
                      {r.sources.map((s) => SOURCE_LABELS[s] || s).join(", ")}
                    </span>
                  </div>
                  <span className="sm:col-span-2 text-[var(--k-ink-2)]">
                    <strong className="k-mono text-[var(--k-ink)]">{r.total_fetched}</strong> lidas
                  </span>
                  <span className="sm:col-span-2 text-[var(--k-ink-2)]">
                    <strong className="k-mono text-[var(--k-primary-text)]">{r.new_jobs}</strong> novas
                  </span>
                  <span className="sm:col-span-2 text-[var(--k-ink-2)]">
                    <strong className="k-mono text-[var(--k-ink)]">{r.ai_analyzed}</strong> pela IA
                  </span>
                </div>

                {r.errors && r.errors.length > 0 && (
                  <p className="text-[0.6875rem] text-[var(--k-warm-text)] m-0 flex items-center gap-1.5">
                    <AlertTriangle size={12} strokeWidth={2} aria-hidden="true" className="shrink-0" />
                    <span className="truncate">{r.errors.join(" · ")}</span>
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
