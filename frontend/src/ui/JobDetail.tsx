import {
  ClipboardList,
  ArrowRight,
  Bookmark,
  Check,
  Copy,
  ExternalLink,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { NoteDrafts, type NoteDraft } from "../noteDrafts";
import type { Job, JobStatus, Profile } from "../types";
import {
  formatRelativeDate,
  modalityLabel,
  ofProvider,
  safeHttpUrl,
  SENIORITY_LABELS,
  SOURCE_LABELS,
} from "../utils";
import { avatarFor, FIT_TEXT, scoreTone } from "./brand";
import { CandidacyTrail } from "./CandidacyTrail";
import { hasOpenOverlay } from "./Overlay";
import { RedFlagsSection } from "./RedFlagsSection";
import { SalaryBadge } from "./SalaryBadge";
import { AnalysisOriginBadge, analysisProviderLabel, ScoreRing } from "./ScoreRing";
import { ApplicationKitPanel } from "./ApplicationKitPanel";
import { useApplicationKit } from "../useApplicationKit";

type CopilotTab = "summary" | "gaps" | "cv" | "pitch";

const COPILOT_TABS: ReadonlyArray<{ id: CopilotTab; label: string }> = [
  { id: "summary", label: "Resumo" },
  { id: "gaps", label: "Pontos & Lacunas" },
  { id: "cv", label: "Dicas CV" },
  { id: "pitch", label: "Pitch" },
];

interface JobDetailProps {
  job: Job;
  profile?: Profile | null;
  trackName?: string;
  candidateSkills?: string[];
  geminiConfigured?: boolean;
  /** Nome do provedor de IA ativo (Claude, Gemini, Codex…); padrão "IA". */
  aiLabel?: string;
  /** IA pronta para gerar o pacote (padrão: geminiConfigured). */
  aiReady?: boolean;
  /** Motivo exibido quando a IA não está pronta para o pacote. */
  aiUnavailableReason?: string;
  /** Provedor escolhido em Ajustes mas não pronto (ex.: "Codex"); mostra o botão desabilitado com motivo. */
  aiChosenName?: string;
  /** Motivo específico para a análise da vaga quando o provedor escolhido não está pronto. */
  aiAnalyzeReason?: string;
  /** "Marquei como enviada" (padrão: onChangeStatus para "aplicada"). */
  onMarkKitSent?: (jobId: number) => void | Promise<void>;
  /** Atualiza job.has_kit localmente depois de gerar/apagar o pacote. */
  onKitChange?: (jobId: number, hasKit: boolean) => void;
  analyzing: boolean;
  feedback: { text: string; type: "success" | "error" } | null;
  onChangeStatus: (jobId: number, status: JobStatus) => void;
  onSaveNotes: (jobId: number, notes: string, opts?: { silent?: boolean }) => void | Promise<void>;
  /** Rascunhos compartilhados do app (sobrevivem à ficha). Sem ele, a ficha usa um próprio com onSaveNotes. */
  noteDrafts?: NoteDrafts;
  onAnalyze: (jobId: number) => void;
  onDelete: (jobId: number) => void;
  onOpenSettings?: () => void;
  open: boolean;
  onClose: () => void;
  /** Esc fecha a ficha fixa da Lista no desktop (na gaveta, quem trata o Esc é o SlideDrawer). */
  escToClose?: boolean;
  inDrawer?: boolean;
}

/** O back-end diz quais tags o perfil cobre; sem esse dado (versão antiga), compara o texto exato. */
function isTagInProfile(job: Job, tag: string, candidateSkills: string[]): boolean {
  if (job.profile_tags) return job.profile_tags.includes(tag);
  const cleanTag = tag.trim().toLowerCase();
  if (!cleanTag) return false;
  return candidateSkills.some((s) => s.trim().toLowerCase() === cleanTag);
}

export function JobDetail({
  job,
  profile = null,
  trackName,
  candidateSkills = [],
  geminiConfigured = true,
  aiLabel = "",
  aiReady,
  aiUnavailableReason,
  aiChosenName,
  aiAnalyzeReason,
  onMarkKitSent,
  onKitChange,
  analyzing,
  feedback,
  onChangeStatus,
  onSaveNotes,
  noteDrafts,
  onAnalyze,
  onDelete,
  onOpenSettings,
  onClose,
  escToClose = false,
  inDrawer = false,
}: JobDetailProps) {
  const [copied, setCopied] = useState(false);
  const [copilotTab, setCopilotTab] = useState<CopilotTab>("summary");
  const [descExpanded, setDescExpanded] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const tabsBaseId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const onSaveNotesRef = useRef(onSaveNotes);
  onSaveNotesRef.current = onSaveNotes;

  /* O texto digitado vive em NoteDrafts, fora da ficha, e tem prioridade sobre job.notes até ser confirmado. */
  const [ownDrafts] = useState(() => new NoteDrafts((id, text, opts) => onSaveNotesRef.current(id, text, opts)));
  const drafts = noteDrafts ?? ownDrafts;
  const draft = useSyncExternalStore(drafts.subscribe, () => drafts.get(job.id));
  const notes = draft?.text ?? job.notes ?? "";

  // "Salvo automaticamente" depois que o rascunho desta vaga é confirmado
  const [noteSaved, setNoteSaved] = useState(false);
  const lastDraftRef = useRef<{ jobId: number; state?: NoteDraft["state"] }>({ jobId: job.id });
  useEffect(() => {
    const last = lastDraftRef.current;
    if (draft || last.jobId !== job.id) setNoteSaved(false);
    else if (last.state === "saving") setNoteSaved(true);
    lastDraftRef.current = { jobId: job.id, state: draft?.state };
  }, [draft, job.id]);

  const currentJobIdRef = useRef<number | null>(null);
  useEffect(() => {
    currentJobIdRef.current = job.id;
    setCopied(false);
    setDescExpanded(false);
    setConfirmDelete(false);
    return () => {
      // Trocou de vaga ou saiu da ficha: salva já; se falhar, o rascunho continua guardado
      currentJobIdRef.current = null;
      void drafts.flush(job.id);
    };
  }, [job.id, drafts]);

  /* Cancelar a exclusão devolve o foco ao botão que a abriu. */
  const deleteBtnRef = useRef<HTMLButtonElement | null>(null);
  const refocusDeleteRef = useRef(false);
  const cancelDelete = () => {
    refocusDeleteRef.current = true;
    setConfirmDelete(false);
  };
  useEffect(() => {
    if (confirmDelete || !refocusDeleteRef.current) return;
    refocusDeleteRef.current = false;
    deleteBtnRef.current?.focus();
  }, [confirmDelete]);

  /* Esc na ficha fixa do desktop. Modais e gavetas tratam o próprio Esc antes; campos e menus ficam de fora. */
  const handleEscRef = useRef<(e: globalThis.KeyboardEvent) => void>(() => undefined);
  handleEscRef.current = (e) => {
    if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || hasOpenOverlay()) return;
    const target = e.target instanceof Element ? e.target : null;
    if (
      target?.closest(
        'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]'
      )
    ) {
      return;
    }
    if (confirmDelete) {
      cancelDelete();
      return;
    }
    if (!draft) {
      onClose();
      return;
    }
    // Anotação pendente: só fecha depois de salvar; se falhar, a ficha fica aberta com o texto
    const jobId = job.id;
    void drafts.flush(jobId).then((saved) => {
      if (saved && currentJobIdRef.current === jobId && !drafts.get(jobId) && !hasOpenOverlay()) onClose();
    });
  };
  useEffect(() => {
    if (!escToClose) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => handleEscRef.current(e);
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [escToClose]);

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

  const analysisProvider = analysisProviderLabel(job.analysis_source, job.analysis_label);
  const isGemini = Boolean(analysisProvider);
  const activeAiName = aiLabel && aiLabel.toLowerCase() !== "local" ? aiLabel : "IA";
  /* Provedor escolhido mas indisponível: botão desabilitado com motivo, nunca "Escolha uma IA". */
  const chosenUnavailable = !geminiConfigured && Boolean(aiChosenName?.trim());
  const analyzeReasonId = `${tabsBaseId}-ai-reason`;
  const analyzeReason =
    aiAnalyzeReason?.trim() ||
    `${aiChosenName?.trim() || "A IA"} não está pronto agora (veja Ajustes). A leitura local continua disponível.`;
  /* Botões de IA: no celular ocupam a largura toda e quebram linha; nome do provedor nunca é cortado. */
  const AI_BTN_FLUID = "w-full sm:w-auto max-w-full min-w-0 justify-center text-center whitespace-normal break-words";
  const renderUnavailableAi = (label: string, size: "sm" | "md") => (
    <div
      className={`flex flex-col gap-1.5 min-w-0 w-full sm:w-auto ${
        size === "md" ? "items-stretch sm:items-end sm:max-w-xs" : "items-stretch sm:items-center"
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-1.5 min-w-0">
        <button
          type="button"
          disabled
          aria-describedby={analyzeReasonId}
          className={`${
            size === "md" ? "min-h-11 sm:min-h-10 px-4 py-2" : "min-h-11 sm:min-h-9 px-3.5 py-1.5"
          } ${AI_BTN_FLUID} rounded-full text-xs font-semibold inline-flex items-center gap-1.5 bg-[var(--k-surface)] border border-[var(--k-border-subtle)] text-[var(--k-ink-muted)] opacity-65 cursor-not-allowed`}
          data-ai-action
        >
          <Sparkles size={size === "md" ? 14 : 13} strokeWidth={1.9} aria-hidden="true" />
          {label}
        </button>
        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className={`k-press ${
              size === "md" ? "min-h-11 sm:min-h-10 px-4 py-2" : "min-h-11 sm:min-h-9 px-3.5 py-1.5"
            } ${AI_BTN_FLUID} rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)]`}
            data-ai-action
          >
            <SlidersHorizontal size={size === "md" ? 14 : 13} strokeWidth={1.85} aria-hidden="true" />
            Configurar IA
          </button>
        )}
      </div>
      <p
        id={analyzeReasonId}
        data-ai-unavailable-reason
        className={`text-[0.6875rem] text-[var(--k-ink-2)] m-0 leading-snug break-words ${size === "md" ? "sm:text-right" : "sm:text-center"}`}
      >
        {analyzeReason}
      </p>
    </div>
  );

  /* Pacote de candidatura: só carrega quando o usuário abre o painel desta vaga. */
  const [kitOpen, setKitOpen] = useState(false);
  const [kitJobId, setKitJobId] = useState<number | null>(null);
  useEffect(() => {
    setKitOpen(false);
    setKitJobId(null);
  }, [job.id]);
  const kitState = useApplicationKit(kitJobId === job.id ? job.id : null, onKitChange);
  /* Depois de abrir, vale o estado real do painel; antes, o has_kit da API (sem ele, "Preparar"). */
  const kitExists =
    kitJobId === job.id && kitState.loaded ? Boolean(kitState.kit) : Boolean(job.has_kit);
  const hasDetails =
    isGemini ||
    Boolean(job.ai_summary?.trim()) ||
    job.ai_strengths.length > 0 ||
    job.ai_gaps.length > 0 ||
    job.ai_cv_tips.length > 0 ||
    Boolean(job.ai_pitch?.trim());
  const canQuickSave = job.status !== "aplicada" && job.status !== "entrevista";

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

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (
      e.key !== "ArrowRight" &&
      e.key !== "ArrowLeft" &&
      e.key !== "Home" &&
      e.key !== "End"
    ) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    let nextIdx = idx;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % COPILOT_TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + COPILOT_TABS.length) % COPILOT_TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = COPILOT_TABS.length - 1;

    setCopilotTab(COPILOT_TABS[nextIdx].id);
    tabRefs.current[nextIdx]?.focus();
  };

  const activeTabId = `${tabsBaseId}-tab-${copilotTab}`;
  const activePanelId = `${tabsBaseId}-panel-${copilotTab}`;

  return (
    <section aria-label="Detalhe da vaga" className="space-y-5">
      {/* Cabeçalho de decisão */}
      <div data-job-header className="flex flex-wrap items-start justify-between gap-3.5">
        {/* Base de 20rem: sem espaço para o título, os botões descem em vez de espremê-lo */}
        <div className="flex items-start gap-3.5 min-w-0 grow-[999] basis-80">
          <span
            aria-hidden="true"
            className="w-11 h-11 rounded-xl border border-[var(--k-border-subtle)] flex items-center justify-center font-bold text-xs shrink-0"
            style={{ backgroundColor: avatar.bg, color: avatar.fg }}
          >
            {avatar.initials}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
              <span className="font-semibold text-[var(--k-ink-2)]">{job.company}</span>
              <span className="text-[var(--k-ink-muted)]">
                {[place !== "Não informado" ? place : "", sourceLabel, postedLabel]
                  .filter(Boolean)
                  .map((part) => `· ${part}`)
                  .join(" ")}
              </span>
            </div>
            <h2 className="text-xl sm:text-[1.375rem] font-bold leading-snug tracking-[-0.02em] text-[var(--k-ink)] mt-1 mb-0">
              {job.title}
            </h2>
            <div className="flex flex-wrap items-center gap-1.5 mt-2.5 text-xs">
              <AnalysisOriginBadge source={job.analysis_source} label={job.analysis_label} />
              {level && (
                <span className="px-2.5 py-0.5 rounded-full bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)] text-[var(--k-ink-2)]">
                  {level}
                </span>
              )}
              {trackName && (
                <span className="px-2.5 py-0.5 rounded-full bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)] text-[var(--k-ink-2)]">
                  {trackName}
                </span>
              )}
            </div>
            {(job.salary_info?.display?.trim() || job.salary?.trim()) && (
              <div className="mt-2.5">
                <SalaryBadge
                  salaryInfo={job.salary_info}
                  fallbackSalary={job.salary}
                  variant="detailed"
                />
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 grow max-w-full">
          {canQuickSave && (
            <button
              type="button"
              onClick={() => onChangeStatus(job.id, job.status === "salva" ? "nova" : "salva")}
              className={`k-press min-h-11 sm:min-h-10 px-3.5 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border ${
                job.status === "salva"
                  ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-primary-text)]"
                  : "bg-[var(--k-surface-2)] border-[var(--k-border-control)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)]"
              }`}
            >
              <Bookmark
                size={14}
                strokeWidth={1.85}
                fill={job.status === "salva" ? "currentColor" : "none"}
                aria-hidden="true"
              />
              {job.status === "salva" ? "Salva" : "Salvar"}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setKitJobId(job.id);
              setKitOpen(true);
            }}
            className="k-press min-h-11 sm:min-h-10 px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-strong)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)]"
          >
            <ClipboardList size={14} strokeWidth={1.85} aria-hidden="true" />
            {kitExists ? "Abrir pacote" : "Preparar candidatura"}
          </button>

          {link && (
            <a
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              className="k-press min-h-11 sm:min-h-10 px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)] no-underline"
            >
              Ver vaga <ExternalLink size={14} strokeWidth={1.9} aria-hidden="true" />
            </a>
          )}

          <button
            type="button"
            aria-label="Fechar"
            onClick={onClose}
            className={`k-press ${
              inDrawer ? "inline-flex" : "inline-flex lg:hidden"
            } ml-auto min-w-11 min-h-11 sm:min-w-10 sm:min-h-10 rounded-full items-center justify-center cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink-2)] hover:text-[var(--k-ink)]`}
          >
            <X size={16} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>
      </div>

      <CandidacyTrail job={job} onChangeStatus={onChangeStatus} />

      <RedFlagsSection flags={job.red_flags} />

      {/* Matriz de Skills (valor imediato mesmo em modo local offline) */}
      {job.tags && job.tags.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-[var(--k-ink-2)] m-0">
              Requisitos &amp; seu match
            </h3>
            {candidateSkills.length > 0 && (
              <span className="inline-flex items-center gap-1 text-xs text-[var(--k-primary-text)] font-medium">
                <Check size={13} strokeWidth={2.1} aria-hidden="true" />
                <span>Em destaque = já no seu perfil</span>
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {job.tags.map((tag) => {
              const hit = isTagInProfile(job, tag, candidateSkills);
              return (
                <span
                  key={tag}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium inline-flex items-center gap-1 border ${
                    hit
                      ? "bg-[var(--k-primary-soft)] text-[var(--k-primary-text)] border-[var(--k-border-strong)] font-semibold"
                      : "bg-[var(--k-surface-2)] text-[var(--k-ink-muted)] border-[var(--k-border-subtle)]"
                  }`}
                >
                  {hit ? (
                    <Check size={12} strokeWidth={2.1} aria-hidden="true" />
                  ) : (
                    <Plus size={12} strokeWidth={2} aria-hidden="true" />
                  )}
                  <span>{tag}</span>
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Aderência & Análise (Local ou Gemini, sem rotular leitura local como IA) */}
      {hasDetails ? (
        <div className="rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-12 gap-4 items-start bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)]">
          <div className="sm:col-span-4 min-w-0 flex flex-col items-stretch sm:items-center sm:justify-center gap-3 sm:border-r sm:border-[var(--k-border-subtle)] sm:pr-4">
            <div className="flex sm:flex-col items-center gap-3 sm:gap-2">
              <ScoreRing score={job.match_score} size={70} />
              <div className="flex flex-col sm:items-center gap-0.5">
                <span className="text-xs font-bold sm:text-center text-[var(--k-primary-text)]">
                  {FIT_TEXT[tone]}
                </span>
                {!isGemini && (
                  <span className="text-[0.6875rem] sm:text-center text-[var(--k-ink-muted)] leading-snug">
                    Leitura local (sem IA)
                  </span>
                )}
              </div>
            </div>

            {geminiConfigured ? (
              <button
                type="button"
                onClick={() => onAnalyze(job.id)}
                disabled={analyzing}
                className={`k-press min-h-11 sm:min-h-9 px-3.5 py-1.5 ${AI_BTN_FLUID} rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)] disabled:opacity-65 ${
                  analyzing ? "k-shimmer" : ""
                }`}
                data-ai-action
              >
                <Sparkles size={13} strokeWidth={1.9} className="text-[var(--k-primary-text)]" aria-hidden="true" />
                {analyzing
                  ? "Analisando..."
                  : isGemini
                    ? `Reanalisar com ${activeAiName}`
                    : `Aprofundar com ${activeAiName}`}
              </button>
            ) : chosenUnavailable ? (
              renderUnavailableAi(
                isGemini ? `Reanalisar com ${aiChosenName!.trim()}` : `Aprofundar com ${aiChosenName!.trim()}`,
                "sm"
              )
            ) : (
              !isGemini &&
              onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className={`k-press min-h-11 sm:min-h-9 px-3.5 py-1.5 ${AI_BTN_FLUID} rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)]`}
                  data-ai-action
                >
                  <SlidersHorizontal size={13} strokeWidth={1.85} aria-hidden="true" />
                  Configurar IA
                </button>
              )
            )}
          </div>

          <div className="sm:col-span-8 space-y-2.5 min-w-0">
            <div
              className="flex flex-wrap gap-1"
              role="tablist"
              aria-label={isGemini ? `Análise ${ofProvider(analysisProvider)}` : "Análise local"}
            >
              {COPILOT_TABS.map((t, idx) => {
                const active = copilotTab === t.id;
                return (
                  <button
                    key={t.id}
                    ref={(el) => {
                      tabRefs.current[idx] = el;
                    }}
                    id={`${tabsBaseId}-tab-${t.id}`}
                    type="button"
                    role="tab"
                    tabIndex={active ? 0 : -1}
                    aria-selected={active}
                    aria-controls={`${tabsBaseId}-panel-${t.id}`}
                    onClick={() => setCopilotTab(t.id)}
                    onKeyDown={(e) => handleTabKeyDown(e, idx)}
                    className={`k-press min-h-8 px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer border ${
                      active
                        ? "bg-[var(--k-primary)] border-transparent text-[var(--k-on-primary)]"
                        : "bg-[var(--k-surface)] border-[var(--k-border-subtle)] text-[var(--k-ink-2)] hover:text-[var(--k-ink)]"
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div
              id={activePanelId}
              role="tabpanel"
              aria-labelledby={activeTabId}
              className="rounded-xl p-3.5 bg-[var(--k-surface)] border border-[var(--k-border-subtle)] min-h-[96px]"
            >
              {copilotTab === "summary" && (
                <p className="text-sm leading-relaxed text-[var(--k-ink)] m-0 max-w-[68ch]">
                  {job.ai_summary || "Sem resumo textual nesta análise."}
                </p>
              )}

              {copilotTab === "gaps" && (
                <>
                  {job.ai_strengths.length === 0 && job.ai_gaps.length === 0 ? (
                    <p className="text-xs text-[var(--k-ink-muted)] m-0">
                      Nenhum ponto forte ou lacuna específico listado nesta vaga.
                    </p>
                  ) : (
                    <div className={`grid grid-cols-1 ${inDrawer ? "" : "sm:grid-cols-2"} gap-3.5`}>
                      {job.ai_strengths.length > 0 && (
                        <div className="space-y-1.5">
                          <h4 className="text-xs font-bold text-[var(--k-primary-text)] m-0">
                            Você já tem
                          </h4>
                          <ul className="space-y-1.5 text-xs text-[var(--k-ink-2)] list-none p-0 m-0">
                            {job.ai_strengths.map((s) => (
                              <li key={s} className="flex items-start gap-1.5">
                                <Check
                                  size={13}
                                  strokeWidth={2.2}
                                  aria-hidden="true"
                                  className="text-[var(--k-primary-text)] shrink-0 mt-0.5"
                                />
                                <span>{s}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {job.ai_gaps.length > 0 && (
                        <div className="space-y-1.5">
                          <h4 className="text-xs font-bold text-[var(--k-warm-text)] m-0">
                            Vale estudar
                          </h4>
                          <ul className="space-y-1.5 text-xs text-[var(--k-ink-2)] list-none p-0 m-0">
                            {job.ai_gaps.map((g) => (
                              <li key={g} className="flex items-start gap-1.5">
                                <ArrowRight
                                  size={13}
                                  strokeWidth={2}
                                  aria-hidden="true"
                                  className="text-[var(--k-warm-text)] shrink-0 mt-0.5"
                                />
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
                      Nenhuma sugestão de currículo gerada para esta vaga.
                    </p>
                  ) : (
                    <ul className="space-y-1.5 text-xs text-[var(--k-ink-2)] list-none p-0 m-0">
                      {job.ai_cv_tips.map((tip) => (
                        <li key={tip} className="flex items-start gap-2">
                          <ArrowRight
                            size={13}
                            strokeWidth={2}
                            aria-hidden="true"
                            className="text-[var(--k-primary-text)] shrink-0 mt-0.5"
                          />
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
                    <div className="flex flex-col items-start gap-4">
                      <p className="text-xs italic leading-relaxed text-[var(--k-ink)] m-0 max-w-[68ch]">
                        &ldquo;{job.ai_pitch}&rdquo;
                      </p>
                      <button
                        type="button"
                        onClick={copyPitch}
                        className="k-press min-h-11 sm:min-h-9 px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-primary-soft)] border border-[var(--k-border-strong)] text-[var(--k-primary-text)]"
                      >
                        <Copy size={13} strokeWidth={1.9} aria-hidden="true" />
                        {copied ? "Copiado!" : "Copiar"}
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--k-ink-muted)] m-0">
                      Nenhuma mensagem ao recrutador disponível nesta análise.
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4 bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)]">
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <ScoreRing score={job.match_score} size={58} />
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-bold text-[var(--k-ink)] m-0">
                {FIT_TEXT[tone]}
              </p>
              <p className="text-xs text-[var(--k-ink-2)] m-0 leading-relaxed">
                {geminiConfigured
                  ? `Nota calculada localmente pelas skills da trilha. Analise com ${
                      activeAiName === "IA" ? "a IA" : `o ${activeAiName}`
                    } para gerar resumo, lacunas, dicas de CV e pitch.`
                  : chosenUnavailable
                    ? `Nota calculada localmente. Você escolheu ${aiChosenName!.trim()} em Ajustes, mas ele não está pronto agora.`
                    : "Nota calculada localmente. Escolha uma IA em Ajustes (sua assinatura ou uma chave Gemini gratuita) se quiser leitura aprofundada e pitch."}
              </p>
            </div>
          </div>

          {geminiConfigured ? (
            <button
              type="button"
              onClick={() => onAnalyze(job.id)}
              disabled={analyzing}
              className={`k-press min-h-11 sm:min-h-10 px-4 py-2 ${AI_BTN_FLUID} rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-strong)] text-[var(--k-primary-text)] hover:bg-[var(--k-surface-hover)] disabled:opacity-65 sm:shrink-0 ${
                analyzing ? "k-shimmer" : ""
              }`}
              data-ai-action
            >
              <Sparkles size={14} strokeWidth={1.9} aria-hidden="true" />
              {analyzing ? "Analisando..." : `Analisar com ${activeAiName}`}
            </button>
          ) : chosenUnavailable ? (
            renderUnavailableAi(`Analisar com ${aiChosenName!.trim()}`, "md")
          ) : (
            onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className={`k-press min-h-11 sm:min-h-10 px-4 py-2 ${AI_BTN_FLUID} rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)] sm:shrink-0`}
                data-ai-action
              >
                <SlidersHorizontal size={14} strokeWidth={1.85} aria-hidden="true" />
                Configurar IA
              </button>
            )
          )}
        </div>
      )}

      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold border ${
            feedback.type === "error"
              ? "bg-[var(--k-danger-soft)] border-[var(--k-danger-text)] text-[var(--k-danger-text)]"
              : "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-primary-text)]"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Sobre a vaga & Anotações com Auto-save */}
      <div className={`grid grid-cols-1 ${inDrawer ? "" : "lg:grid-cols-12"} gap-5 pt-5 border-t border-[var(--k-border-subtle)]`}>
        {job.description && (
          <div className={`${inDrawer ? "" : "lg:col-span-7"} space-y-2.5`}>
            <h3 className="text-xs font-bold text-[var(--k-ink-2)] m-0">
              Sobre a vaga
            </h3>
            <p
              className={`text-sm leading-relaxed text-[var(--k-ink-2)] whitespace-pre-line m-0 max-w-[65ch] ${
                descExpanded ? "" : "line-clamp-8"
              }`}
            >
              {job.description}
            </p>
            {job.description.length > 420 && (
              <button
                type="button"
                onClick={() => setDescExpanded((v) => !v)}
                className="k-press min-h-8 px-3 py-1 rounded-full text-xs font-semibold bg-[var(--k-surface-2)] border border-[var(--k-border-control)] cursor-pointer text-[var(--k-primary-text)] hover:border-[var(--k-border-strong)]"
              >
                {descExpanded ? "Recolher descrição" : "Ver descrição completa"}
              </button>
            )}
          </div>
        )}

        <div className={`${job.description && !inDrawer ? "lg:col-span-5" : "lg:col-span-12"} rounded-2xl p-4 bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)] space-y-2.5 self-start`}>
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={`${tabsBaseId}-notes`} className="text-xs font-bold text-[var(--k-ink-2)]">
              Suas anotações
            </label>
            <span
              className={`text-[0.6875rem] ${
                draft?.state === "error" ? "font-semibold text-[var(--k-danger-text)]" : "text-[var(--k-ink-muted)]"
              }`}
              aria-live="polite"
            >
              {draft?.state === "error"
                ? "Anotação não salva"
                : draft?.state === "saving"
                  ? "Salvando..."
                  : draft
                    ? "Alterações pendentes..."
                    : noteSaved
                      ? "Salvo automaticamente"
                      : ""}
            </span>
          </div>

          <textarea
            id={`${tabsBaseId}-notes`}
            rows={4}
            value={notes}
            onChange={(e) => drafts.edit(job.id, e.target.value, job.notes || "")}
            onBlur={() => void drafts.flush(job.id)}
            placeholder="Ex.: conversei com a recrutadora, faixa salarial confirmada..."
            className="k-input resize-y"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={!draft || draft.state === "saving"}
              onClick={() => void drafts.flush(job.id, { silent: false })}
              className="k-press min-h-11 sm:min-h-9 px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)] disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {draft?.state === "error" ? "Tentar de novo" : "Salvar anotações"}
            </button>

            {confirmDelete ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={cancelDelete}
                  className="k-press min-h-11 sm:min-h-9 px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink-2)]"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(job.id)}
                  className="k-press min-h-11 sm:min-h-9 px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer bg-[var(--k-danger-soft)] border border-[var(--k-danger-text)] text-[var(--k-danger-text)]"
                >
                  Confirmar exclusão
                </button>
              </div>
            ) : (
              <button
                ref={deleteBtnRef}
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="k-press min-h-11 sm:min-h-9 px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-danger-soft)] border border-transparent text-[var(--k-danger-text)] hover:border-[var(--k-danger-text)]"
              >
                <Trash2 size={13} strokeWidth={1.85} aria-hidden="true" /> Excluir vaga
              </button>
            )}
          </div>
        </div>
      </div>
      {kitJobId === job.id && (
        <ApplicationKitPanel
          open={kitOpen}
          onClose={() => setKitOpen(false)}
          job={job}
          profile={profile}
          state={kitState}
          aiLabel={activeAiName}
          aiReady={aiReady ?? geminiConfigured}
          aiUnavailableReason={aiUnavailableReason}
          onMarkSent={(id) => (onMarkKitSent ? onMarkKitSent(id) : onChangeStatus(id, "aplicada"))}
        />
      )}
    </section>
  );
}
