import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowUpRight,
  Bookmark,
  CalendarCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Copy,
  EyeOff,
  FileText,
  Globe,
  MapPin,
  MessageSquare,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { Job, JobStatus } from "../types";
import {
  companyAvatar,
  formatRelativeDate,
  isRemoteModality,
  modalityLabel as formatModality,
  safeHttpUrl,
  SENIORITY_LABELS,
  SOURCE_LABELS,
} from "../utils";
import { ScoreRing } from "./ui/ScoreRing";

type InspectorTab = "ai" | "pitch" | "desc";

interface JobInspectorProps {
  job: Job | null;
  mode: "drawer" | "docked";
  open: boolean;
  onClose: () => void;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onChangeStatus: (jobId: number, status: JobStatus) => Promise<void>;
  onSaveNotes: (jobId: number, notes: string) => Promise<void>;
  onAnalyzeAi: (jobId: number) => Promise<void>;
  onDelete: (jobId: number) => Promise<void>;
  analyzing: boolean;
  feedback: { text: string; type: "success" | "error" } | null;
  trackName?: string;
}

const PIPELINE_STEPS: Array<{
  key: JobStatus;
  label: string;
  Icon: typeof CircleDot;
}> = [
  { key: "nova", label: "Nova", Icon: CircleDot },
  { key: "salva", label: "Salva", Icon: Bookmark },
  { key: "aplicada", label: "Aplicada", Icon: Send },
  { key: "entrevista", label: "Entrevista", Icon: CalendarCheck },
];

const INSPECTOR_TABS: Array<{
  key: InspectorTab;
  label: string;
  Icon: typeof Sparkles;
}> = [
  { key: "ai", label: "Análise", Icon: Sparkles },
  { key: "pitch", label: "Mensagem e notas", Icon: MessageSquare },
  { key: "desc", label: "Descrição", Icon: FileText },
];

