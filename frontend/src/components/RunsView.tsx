import { useState } from "react";
import { motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  BarChart3,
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

  const recentRuns = runs.slice(0, 6);
  const maxBarValue = Math.max(
    1,
    ...recentRuns.map((r) => Math.max(r.total_fetched || 0, r.new_jobs || 0, r.ai_analyzed || 0))
  );

  return (
    <div className="flex flex-col gap-6 pt-1">
      {/* Top 2-Column Bento: Radar Summary + Visual Comparison Bar Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] gap-5 items-stretch">
        {/* Left: Radar Summary Card */}
        <section className="glass-panel rounded-3xl p-6 flex flex-col justify-between gap-5 relative overflow-hidden">
          <div className="hero-grid-pattern absolute inset-0 pointer-events-none opacity-65" />

          <div className="relative z-10 flex items-start justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div
                className="w-14 h-14 rounded-2xl flex items-center justify-center p-1.5 shrink-0"
                style={{
                  background:
                    "linear-gradient(145deg, rgba(249, 231, 168, 0.5) 0%, var(--accent-emerald-soft) 100%)",
                  border: "1px solid var(--border-hairline)",
                }}
              >
                <img
                  src={`${import.meta.env.BASE_URL}brand/mascot-running.png`}
                  alt="Mascote Karreira"
                  className="float-weightless w-full h-full object-contain"
                />
              </div>
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                  Telemetria & Coletas
                </h1>
                <p className="text-xs sm:text-sm mt-0.5" style={{ color: "var(--text-muted)" }}>
                  Desempenho recente das varreduras e análises Gemini.
                </p>
              </div>
            </div>

            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.96 }}
              onClick={handleRefresh}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold cursor-pointer shrink-0"
              style={{
                backgroundColor: "var(--bg-card)",
                border: "1px solid var(--border-hairline)",
                boxShadow: "var(--shadow-card)",
              }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
              <span>Atualizar</span>
            </motion.button>
          </div>

          <div className="relative z-10 grid grid-cols-3 gap-3">
            <div
              className="rounded-2xl p-4"
              style={{
                backgroundColor: "var(--bg-card)",
                border: "1px solid var(--border-hairline)",
              }}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-bold" style={{ color: "var(--text-muted)" }}>
                  Execuções
                </span>
                <History className="w-3.5 h-3.5" style={{ color: "var(--accent-link)" }} />
              </div>
              <div className="font-mono-num text-2xl font-extrabold mt-1.5">
                <AnimatedNumber value={totalRuns} />
              </div>
            </div>

            <div
              className="rounded-2xl p-4"
              style={{
                backgroundColor: "var(--bg-card)",
                border: "1px solid var(--border-hairline)",
              }}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-bold" style={{ color: "var(--text-muted)" }}>
                  Novas vagas
                </span>
                <PlusCircle className="w-3.5 h-3.5" style={{ color: "var(--status-success)" }} />
              </div>
              <div
                className="font-mono-num text-2xl font-extrabold mt-1.5"
                style={{ color: "var(--status-success)" }}
              >
                <AnimatedNumber value={totalNewJobs} />
              </div>
            </div>

            <div
              className="rounded-2xl p-4"
              style={{
                backgroundColor: "var(--bg-card)",
                border: "1px solid var(--border-hairline)",
              }}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-bold" style={{ color: "var(--text-muted)" }}>
                  Análises IA
                </span>
                <Sparkles className="w-3.5 h-3.5" style={{ color: "var(--accent-indigo)" }} />
              </div>
              <div
                className="font-mono-num text-2xl font-extrabold mt-1.5"
                style={{ color: "var(--accent-indigo)" }}
              >
                <AnimatedNumber value={totalAiAnalyzed} />
              </div>
            </div>
          </div>
        </section>

        {/* Right: Visual Comparison Bar Chart Card */}
        <section className="glass-panel rounded-3xl p-6 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4" style={{ color: "var(--accent-emerald)" }} />
              <h2 className="text-base font-bold">Comparativo das últimas execuções</h2>
            </div>

            <div className="flex items-center gap-3 text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: "var(--accent-cobalt)" }}
                />
                Coletadas
              </span>
              <span className="inline-flex items-center gap-1">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: "var(--accent-emerald)" }}
                />
                Novas
              </span>
              <span className="inline-flex items-center gap-1">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: "var(--accent-indigo)" }}
                />
                IA
              </span>
            </div>
          </div>

          {recentRuns.length === 0 ? (
            <div
              className="flex-1 rounded-2xl p-6 flex items-center justify-center text-xs"
              style={{
                backgroundColor: "var(--bg-subtle)",
                color: "var(--text-muted)",
              }}
            >
              O gráfico comparativo aparecerá após a primeira busca.
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {recentRuns.map((run) => {
                const fetchedPct = Math.round(((run.total_fetched || 0) / maxBarValue) * 100);
                const newPct = Math.round(((run.new_jobs || 0) / maxBarValue) * 100);
                const aiPct = Math.round(((run.ai_analyzed || 0) / maxBarValue) * 100);

                return (
                  <div key={run.id} className="grid grid-cols-[54px_1fr_92px] items-center gap-3">
                    <span
                      className="font-mono-num text-xs font-bold"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      #{run.id}
                    </span>

                    <div className="flex flex-col gap-1">
                      <div
                        className="h-1.5 w-full rounded-full overflow-hidden"
                        style={{ backgroundColor: "var(--bg-subtle)" }}
                      >
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${fetchedPct}%` }}
                          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                          className="h-full rounded-full"
                          style={{ backgroundColor: "var(--accent-cobalt)" }}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        <div
                          className="h-1.5 rounded-full overflow-hidden"
                          style={{ backgroundColor: "var(--bg-subtle)" }}
                        >
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${newPct}%` }}
                            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                            className="h-full rounded-full"
                            style={{ backgroundColor: "var(--accent-emerald)" }}
                          />
                        </div>
                        <div
                          className="h-1.5 rounded-full overflow-hidden"
                          style={{ backgroundColor: "var(--bg-subtle)" }}
                        >
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${aiPct}%` }}
                            transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                            className="h-full rounded-full"
                            style={{ backgroundColor: "var(--accent-indigo)" }}
                          />
                        </div>
                      </div>
                    </div>

                    <div
                      className="font-mono-num text-[11px] text-right"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {run.total_fetched} /{" "}
                      <strong style={{ color: "var(--status-success)" }}>{run.new_jobs}</strong> /{" "}
                      <strong style={{ color: "var(--accent-indigo)" }}>{run.ai_analyzed}</strong>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Bottom 2-Column Execution Cards Grid */}
      {runs.length === 0 ? (
        <div
          className="glass-panel rounded-3xl p-12 text-center text-sm flex flex-col items-center gap-3"
          style={{ color: "var(--text-muted)" }}
        >
          <div
            className="w-20 h-20 rounded-2xl flex items-center justify-center p-2"
            style={{
              background:
                "linear-gradient(145deg, rgba(249, 231, 168, 0.45) 0%, var(--accent-emerald-soft) 100%)",
              border: "1px solid var(--border-hairline)",
            }}
          >
            <img
              src={`${import.meta.env.BASE_URL}brand/mascot-running.png`}
              alt="Mascote Karreira"
              className="float-weightless w-full h-full object-contain"
            />
          </div>
          <p className="max-w-md">
            Nenhuma execução registrada ainda. Clique em <strong>Buscar vagas</strong> para iniciar
            a primeira coleta.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {runs.map((run, idx) => {
            const ok = run.status === "completed";
            return (
              <motion.article
                key={run.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.25,
                  delay: Math.min(idx, 10) * 0.04,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="glass-panel rounded-3xl p-5 flex flex-col justify-between gap-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{
                        backgroundColor: ok ? "var(--status-success)" : "var(--status-warn)",
                        boxShadow: ok
                          ? "0 0 10px rgba(104, 115, 84, 0.45)"
                          : "0 0 10px rgba(180, 118, 44, 0.45)",
                      }}
                    />
                    <span
                      className="font-mono-num text-xs font-bold px-2.5 py-0.5 rounded-full"
                      style={{
                        backgroundColor: "var(--bg-subtle)",
                        color: "var(--text-primary)",
                      }}
                    >
                      #{run.id}
                    </span>
                    <span className="font-mono-num text-xs" style={{ color: "var(--text-muted)" }}>
                      {run.started_at}
                    </span>
                  </div>

                  <span
                    className="inline-flex items-center gap-1 text-xs font-bold px-3 py-1 rounded-full"
                    style={{
                      backgroundColor: ok ? "var(--status-success-bg)" : "var(--status-warn-bg)",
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

                {/* Source chips */}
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
                      backgroundColor: "var(--accent-indigo-soft)",
                      color: "var(--accent-indigo)",
                    }}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    IA: <strong className="font-mono-num">{run.ai_analyzed}</strong>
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
