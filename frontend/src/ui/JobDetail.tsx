import { AnimatePresence, motion } from "framer-motion";
import { Bookmark, Check, Copy, ExternalLink, Sparkles, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { Job, JobStatus } from "../types";
import {
  formatRelativeDate,
  modalityLabel,
  safeHttpUrl,
  SENIORITY_LABELS,
  SOURCE_LABELS,
} from "../utils";
import { avatarFor, FIT_TEXT, scoreTone } from "./brand";
import { ScoreRing } from "./ScoreRing";

const STEPS: Array<{ key: JobStatus; label: string }> = [
  { key: "nova", label: "Nova" },
  { key: "salva", label: "Salva" },
  { key: "aplicada", label: "Aplicada" },
  { key: "entrevista", label: "Entrevista" },
];

type CopilotTab = "summary" | "gaps" | "cv" | "pitch";

interface JobDetailProps {
  job: Job;
  trackName?: string;
  candidateSkills?: string[];
  analyzing: boolean;
  feedback: { text: string; type: "success" | "error" } | null;
  onChangeStatus: (jobId: number, status: JobStatus) => void;
  onSaveNotes: (jobId: number, notes: string) => void;
  onAnalyze: (jobId: number) => void;
  onDelete: (jobId: number) => void;
  open: boolean;
  onClose: () => void;
  inDrawer?: boolean;
}

function matchesCandidateSkill(tag: string, candidateSkills: string[]): boolean {
  const cleanTag = tag.trim().toLowerCase();
  if (!cleanTag) return false;
  return candidateSkills.some((s) => s.trim().toLowerCase() === cleanTag);
}

export function JobDetail({
  job,
  trackName,
  candidateSkills = [],
  analyzing,
  feedback,
  onChangeStatus,
  onSaveNotes,
  onAnalyze,
  onDelete,
  onClose,
  inDrawer = false,
}: JobDetailProps) {
  const [notes, setNotes] = useState(job.notes || "");
  const [copied, setCopied] = useState(false);
  const [copilotTab, setCopilotTab] = useState<CopilotTab>("summary");
  const [descExpanded, setDescExpanded] = useState(false);

  useEffect(() => {
    setNotes(job.notes || "");
    setCopied(false);
    setDescExpanded(false);
  }, [job.id, job.notes]);

  const avatar = avatarFor(job.company);
  const tone = scoreTone(job.match_score);
  const link = safeHttpUrl(job.url);
  const level =
    job.seniority && job.seniority !== "nao_informado"
      ? SENIORITY_LABELS[job.seniority] || job.seniority
      : "";
  const place = modalityLabel(job.modality, job.location);
  const sourceLabel = SOURCE_LABELS[job.source] || job.source;
  const postedLabel = formatRelativeDate(job.published_at || job.created_at);
  const stepIdx = STEPS.findIndex((s) => s.key === job.status);

  const copyPitch = async () => {
    if (!job.ai_pitch) return;
    try {
      await navigator.clipboard.writeText(job.ai_pitch);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Área de transferência bloqueada pelo navegador
    }
  };

  return (
    <section aria-label="Detalhe da vaga" className="space-y-5">
      {/* Cabeçalho Editorial */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3.5 min-w-0 flex-1">
          <span
            aria-hidden="true"
            className="w-12 h-12 rounded-2xl flex items-center justify-center k-display font-extrabold text-sm shrink-0"
            style={{ backgroundColor: avatar.bg, color: avatar.fg }}
          >
            {avatar.initials}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
              <span className="font-bold text-[var(--k-primary-bright)]">{job.company}</span>
              <span className="text-[var(--k-ink-muted)]">
                {[
                  place !== "Não informado" ? place : "",
                  sourceLabel,
                  postedLabel,
                ]
                  .filter(Boolean)
                  .map((part) => `· ${part}`)
                  .join(" ")}
              </span>
            </div>
            <h2 className="k-display text-lg sm:text-xl font-extrabold leading-snug text-[var(--k-ink)] mt-0.5">
              {job.title}
            </h2>
            <div className="flex flex-wrap items-center gap-1.5 mt-2 text-[11px]">
              {job.salary?.trim() && (
                <span className="px-2.5 py-0.5 rounded-full font-semibold bg-[var(--k-warm-soft)] text-[var(--k-warm)]">
                  {job.salary.trim()}
                </span>
              )}
              {level && (
                <span className="px-2.5 py-0.5 rounded-full bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink-2)]">
                  {level}
                </span>
              )}
              {trackName && (
                <span className="px-2.5 py-0.5 rounded-full bg-[var(--k-sand-soft)] text-[var(--k-ink-2)]">
                  {trackName}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end">
          <button
            type="button"
            onClick={() => onChangeStatus(job.id, job.status === "salva" ? "nova" : "salva")}
            className={`px-3 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border transition-colors ${
              job.status === "salva"
                ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-primary-ink)]"
                : "bg-[var(--k-surface-2)] border-[var(--k-border)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)]"
            }`}
          >
            <Bookmark size={14} aria-hidden="true" />
            {job.status === "salva" ? "Salva ✓" : "Salvar"}
          </button>

          {link && (
            <a
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)] transition-colors no-underline"
            >
              Ver vaga <ExternalLink size={14} aria-hidden="true" />
            </a>
          )}

          <button
            type="button"
            aria-label="Fechar"
            onClick={onClose}
            className={`${
              inDrawer ? "inline-flex" : "inline-flex lg:hidden"
            } p-2 rounded-full cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink-2)] hover:bg-[var(--k-surface-hover)]`}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Stepper Visual Conectado */}
      <div className="p-3.5 rounded-2xl bg-[var(--k-surface-2)] border border-[var(--k-border)]">
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--k-ink-muted)]">
            Etapa da candidatura
          </span>
          <button
            type="button"
            onClick={() => onChangeStatus(job.id, job.status === "ignorada" ? "nova" : "ignorada")}
            className="text-[11px] font-medium cursor-pointer bg-transparent border-0 p-0 text-[var(--k-ink-muted)] hover:text-[var(--k-ink)]"
          >
            {job.status === "ignorada" ? "Reativar vaga" : "Ignorar vaga"}
          </button>
        </div>

        <ol aria-label="Etapa da candidatura" className="flex items-center list-none m-0 p-0">
          {STEPS.map((s, idx) => {
            const reached = stepIdx >= idx;
            const current = job.status === s.key;
            const lineDone = stepIdx > idx;
            return (
              <li
                key={s.key}
                className={`flex items-center ${idx < STEPS.length - 1 ? "flex-1 min-w-0" : "shrink-0"}`}
              >
                <button
                  type="button"
                  aria-pressed={current}
                  onClick={() => onChangeStatus(job.id, s.key)}
                  className="flex items-center gap-2 cursor-pointer bg-transparent border-0 p-0 shrink-0"
                >
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold transition-all ${
                      current
                        ? "bg-[var(--k-primary)] text-[var(--k-on-primary)] ring-4 ring-[var(--k-primary-soft)]"
                        : reached
                          ? "bg-[var(--k-primary-bright)] text-[var(--k-on-primary)]"
                          : "bg-[var(--k-surface)] border border-[var(--k-border)] text-[var(--k-ink-muted)]"
                    }`}
                  >
                    {reached && !current ? <Check size={12} aria-hidden="true" /> : idx + 1}
                  </span>
                  <span
                    className={`text-xs font-semibold hidden sm:inline ${
                      current ? "text-[var(--k-ink)]" : "text-[var(--k-ink-muted)]"
                    }`}
                  >
                    {s.label}
                  </span>
                </button>
                {idx < STEPS.length - 1 && (
                  <div
                    className={`flex-1 h-[2px] mx-2 rounded-full transition-colors ${
                      lineDone ? "bg-[var(--k-primary-bright)]" : "bg-[var(--k-border)]"
                    }`}
                    aria-hidden="true"
                  />
                )}
              </li>
            );
          })}
        </ol>
      </div>

      {/* AI Copilot Bento */}
      <div className="rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-12 gap-4 items-center bg-[var(--k-primary-soft)] border border-[var(--k-border-strong)]">
        <div className="sm:col-span-4 flex sm:flex-col items-center justify-between sm:justify-center gap-3 sm:border-r sm:border-[var(--k-border)] sm:pr-4">
          <div className="flex sm:flex-col items-center gap-3 sm:gap-2">
            <ScoreRing score={job.match_score} size={76} />
            <span className="text-[11px] font-bold text-center text-[var(--k-primary-ink)]">
              {FIT_TEXT[tone]}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onAnalyze(job.id)}
            disabled={analyzing}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)] disabled:opacity-70 ${
              analyzing ? "k-shimmer" : ""
            }`}
          >
            <Sparkles size={13} aria-hidden="true" className="text-[var(--k-primary-bright)]" />
            {analyzing
              ? "Analisando..."
              : job.analysis_source === "gemini"
                ? "Reanalisar"
                : "Analisar com IA"}
          </button>
        </div>

        <div className="sm:col-span-8 space-y-2.5 min-w-0">
          <div className="flex flex-wrap gap-1" role="tablist" aria-label="Análise da IA">
            {(
              [
                { id: "summary", label: "Resumo" },
                { id: "gaps", label: "Pontos & Lacunas" },
                { id: "cv", label: "Dicas CV" },
                { id: "pitch", label: "Pitch" },
              ] as const
            ).map((t) => {
              const active = copilotTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCopilotTab(t.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer border-0 ${
                    active
                      ? "bg-[var(--k-primary)] text-[var(--k-on-primary)]"
                      : "bg-[var(--k-surface)] text-[var(--k-ink-2)] hover:text-[var(--k-ink)]"
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          <div className="rounded-xl p-3.5 bg-[var(--k-surface)] border border-[var(--k-border)] min-h-[96px]">
            {copilotTab === "summary" && (
              <p className="text-xs leading-relaxed text-[var(--k-ink)] m-0">
                {job.ai_summary || "Ainda sem análise detalhada. Peça para o Gemini ler esta vaga."}
              </p>
            )}

            {copilotTab === "gaps" && (
              <>
                {job.ai_strengths.length === 0 && job.ai_gaps.length === 0 ? (
                  <p className="text-xs text-[var(--k-ink-muted)] m-0">
                    Rode a análise com Gemini para listar pontos fortes e lacunas.
                  </p>
                ) : (
                  <div className={`grid grid-cols-1 ${inDrawer ? "" : "sm:grid-cols-2"} gap-3`}>
                    {job.ai_strengths.length > 0 && (
                      <div className="space-y-1.5">
                        <h3 className="text-[10px] font-bold uppercase tracking-wider text-[var(--k-primary-bright)] m-0">
                          Você já tem
                        </h3>
                        <ul className="space-y-1 text-xs text-[var(--k-ink-2)] list-none p-0 m-0">
                          {job.ai_strengths.map((s) => (
                            <li key={s} className="flex gap-1.5">
                              <span aria-hidden="true" className="text-[var(--k-primary-bright)] font-bold">
                                ✓
                              </span>
                              <span>{s}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {job.ai_gaps.length > 0 && (
                      <div className="space-y-1.5">
                        <h3 className="text-[10px] font-bold uppercase tracking-wider text-[var(--k-warm)] m-0">
                          Vale estudar
                        </h3>
                        <ul className="space-y-1 text-xs text-[var(--k-ink-2)] list-none p-0 m-0">
                          {job.ai_gaps.map((g) => (
                            <li key={g} className="flex gap-1.5">
                              <span aria-hidden="true" className="text-[var(--k-warm)] font-bold">
                                →
                              </span>
                              <span>{g}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {copilotTab === "cv" && (
              <>
                {job.ai_cv_tips.length === 0 ? (
                  <p className="text-xs text-[var(--k-ink-muted)] m-0">
                    Nenhuma sugestão de currículo gerada ainda.
                  </p>
                ) : (
                  <ul className="space-y-1.5 text-xs text-[var(--k-ink-2)] list-none p-0 m-0">
                    {job.ai_cv_tips.map((tip) => (
                      <li key={tip} className="flex gap-2">
                        <span aria-hidden="true" className="text-[var(--k-primary-bright)] font-bold">
                          →
                        </span>
                        <span>{tip}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}

            {copilotTab === "pitch" && (
              <>
                {job.ai_pitch ? (
                  <div className="space-y-2.5">
                    <p className="text-xs italic leading-relaxed text-[var(--k-ink)] m-0">
                      &ldquo;{job.ai_pitch}&rdquo;
                    </p>
                    <button
                      type="button"
                      onClick={copyPitch}
                      className="px-3 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)]"
                    >
                      <Copy size={12} aria-hidden="true" />
                      {copied ? "Copiado!" : "Copiar"}
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--k-ink-muted)] m-0">
                    Analise a vaga com Gemini para gerar uma mensagem personalizada ao recrutador.
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold border ${
            feedback.type === "error"
              ? "bg-[var(--k-danger-soft)] border-[var(--k-danger)] text-[var(--k-danger)]"
              : "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-primary-ink)]"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Matriz de Skills */}
      {job.tags && job.tags.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="k-display text-xs font-bold uppercase tracking-wider text-[var(--k-ink-muted)] m-0">
              Requisitos &amp; seu match
            </h3>
            {candidateSkills.length > 0 && (
              <span className="text-[11px] text-[var(--k-primary-bright)]">
                ✓ Em destaque = já no seu perfil
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {job.tags.map((tag) => {
              const hit = matchesCandidateSkill(tag, candidateSkills);
              return (
                <span
                  key={tag}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium inline-flex items-center gap-1 border ${
                    hit
                      ? "bg-[var(--k-primary-soft)] text-[var(--k-primary-ink)] border-[var(--k-border-strong)]"
                      : "bg-[var(--k-surface-2)] text-[var(--k-ink-muted)] border-[var(--k-border)]"
                  }`}
                >
                  {hit ? "✓" : "+"} {tag}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Sobre a vaga & Anotações */}
      <div className={`grid grid-cols-1 ${inDrawer ? "" : "sm:grid-cols-2"} gap-4 pt-1`}>
        {job.description && (
          <div className="space-y-1.5">
            <h3 className="k-display text-xs font-bold uppercase tracking-wider text-[var(--k-ink-muted)] m-0">
              Sobre a vaga
            </h3>
            <p
              className={`text-xs leading-relaxed text-[var(--k-ink-2)] whitespace-pre-line m-0 ${
                descExpanded ? "" : "line-clamp-5"
              }`}
            >
              {job.description}
            </p>
            {job.description.length > 260 && (
              <button
                type="button"
                onClick={() => setDescExpanded((v) => !v)}
                className="text-[11px] font-semibold bg-transparent border-0 p-0 cursor-pointer text-[var(--k-primary-bright)] hover:underline"
              >
                {descExpanded ? "Recolher descrição" : "Ver descrição completa"}
              </button>
            )}
          </div>
        )}

        <div className={`space-y-2 ${job.description ? "" : "sm:col-span-2"}`}>
          <label className="flex flex-col gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--k-ink-muted)]">
            Suas anotações
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: falei com a recrutadora em 22/11"
              className="w-full rounded-xl p-2.5 text-xs font-normal normal-case tracking-normal bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink)] placeholder:text-[var(--k-ink-muted)] focus:border-[var(--k-primary-bright)] outline-none resize-y"
            />
          </label>
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={notes === (job.notes || "")}
              onClick={() => onSaveNotes(job.id, notes)}
              className="px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)] disabled:opacity-45 disabled:cursor-not-allowed"
            >
              Salvar anotações
            </button>
            <button
              type="button"
              onClick={() => onDelete(job.id)}
              className="px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-danger-soft)] border border-transparent text-[var(--k-danger)] hover:border-[var(--k-danger)] transition-colors"
            >
              <Trash2 size={13} aria-hidden="true" /> Excluir
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

export function JobDetailDrawer({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/55 backdrop-blur-xs"
          />
          <motion.aside
            initial={{ opacity: 0, x: 42 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 42 }}
            transition={{ type: "spring", stiffness: 360, damping: 34 }}
            className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-2xl overflow-y-auto k-scroll p-5 sm:p-6 k-glass-drawer"
          >
            {children}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
