import { useState } from "react";
import { motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  Filter,
  History,
  PlusCircle,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import type { SearchRun } from "../types";
import { SOURCE_LABELS } from "../utils";
import { AnimatedNumber } from "./ui/AnimatedNumber";

interface RunsViewProps {
  runs: SearchRun[];
  onRefresh: () => Promise<void> | void;
}

export function RunsView({ runs, onRefresh }: RunsViewProps) {
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      window.setTimeout(() => setRefreshing(false), 450);
    }
  };

  const totalRuns = runs.length;
  const totalNewJobs = runs.reduce((acc, r) => acc + (r.new_jobs || 0), 0);
  const totalAiAnalyzed = runs.reduce((acc, r) => acc + (r.ai_analyzed || 0), 0);

  return (
    <div className="max-w-5xl mx-auto pt-2 flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">Histórico de buscas</h1>
          <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>
            Linha do tempo de varreduras executadas, filtros aplicados e avaliações com IA.
          </p>
        </div>

        <motion.button
          type="button"
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.96 }}
          onClick={handleRefresh}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold cursor-pointer"
          style={{
            backgroundColor: "var(--bg-card)",
            border: "1px solid var(--border-hairline)",
            boxShadow: "var(--shadow-card)",
          }}
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
          <span>Atualizar</span>
        </motion.button>
      </div>

      {/* 3 Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="glass-panel rounded-2xl p-5 flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
              Total de execuções
            </span>
            <div className="font-mono-num text-2xl font-extrabold mt-1">
              <AnimatedNumber value={totalRuns} />
            </div>
          </div>
          <span
            className="w-10 h-10 rounded-xl flex items-center justify-center"
            style={{
              backgroundColor: "var(--accent-cobalt-soft)",
              color: "var(--accent-link)",
            }}
          >
            <History className="w-5 h-5" />
          </span>
        </div>

        <div className="glass-panel rounded-2xl p-5 flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
              Novas vagas encontradas
            </span>
            <div
              className="font-mono-num text-2xl font-extrabold mt-1"
              style={{ color: "var(--status-success)" }}
            >
              <AnimatedNumber value={totalNewJobs} />
            </div>
          </div>
          <span
            className="w-10 h-10 rounded-xl flex items-center justify-center"
            style={{
              backgroundColor: "var(--status-success-bg)",
              color: "var(--status-success)",
            }}
          >
            <PlusCircle className="w-5 h-5" />
          </span>
        </div>

        <div className="glass-panel rounded-2xl p-5 flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
              Análises com Gemini
            </span>
            <div
              className="font-mono-num text-2xl font-extrabold mt-1"
              style={{ color: "var(--accent-indigo)" }}
            >
              <AnimatedNumber value={totalAiAnalyzed} />
            </div>
          </div>
          <span
            className="w-10 h-10 rounded-xl flex items-center justify-center"
            style={{
              backgroundColor: "rgba(99, 102, 241, 0.14)",
              color: "var(--accent-indigo)",
            }}
          >
            <Sparkles className="w-5 h-5" />
          </span>
        </div>
      </div>

      {runs.length === 0 ? (
        <div
          className="glass-panel rounded-3xl p-12 text-center text-sm"
          style={{ color: "var(--text-muted)" }}
        >
          Nenhuma execução registrada ainda. Clique em <strong>Buscar vagas</strong> na barra
          superior para iniciar a primeira coleta.
        </div>
      ) : (
        <div className="relative pl-6 sm:pl-8 flex flex-col gap-4">
          {/* Linha vertical da timeline */}
          <div
            className="absolute left-2.5 sm:left-3.5 top-4 bottom-4 w-0.5 rounded-full"
            style={{ backgroundColor: "var(--border-hairline)" }}
          />

          {runs.map((run, idx) => {
            const ok = run.status === "completed";
            return (
              <motion.article
                key={run.id}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{
                  duration: 0.25,
                  delay: Math.min(idx, 10) * 0.04,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="relative glass-panel rounded-2xl p-5 flex flex-col gap-3.5"
              >
                {/* Nó brilhante da timeline */}
                <span
                  className="absolute -left-[22px] sm:-left-[26px] top-6 w-3.5 h-3.5 rounded-full ring-4"
                  style={{
                    backgroundColor: ok ? "var(--status-success)" : "var(--status-warn)",
                    boxShadow: ok
                      ? "0 0 12px rgba(0, 184, 92, 0.55)"
                      : "0 0 12px rgba(245, 158, 11, 0.55)",
                    // @ts-expect-error Tailwind ring color token
                    "--tw-ring-color": "var(--bg-canvas)",
                  }}
                />

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="font-mono-num text-xs font-bold px-2.5 py-1 rounded-full"
                      style={{
                        backgroundColor: "var(--bg-subtle)",
                        color: "var(--text-primary)",
                      }}
                    >
                      #{run.id}
                    </span>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {(run.sources || []).map((src) => (
                        <span
                          key={src}
                          className="text-xs font-semibold px-2.5 py-0.5 rounded-full"
                          style={{
                            backgroundColor: "var(--bg-subtle)",
                            color: "var(--text-secondary)",
                          }}
                        >
                          {SOURCE_LABELS[src] || src}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <span
                      className="font-mono-num text-xs"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {run.started_at}
                    </span>
                    <span
                      className="inline-flex items-center gap-1 text-xs font-bold px-3 py-1 rounded-full"
                      style={{
                        backgroundColor: ok
                          ? "var(--status-success-bg)"
                          : "var(--status-warn-bg)",
                        color: ok ? "var(--status-success)" : "var(--status-warn)",
                      }}
                    >
                      {ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      )}
                      <span>{ok ? "Concluída" : "Com avisos"}</span>
                    </span>
                  </div>
                </div>

                {/* Metric Chips */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-medium"
                    style={{
                      backgroundColor: "var(--bg-subtle)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    <Database className="w-3.5 h-3.5" />
                    Coletadas: <strong className="font-mono-num">{run.total_fetched}</strong>
                  </span>
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-medium"
                    style={{
                      backgroundColor: "var(--bg-subtle)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    <Filter className="w-3.5 h-3.5" />
                    Filtradas: <strong className="font-mono-num">{run.filtered_out}</strong>
                  </span>
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold"
                    style={{
                      backgroundColor: "var(--status-success-bg)",
                      color: "var(--status-success)",
                    }}
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    Novas: <strong className="font-mono-num">{run.new_jobs}</strong>
                  </span>
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-medium"
                    style={{
                      backgroundColor: "var(--bg-subtle)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    <Activity className="w-3.5 h-3.5" />
                    Atualizadas: <strong className="font-mono-num">{run.updated_jobs}</strong>
                  </span>
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold"
                    style={{
                      backgroundColor: "rgba(99, 102, 241, 0.14)",
                      color: "var(--accent-indigo)",
                    }}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Análises IA: <strong className="font-mono-num">{run.ai_analyzed}</strong>
                  </span>
                </div>

                {run.errors && run.errors.length > 0 && (
                  <div
                    className="rounded-xl px-3.5 py-2.5 text-xs leading-relaxed"
                    style={{
                      backgroundColor: "var(--status-warn-bg)",
                      color: "var(--status-warn)",
                    }}
                  >
                    {run.errors.join(" | ")}
                  </div>
                )}
              </motion.article>
            );
          })}
        </div>
      )}
    </div>
  );
}
