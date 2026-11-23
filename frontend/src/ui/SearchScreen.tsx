import { motion } from "framer-motion";
import { ArrowLeft, Check, RefreshCw, Search, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Job, SearchRun } from "../types";
import { DIRECT_SEARCH_SOURCES, formatRelativeDate, SOURCE_LABELS } from "../utils";
import { BRAND } from "./brand";

interface SearchScreenProps {
  running: boolean;
  startedAt?: number | null;
  sources: string[];
  runs: SearchRun[];
  onBack: () => void;
  onRefresh: () => void;
  summary?: string;
  geminiConfigured?: boolean;
  useAi?: boolean;
  onToggleAi?: (v: boolean) => void;
  onToggleSource?: (src: string) => void;
  onStartSearch?: () => void;
  recentJobs?: Job[];
  onOpenJob?: (jobId: number) => void;
}

function computeRacePct(startedAtMs: number): number {
  const elapsed = Math.max(0, Date.now() - startedAtMs);
  return Math.min(88, 10 + 78 * (1 - Math.exp(-elapsed / 6500)));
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
  useAi = false,
  onToggleAi,
  onToggleSource,
  onStartSearch,
  recentJobs = [],
  onOpenJob,
}: SearchScreenProps) {
  const last = runs[0] ?? null;
  const fallbackStartRef = useRef<number>(Date.now());
  const effectiveStart = startedAt ?? fallbackStartRef.current;

  const [racePct, setRacePct] = useState<number>(() =>
    running ? computeRacePct(effectiveStart) : runs.length > 0 ? 100 : 0
  );
  const [showCompletedTrack, setShowCompletedTrack] = useState(false);
  const wasRunningRef = useRef(running);

  // Movimento fluido contínuo em 60fps ancorado em startedAt para sobreviver à troca de abas
  useEffect(() => {
    if (startedAt !== null) {
      fallbackStartRef.current = startedAt;
    } else if (running && !wasRunningRef.current) {
      fallbackStartRef.current = Date.now();
    }
    const startMs = startedAt ?? fallbackStartRef.current;
    const canRaf = typeof window.requestAnimationFrame === "function";

    if (running) {
      wasRunningRef.current = true;
      setShowCompletedTrack(false);
      setRacePct(computeRacePct(startMs));
      if (!canRaf) return;

      let rafId = 0;
      const step = () => {
        setRacePct(computeRacePct(startMs));
        rafId = window.requestAnimationFrame(step);
      };
      rafId = window.requestAnimationFrame(step);
      return () => window.cancelAnimationFrame(rafId);
    }

    if (wasRunningRef.current) {
      wasRunningRef.current = false;
      setShowCompletedTrack(true);
      setRacePct(100);
    }
  }, [running, startedAt]);

  const activeSources = sources.length > 0 ? sources : [...DIRECT_SEARCH_SOURCES];
  // Estima qual fonte está ativa visualmente com base no progresso contínuo
  const activeStepIdx = Math.min(
    activeSources.length - 1,
    Math.floor((Math.max(0, racePct - 10) / 80) * activeSources.length)
  );
  const runnerLeft = `${Math.max(5, Math.min(95, racePct)).toFixed(2)}%`;
  const fillWidth = `${Math.max(5, Math.min(100, racePct)).toFixed(2)}%`;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="space-y-5 max-w-6xl mx-auto"
    >
      {/* Cabeçalho estilo radar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)]"
          >
            <ArrowLeft size={14} aria-hidden="true" /> Voltar às vagas
          </button>
          <div className="min-w-0">
            <h1 className="k-display text-xl sm:text-2xl font-extrabold text-[var(--k-ink)] leading-tight">
              {running ? "A capivara saiu para buscar vagas" : "Histórico de buscas"}
            </h1>
            <p className="text-xs text-[var(--k-ink-muted)] mt-0.5 truncate">
              {running
                ? summary ||
                  "Pode voltar às vagas: a busca continua e você recebe um aviso quando terminar."
                : summary || "O que cada busca trouxe para você."}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)]"
          >
            <RefreshCw size={14} aria-hidden="true" className={running ? "animate-spin" : ""} />
            Atualizar
          </button>
          {!running && onStartSearch && (
            <button
              type="button"
              onClick={onStartSearch}
              className="px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)]"
            >
              <Search size={14} aria-hidden="true" />
              Buscar agora
            </button>
          )}
        </div>
      </div>

      {/* Pista da Capivara Correndo (ativa durante busca ou logo após chegada) */}
      {(running || showCompletedTrack) && (
        <section
          aria-label="Busca em andamento"
          aria-live="polite"
          className="space-y-4"
        >
          <div className="k-panel rounded-2xl p-5 sm:p-7 space-y-4">
            <div className="relative pt-14 pb-3 pr-3">
              {/* Linha tracejada + preenchimento sólido oliva */}
              <div className="w-full flex items-center relative">
                <div className="w-full h-[3px] border-t-[3px] border-dashed border-[var(--k-border-strong)]" />
                <div
                  className="absolute left-0 top-1/2 -translate-y-1/2 h-[4px] rounded-full bg-[var(--k-primary-bright)]"
                  style={{ width: fillWidth }}
                />
              </div>

              {/* Bandeira + linha de chegada quadriculada */}
              <div
                role="img"
                aria-label="Linha de chegada"
                className={`absolute right-0 bottom-0.5 flex flex-col items-center pointer-events-none transition-colors ${
                  !running && showCompletedTrack
                    ? "text-[var(--k-primary-bright)]"
                    : "text-[var(--k-ink-2)]"
                }`}
              >
                <svg
                  viewBox="0 0 28 28"
                  className="w-6 h-6 -mb-0.5 translate-x-1.5"
                  fill="none"
                  aria-hidden="true"
                >
                  <line
                    x1="5"
                    y1="4"
                    x2="5"
                    y2="26"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                  <path
                    d="M6 5h16l-2.4 4.5L22 14H6V5z"
                    fill="var(--k-surface-2)"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                  />
                  <rect x="7" y="5.8" width="4" height="3.8" fill="currentColor" />
                  <rect x="15" y="5.8" width="4" height="3.8" fill="currentColor" />
                  <rect x="11" y="9.6" width="4" height="3.8" fill="currentColor" />
                </svg>
                <svg viewBox="0 0 8 18" className="w-2 h-4" aria-hidden="true">
                  <rect x="0" y="0" width="4" height="4.5" fill="currentColor" />
                  <rect x="4" y="0" width="4" height="4.5" fill="var(--k-surface)" fillOpacity="0.6" />
                  <rect x="0" y="4.5" width="4" height="4.5" fill="var(--k-surface)" fillOpacity="0.6" />
                  <rect x="4" y="4.5" width="4" height="4.5" fill="currentColor" />
                  <rect x="0" y="9" width="4" height="4.5" fill="currentColor" />
                  <rect x="4" y="9" width="4" height="4.5" fill="var(--k-surface)" fillOpacity="0.6" />
                  <rect x="0" y="13.5" width="4" height="4.5" fill="var(--k-surface)" fillOpacity="0.6" />
                  <rect x="4" y="13.5" width="4" height="4.5" fill="currentColor" />
                </svg>
              </div>

              {/* Capivara correndo com passada + traços de vento (usando apenas a sombra da própria imagem) */}
              <div
                className="absolute bottom-[10px] -translate-x-1/2 flex items-end pointer-events-none"
                style={{ left: runnerLeft }}
              >
                {running && (
                  <div aria-hidden="true" className="flex flex-col gap-1.5 mr-1 mb-2.5">
                    <span
                      className="k-wind-dash block w-4 h-[2px] rounded-full bg-[var(--k-primary-bright)]"
                      style={{ animationDelay: "0ms" }}
                    />
                    <span
                      className="k-wind-dash block w-3 h-[2px] rounded-full bg-[var(--k-warm)]"
                      style={{ animationDelay: "140ms" }}
                    />
                    <span
                      className="k-wind-dash block w-3.5 h-[2px] rounded-full bg-[var(--k-primary-bright)]"
                      style={{ animationDelay: "280ms" }}
                    />
                  </div>
                )}
                <img
                  src={BRAND.capyRunning}
                  alt="Capivara correndo com a pasta"
                  className={`h-14 w-auto object-contain select-none ${running ? "k-stride" : ""}`}
                />
              </div>
            </div>

            {last && !running ? (
              <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--k-ink-2)]">
                <span>
                  <strong className="text-sm font-extrabold text-[var(--k-ink)]">
                    {last.total_fetched}
                  </strong>{" "}
                  vagas lidas
                </span>
                <span className="text-[var(--k-ink-muted)]">·</span>
                <span>
                  <strong className="text-sm font-extrabold text-[var(--k-ink)]">
                    {last.filtered_out}
                  </strong>{" "}
                  não combinavam
                </span>
                <span className="text-[var(--k-ink-muted)]">·</span>
                <span>
                  <strong className="text-sm font-extrabold text-[var(--k-primary-bright)]">
                    {last.new_jobs}
                  </strong>{" "}
                  novas para você
                </span>
              </div>
            ) : (
              <p className="text-xs text-[var(--k-ink-muted)] m-0">
                Coletando e filtrando vagas de {activeSources.length}{" "}
                {activeSources.length === 1 ? "fonte" : "fontes"}...
              </p>
            )}
          </div>

          {running && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Onde ela já passou */}
              <div className="lg:col-span-6 k-panel rounded-2xl p-5 space-y-3">
                <h2 className="k-display text-base font-bold text-[var(--k-ink)] m-0">
                  Onde ela já passou
                </h2>
                <ul aria-label="Fontes desta busca" className="space-y-2 list-none p-0 m-0">
                  {activeSources.map((s, idx) => {
                    const isDone = idx < activeStepIdx;
                    const isActive = idx === activeStepIdx;
                    return (
                      <li
                        key={s}
                        className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border ${
                          isActive
                            ? "bg-[var(--k-warm-soft)] border-[var(--k-warm)]"
                            : "bg-[var(--k-surface-2)] border-[var(--k-border)]"
                        } ${!isDone && !isActive ? "opacity-65" : ""}`}
                      >
                        <div className="flex items-center gap-3">
                          <span
                            className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                              isDone
                                ? "bg-[var(--k-primary)] text-[var(--k-on-primary)]"
                                : isActive
                                  ? "bg-[var(--k-warm)] text-[#1b191b]"
                                  : "bg-[var(--k-ring-track)]"
                            }`}
                          >
                            {isDone ? "✓" : isActive ? "•••" : ""}
                          </span>
                          <span className="text-xs font-semibold text-[var(--k-ink)]">
                            {SOURCE_LABELS[s] || s}
                          </span>
                        </div>
                        <span
                          className={`text-xs ${
                            isActive
                              ? "font-semibold text-[var(--k-warm)]"
                              : "text-[var(--k-ink-muted)]"
                          }`}
                        >
                          {isDone ? "concluída" : isActive ? "procurando" : "na fila"}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>

              {/* Acabaram de chegar */}
              <div className="lg:col-span-6 k-panel rounded-2xl p-5 space-y-3">
                <h2 className="k-display text-base font-bold text-[var(--k-ink)] m-0">
                  No radar recente
                </h2>
                {recentJobs.length > 0 ? (
                  <div className="space-y-2">
                    {recentJobs.slice(0, 4).map((j) => (
                      <button
                        key={j.id}
                        type="button"
                        onClick={() => onOpenJob?.(j.id)}
                        className="w-full text-left flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[var(--k-surface-2)] border border-[var(--k-border)] hover:border-[var(--k-border-strong)] cursor-pointer transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate text-[var(--k-ink)]">
                            {j.title}
                          </div>
                          <div className="text-[11px] mt-0.5 truncate text-[var(--k-ink-muted)]">
                            {j.company} · via {SOURCE_LABELS[j.source] || j.source}
                          </div>
                        </div>
                        <span className="w-9 h-8 rounded-lg flex items-center justify-center text-xs font-extrabold tabular-nums shrink-0 bg-[var(--k-primary-soft)] text-[var(--k-primary-ink)]">
                          {Math.round(j.match_score)}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="p-6 rounded-xl bg-[var(--k-surface-2)] border border-dashed border-[var(--k-border)] text-center text-xs text-[var(--k-ink-muted)]">
                    As novas vagas compatíveis aparecem aqui assim que a rodada terminar.
                  </div>
                )}
                <p className="text-[11px] text-[var(--k-ink-muted)] m-0">
                  Pode voltar às vagas: a busca continua e o menu avisa quando terminar.
                </p>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Configuração rápida da rodada quando parada */}
      {!running && onToggleSource && (
        <section aria-label="Configurar nova busca" className="k-panel rounded-2xl p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="k-display text-sm font-extrabold text-[var(--k-ink)] m-0">
                Fontes desta busca
              </h2>
              <p className="text-xs text-[var(--k-ink-muted)] m-0">
                Escolha quais plataformas consultar na próxima rodada.
              </p>
            </div>
            {onToggleAi && (
              <button
                type="button"
                role="switch"
                aria-checked={useAi}
                disabled={!geminiConfigured}
                onClick={() => onToggleAi(!useAi)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 border cursor-pointer disabled:opacity-50 ${
                  useAi && geminiConfigured
                    ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-primary-ink)]"
                    : "bg-[var(--k-surface-2)] border-[var(--k-border)] text-[var(--k-ink-2)]"
                }`}
              >
                <Sparkles size={13} aria-hidden="true" />
                {geminiConfigured
                  ? useAi
                    ? "Leitura Gemini ativa"
                    : "Apenas filtro local"
                  : "Gemini não configurado"}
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
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border transition-colors ${
                    active
                      ? "bg-[var(--k-primary)] border-transparent text-[var(--k-on-primary)]"
                      : "bg-[var(--k-surface-2)] border-[var(--k-border)] text-[var(--k-ink-2)] hover:border-[var(--k-border-strong)]"
                  }`}
                >
                  {active && <Check size={12} aria-hidden="true" />}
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
                      ? "Buscar vagas indexadas do Glassdoor e Indeed via Gemini"
                      : "Adicione sua chave Gemini API em Configurações para buscar vagas no Glassdoor e Indeed"
                  }
                  onClick={() => onToggleSource("gemini_search")}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                    active
                      ? "bg-[var(--k-primary)] border-transparent text-[var(--k-on-primary)] cursor-pointer"
                      : "bg-[var(--k-surface-2)] border-[var(--k-border)] text-[var(--k-ink-2)] hover:border-[var(--k-border-strong)] cursor-pointer"
                  }`}
                >
                  {active ? (
                    <Check size={12} aria-hidden="true" />
                  ) : (
                    <Sparkles size={12} aria-hidden="true" />
                  )}
                  {SOURCE_LABELS.gemini_search}
                </button>
              );
            })()}
          </div>
        </section>
      )}

      {/* Última busca concluída */}
      {!running && last && (
        <section aria-label="Última busca" className="k-panel rounded-2xl p-4 sm:p-5">
          <p className="text-xs sm:text-sm text-[var(--k-ink-2)] m-0">
            Última busca {formatRelativeDate(last.finished_at || last.started_at)}:{" "}
            <strong className="text-[var(--k-ink)]">{last.total_fetched} vagas lidas</strong> ·{" "}
            {last.filtered_out} não combinavam ·{" "}
            <strong className="text-[var(--k-primary-bright)]">
              {last.new_jobs} novas para você
            </strong>
          </p>
        </section>
      )}

      {/* Buscas anteriores */}
      <section aria-label="Buscas anteriores" className="k-panel rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--k-border)] flex items-center justify-between">
          <h2 className="k-display text-base font-extrabold text-[var(--k-ink)] m-0">
            Buscas anteriores
          </h2>
          {runs.length > 0 && (
            <span className="text-xs text-[var(--k-ink-muted)]">{runs.length} registros</span>
          )}
        </div>

        {runs.length === 0 ? (
          <div className="p-10 flex flex-col items-center text-center gap-3">
            <img
              src={BRAND.capyWaving}
              alt=""
              className="w-20 h-20 object-contain select-none"
            />
            <p className="text-xs sm:text-sm text-[var(--k-ink-muted)] m-0">
              Nenhuma busca feita ainda.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--k-border)]">
            {runs.map((r) => (
              <div
                key={r.id}
                className="px-5 py-3.5 grid grid-cols-2 sm:grid-cols-12 gap-2 sm:gap-3 items-center text-xs"
              >
                <div className="col-span-2 sm:col-span-6 min-w-0">
                  <strong className="text-sm text-[var(--k-ink)] block">
                    {formatRelativeDate(r.started_at)}
                  </strong>
                  <span className="text-[var(--k-ink-muted)] truncate block">
                    {r.sources.map((s) => SOURCE_LABELS[s] || s).join(", ")}
                  </span>
                </div>
                <span className="sm:col-span-2 text-[var(--k-ink-2)]">
                  <strong className="text-[var(--k-ink)]">{r.total_fetched}</strong> lidas
                </span>
                <span className="sm:col-span-2 text-[var(--k-ink-2)]">
                  <strong className="text-[var(--k-primary-bright)]">{r.new_jobs}</strong> novas
                </span>
                <span className="sm:col-span-2 text-[var(--k-ink-2)]">
                  <strong className="text-[var(--k-ink)]">{r.ai_analyzed}</strong> pela IA
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </motion.div>
  );
}
