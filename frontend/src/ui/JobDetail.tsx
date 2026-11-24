import { AnimatePresence, motion, useReducedMotion, type TargetAndTransition } from "framer-motion";
import { Bookmark, Copy, ExternalLink, Sparkles, Trash2, X } from "lucide-react";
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
import { CandidacyTrail } from "./CandidacyTrail";
import { ScoreRing } from "./ScoreRing";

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
    <section key={job.id} aria-label="Detalhe da vaga" className="k-cascade space-y-5">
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

      <CandidacyTrail job={job} onChangeStatus={onChangeStatus} />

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

/** Retângulo do card clicado, para o detalhe "crescer" a partir dele. */
export type CardOrigin = {
  left: number;
  top: number;
  width: number;
  height: number;
  /** Cor de fundo do card (para o painel "virar" ele ao fechar). */
  background?: string;
};

const DRAWER_MAX_REM = 42; // max-w-2xl
export const DRAWER_OPEN_SECONDS = 0.5;
export const DRAWER_CLOSE_SECONDS = 0.45;
// Curvas que começam suaves (y1 = 0): sem salto no primeiro quadro, o olho acompanha o caminho.
export const DRAWER_OPEN_EASE = [0.2, 0, 0, 1] as const;
export const DRAWER_CLOSE_EASE = [0.4, 0, 0.2, 1] as const;