export function JobInspector({
  job,
  mode,
  open,
  onClose,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onChangeStatus,
  onSaveNotes,
  onAnalyzeAi,
  onDelete,
  analyzing,
  feedback,
  trackName,
}: JobInspectorProps) {
  const [innerTab, setInnerTab] = useState<InspectorTab>("ai");
  const [notes, setNotes] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setNotes(job?.notes || "");
    setCopied(false);
  }, [job?.id, job?.notes]);

  const handleCopyPitch = async () => {
    if (!job?.ai_pitch) return;
    try {
      await navigator.clipboard.writeText(job.ai_pitch);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleNotesSave = async () => {
    if (!job) return;
    setSavingNotes(true);
    try {
      await onSaveNotes(job.id, notes);
    } finally {
      setSavingNotes(false);
    }
  };

  const renderContent = (suffix: "drawer" | "docked") => {
    if (!job) {
      return (
        <div className="glass-panel rounded-3xl p-12 text-center flex flex-col items-center justify-center min-h-[460px] relative overflow-hidden">
          <div className="hero-grid-pattern absolute inset-0 pointer-events-none opacity-60" />
          <div
            className="relative w-24 h-24 rounded-3xl flex items-center justify-center mb-4 p-2"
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
          <p className="relative font-display text-xl font-bold">
            Selecione uma oportunidade
          </p>
          <p className="relative text-sm mt-2 max-w-md" style={{ color: "var(--text-muted)" }}>
            Escolha uma vaga na lista ao lado para inspecionar o match completo, pontos fortes e
            abordagem personalizada.
          </p>
        </div>
      );
    }

    const avatar = companyAvatar(job.company);
    const externalUrl = safeHttpUrl(job.url);
    const modLabel = formatModality(job.modality, job.location);
    const sourceLabel = SOURCE_LABELS[job.source] || job.source;
    const dateLabel = formatRelativeDate(job.published_at || job.created_at);
    const seniorityLabel =
      job.seniority && job.seniority !== "nao_informado"
        ? SENIORITY_LABELS[job.seniority] || job.seniority
        : "";
    const tags = Array.isArray(job.tags) ? job.tags.filter(Boolean) : [];
    const isSaved = job.status === "salva";
    const notesDirty = notes !== (job.notes || "");

    const matchTier =
      job.match_score >= 75
        ? {
            label: "Combina muito com você",
            color: "var(--status-success)",
            gradient: "linear-gradient(90deg, var(--accent-emerald), var(--accent-ochre))",
          }
        : job.match_score >= 50
          ? {
              label: "Combina em parte",
              color: "var(--status-warn)",
              gradient: "linear-gradient(90deg, var(--status-warn), var(--accent-ochre))",
            }
          : {
              label: "Combina pouco",
              color: "var(--text-muted)",
              gradient: "linear-gradient(90deg, var(--text-muted), var(--border-strong))",
            };

    return (
      <AnimatePresence mode="wait">
        <motion.div
          key={job.id}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="glass-panel-strong rounded-3xl overflow-hidden flex flex-col"
        >
          {/* Drawer top controls (Anterior / Próxima / Fechar) */}
          {suffix === "drawer" && (
            <div
              className="px-5 py-3 flex items-center justify-between gap-2"
              style={{
                backgroundColor: "var(--bg-subtle)",
                borderBottom: "1px solid var(--border-hairline)",
              }}
            >
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!hasPrev}
                  onClick={onPrev}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    border: "1px solid var(--border-hairline)",
                    color: "var(--text-primary)",
                  }}
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Anterior</span>
                </button>
                <button
                  type="button"
                  disabled={!hasNext}
                  onClick={onNext}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    border: "1px solid var(--border-hairline)",
                    color: "var(--text-primary)",
                  }}
                >
                  <span>Próxima</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: "var(--bg-card)",
                  border: "1px solid var(--border-hairline)",
                  color: "var(--text-secondary)",
                }}
              >
                <X className="w-3.5 h-3.5" />
                <span>Fechar</span>
              </button>
            </div>
          )}

          {/* Company Spotlight Cover Strip */}
          <div className="relative">
            <div
              className="h-20 w-full relative overflow-hidden"
              style={{
                background: `linear-gradient(135deg, ${avatar.softBg} 0%, var(--accent-cobalt-soft) 55%, var(--accent-emerald-soft) 100%)`,
                borderBottom: "1px solid var(--border-hairline)",
              }}
            >
              <div className="hero-grid-pattern absolute inset-0 opacity-75" />
              <div className="absolute top-3 right-4 flex items-center gap-2 z-10">
                <span
                  className="glass-panel text-[11px] font-semibold px-2.5 py-1 rounded-full"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {sourceLabel}
                  {dateLabel ? ` · ${dateLabel}` : ""}
                </span>
              </div>
            </div>

            <div className="px-6 sm:px-7 pb-5">
              <div className="flex flex-wrap items-end justify-between gap-3 -mt-8 relative z-10">
                <div
                  className="w-16 h-16 rounded-2xl flex items-center justify-center font-display font-extrabold text-xl shadow-lg ring-4"
                  style={{
                    background: `linear-gradient(135deg, ${avatar.from}, ${avatar.to})`,
                    color: avatar.fg,
                    // @ts-expect-error Tailwind ring color token
                    "--tw-ring-color": "var(--bg-card)",
                  }}
                  aria-hidden="true"
                >
                  {avatar.initials}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2">
                  {externalUrl && (
                    <motion.a
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.97 }}
                      href={externalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs sm:text-sm font-bold shadow-sm"
                      style={{
                        backgroundColor: "var(--accent-cobalt)",
                        color: "#ffffff",
                      }}
                    >
                      <span>Abrir vaga</span>
                      <ArrowUpRight className="w-4 h-4" />
                    </motion.a>
                  )}

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.9 }}
                    onClick={() => onChangeStatus(job.id, isSaved ? "nova" : "salva")}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs sm:text-sm font-semibold cursor-pointer transition-colors"
                    style={{
                      backgroundColor: isSaved ? "var(--accent-indigo-soft)" : "var(--bg-subtle)",
                      color: isSaved ? "var(--accent-indigo)" : "var(--text-primary)",
                      border: "1px solid var(--border-hairline)",
                    }}
                  >
                    <Bookmark className="w-4 h-4" fill={isSaved ? "currentColor" : "none"} />
                    <span>{isSaved ? "Salva" : "Salvar"}</span>
                  </motion.button>

                  <button
                    type="button"
                    onClick={() => onDelete(job.id)}
                    title="Excluir vaga"
                    aria-label="Excluir vaga"
                    className="p-2 rounded-full cursor-pointer transition-colors hover:opacity-80"
                    style={{
                      backgroundColor: "var(--bg-subtle)",
                      border: "1px solid var(--border-hairline)",
                      color: "var(--text-muted)",
                    }}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="mt-4">
                <h2 className="text-xl sm:text-2xl font-extrabold leading-tight">
                  {job.title}
                </h2>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 mt-2 text-sm">
                  <span className="font-semibold" style={{ color: "var(--text-primary)" }}>
                    {job.company}
                  </span>
                  <span style={{ color: "var(--border-strong)" }}>•</span>
                  <span
                    className="inline-flex items-center gap-1"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {isRemoteModality(job.modality) ? (
                      <Globe className="w-3.5 h-3.5" style={{ color: "var(--accent-emerald)" }} />
                    ) : (
                      <MapPin className="w-3.5 h-3.5" style={{ color: "var(--accent-cobalt)" }} />
                    )}
                    <span>{modLabel}</span>
                  </span>
                  {trackName && (
                    <>
                      <span style={{ color: "var(--border-strong)" }}>•</span>
                      <span
                        className="text-xs font-semibold px-2.5 py-0.5 rounded-full"
                        style={{
                          backgroundColor: "var(--accent-cobalt-soft)",
                          color: "var(--accent-link)",
                        }}
                      >
                        {trackName}
                      </span>
                    </>
                  )}
                  {seniorityLabel && (
                    <span
                      className="text-xs font-semibold px-2.5 py-0.5 rounded-full"
                      style={{
                        backgroundColor: "var(--bg-subtle)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      {seniorityLabel}
                    </span>
                  )}
                  {job.salary && (
                    <span
                      className="font-mono-num text-xs font-bold px-2.5 py-0.5 rounded-full"
                      style={{
                        backgroundColor: "var(--status-success-bg)",
                        color: "var(--status-success)",
                      }}
                    >
                      {job.salary}
                    </span>
                  )}
                </div>
              </div>

              {/* Pipeline Stepper */}
              <div
                className="mt-5 rounded-2xl p-1.5 flex flex-wrap items-center justify-between gap-2"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  border: "1px solid var(--border-hairline)",
                }}
              >
                <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Etapa da candidatura">
                  {PIPELINE_STEPS.map(({ key, label, Icon }) => {
                    const active = job.status === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onChangeStatus(job.id, key)}
                        className="relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors"
                        style={{
                          color: active ? "var(--text-primary)" : "var(--text-muted)",
                        }}
                      >
                        {active && (
                          <motion.span
                            layoutId={`inspector-status-${suffix}`}
                            transition={{ type: "spring", stiffness: 420, damping: 32 }}
                            className="absolute inset-0 rounded-xl"
                            style={{
                              backgroundColor: "var(--bg-card)",
                              border: "1px solid var(--border-hairline)",
                              boxShadow: "var(--shadow-card)",
                            }}
                          />
                        )}
                        <Icon
                          className="relative z-10 w-3.5 h-3.5"
                          style={{
                            color: active ? "var(--accent-emerald)" : "currentColor",
                          }}
                        />
                        <span className="relative z-10">{label}</span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onChangeStatus(job.id, job.status === "ignorada" ? "nova" : "ignorada")
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer"
                  style={{
                    backgroundColor:
                      job.status === "ignorada" ? "var(--bg-card)" : "transparent",
                    color:
                      job.status === "ignorada" ? "var(--status-danger)" : "var(--text-muted)",
                  }}
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>{job.status === "ignorada" ? "Ignorada" : "Ignorar"}</span>
                </button>
              </div>

              {/* 3 Internal Inspector Tabs */}
              <div
                className="mt-4 flex items-center gap-1 p-1 rounded-2xl"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  border: "1px solid var(--border-hairline)",
                }}
                role="tablist"
              >
                {INSPECTOR_TABS.map(({ key, label, Icon }) => {
                  const active = innerTab === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setInnerTab(key)}
                      className="relative flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors"
                      style={{
                        color: active ? "var(--text-primary)" : "var(--text-muted)",
                      }}
                    >
                      {active && (
                        <motion.span
                          layoutId={`inspector-tab-${suffix}`}
                          transition={{ type: "spring", stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-xl"
                          style={{
                            backgroundColor: "var(--bg-card)",
                            boxShadow: "var(--shadow-card)",
                            border: "1px solid var(--border-hairline)",
                          }}
                        />
                      )}
                      <Icon
                        className="relative z-10 w-3.5 h-3.5"
                        style={{
                          color: active ? "var(--accent-emerald)" : "currentColor",
                        }}
                      />
                      <span className="relative z-10 truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Tab Panels */}
          <div className="px-6 sm:px-7 pb-7">
            <AnimatePresence mode="wait">
              {innerTab === "ai" && (
                <motion.div
                  key="tab-ai"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18 }}
                  className="flex flex-col gap-5"
                >
                  {/* Match Intelligence Card */}
                  <div
                    className="rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    style={{
                      backgroundColor: "var(--bg-subtle)",
                      border: "1px solid var(--border-hairline)",
                    }}
                  >
                    <div className="flex items-center gap-4 flex-1 min-w-[220px]">
                      <ScoreRing score={job.match_score} size="lg" showGlow />
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="font-display font-bold text-base"
                            style={{ color: matchTier.color }}
                          >
                            {matchTier.label}
                          </span>
                          {job.analysis_source === "gemini" && (
                            <span className="ai-badge-gradient inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full">
                              <Sparkles className="w-3 h-3" />
                              Gemini IA
                            </span>
                          )}
                        </div>
                        <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
                          {job.analysis_source === "gemini"
                            ? "Compatibilidade avaliada semanticamente pelo Gemini"
                            : "Pontuação heurística inicial — clique para análise profunda"}
                        </p>
                        <div
                          className="h-2 w-full rounded-full overflow-hidden mt-3"
                          style={{ backgroundColor: "var(--border-hairline)" }}
                        >
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{
                              width: `${Math.max(0, Math.min(100, job.match_score))}%`,
                            }}
                            transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                            className="h-full rounded-full"
                            style={{ background: matchTier.gradient }}
                          />
                        </div>
                      </div>
                    </div>

                    <motion.button
                      type="button"
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.96 }}
                      disabled={analyzing}
                      onClick={() => onAnalyzeAi(job.id)}
                      className="btn-shimmer inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full text-sm font-bold cursor-pointer disabled:opacity-65 shrink-0"
                    >
                      <Sparkles className={`w-4 h-4 ${analyzing ? "animate-spin" : ""}`} />
                      <span>{analyzing ? "Analisando..." : "Analisar com Gemini"}</span>
                    </motion.button>
                  </div>

                  {/* Feedback Inline */}
                  <AnimatePresence>
                    {feedback && (
                      <motion.div
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0 }}
                        role="status"
                        className="rounded-xl px-4 py-3 text-sm font-semibold flex items-center gap-2"
                        style={{
                          backgroundColor:
                            feedback.type === "error"
                              ? "var(--status-danger-bg)"
                              : "var(--status-success-bg)",
                          color:
                            feedback.type === "error"
                              ? "var(--status-danger)"
                              : "var(--status-success)",
                          border: "1px solid var(--border-hairline)",
                        }}
                      >
                        {feedback.type === "error" ? (
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                        ) : (
                          <Check className="w-4 h-4 shrink-0" />
                        )}
                        <span>{feedback.text}</span>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Resumo */}
                  <section
                    className="rounded-2xl p-4 sm:p-5"
                    style={{
                      backgroundColor: "var(--bg-subtle)",
                      borderLeft: "4px solid var(--accent-emerald)",
                    }}
                  >
                    <h3
                      className="text-xs font-bold uppercase tracking-wider mb-1.5"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Resumo da aderência
                    </h3>
                    <p
                      className="text-[14.5px] leading-relaxed"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {job.ai_summary || "Sem resumo disponível ainda."}
                    </p>
                  </section>

                  {/* Strengths & Gaps */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {job.ai_strengths.length > 0 && (
                    <section
                      className="rounded-2xl p-5"
                      style={{
                        backgroundColor: "var(--status-success-bg)",
                        border: "1px solid rgba(104, 115, 84, 0.24)",
                      }}
                    >
                      <h3
                        className="text-sm font-bold mb-3 flex items-center gap-2"
                        style={{ color: "var(--status-success)" }}
                      >
                        <Check className="w-4 h-4" />
                        <span>Você já tem</span>
                      </h3>
                      {job.ai_strengths.length > 0 ? (
                        <ul
                          className="flex flex-col gap-2.5 text-sm"
                          style={{ color: "var(--text-primary)" }}
                        >
                          {job.ai_strengths.map((item, idx) => (
                            <li key={idx} className="flex items-start gap-2.5">
                              <span
                                className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5"
                                style={{
                                  backgroundColor: "var(--bg-card)",
                                  color: "var(--status-success)",
                                }}
                              >
                                <Check className="w-3 h-3" />
                              </span>
                              <span className="leading-snug">{item}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                          Nenhum ponto forte listado ainda.
                        </p>
                      )}
                    </section>
                    )}

                    {job.ai_gaps.length > 0 && (
                    <section
                      className="rounded-2xl p-5"
                      style={{
                        backgroundColor: "var(--status-warn-bg)",
                        border: "1px solid rgba(180, 118, 44, 0.24)",
                      }}
                    >
                      <h3
                        className="text-sm font-bold mb-3 flex items-center gap-2"
                        style={{ color: "var(--status-warn)" }}
                      >
                        <AlertTriangle className="w-4 h-4" />
                        <span>Vale estudar</span>
                      </h3>
                      {job.ai_gaps.length > 0 ? (
                        <ul
                          className="flex flex-col gap-2.5 text-sm"
                          style={{ color: "var(--text-primary)" }}
                        >
                          {job.ai_gaps.map((item, idx) => (
                            <li key={idx} className="flex items-start gap-2.5">
                              <span
                                className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5"
                                style={{
                                  backgroundColor: "var(--bg-card)",
                                  color: "var(--status-warn)",
                                }}
                              >
                                <AlertTriangle className="w-3 h-3" />
                              </span>
                              <span className="leading-snug">{item}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                          Nenhum gap crítico identificado.
                        </p>
                      )}
                    </section>
                    )}
                  </div>

                  {/* CV Tips */}
                  {job.ai_cv_tips.length > 0 && (
                    <section>
                      <h3 className="text-base font-bold mb-3">Como adaptar seu currículo</h3>
                      <ol className="flex flex-col gap-2.5 text-sm">
                        {job.ai_cv_tips.map((tip, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-3 rounded-xl p-3.5"
                            style={{
                              backgroundColor: "var(--bg-subtle)",
                              border: "1px solid var(--border-hairline)",
                            }}
                          >
                            <span
                              className="font-mono-num text-xs font-bold px-2 py-0.5 rounded-md mt-0.5 shrink-0"
                              style={{
                                backgroundColor: "var(--accent-emerald-soft)",
                                color: "var(--status-success)",
                              }}
                            >
                              {String(idx + 1).padStart(2, "0")}
                            </span>
                            <span
                              className="leading-relaxed"
                              style={{ color: "var(--text-primary)" }}
                            >
                              {tip}
                            </span>
                          </li>
                        ))}
                      </ol>
                    </section>
                  )}

                  {/* Tech Tags */}
                  {tags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {tags.map((tag) => (
                        <span
                          key={tag}
                          className="text-xs font-semibold px-2.5 py-1 rounded-lg"
                          style={{
                            backgroundColor: "var(--bg-subtle)",
                            color: "var(--text-secondary)",
                            border: "1px solid var(--border-hairline)",
                          }}
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </motion.div>
              )}

              {innerTab === "pitch" && (
                <motion.div
                  key="tab-pitch"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18 }}
                  className="flex flex-col gap-6"
                >
                  <section>
                    <div className="flex items-center justify-between gap-3 mb-2.5">
                      <h3 className="text-base font-bold">Mensagem para o recrutador</h3>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.94 }}
                        onClick={handleCopyPitch}
                        disabled={!job.ai_pitch}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer disabled:opacity-50"
                        style={{
                          backgroundColor: copied
                            ? "var(--status-success-bg)"
                            : "var(--bg-subtle)",
                          color: copied ? "var(--status-success)" : "var(--text-primary)",
                          border: "1px solid var(--border-hairline)",
                        }}
                      >
                        {copied ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copied ? "Copiado!" : "Copiar mensagem"}</span>
                      </motion.button>
                    </div>
                    <div
                      className="rounded-2xl p-5 text-sm leading-relaxed whitespace-pre-wrap"
                      style={{
                        backgroundColor: "var(--bg-subtle)",
                        borderLeft: "4px solid var(--accent-cobalt)",
                        color: "var(--text-primary)",
                      }}
                    >
                      {job.ai_pitch ||
                        "Clique em 'Analisar com Gemini' na aba Análise IA para gerar uma abordagem sob medida."}
                    </div>
                  </section>

                  <section>
                    <div className="flex items-center justify-between gap-3 mb-2.5">
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-bold">Suas anotações</h3>
                        {notesDirty && (
                          <span
                            className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full"
                            style={{
                              backgroundColor: "var(--status-warn-bg)",
                              color: "var(--status-warn)",
                            }}
                          >
                            Não salvo
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={savingNotes}
                        onClick={handleNotesSave}
                        className="px-4 py-1.5 rounded-full text-xs font-bold cursor-pointer disabled:opacity-50"
                        style={{
                          backgroundColor: notesDirty
                            ? "var(--accent-emerald)"
                            : "var(--bg-subtle)",
                          color: notesDirty
                            ? "var(--accent-emerald-ink)"
                            : "var(--text-primary)",
                          border: "1px solid var(--border-hairline)",
                        }}
                      >
                        {savingNotes ? "Salvando..." : "Salvar notas"}
                      </button>
                    </div>
                    <textarea
                      rows={6}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Ex.: Nome do recrutador, data da candidatura, etapas da entrevista, salário combinado..."
                      className="input-modern w-full rounded-2xl p-4 text-sm resize-y"
                    />
                  </section>
                </motion.div>
              )}

              {innerTab === "desc" && (
                <motion.div
                  key="tab-desc"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18 }}
                >
                  <div
                    className="rounded-2xl p-5 text-sm leading-relaxed whitespace-pre-wrap break-words"
                    style={{
                      backgroundColor: "var(--bg-subtle)",
                      border: "1px solid var(--border-hairline)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    {job.description || "Descrição completa não informada."}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      </AnimatePresence>
    );
  };

  if (mode === "docked") {
    return (
      <>
        {/* Desktop Docked Inspector */}
        <div className="hidden lg:block sticky top-4 max-h-[calc(100vh-32px)] overflow-y-auto clean-scroll pr-1">
          {renderContent("docked")}
        </div>

        {/* Mobile Drawer Fallback */}
        <AnimatePresence>
          {open && job && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="lg:hidden fixed inset-0 z-50 bg-black/45 flex justify-end"
              onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
              }}
            >
              <motion.aside
                initial={{ x: "100%" }}
                animate={{ x: 0 }}
                exit={{ x: "100%" }}
                transition={{ type: "spring", damping: 32, stiffness: 330 }}
                className="w-full max-w-[680px] h-full overflow-y-auto p-3 sm:p-5 clean-scroll"
                style={{ backgroundColor: "var(--bg-canvas)" }}
              >
                {renderContent("drawer")}
              </motion.aside>
            </motion.div>
          )}
        </AnimatePresence>
      </>
    );
  }

  return (
    <AnimatePresence>
      {open && job && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/45 flex justify-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 32, stiffness: 330 }}
            className="w-full max-w-[680px] h-full overflow-y-auto p-3 sm:p-5 clean-scroll"
            style={{ backgroundColor: "var(--bg-canvas)" }}
          >
            {renderContent("drawer")}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
