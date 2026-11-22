import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Briefcase,
  CheckCircle2,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  Globe,
  MapPin,
  Radar,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { Job, JobStatus, Profile, Stats, TrackInfo } from "../types";
import {
  ALL_STATUSES,
  MODALITY_LABELS,
  SOURCE_LABELS,
  STATUS_LABELS,
  STATUS_META,
} from "../utils";
import type { JobsViewMode } from "./CommandBar";
import { JobBentoCard } from "./JobBentoCard";
import { JobCard } from "./JobCard";
import { JobInspector } from "./JobInspector";
import { KanbanBoard } from "./KanbanBoard";
import { AnimatedNumber } from "./ui/AnimatedNumber";
import { SpatialTilt } from "./ui/SpatialTilt";
import { ToggleSwitch } from "./ui/ToggleSwitch";

interface JobsViewProps {
  jobs: Job[];
  stats: Stats | null;
  profile: Profile | null;
  viewMode: JobsViewMode;
  selectedJob: Job | null;
  selectedJobId: number | null;
  inspectorOpen: boolean;
  onCloseInspector: () => void;
  onSelectJob: (id: number) => void;
  activeStatus: string;
  onStatusFilterChange: (status: string) => void;
  query: string;
  onQueryChange: (q: string) => void;
  modality: string;
  onModalityChange: (m: string) => void;
  source: string;
  onSourceChange: (s: string) => void;
  track: string;
  onTrackChange: (t: string) => void;
  trackOptions: TrackInfo[];
  trackNames: Record<string, string>;
  minScore: number;
  onMinScoreChange: (score: number) => void;
  sort: string;
  onSortChange: (sort: string) => void;
  enabledSources: string[];
  onToggleSource: (src: string) => void;
  useAiOnSearch: boolean;
  onToggleUseAiOnSearch: (val: boolean) => void;
  searchRunning: boolean;
  onStartSearch: () => void;
  onGoToSettings: () => void;
  onGoToProfile: () => void;
  onChangeJobStatus: (jobId: number, status: JobStatus) => Promise<void>;
  onSaveNotes: (jobId: number, notes: string) => Promise<void>;
  onAnalyzeAi: (jobId: number) => Promise<void>;
  onDeleteJob: (jobId: number) => Promise<void>;
  onPruneJobs: () => Promise<void>;
  analyzingJobId: number | null;
  detailFeedback: { text: string; type: "success" | "error" } | null;
}

type PopoverName = "filters" | "sources" | "export" | null;

const SORT_LABELS: Record<string, string> = {
  score: "Maior compatibilidade",
  recent: "Mais recentes",
  published: "Data de publicação",
};