/** Posição atual do card da vaga na tela (null se ele não estiver na página). */
export function measureCard(jobId: number | null | undefined): CardOrigin | null {
  if (jobId == null || typeof document === "undefined") return null;
  const el = document.querySelector<HTMLElement>(`[data-job-card="${jobId}"]`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  const origin: CardOrigin = { left: r.left, top: r.top, width: r.width, height: r.height };
  const bg = getComputedStyle(el).backgroundColor;
  if (bg && bg !== "transparent" && bg !== "rgba(0, 0, 0, 0)") origin.background = bg;
  return origin;
}

function viewportWidth(): number {
  return document.documentElement.clientWidth || window.innerWidth;
}

/** Retângulo final do painel: colado à direita, altura toda, até 42rem de largura. */
function drawerRect() {
  const vw = viewportWidth();
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const width = Math.min(vw, DRAWER_MAX_REM * rem);
  return { left: vw - width, top: 0, width, height: window.innerHeight, borderRadius: 0 };
}

function isOnScreen(origin: CardOrigin): boolean {
  const vh = window.innerHeight;
  const vw = viewportWidth();
  return origin.top < vh && origin.top + origin.height > 0 && origin.left < vw && origin.left + origin.width > 0;
}

/** Tamanho e posição reais do card (sem escala: o painel não achata nem distorce). */
function cardRect(origin: CardOrigin) {
  return { left: origin.left, top: origin.top, width: origin.width, height: origin.height, borderRadius: 16 };
}

/** Caminho de volta: o painel vira o card de novo e só dissolve no finalzinho, por cima dele. */
export function shrinkTo(origin: CardOrigin | null | undefined): TargetAndTransition | null {
  if (!origin || typeof window === "undefined" || !isOnScreen(origin)) return null;
  return {
    ...cardRect(origin),
    // Vira o "card vazio": mesma cor, sem vidro, sombra nem barra; aí só dissolve revelando o card.
    ...(origin.background ? { backgroundColor: origin.background } : {}),
    backdropFilter: "blur(0px)",
    boxShadow: "0px 0px 0px rgba(0, 0, 0, 0)",
    overflowY: "hidden",
    opacity: [1, 1, 0],
    transition: {
      duration: DRAWER_CLOSE_SECONDS,
      ease: DRAWER_CLOSE_EASE,
      opacity: { duration: DRAWER_CLOSE_SECONDS, times: [0, 0.75, 1], ease: "easeOut" },
    },
  };
}

type DrawerExit = ReturnType<typeof shrinkTo>;

/** Mesma sombra do .k-glass-drawer, para o painel chegar igual ao do CSS. */
const DRAWER_SHADOW = "-20px 0px 50px rgba(0, 0, 0, 0.38)";

export function JobDetailDrawer({
  open,
  onClose,
  origin,
  jobId,
  children,
}: {
  open: boolean;
  onClose: () => void;
  origin?: CardOrigin | null;
  /** Vaga aberta: ao fechar, o detalhe volta para onde o card dela está agora. */
  jobId?: number | null;
  children: React.ReactNode;
}) {
  const reduce = useReducedMotion();
  const [, setViewportTick] = useState(0);
  useEffect(() => {
    if (!open) return;
    const onResize = () => setViewportTick((n) => n + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [open]);

  const grow = !reduce && origin && typeof window !== "undefined" && isOnScreen(origin);
  // Abrir é o caminho inverso de fechar: começa com a cara do card e vira o painel de vidro.
  const cardBg = grow && open ? measureCard(jobId)?.background : undefined;
  const glass =
    typeof window !== "undefined"
      ? getComputedStyle(document.documentElement).getPropertyValue("--k-glass").trim()
      : "";
  const morphIn = Boolean(cardBg && glass);
  const target = typeof window !== "undefined" ? drawerRect() : null;
  // Medido no render em que o detalhe fecha: o card pode ter rolado ou mudado de coluna.
  const back: DrawerExit = !open && !reduce ? shrinkTo(measureCard(jobId)) : null;
  const slideOut: TargetAndTransition = reduce
    ? { opacity: 0, transition: { duration: 0.15 } }
    : { opacity: 0, x: 48, transition: { duration: 0.3, ease: DRAWER_CLOSE_EASE } };
  const fadeSeconds = back ? DRAWER_CLOSE_SECONDS : 0.3;

  return (
    <AnimatePresence custom={back}>
      {open && target && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: grow ? DRAWER_OPEN_SECONDS : 0.25 } }}
            exit={{ opacity: 0, transition: { duration: fadeSeconds, ease: "easeOut" } }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/55 backdrop-blur-xs"
          />
          <motion.aside
            data-grow={grow ? "card" : "slide"}
            custom={back}
            variants={{ leave: (b: DrawerExit) => b ?? slideOut }}
            initial={
              grow
                ? {
                    ...cardRect(origin!),
                    opacity: 1,
                    ...(morphIn
                      ? {
                          backgroundColor: cardBg,
                          backdropFilter: "blur(0px)",
                          boxShadow: "0px 0px 0px rgba(0, 0, 0, 0)",
                        }
                      : {}),
                  }
                : reduce
                  ? { ...target, opacity: 0 }
                  : { ...target, opacity: 0, x: 48 }
            }
            animate={{
              ...target,
              x: 0,
              opacity: 1,
              ...(morphIn
                ? { backgroundColor: glass, backdropFilter: "blur(20px)", boxShadow: DRAWER_SHADOW }
                : {}),
              transitionEnd: { overflowY: "auto" },
            }}
            exit="leave"
            transition={
              grow
                ? { duration: DRAWER_OPEN_SECONDS, ease: DRAWER_OPEN_EASE }
                : reduce
                  ? { duration: 0.15 }
                  : { duration: 0.32, ease: DRAWER_OPEN_EASE }
            }
            // Sem barra de rolagem enquanto cresce; ela volta quando o painel assenta.
            style={{ position: "fixed", overflowY: "hidden" }}
            className="z-50 overflow-x-hidden k-scroll k-glass-drawer"
          >
            {/* Largura fixa do painel aberto: o texto não se reorganiza enquanto ele cresce ou encolhe. */}
            <motion.div
              style={{ width: target.width }}
              className="p-5 sm:p-6"
              initial={grow ? { opacity: 0 } : false}
              animate={{ opacity: 1, transition: { duration: 0.25, delay: grow ? DRAWER_OPEN_SECONDS * 0.55 : 0 } }}
              exit={{ opacity: 0, transition: { duration: back ? DRAWER_CLOSE_SECONDS * 0.4 : 0.15 } }}
            >
              {children}
            </motion.div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
