import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowUpRight,
  Bookmark,
  Briefcase,
  CalendarCheck,
  Check,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Copy,
  EyeOff,
  Globe,
  MapPin,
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

interface JobDetailProps {
  job: Job | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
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

export function JobDetail({
  job,
  mobileOpen,
  onCloseMobile,
  onChangeStatus,
  onSaveNotes,
  onAnalyzeAi,
  onDelete,
  analyzing,
  feedback,
  trackName,
}: JobDetailProps) {
  const [notes, setNotes] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);
  const [copied, setCopied] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);

  useEffect(() => {
    setNotes(job?.notes || "");
    setCopied(false);
    setDescExpanded(false);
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

  const renderBody = (layoutSuffix: "desktop" | "mobile") => {
    if (!job) {
      return (
        <div
          className="glass-panel rounded-3xl p-12 text-center flex flex-col items-center justify-center min-h-[460px] relative overflow-hidden"
        >
          <div className="hero-grid-pattern absolute inset-0 pointer-events-none opacity-60" />
          <div
            className="relative w-14 h-14 rounded-2xl flex items-center justify-center mb-4"
            style={{
              backgroundColor: "var(--accent-emerald-soft)",
              color: "var(--accent-emerald)",
            }}
          >
            <Briefcase className="w-6 h-6" />
          </div>
          <p className="relative font-display text-xl font-bold">
            Selecione uma oportunidade
          </p>
          <p className="relative text-sm mt-2 max-w-md" style={{ color: "var(--text-muted)" }}>
            Escolha uma vaga na lista à esquerda (ou navegue usando as setas{" "}
            <kbd
              className="px-1.5 py-0.5 rounded font-mono-num text-xs"
              style={{
                backgroundColor: "var(--bg-subtle)",
                border: "1px solid var(--border-hairline)",
              }}
            >
              ↑
            </kbd>{" "}
            <kbd
              className="px-1.5 py-0.5 rounded font-mono-num text-xs"
              style={{
                backgroundColor: "var(--bg-subtle)",
                border: "1px solid var(--border-hairline)",
              }}
            >
              ↓
            </kbd>
            ) para inspecionar o match detalhado e insights do Gemini.
          </p>
        </div>
      );
    }

    const avatar = companyAvatar(job.company);
    const externalUrl = safeHttpUrl(job.url);
    const modalityLabel = formatModality(job.modality, job.location);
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
            label: "Match Excelente",
            color: "var(--status-success)",
            gradient: "linear-gradient(90deg, var(--accent-emerald), #14b8a6)",
          }
        : job.match_score >= 50
          ? {
              label: "Boa Compatibilidade",
              color: "var(--status-warn)",
              gradient: "linear-gradient(90deg, #f59e0b, #eab308)",
            }
          : {
              label: "Aderência Inicial",
              color: "var(--text-muted)",
              gradient: "linear-gradient(90deg, var(--text-muted), var(--border-strong))",
            };

    const isLongDesc =
      (job.description || "").length > 900 ||
      (job.description || "").split("\n").length > 14;

    return (
      <AnimatePresence mode="wait">
        <motion.div
          key={job.id}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="glass-panel rounded-3xl overflow-hidden flex flex-col"
        >
          {/* Company Spotlight Cover Banner (estilo LinkedIn + Glassdoor) */}
          <div className="relative">
            <div
              className="h-24 w-full relative overflow-hidden"
              style={{
                background: `linear-gradient(135deg, ${avatar.softBg} 0%, var(--accent-cobalt-soft) 55%, var(--accent-emerald-soft) 100%)`,
                borderBottom: "1px solid var(--border-hairline)",
              }}
            >
              <div className="hero-grid-pattern absolute inset-0 opacity-75" />

              <div className="absolute top-3.5 right-4 flex items-center gap-2 z-10">
                <span
                  className="glass-panel text-[11px] font-semibold px-2.5 py-1 rounded-full"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {sourceLabel}
                  {dateLabel ? ` · ${dateLabel}` : ""}
                </span>
                <button
                  type="button"
                  onClick={onCloseMobile}
                  aria-label="Fechar detalhes"
                  className="lg:hidden glass-panel p-2 rounded-full cursor-pointer"
                  style={{ color: "var(--text-primary)" }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="px-6 sm:px-8 pb-6">
              <div className="flex flex-wrap items-end justify-between gap-4 -mt-8 relative z-10">
                <div
                  className="w-16 h-16 rounded-2xl flex items-center justify-center font-display font-extrabold text-xl shadow-lg ring-4"
                  style={{
                    background: `linear-gradient(135deg, ${avatar.from}, ${avatar.to})`,
                    color: avatar.fg,
                    boxShadow: "var(--shadow-elevated)",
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
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs sm:text-sm font-bold shadow-sm transition-all"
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
                      backgroundColor: isSaved ? "rgba(99, 102, 241, 0.14)" : "var(--bg-subtle)",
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
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mt-2 text-sm">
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
                    <span>{modalityLabel}</span>
                  </span>
                  {trackName && (
                    <>
                      <span style={{ color: "var(--border-strong)" }}>•</span>
                      <span
                        className="text-xs font-semibold px-2.5 py-0.5 rounded-full"
                        style={{ backgroundColor: "var(--accent-cobalt-soft)", color: "var(--accent-link)" }}
                      >
                        {trackName}
                      </span>
                    </>
                  )}
                  {seniorityLabel && (
                    <>
                      <span style={{ color: "var(--border-strong)" }}>•</span>
                      <span
                        className="text-xs font-semibold px-2.5 py-0.5 rounded-full"
                        style={{
                          backgroundColor: "var(--bg-subtle)",
                          color: "var(--text-secondary)",
                        }}
                      >
                        {seniorityLabel}
                      </span>
                    </>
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
            </div>
          </div>

          <div className="px-6 sm:px-8 pb-8 flex flex-col gap-6">
            {/* Pipeline de Candidatura Interativo */}
            <div
              className="rounded-2xl p-2 flex flex-wrap items-center justify-between gap-2"
              style={{
                backgroundColor: "var(--bg-subtle)",
                border: "1px solid var(--border-hairline)",
              }}
            >
              <div className="flex flex-wrap items-center gap-1">
                {PIPELINE_STEPS.map(({ key, label, Icon }) => {
                  const active = job.status === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onChangeStatus(job.id, key)}
                      className="relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors"
                      style={{
                        color: active ? "var(--text-primary)" : "var(--text-muted)",
                      }}
                    >
                      {active && (
                        <motion.span
                          layoutId={`detail-status-pill-${layoutSuffix}`}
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors"
                style={{
                  backgroundColor:
                    job.status === "ignorada" ? "var(--bg-card)" : "transparent",
                  color:
                    job.status === "ignorada" ? "var(--status-danger)" : "var(--text-muted)",
                  border:
                    job.status === "ignorada"
                      ? "1px solid var(--border-hairline)"
                      : "1px solid transparent",
                }}
              >
                <EyeOff className="w-3.5 h-3.5" />
                <span>{job.status === "ignorada" ? "Ignorada" : "Ignorar"}</span>
              </button>
            </div>

            {/* Match Intelligence Card */}
            <div
              className="rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-5 relative overflow-hidden"
              style={{
                backgroundColor: "var(--bg-subtle)",
                border: "1px solid var(--border-hairline)",
              }}
            >
              <div className="flex items-center gap-4 flex-1 min-w-[230px]">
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
                      : "Pontuação heurística preliminar — clique para análise profunda"}
                  </p>
                  <div
                    className="h-2 w-full rounded-full overflow-hidden mt-3"
                    style={{ backgroundColor: "var(--border-hairline)" }}
                  >
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.max(0, Math.min(100, job.match_score))}%` }}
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

            {/* Feedback inline da análise IA */}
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

            {/* Tech & Keyword Tags */}
            {tags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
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

            {/* Resumo da aderência */}
            <section
              className="rounded-2xl p-4 sm:p-5"
              style={{
                backgroundColor: "var(--bg-subtle)",
                borderLeft: "4px solid var(--accent-emerald)",
              }}
            >
              <h3 className="text-xs font-bold uppercase tracking-wider mb-1.5" style={{ color: "var(--text-muted)" }}>
                Resumo da aderência
              </h3>
              <p className="text-[14.5px] leading-relaxed" style={{ color: "var(--text-primary)" }}>
                {job.ai_summary || "Sem resumo disponível ainda."}
              </p>
            </section>

            {/* Pontos Fortes e Gaps Bento */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <section
                className="rounded-2xl p-5"
                style={{
                  backgroundColor: "var(--status-success-bg)",
                  border: "1px solid rgba(16, 185, 129, 0.22)",
                }}
              >
                <h3
                  className="text-sm font-bold mb-3 flex items-center gap-2"
                  style={{ color: "var(--status-success)" }}
                >
                  <Check className="w-4 h-4" />
                  <span>Onde você se destaca</span>
                </h3>
                {job.ai_strengths.length > 0 ? (
                  <ul className="flex flex-col gap-2.5 text-sm" style={{ color: "var(--text-primary)" }}>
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

              <section
                className="rounded-2xl p-5"
                style={{
                  backgroundColor: "var(--status-warn-bg)",
                  border: "1px solid rgba(245, 158, 11, 0.24)",
                }}
              >
                <h3
                  className="text-sm font-bold mb-3 flex items-center gap-2"
                  style={{ color: "var(--status-warn)" }}
                >
                  <AlertTriangle className="w-4 h-4" />
                  <span>Pontos de atenção</span>
                </h3>
                {job.ai_gaps.length > 0 ? (
                  <ul className="flex flex-col gap-2.5 text-sm" style={{ color: "var(--text-primary)" }}>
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
            </div>

            {/* Dicas para o CV */}
            {job.ai_cv_tips.length > 0 && (
              <section>
                <h3 className="text-base font-bold mb-3">Como adaptar seu currículo</h3>
                <ol className="flex flex-col gap-2.5 text-sm" style={{ color: "var(--text-secondary)" }}>
                  {job.ai_cv_tips.map((tip, idx) => (
                    <motion.li
                      key={idx}
                      whileHover={{ x: 3 }}
                      transition={{ duration: 0.16 }}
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
                      <span className="leading-relaxed" style={{ color: "var(--text-primary)" }}>
                        {tip}
                      </span>
                    </motion.li>
                  ))}
                </ol>
              </section>
            )}

            {/* Mensagem para o recrutador (estilo LinkedIn Direct Message) */}
            <section>
              <div className="flex items-center justify-between gap-3 mb-2.5">
                <h3 className="text-base font-bold">Mensagem para o recrutador</h3>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={handleCopyPitch}
                  disabled={!job.ai_pitch}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors disabled:opacity-50"
                  style={{
                    backgroundColor: copied ? "var(--status-success-bg)" : "var(--bg-subtle)",
                    color: copied ? "var(--status-success)" : "var(--text-primary)",
                    border: "1px solid var(--border-hairline)",
                  }}
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? "Copiado!" : "Copiar mensagem"}</span>
                </motion.button>
              </div>
              <div
                className="rounded-2xl p-4 sm:p-5 text-sm leading-relaxed whitespace-pre-wrap"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  borderLeft: "4px solid var(--accent-cobalt)",
                  color: "var(--text-primary)",
                }}
              >
                {job.ai_pitch ||
                  "Clique em 'Analisar com Gemini' para gerar uma abordagem personalizada para o recrutador."}
              </div>
            </section>

            {/* Anotações */}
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
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: "var(--status-warn)" }}
                      />
                      Não salvo
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={savingNotes}
                  onClick={handleNotesSave}
                  className="px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors disabled:opacity-50"
                  style={{
                    backgroundColor: notesDirty ? "var(--accent-emerald)" : "var(--bg-subtle)",
                    color: notesDirty ? "var(--accent-emerald-ink)" : "var(--text-primary)",
                    border: "1px solid var(--border-hairline)",
                  }}
                >
                  {savingNotes ? "Salvando..." : "Salvar notas"}
                </button>
              </div>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex.: Nome do recrutador, data da candidatura, etapas da entrevista..."
                className="input-modern w-full rounded-2xl p-3.5 text-sm resize-y"
              />
            </section>

            {/* Descrição completa */}
            <section>
              <div className="flex items-center justify-between gap-3 mb-2.5">
                <h3 className="text-base font-bold">Descrição da vaga</h3>
                {isLongDesc && (
                  <button
                    type="button"
                    onClick={() => setDescExpanded((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-xs font-semibold cursor-pointer"
                    style={{ color: "var(--accent-link)" }}
                  >
                    <span>{descExpanded ? "Recolher" : "Ver tudo"}</span>
                    {descExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>
              <div
                className={`rounded-2xl p-4 sm:p-5 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                  descExpanded ? "" : "max-h-72 overflow-y-auto clean-scroll"
                }`}
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  border: "1px solid var(--border-hairline)",
                  color: "var(--text-secondary)",
                }}
              >
                {job.description || "Descrição não informada."}
              </div>
            </section>
          </div>
        </motion.div>
      </AnimatePresence>
    );
  };

  return (
    <>
      {/* Desktop Sticky Workspace */}
      <div className="hidden lg:block sticky top-[92px] max-h-[calc(100vh-114px)] overflow-y-auto clean-scroll pr-1">
        {renderBody("desktop")}
      </div>

      {/* Mobile Slide-Over Sheet */}
      <AnimatePresence>
        {mobileOpen && job && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="lg:hidden fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex justify-end"
            onClick={(e) => {
              if (e.target === e.currentTarget) onCloseMobile();
            }}
          >
            <motion.aside
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", damping: 32, stiffness: 330 }}
              className="w-full max-w-2xl h-full overflow-y-auto p-4 clean-scroll"
              style={{ backgroundColor: "var(--bg-canvas)" }}
            >
              {renderBody("mobile")}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