export function JobsView(props: JobsViewProps) {
  const {
    jobs,
    stats,
    profile,
    viewMode,
    selectedJob,
    selectedJobId,
    inspectorOpen,
    onCloseInspector,
    onSelectJob,
    activeStatus,
    onStatusFilterChange,
    query,
    onQueryChange,
    modality,
    onModalityChange,
    source,
    onSourceChange,
    track,
    onTrackChange,
    trackOptions,
    trackNames,
    minScore,
    onMinScoreChange,
    sort,
    onSortChange,
    enabledSources,
    onToggleSource,
    useAiOnSearch,
    onToggleUseAiOnSearch,
    searchRunning,
    onStartSearch,
    onGoToSettings,
    onGoToProfile,
    onChangeJobStatus,
    onSaveNotes,
    onAnalyzeAi,
    onDeleteJob,
    onPruneJobs,
    analyzingJobId,
    detailFeedback,
  } = props;

  const [openPopover, setOpenPopover] = useState<PopoverName>(null);
  const popoverWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (popoverWrapRef.current && !popoverWrapRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const byStatus = stats?.by_status ?? {
    nova: 0,
    salva: 0,
    aplicada: 0,
    entrevista: 0,
    ignorada: 0,
  };
  const totalCount = stats?.total ?? 0;
  const highMatchCount = stats?.high_match ?? 0;
  const activeProcessCount = (byStatus.aplicada ?? 0) + (byStatus.entrevista ?? 0);
  const geminiAnalyzedCount = stats?.gemini_analyzed ?? 0;
  const geminiPercent =
    totalCount > 0 ? Math.round((geminiAnalyzedCount / totalCount) * 100) : 0;

  const exportParams = new URLSearchParams();
  if (activeStatus) exportParams.set("status", activeStatus);
  if (minScore > 0) exportParams.set("min_score", String(minScore));

  const mdUrl = `/api/export?${new URLSearchParams({
    ...Object.fromEntries(exportParams),
    format: "markdown",
  }).toString()}`;
  const csvUrl = `/api/export?${new URLSearchParams({
    ...Object.fromEntries(exportParams),
    format: "csv",
  }).toString()}`;

  const activeFiltersCount =
    (modality ? 1 : 0) +
    (source ? 1 : 0) +
    (track ? 1 : 0) +
    (minScore > 0 ? 1 : 0) +
    (sort !== "score" ? 1 : 0);

  const hasAnyFilter = Boolean(activeFiltersCount > 0 || query.trim());

  const clearAllFilters = () => {
    onQueryChange("");
    onModalityChange("");
    onSourceChange("");
    onTrackChange("");
    onMinScoreChange(0);
    onSortChange("score");
  };

  const firstName = (profile?.name || "Explorador").split(/\s+/)[0] || "Explorador";
  const selectedIndex = jobs.findIndex((j) => j.id === selectedJobId);
  const hasPrev = selectedIndex > 0;
  const hasNext = selectedIndex !== -1 && selectedIndex < jobs.length - 1;

  const handlePrevJob = () => {
    if (hasPrev) onSelectJob(jobs[selectedIndex - 1].id);
  };
  const handleNextJob = () => {
    if (hasNext) onSelectJob(jobs[selectedIndex + 1].id);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Open Editorial Spatial Header (no heavy outer box) */}
      <section className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] gap-5 items-center pt-1">
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col gap-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="text-xs font-extrabold uppercase tracking-[0.12em]"
                style={{ color: "var(--accent-emerald)" }}
              >
                Olá, {firstName}
              </span>
              <span style={{ color: "var(--border-strong)" }}>•</span>
              <button
                type="button"
                onClick={onGoToProfile}
                className="text-xs font-semibold hover:underline cursor-pointer truncate max-w-[260px]"
                style={{ color: "var(--text-muted)" }}
              >
                {profile?.target_role || "Ajustar objetivo profissional"}
              </button>
            </div>

            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-[1.1]">
              Radar de{" "}
              <span
                className="bg-clip-text text-transparent"
                style={{
                  backgroundImage:
                    "linear-gradient(120deg, var(--accent-emerald) 0%, var(--accent-indigo) 50%, var(--accent-cobalt) 100%)",
                }}
              >
                Oportunidades
              </span>
            </h1>

            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
              {trackOptions.length > 0
                ? `Monitorando ${trackOptions.map((t) => t.name).join(" · ")}`
                : "Curadoria inteligente alinhada às suas trilhas, níveis e locais"}
            </p>
          </div>

          {/* Floating Running Mascot Medallion */}
          <div
            className="hidden sm:flex items-center justify-center w-20 h-20 rounded-3xl p-2 shrink-0 glass-panel"
            style={{
              background:
                "linear-gradient(145deg, rgba(249, 231, 168, 0.45) 0%, var(--bg-card) 100%)",
            }}
          >
            <img
              src={`${import.meta.env.BASE_URL}brand/mascot-running.png`}
              alt="Mascote Karreira correndo"
              className="float-weightless w-full h-full object-contain"
            />
          </div>
        </div>

        {/* 4 Floating 3D Metric Capsules */}
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 2xl:grid-cols-4 gap-3">
          <SpatialTilt maxTilt={5} liftPx={4}>
            <motion.button
              type="button"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.34, delay: 0.0, ease: [0.22, 1, 0.36, 1] }}
              onClick={() => onStatusFilterChange("")}
              className="glass-panel w-full h-full rounded-2xl p-3.5 text-left cursor-pointer"
              style={{
                borderColor:
                  activeStatus === "" ? "var(--border-strong)" : "var(--border-hairline)",
              }}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold" style={{ color: "var(--text-muted)" }}>
                  Total
                </span>
                <Briefcase className="w-3.5 h-3.5" style={{ color: "var(--text-muted)" }} />
              </div>
              <div className="font-mono-num text-2xl font-extrabold mt-1.5">
                <AnimatedNumber value={totalCount} />
              </div>
              <div className="text-[11px] mt-0.5 truncate" style={{ color: "var(--text-muted)" }}>
                {byStatus.nova ?? 0} novas
              </div>
            </motion.button>
          </SpatialTilt>

          <SpatialTilt maxTilt={5} liftPx={4}>
            <motion.button
              type="button"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.34, delay: 0.07, ease: [0.22, 1, 0.36, 1] }}
              onClick={() => onMinScoreChange(minScore === 70 ? 0 : 70)}
              className="glass-panel w-full h-full rounded-2xl p-3.5 text-left cursor-pointer"
              style={{
                borderColor:
                  minScore === 70 ? "var(--accent-emerald)" : "var(--border-hairline)",
              }}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold" style={{ color: "var(--text-muted)" }}>
                  Alta aderência
                </span>
                <CheckCircle2
                  className="w-3.5 h-3.5"
                  style={{ color: "var(--status-success)" }}
                />
              </div>
              <div
                className="font-mono-num text-2xl font-extrabold mt-1.5"
                style={{ color: "var(--status-success)" }}
              >
                <AnimatedNumber value={highMatchCount} />
              </div>
              <div className="text-[11px] mt-0.5 truncate" style={{ color: "var(--text-muted)" }}>
                Match ≥ 75%
              </div>
            </motion.button>
          </SpatialTilt>

          <SpatialTilt maxTilt={5} liftPx={4}>
            <motion.button
              type="button"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.34, delay: 0.14, ease: [0.22, 1, 0.36, 1] }}
              onClick={() =>
                onStatusFilterChange(activeStatus === "aplicada" ? "" : "aplicada")
              }
              className="glass-panel w-full h-full rounded-2xl p-3.5 text-left cursor-pointer"
              style={{
                borderColor:
                  activeStatus === "aplicada" ? "var(--accent-cobalt)" : "var(--border-hairline)",
              }}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold" style={{ color: "var(--text-muted)" }}>
                  Em processo
                </span>
                <Send className="w-3.5 h-3.5" style={{ color: "var(--accent-link)" }} />
              </div>
              <div
                className="font-mono-num text-2xl font-extrabold mt-1.5"
                style={{ color: "var(--accent-link)" }}
              >
                <AnimatedNumber value={activeProcessCount} />
              </div>
              <div className="text-[11px] mt-0.5 truncate" style={{ color: "var(--text-muted)" }}>
                {byStatus.entrevista ?? 0} entrevistas
              </div>
            </motion.button>
          </SpatialTilt>

          <SpatialTilt maxTilt={5} liftPx={4}>
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.34, delay: 0.21, ease: [0.22, 1, 0.36, 1] }}
              className="glass-panel w-full h-full rounded-2xl p-3.5 text-left"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold" style={{ color: "var(--text-muted)" }}>
                  Com Gemini IA
                </span>
                <Sparkles className="w-3.5 h-3.5" style={{ color: "var(--accent-indigo)" }} />
              </div>
              <div className="flex items-baseline gap-1 mt-1.5">
                <span
                  className="font-mono-num text-2xl font-extrabold"
                  style={{ color: "var(--accent-indigo)" }}
                >
                  <AnimatedNumber value={geminiAnalyzedCount} />
                </span>
                <span className="font-mono-num text-[11px]" style={{ color: "var(--text-muted)" }}>
                  /{totalCount}
                </span>
              </div>
              <div
                className="h-1.5 w-full rounded-full overflow-hidden mt-1.5"
                style={{ backgroundColor: "var(--bg-subtle)" }}
              >
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${geminiPercent}%` }}
                  transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
                  className="h-full rounded-full"
                  style={{
                    background:
                      "linear-gradient(90deg, var(--accent-indigo), var(--accent-emerald))",
                  }}
                />
              </div>
            </motion.div>
          </SpatialTilt>
        </div>
      </section>

      {/* Live Search Radar Banner */}
      <AnimatePresence>
        {searchRunning && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div
              className="glass-panel rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              style={{ border: "1px solid var(--accent-emerald)" }}
            >
              <div className="flex items-center gap-3.5">
                <div className="relative w-10 h-10 flex items-center justify-center shrink-0">
                  <span
                    className="radar-ping absolute inset-0 rounded-full"
                    style={{ backgroundColor: "var(--accent-emerald-soft)" }}
                  />
                  <span
                    className="relative w-9 h-9 rounded-full flex items-center justify-center"
                    style={{
                      backgroundColor: "var(--accent-emerald-soft)",
                      color: "var(--accent-emerald)",
                    }}
                  >
                    <Radar className="w-5 h-5 animate-spin" />
                  </span>
                </div>
                <div>
                  <p className="text-sm font-bold">
                    Varredura em andamento nas fontes selecionadas
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                    {enabledSources.map((src) => (
                      <span
                        key={src}
                        className="text-[11px] font-semibold px-2 py-0.5 rounded-full animate-pulse"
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
              </div>

              <div
                className="w-full sm:w-44 h-2 rounded-full overflow-hidden shrink-0"
                style={{ backgroundColor: "var(--bg-subtle)" }}
              >
                <motion.div
                  className="h-full w-1/2 rounded-full"
                  style={{
                    background:
                      "linear-gradient(90deg, var(--accent-emerald), var(--accent-indigo))",
                  }}
                  animate={{ x: ["-100%", "220%"] }}
                  transition={{ repeat: Infinity, duration: 1.15, ease: "easeInOut" }}
                />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Frosted Filter Toolbar */}
      <section className="glass-panel rounded-2xl p-3 flex flex-col gap-3 relative z-20">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Left: Status Pills (hidden in kanban since columns already group by status) or Quick Filters */}
          <div className="flex flex-wrap items-center gap-1.5">
            {viewMode !== "kanban" && (
              <>
                {[
                  { key: "", label: "Todas", count: totalCount, dotColor: "var(--text-primary)" },
                  ...ALL_STATUSES.map((s) => ({
                    key: s,
                    label: STATUS_LABELS[s],
                    count: byStatus[s] ?? 0,
                    dotColor: STATUS_META[s].dotColor,
                  })),
                ].map((item) => {
                  const active = activeStatus === item.key;
                  return (
                    <button
                      key={item.key || "all"}
                      type="button"
                      onClick={() => onStatusFilterChange(item.key)}
                      className="relative px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-colors"
                      style={{
                        color: active ? "#ffffff" : "var(--text-secondary)",
                        backgroundColor: active ? "transparent" : "var(--bg-card)",
                        border: active
                          ? "1px solid transparent"
                          : "1px solid var(--border-hairline)",
                      }}
                    >
                      {active && (
                        <motion.span
                          layoutId="status-bg"
                          transition={{ type: "spring", stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-full shadow-xs"
                          style={{
                            background:
                              "linear-gradient(135deg, var(--accent-emerald) 0%, var(--accent-cobalt) 100%)",
                          }}
                        />
                      )}
                      <span className="relative z-10 flex items-center gap-1.5">
                        {!active && (
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ backgroundColor: item.dotColor }}
                          />
                        )}
                        <span>{item.label}</span>
                        <span className="font-mono-num text-[11px] opacity-80">{item.count}</span>
                      </span>
                    </button>
                  );
                })}
                <span
                  className="hidden sm:inline-block h-5 w-px mx-1"
                  style={{ backgroundColor: "var(--border-hairline)" }}
                />
              </>
            )}

            {/* Quick inline filters */}
            <button
              type="button"
              onClick={() => onModalityChange(modality === "remoto" ? "" : "remoto")}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all"
              style={{
                backgroundColor:
                  modality === "remoto" ? "var(--accent-emerald)" : "var(--bg-card)",
                color:
                  modality === "remoto" ? "var(--accent-emerald-ink)" : "var(--text-secondary)",
                border:
                  modality === "remoto"
                    ? "1px solid var(--accent-emerald)"
                    : "1px solid var(--border-hairline)",
              }}
            >
              <Globe className="w-3 h-3" />
              <span>Remoto</span>
            </button>

            <button
              type="button"
              onClick={() => onModalityChange(modality === "hibrido" ? "" : "hibrido")}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all"
              style={{
                backgroundColor:
                  modality === "hibrido" ? "var(--accent-cobalt)" : "var(--bg-card)",
                color: modality === "hibrido" ? "#ffffff" : "var(--text-secondary)",
                border:
                  modality === "hibrido"
                    ? "1px solid var(--accent-cobalt)"
                    : "1px solid var(--border-hairline)",
              }}
            >
              <MapPin className="w-3 h-3" />
              <span>Híbrido</span>
            </button>

            <button
              type="button"
              onClick={() => onMinScoreChange(minScore === 70 ? 0 : 70)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all"
              style={{
                backgroundColor:
                  minScore === 70 ? "var(--status-success-bg)" : "var(--bg-card)",
                color: minScore === 70 ? "var(--status-success)" : "var(--text-secondary)",
                border:
                  minScore === 70
                    ? "1px solid var(--accent-emerald)"
                    : "1px solid var(--border-hairline)",
              }}
            >
              <Sparkles className="w-3 h-3" />
              <span>Match ≥ 70%</span>
            </button>
          </div>

          {/* Right: Popovers */}
          <div ref={popoverWrapRef} className="relative flex flex-wrap items-center gap-2">
            {/* Popover Filtros */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenPopover(openPopover === "filters" ? null : "filters")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: "var(--bg-card)",
                  border:
                    activeFiltersCount > 0
                      ? "1px solid var(--accent-emerald)"
                      : "1px solid var(--border-hairline)",
                  color: "var(--text-primary)",
                }}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Filtros{activeFiltersCount > 0 ? ` (${activeFiltersCount})` : ""}</span>
                <ChevronDown className="w-3.5 h-3.5 opacity-60" />
              </button>

              <AnimatePresence>
                {openPopover === "filters" && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.97 }}
                    transition={{ duration: 0.16 }}
                    className="glass-panel-strong absolute right-0 mt-2 w-80 rounded-2xl p-4 z-40 flex flex-col gap-3.5"
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className="text-xs font-bold uppercase tracking-wider"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Refinar busca
                      </span>
                      {activeFiltersCount > 0 && (
                        <button
                          type="button"
                          onClick={clearAllFilters}
                          className="text-xs font-semibold cursor-pointer"
                          style={{ color: "var(--accent-link)" }}
                        >
                          Limpar tudo
                        </button>
                      )}
                    </div>

                    <label className="flex flex-col gap-1 text-xs font-semibold">
                      <span style={{ color: "var(--text-muted)" }}>Modalidade</span>
                      <select
                        value={modality}
                        onChange={(e) => onModalityChange(e.target.value)}
                        className="input-modern rounded-xl px-3 py-2 text-sm"
                      >
                        <option value="">Todas</option>
                        <option value="remoto">Remoto (Brasil)</option>
                        <option value="remoto_internacional">Remoto · Internacional</option>
                        <option value="hibrido">Híbrido</option>
                        <option value="presencial">Presencial</option>
                      </select>
                    </label>

                    {trackOptions.length > 1 && (
                      <label className="flex flex-col gap-1 text-xs font-semibold">
                        <span style={{ color: "var(--text-muted)" }}>Trilha</span>
                        <select
                          value={track}
                          onChange={(e) => onTrackChange(e.target.value)}
                          className="input-modern rounded-xl px-3 py-2 text-sm"
                        >
                          <option value="">Todas</option>
                          {trackOptions.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    <label className="flex flex-col gap-1 text-xs font-semibold">
                      <span style={{ color: "var(--text-muted)" }}>Fonte</span>
                      <select
                        value={source}
                        onChange={(e) => onSourceChange(e.target.value)}
                        className="input-modern rounded-xl px-3 py-2 text-sm"
                      >
                        <option value="">Todas</option>
                        <option value="linkedin">LinkedIn</option>
                        <option value="programathor">ProgramaThor</option>
                        <option value="vagas_com">Vagas.com</option>
                        <option value="gupy">Gupy</option>
                        <option value="github">GitHub</option>
                        <option value="gemini_search">Gemini Web</option>
                        <option value="manual">Manual</option>
                      </select>
                    </label>

                    <label className="flex flex-col gap-1 text-xs font-semibold">
                      <span style={{ color: "var(--text-muted)" }}>Score mínimo</span>
                      <select
                        value={String(minScore)}
                        onChange={(e) => onMinScoreChange(Number(e.target.value))}
                        className="input-modern rounded-xl px-3 py-2 text-sm"
                      >
                        <option value="0">Qualquer score</option>
                        <option value="50">50% ou mais</option>
                        <option value="70">70% ou mais</option>
                        <option value="85">85% ou mais</option>
                      </select>
                    </label>

                    <label className="flex flex-col gap-1 text-xs font-semibold">
                      <span style={{ color: "var(--text-muted)" }}>Ordenação</span>
                      <select
                        value={sort}
                        onChange={(e) => onSortChange(e.target.value)}
                        className="input-modern rounded-xl px-3 py-2 text-sm"
                      >
                        <option value="score">Maior compatibilidade</option>
                        <option value="recent">Mais recentes</option>
                        <option value="published">Data da publicação</option>
                      </select>
                    </label>

                    <button
                      type="button"
                      onClick={async () => {
                        setOpenPopover(null);
                        await onPruneJobs();
                      }}
                      className="mt-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors hover:opacity-85"
                      style={{
                        backgroundColor: "var(--bg-subtle)",
                        color: "var(--text-secondary)",
                        border: "1px solid var(--border-hairline)",
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Limpar vagas fora do nível atual</span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Popover Fontes & IA */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenPopover(openPopover === "sources" ? null : "sources")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: "var(--bg-card)",
                  border: "1px solid var(--border-hairline)",
                  color: "var(--text-primary)",
                }}
              >
                <Sparkles className="w-3.5 h-3.5" style={{ color: "var(--accent-emerald)" }} />
                <span>Fontes ({enabledSources.length})</span>
                <ChevronDown className="w-3.5 h-3.5 opacity-60" />
              </button>

              <AnimatePresence>
                {openPopover === "sources" && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.97 }}
                    transition={{ duration: 0.16 }}
                    className="glass-panel-strong absolute right-0 mt-2 w-72 rounded-2xl p-4 z-40 flex flex-col gap-3"
                  >
                    <p
                      className="text-xs font-bold uppercase tracking-wider"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Portais de coleta
                    </p>
                    <div className="flex flex-col gap-2.5">
                      {[
                        { id: "linkedin", label: "LinkedIn" },
                        { id: "programathor", label: "ProgramaThor" },
                        { id: "vagas_com", label: "Vagas.com" },
                        { id: "gupy", label: "Portal Gupy" },
                        { id: "github", label: "GitHub Vagas BR" },
                        {
                          id: "gemini_search",
                          label: "Busca Web Gemini",
                          description: "Requer Grounding pago",
                        },
                      ].map((src) => (
                        <ToggleSwitch
                          key={src.id}
                          checked={enabledSources.includes(src.id)}
                          onChange={() => onToggleSource(src.id)}
                          label={src.label}
                          description={src.description}
                        />
                      ))}
                    </div>
                    <hr style={{ borderColor: "var(--border-hairline)" }} />
                    <ToggleSwitch
                      checked={useAiOnSearch}
                      onChange={onToggleUseAiOnSearch}
                      label="Avaliar com Gemini IA"
                      description="Gera resumo, gaps e pitch automaticamente"
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Popover Exportar */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenPopover(openPopover === "export" ? null : "export")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: "var(--bg-card)",
                  border: "1px solid var(--border-hairline)",
                  color: "var(--text-primary)",
                }}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exportar</span>
              </button>

              <AnimatePresence>
                {openPopover === "export" && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.97 }}
                    transition={{ duration: 0.16 }}
                    className="glass-panel-strong absolute right-0 mt-2 w-56 rounded-2xl p-2 z-40 flex flex-col gap-1"
                  >
                    <a
                      href={mdUrl}
                      onClick={() => setOpenPopover(null)}
                      className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors hover:opacity-85"
                      style={{ color: "var(--text-primary)" }}
                    >
                      <FileText
                        className="w-4 h-4 shrink-0"
                        style={{ color: "var(--accent-cobalt)" }}
                      />
                      <div className="flex flex-col leading-tight">
                        <span>Relatório Markdown</span>
                        <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          Formato .md estruturado
                        </span>
                      </div>
                    </a>
                    <a
                      href={csvUrl}
                      onClick={() => setOpenPopover(null)}
                      className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors hover:opacity-85"
                      style={{ color: "var(--text-primary)" }}
                    >
                      <FileSpreadsheet
                        className="w-4 h-4 shrink-0"
                        style={{ color: "var(--accent-emerald)" }}
                      />
                      <div className="flex flex-col leading-tight">
                        <span>Planilha Excel</span>
                        <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          Arquivo .csv compatível
                        </span>
                      </div>
                    </a>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* Removable Active Filter Chips */}
        <AnimatePresence>
          {hasAnyFilter && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              className="flex flex-wrap items-center gap-2 text-xs pt-2"
              style={{ borderTop: "1px solid var(--border-hairline)" }}
            >
              <span style={{ color: "var(--text-muted)" }}>Filtros ativos:</span>
              {query.trim() && (
                <button
                  type="button"
                  onClick={() => onQueryChange("")}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold cursor-pointer"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    border: "1px solid var(--border-hairline)",
                    color: "var(--text-primary)",
                  }}
                >
                  <span>Busca: "{query.trim()}"</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {modality && (
                <button
                  type="button"
                  onClick={() => onModalityChange("")}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold cursor-pointer"
                  style={{
                    backgroundColor: "var(--accent-emerald-soft)",
                    color: "var(--status-success)",
                  }}
                >
                  <span>{MODALITY_LABELS[modality] || modality}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {track && (
                <button
                  type="button"
                  onClick={() => onTrackChange("")}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold cursor-pointer"
                  style={{
                    backgroundColor: "var(--accent-cobalt-soft)",
                    color: "var(--accent-link)",
                  }}
                >
                  <span>{trackNames[track] || track}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {source && (
                <button
                  type="button"
                  onClick={() => onSourceChange("")}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold cursor-pointer"
                  style={{
                    backgroundColor: "var(--accent-cobalt-soft)",
                    color: "var(--accent-link)",
                  }}
                >
                  <span>{SOURCE_LABELS[source] || source}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {minScore > 0 && (
                <button
                  type="button"
                  onClick={() => onMinScoreChange(0)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold cursor-pointer"
                  style={{
                    backgroundColor: "var(--status-success-bg)",
                    color: "var(--status-success)",
                  }}
                >
                  <span>Score ≥ {minScore}%</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {sort !== "score" && (
                <button
                  type="button"
                  onClick={() => onSortChange("score")}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold cursor-pointer"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    border: "1px solid var(--border-hairline)",
                    color: "var(--text-secondary)",
                  }}
                >
                  <span>Ordem: {SORT_LABELS[sort] || sort}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              <button
                type="button"
                onClick={clearAllFilters}
                className="ml-auto text-xs font-semibold cursor-pointer hover:underline"
                style={{ color: "var(--text-muted)" }}
              >
                Limpar tudo
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      {/* Main View Stage */}
      {jobs.length === 0 ? (
        <motion.div
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          className="glass-panel rounded-3xl p-12 text-center max-w-xl mx-auto my-4 relative overflow-hidden"
        >
          <div className="hero-grid-pattern absolute inset-0 pointer-events-none opacity-70" />
          <div
            className="relative w-24 h-24 mx-auto rounded-3xl flex items-center justify-center mb-4 p-2"
            style={{
              background:
                "linear-gradient(145deg, rgba(249, 231, 168, 0.48) 0%, var(--accent-emerald-soft) 100%)",
              border: "1px solid var(--border-hairline)",
            }}
          >
            <img
              src={`${import.meta.env.BASE_URL}brand/mascot-front.png`}
              alt="Mascote Karreira acenando"
              className="float-weightless w-full h-full object-contain"
            />
          </div>
          <h3 className="relative text-xl font-bold">Nenhuma vaga encontrada</h3>
          <p
            className="relative text-sm mt-2 leading-relaxed"
            style={{ color: "var(--text-muted)" }}
          >
            Execute uma nova varredura para coletar oportunidades compatíveis com seu perfil ou
            ajuste os filtros aplicados.
          </p>
          <div className="relative flex flex-wrap items-center justify-center gap-3 mt-6">
            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.96 }}
              onClick={onStartSearch}
              className="btn-shimmer px-5 py-2.5 rounded-full text-sm font-bold cursor-pointer"
            >
              Executar busca agora
            </motion.button>
            <button
              type="button"
              onClick={onGoToSettings}
              className="px-5 py-2.5 rounded-full text-sm font-semibold cursor-pointer"
              style={{
                backgroundColor: "var(--bg-subtle)",
                color: "var(--text-primary)",
                border: "1px solid var(--border-hairline)",
              }}
            >
              Configurar Gemini
            </button>
          </div>
        </motion.div>
      ) : viewMode === "grid" ? (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-5">
            {jobs.map((job, idx) => (
              <JobBentoCard
                key={job.id}
                job={job}
                index={idx}
                selected={inspectorOpen && job.id === selectedJobId}
                onSelect={onSelectJob}
                onToggleSave={(id, nextStatus) => onChangeJobStatus(id, nextStatus)}
                trackName={job.track ? trackNames[job.track] : undefined}
              />
            ))}
          </div>

          <JobInspector
            job={selectedJob}
            mode="drawer"
            open={inspectorOpen}
            onClose={onCloseInspector}
            hasPrev={hasPrev}
            hasNext={hasNext}
            onPrev={handlePrevJob}
            onNext={handleNextJob}
            onChangeStatus={onChangeJobStatus}
            onSaveNotes={onSaveNotes}
            onAnalyzeAi={onAnalyzeAi}
            onDelete={onDeleteJob}
            analyzing={selectedJob !== null && analyzingJobId === selectedJob.id}
            feedback={detailFeedback}
            trackName={selectedJob?.track ? trackNames[selectedJob.track] : undefined}
          />
        </>
      ) : viewMode === "kanban" ? (
        <>
          <KanbanBoard
            jobs={jobs}
            selectedJobId={inspectorOpen ? selectedJobId : null}
            onSelectJob={onSelectJob}
            onChangeJobStatus={onChangeJobStatus}
            trackNames={trackNames}
          />

          <JobInspector
            job={selectedJob}
            mode="drawer"
            open={inspectorOpen}
            onClose={onCloseInspector}
            hasPrev={hasPrev}
            hasNext={hasNext}
            onPrev={handlePrevJob}
            onNext={handleNextJob}
            onChangeStatus={onChangeJobStatus}
            onSaveNotes={onSaveNotes}
            onAnalyzeAi={onAnalyzeAi}
            onDelete={onDeleteJob}
            analyzing={selectedJob !== null && analyzingJobId === selectedJob.id}
            feedback={detailFeedback}
            trackName={selectedJob?.track ? trackNames[selectedJob.track] : undefined}
          />
        </>
      ) : (
        /* Split Mode ("Foco") */
        <div className="grid grid-cols-1 lg:grid-cols-[400px_minmax(0,1fr)] gap-5 items-start">
          <div className="flex flex-col gap-3">
            <div
              className="flex items-center justify-between px-1 text-xs font-semibold"
              style={{ color: "var(--text-muted)" }}
            >
              <span>
                <strong className="font-mono-num" style={{ color: "var(--text-primary)" }}>
                  {jobs.length}
                </strong>{" "}
                {jobs.length === 1 ? "oportunidade exibida" : "oportunidades exibidas"}
              </span>
              <span className="hidden lg:inline-flex items-center gap-1">
                <kbd
                  className="px-1.5 py-0.5 rounded font-mono-num text-[10px]"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    border: "1px solid var(--border-hairline)",
                  }}
                >
                  ↑
                </kbd>
                <kbd
                  className="px-1.5 py-0.5 rounded font-mono-num text-[10px]"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    border: "1px solid var(--border-hairline)",
                  }}
                >
                  ↓
                </kbd>
                <span>navegar</span>
              </span>
            </div>

            <div className="flex flex-col gap-3 lg:max-h-[calc(100vh-140px)] lg:overflow-y-auto clean-scroll lg:pr-1">
              {jobs.map((job, idx) => (
                <JobCard
                  key={job.id}
                  job={job}
                  index={idx}
                  selected={job.id === selectedJobId}
                  onSelect={onSelectJob}
                  onToggleSave={(id, nextStatus) => onChangeJobStatus(id, nextStatus)}
                  trackName={job.track ? trackNames[job.track] : undefined}
                />
              ))}
            </div>
          </div>

          <JobInspector
            job={selectedJob}
            mode="docked"
            open={inspectorOpen}
            onClose={onCloseInspector}
            hasPrev={hasPrev}
            hasNext={hasNext}
            onPrev={handlePrevJob}
            onNext={handleNextJob}
            onChangeStatus={onChangeJobStatus}
            onSaveNotes={onSaveNotes}
            onAnalyzeAi={onAnalyzeAi}
            onDelete={onDeleteJob}
            analyzing={selectedJob !== null && analyzingJobId === selectedJob.id}
            feedback={detailFeedback}
            trackName={selectedJob?.track ? trackNames[selectedJob.track] : undefined}
          />
        </div>
      )}
    </div>
  );
}
