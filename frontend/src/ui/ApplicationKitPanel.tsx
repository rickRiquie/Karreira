import {
  AlertTriangle,
  CheckCircle2,
  CircleSlash,
  Clock,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  FileText,
  HelpCircle,
  PenLine,
  Send,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { api } from "../api";
import type { ApplicationKit, AtsReport, Job, KitField, KitFlag, Profile } from "../types";
import { countKitFlags, editField, type ApplicationKitState, type KitMode } from "../useApplicationKit";
import { providerShortLabel, safeHttpUrl } from "../utils";
import { AtsMeterPanel } from "./AtsMeterPanel";
import { CvPreviewModal, formatCertificationEntry, formatEducationEntry } from "./CvPreviewModal";
import { ModalDialog } from "./Overlay";

export const REVIEW_NOTICE = "Revise antes de enviar: a IA pode exagerar.";

/** Dispara o download de uma rota local (kit.md / kit.docx) sem abrir nova aba. */
export function triggerDownload(url: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  a.download = "";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(formatValue).filter(Boolean).join(" · ");
  if (typeof value === "object") {
    return Object.values(value as Record<string, unknown>)
      .map(formatValue)
      .filter(Boolean)
      .join(" · ");
  }
  return "";
}

/** Texto puro do pacote inteiro para "Copiar tudo" (sem markdown, sem HTML). */
export function kitToPlainText(kit: ApplicationKit, job: Pick<Job, "title" | "company">): string {
  const lines: string[] = [
    `Pacote de candidatura — ${job.title} · ${job.company}`,
    kit.review_notice?.trim() || REVIEW_NOTICE,
    "",
  ];
  lines.push("CV AJUSTADO");
  if (kit.cv.headline?.text) lines.push(kit.cv.headline.text);
  if (kit.cv.summary?.text) lines.push("", kit.cv.summary.text);
  if (kit.cv.skills.length) lines.push("", `Competências: ${kit.cv.skills.join(" · ")}`);
  if (kit.cv.experience.length) {
    lines.push("", "Experiência");
    for (const exp of kit.cv.experience) {
      lines.push([exp.role, exp.company, exp.period].filter(Boolean).join(" — "));
      for (const h of exp.highlights) if (h.text.trim()) lines.push(`• ${h.text}`);
    }
  }
  const education = kit.cv.education.map(formatEducationEntry).filter(Boolean);
  if (education.length) lines.push("", "Formação", ...education.map((e) => `• ${e}`));
  const certs = kit.cv.certifications.map(formatCertificationEntry).filter(Boolean);
  if (certs.length) lines.push("", "Certificações", ...certs.map((c) => `• ${c}`));
  const langs = Object.entries(kit.cv.languages || {}).filter(([k]) => k.trim());
  if (langs.length) {
    lines.push("", `Idiomas: ${langs.map(([k, v]) => (v.trim() ? `${k} (${v})` : k)).join(" · ")}`);
  }

  lines.push("", "MENSAGEM AO RECRUTADOR", kit.recruiter_message.text);
  if (kit.answers.length) {
    lines.push("", "RESPOSTAS");
    for (const a of kit.answers) lines.push("", a.question, a.answer.text);
  }
  if (kit.checklist.length) {
    lines.push("", "CHECKLIST DE REQUISITOS");
    for (const c of kit.checklist) {
      lines.push(`[${STATUS_TEXT[c.status]}] ${c.requirement}${c.evidence ? ` — ${c.evidence}` : ""}`);
    }
  }
  return lines.join("\n");
}

const STATUS_TEXT: Record<"met" | "gap" | "check", string> = {
  met: "Tenho",
  gap: "Lacuna",
  check: "Conferir",
};

function needsFill(text: string): boolean {
  return /\[(preencha|confirme)[^\]]*\]/i.test(text);
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2000);
          } catch {
            setCopied(false);
          }
        }}
        aria-label={`Copiar ${label}`}
        className="k-press min-h-11 sm:min-h-9 px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)]"
      >
        <Copy size={13} strokeWidth={1.9} aria-hidden="true" />
        <span aria-hidden="true">{copied ? "Copiado" : "Copiar"}</span>
      </button>
      <span className="sr-only" aria-live="polite">
        {copied ? `${label} copiado` : ""}
      </span>
    </>
  );
}

function OriginBadge({ field, aiLabel }: { field: KitField; aiLabel: string }) {
  const map: Record<KitField["origin"], { text: string; Icon: typeof Cpu }> = {
    ai: {
      text: !aiLabel || aiLabel === "IA" ? "Sugerido pela IA" : `Sugerido pelo ${aiLabel}`,
      Icon: Sparkles,
    },
    user: { text: "Editado por você", Icon: User },
    profile: { text: "Do seu perfil", Icon: FileText },
    local: { text: "Gerado localmente", Icon: Cpu },
  };
  const { text, Icon } = map[field.origin] || map.local;
  return (
    <span
      data-kit-origin={field.origin}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.6875rem] font-semibold bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)] text-[var(--k-ink-2)]"
    >
      <Icon size={11} strokeWidth={1.9} aria-hidden="true" />
      {text}
    </span>
  );
}

/** Mostra o texto com os trechos sinalizados em <mark> + ícone + "verifique se é verdade" (nunca só cor). */
function FlaggedText({ text, flags, idBase }: { text: string; flags: KitFlag[]; idBase: string }) {
  const valid = flags
    .filter((f) => f.start >= 0 && f.end <= text.length && f.start < f.end)
    .sort((a, b) => a.start - b.start);
  const parts: ReactNode[] = [];
  let cursor = 0;
  valid.forEach((f, i) => {
    if (f.start < cursor) return;
    if (f.start > cursor) parts.push(text.slice(cursor, f.start));
    const noteId = `${idBase}-flag-${i}`;
    parts.push(
      <span key={noteId} className="inline">
        <mark
          aria-describedby={noteId}
          data-kit-flag={f.term}
          className="bg-transparent text-[var(--k-ink)] underline decoration-wavy decoration-[var(--k-warm-text)] underline-offset-4 font-semibold"
        >
          {text.slice(f.start, f.end)}
        </mark>{" "}
        <span id={noteId} className="inline-flex items-center gap-0.5 text-[0.6875rem] font-semibold text-[var(--k-warm-text)]">
          <AlertTriangle size={11} strokeWidth={2} aria-hidden="true" />
          {f.message || "verifique se é verdade"}
        </span>
      </span>
    );
    cursor = f.end;
  });
  if (cursor < text.length) parts.push(text.slice(cursor));
  return (
    <p data-kit-flagged className="m-0 text-xs leading-relaxed text-[var(--k-ink-2)] whitespace-pre-wrap break-words">
      {parts}
    </p>
  );
}

function FieldEditor({
  label,
  field,
  aiLabel,
  onChange,
  rows = 3,
}: {
  label: string;
  field: KitField;
  aiLabel: string;
  onChange: (text: string) => void;
  rows?: number;
}) {
  const id = useId();
  const [showOriginal, setShowOriginal] = useState(false);
  const hasOriginal = typeof field.original === "string";
  const same = hasOriginal && (field.original || "").trim() === field.text.trim();
  const flags = field.flags || [];
  const fill = needsFill(field.text);

  return (
    <div className="space-y-1.5" data-kit-field={label}>
      <div className="flex flex-wrap items-center gap-1.5">
        <label htmlFor={id} className="text-xs font-semibold text-[var(--k-ink)] mr-auto">
          {label}
        </label>
        <OriginBadge field={field} aiLabel={aiLabel} />
        {hasOriginal && (
          <span
            data-kit-compare={same ? "same" : "changed"}
            className="px-2 py-0.5 rounded-full text-[0.6875rem] font-semibold bg-[var(--k-surface)] border border-[var(--k-border-subtle)] text-[var(--k-ink-muted)]"
          >
            {same ? "Igual ao perfil" : "Alterado"}
          </span>
        )}
        {fill && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.6875rem] font-semibold border border-dashed border-[var(--k-warm-text)] text-[var(--k-warm-text)]">
            <PenLine size={11} strokeWidth={1.9} aria-hidden="true" />
            Falta sua resposta
          </span>
        )}
      </div>

      {flags.length > 0 && <FlaggedText text={field.text} flags={flags} idBase={id} />}

      {showOriginal && hasOriginal ? (
        <div
          id={`${id}-original`}
          className="px-3 py-2 rounded-lg text-xs leading-relaxed whitespace-pre-wrap bg-[var(--k-surface)] border border-[var(--k-border-subtle)] text-[var(--k-ink-2)]"
        >
          <span className="block text-[0.6875rem] font-semibold text-[var(--k-ink-muted)] mb-1">Texto do seu perfil</span>
          {field.original || "(vazio no perfil)"}
        </div>
      ) : (
        <textarea
          id={id}
          className="k-input w-full resize-y leading-relaxed"
          rows={Math.max(rows, Math.min(10, Math.ceil(field.text.length / 90)))}
          value={field.text}
          aria-invalid={fill ? true : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <CopyButton text={field.text} label={label} />
        {hasOriginal && (
          <button
            type="button"
            aria-pressed={showOriginal}
            onClick={() => setShowOriginal((v) => !v)}
            className="k-press min-h-11 sm:min-h-9 px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-subtle)] text-[var(--k-ink-2)] hover:text-[var(--k-ink)]"
          >
            {showOriginal ? "Ver ajustado" : "Ver original"}
            <span className="sr-only">{` de ${label}`}</span>
          </button>
        )}
      </div>
    </div>
  );
}

function Block({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="rounded-2xl p-4 space-y-3 bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={id} className="text-sm font-bold text-[var(--k-ink)] m-0">
          {title}
        </h3>
        {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

const btnBase =
  "k-press min-h-11 sm:min-h-10 px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed";
const btnGhost = `${btnBase} bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)]`;
const btnPrimary = `${btnBase} border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)]`;

export interface ApplicationKitPanelProps {
  open: boolean;
  onClose: () => void;
  job: Job;
  state: ApplicationKitState;
  aiLabel: string;
  aiReady: boolean;
  /** Motivo exibido quando a geração com IA está indisponível. */
  aiUnavailableReason?: string;
  onMarkSent: (jobId: number) => void | Promise<void>;
  onDownload?: (url: string) => void;
  /** Perfil do candidato para cabeçalho/contato na prévia do CV. */
  profile?: Profile | null;
}

export function ApplicationKitPanel({
  open,
  onClose,
  job,
  state,
  aiLabel,
  aiReady,
  aiUnavailableReason = "Nenhuma IA pronta. Escolha uma em Ajustes; o pacote local funciona sem IA.",
  onMarkSent,
  onDownload = triggerDownload,
  profile = null,
}: ApplicationKitPanelProps) {
  const titleId = useId();
  const aiReasonId = useId();
  const { kit, generating, edit } = state;
  const [confirmSent, setConfirmSent] = useState(false);
  const [confirmDownload, setConfirmDownload] = useState<null | "docx" | "pdf">(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [atsReport, setAtsReport] = useState<AtsReport | null>(null);
  const [atsLoading, setAtsLoading] = useState(false);
  const [atsError, setAtsError] = useState("");
  const atsSeqRef = useRef(0);
  const lastAtsCvRef = useRef<string | null>(null);
  const kitCvSig = kit ? JSON.stringify(kit.cv) : null;
  const kitGeneratedAt = kit?.generated_at ?? "";

  /* Carga inicial do Termômetro ATS ao abrir o pacote ou gerar novo kit. */
  useEffect(() => {
    if (!open || !kit) return;
    const seq = ++atsSeqRef.current;
    lastAtsCvRef.current = kitCvSig;
    setAtsLoading(true);
    setAtsError("");
    api
      .getJobAts(job.id)
      .then((res) => {
        if (seq !== atsSeqRef.current) return;
        setAtsReport(res?.ats ?? null);
      })
      .catch((err) => {
        if (seq !== atsSeqRef.current) return;
        setAtsError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (seq === atsSeqRef.current) setAtsLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, job.id, kitGeneratedAt]);

  /* Recálculo debounced via POST /api/jobs/{id}/ats após edições manuais do CV. */
  useEffect(() => {
    if (!open || !kit || !kitCvSig) return;
    if (lastAtsCvRef.current === null || kitCvSig === lastAtsCvRef.current) return;
    const cvSnapshot = kit.cv;
    const sigSnapshot = kitCvSig;
    const timer = window.setTimeout(() => {
      const seq = ++atsSeqRef.current;
      setAtsLoading(true);
      setAtsError("");
      api
        .evaluateJobAts(job.id, cvSnapshot)
        .then((res) => {
          if (seq !== atsSeqRef.current) return;
          lastAtsCvRef.current = sigSnapshot;
          setAtsReport(res?.ats ?? null);
        })
        .catch((err) => {
          if (seq !== atsSeqRef.current) return;
          setAtsError(err instanceof Error ? err.message : String(err));
        })
        .finally(() => {
          if (seq === atsSeqRef.current) setAtsLoading(false);
        });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [open, job.id, kit, kitCvSig]);

  /* Inclusão em 1 clique do Grupo 2: adiciona em kit.cv.skills (sem duplicar), persiste e recalcula já. */
  const handleIncludeAtsSkill = useCallback(
    (value: string) => {
      if (!kit) return;
      const trimmed = value.trim();
      if (!trimmed) return;
      const norm = (s: string) =>
        s
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .trim()
          .toLocaleLowerCase("pt-BR");
      const target = norm(trimmed);
      if (kit.cv.skills.some((s) => norm(s) === target)) return;
      const nextSkills = [...kit.cv.skills, trimmed];
      const nextCv = { ...kit.cv, skills: nextSkills };
      lastAtsCvRef.current = JSON.stringify(nextCv);
      edit((k) => {
        if (k.cv.skills.some((s) => norm(s) === target)) return k;
        return { ...k, cv: { ...k.cv, skills: [...k.cv.skills, trimmed] } };
      });
      const seq = ++atsSeqRef.current;
      setAtsLoading(true);
      setAtsError("");
      api
        .evaluateJobAts(job.id, nextCv)
        .then((res) => {
          if (seq !== atsSeqRef.current) return;
          setAtsReport(res?.ats ?? null);
        })
        .catch((err) => {
          if (seq !== atsSeqRef.current) return;
          setAtsError(err instanceof Error ? err.message : String(err));
        })
        .finally(() => {
          if (seq === atsSeqRef.current) setAtsLoading(false);
        });
    },
    [edit, job.id, kit]
  );
  const flagCount = countKitFlags(kit);
  const link = safeHttpUrl(job.url);
  const alreadySent = job.status === "aplicada" || job.status === "entrevista";
  const kitAiLabel = (kit?.ai_provider ? providerShortLabel(kit.ai_provider, kit.ai_label) : kit?.ai_label) || aiLabel;
  /* Sem IA pronta, o rótulo é genérico: não prometer um provedor que não vai responder. */
  const aiName = aiReady && aiLabel && aiLabel !== "Local" ? aiLabel : "IA";

  const close = () => {
    void state.flush();
    onClose();
  };

  const download = async (url: string) => {
    const ok = await state.flush();
    if (ok) onDownload(url);
  };

  const requestCvDownload = (format: "docx" | "pdf") => {
    if (flagCount > 0) {
      setPreviewOpen(false);
      setConfirmDownload(format);
      return;
    }
    void download(format === "pdf" ? api.kitPdfUrl(job.id) : api.kitDocxUrl(job.id));
  };

  const generateButtons = (again: boolean) => (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={btnGhost} disabled={generating !== null} onClick={() => void state.generate("local")}>
        <Cpu size={14} strokeWidth={1.9} aria-hidden="true" />
        {again ? "Gerar de novo (local)" : "Preparar no modo local"}
      </button>
      <button
        type="button"
        className={btnPrimary}
        disabled={!aiReady || generating !== null}
        aria-describedby={!aiReady ? aiReasonId : undefined}
        onClick={() => void state.generate("ai")}
      >
        <Sparkles size={14} strokeWidth={1.9} aria-hidden="true" />
        {again ? `Gerar de novo com ${aiName}` : `Preparar com ${aiName}`}
      </button>
      {!aiReady && (
        <small id={aiReasonId} className="basis-full text-xs text-[var(--k-ink-muted)]">
          {aiUnavailableReason}
        </small>
      )}
    </div>
  );

  const updateConflict = (mode: KitMode) => void state.generate(mode, true);

  const saveText: Record<string, string> = {
    idle: "",
    pending: "Alterações pendentes…",
    saving: "Salvando…",
    saved: "Salvo neste computador",
    error: "",
  };

  return (
    <ModalDialog open={open} onClose={close} ariaLabelledBy={titleId} maxWidthClass="sm:max-w-3xl">
      <div className="p-4 sm:p-6 space-y-4" data-application-kit>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-bold text-[var(--k-ink)] m-0">
              Pacote de candidatura
            </h2>
            <p className="text-xs text-[var(--k-ink-2)] m-0 mt-0.5 truncate">
              {job.title} · {job.company}
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar pacote"
            onClick={close}
            className="k-press min-w-11 min-h-11 rounded-full inline-flex items-center justify-center cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink-2)] hover:text-[var(--k-ink)] shrink-0"
          >
            <X size={16} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>

        <p
          data-kit-review-notice
          className="flex items-start gap-2 m-0 px-3.5 py-2.5 rounded-xl text-xs font-semibold leading-relaxed bg-[var(--k-surface-2)] border border-[var(--k-border-strong)] text-[var(--k-ink)]"
        >
          <AlertTriangle size={14} strokeWidth={1.9} aria-hidden="true" className="shrink-0 mt-0.5" />
          <span>
            {kit?.review_notice?.trim() || REVIEW_NOTICE} Nada é enviado pelo Karreira: você copia, confere e envia
            por conta própria.
          </span>
        </p>

        {kit && flagCount > 0 && (
          <p data-kit-flag-count className="m-0 inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--k-warm-text)]">
            <AlertTriangle size={13} strokeWidth={2} aria-hidden="true" />
            {flagCount === 1 ? "1 trecho para verificar" : `${flagCount} trechos para verificar`}
          </p>
        )}

        <div role="status" aria-live="polite" className="text-xs text-[var(--k-ink-muted)] min-h-[1rem]" data-kit-save-state={state.saveState}>
          {generating === "ai"
            ? `Preparando com ${aiName === "IA" ? "a IA" : `o ${aiName}`}… pode levar até 1 min.`
            : generating === "local"
              ? "Montando o pacote local…"
              : saveText[state.saveState]}
        </div>

        {state.saveState === "error" && (
          <div role="alert" className="flex flex-wrap items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-[var(--k-danger-soft)] border border-[var(--k-danger-text)] text-[var(--k-danger-text)]">
            <span className="mr-auto">Não salvei suas últimas edições: {state.saveError}</span>
            <button type="button" className={btnGhost} onClick={() => void state.flush()}>
              Tentar salvar de novo
            </button>
          </div>
        )}

        {state.actionError && (
          <p role="alert" className="m-0 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-[var(--k-danger-soft)] border border-[var(--k-danger-text)] text-[var(--k-danger-text)]">
            {state.actionError}
          </p>
        )}

        {state.notice && (
          <p
            role="status"
            data-kit-notice
            className="m-0 flex items-start gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)] text-[var(--k-ink-2)]"
          >
            <Clock size={14} strokeWidth={1.9} aria-hidden="true" className="shrink-0 mt-0.5" />
            {state.notice}
          </p>
        )}

        {state.warnings.length > 0 && (
          <div role="status" data-kit-warnings className="px-3.5 py-2.5 rounded-xl text-xs leading-relaxed bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)] text-[var(--k-ink-2)] space-y-1">
            {state.aiErrorKind && (
              <p className="m-0 font-semibold text-[var(--k-ink)]">
                Não deu para usar a IA agora; mostrei o pacote local.
              </p>
            )}
            <ul className="m-0 pl-4 space-y-0.5">
              {state.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        )}

        {state.conflict && (
          <div role="alertdialog" aria-label="Substituir edições" className="px-3.5 py-3 rounded-xl text-xs bg-[var(--k-surface-2)] border border-[var(--k-border-strong)] space-y-2">
            <p className="m-0 font-semibold text-[var(--k-ink)]">
              Você editou este pacote. Gerar de novo substitui suas edições.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnGhost} onClick={state.dismissConflict}>
                Manter minhas edições
              </button>
              <button type="button" className={btnPrimary} onClick={() => updateConflict(state.conflict!.mode)}>
                Substituir edições
              </button>
            </div>
          </div>
        )}

        {!state.loaded ? (
          <p className="text-xs text-[var(--k-ink-muted)] m-0">Carregando pacote…</p>
        ) : !kit ? (
          <div className="space-y-3">
            {state.loadError && (
              <p role="alert" className="m-0 text-xs font-semibold text-[var(--k-danger-text)]">
                Não consegui ler o pacote salvo: {state.loadError}
              </p>
            )}
            <p className="text-sm text-[var(--k-ink-2)] m-0 leading-relaxed max-w-[65ch]">
              Monte um CV ajustado, a mensagem ao recrutador, respostas às perguntas comuns e o checklist de
              requisitos desta vaga, só com os dados do seu perfil. O modo local funciona sem IA.
            </p>
            {generateButtons(false)}
          </div>
        ) : (
          <>
            <AtsMeterPanel
              report={atsReport}
              loading={atsLoading}
              error={atsReport ? atsError : ""}
              currentSkills={kit.cv.skills}
              onIncludeSkill={handleIncludeAtsSkill}
            />

            <Block
              title="CV ajustado"
              actions={
                <>
                  <button
                    type="button"
                    className={btnGhost}
                    onClick={() => setPreviewOpen(true)}
                  >
                    <Eye size={14} strokeWidth={1.9} aria-hidden="true" />
                    Prévia do CV
                  </button>
                  <button
                    type="button"
                    className={btnGhost}
                    onClick={() => requestCvDownload("docx")}
                  >
                    <Download size={14} strokeWidth={1.9} aria-hidden="true" />
                    Baixar CV (.docx)
                  </button>
                  <button
                    type="button"
                    className={btnGhost}
                    onClick={() => requestCvDownload("pdf")}
                  >
                    <Download size={14} strokeWidth={1.9} aria-hidden="true" />
                    Baixar CV (.pdf)
                  </button>
                </>
              }
            >
              {confirmDownload && (
                <div role="alertdialog" aria-label="Confirmar download do CV" className="px-3.5 py-3 rounded-xl text-xs bg-[var(--k-surface)] border border-[var(--k-border-strong)] space-y-2">
                  <p className="m-0 font-semibold text-[var(--k-ink)]">
                    Há {flagCount} {flagCount === 1 ? "trecho" : "trechos"} para verificar. Baixar mesmo assim?
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={btnGhost} onClick={() => setConfirmDownload(null)}>
                      Revisar antes
                    </button>
                    <button
                      type="button"
                      className={btnPrimary}
                      onClick={() => {
                        const fmt = confirmDownload;
                        setConfirmDownload(null);
                        void download(fmt === "pdf" ? api.kitPdfUrl(job.id) : api.kitDocxUrl(job.id));
                      }}
                    >
                      Baixar mesmo assim
                    </button>
                  </div>
                </div>
              )}

              <FieldEditor
                label="Título do CV"
                field={kit.cv.headline}
                aiLabel={kitAiLabel}
                rows={1}
                onChange={(t) => edit((k) => ({ ...k, cv: { ...k.cv, headline: editField(k.cv.headline, t) } }))}
              />
              <FieldEditor
                label="Resumo"
                field={kit.cv.summary}
                aiLabel={kitAiLabel}
                rows={4}
                onChange={(t) => edit((k) => ({ ...k, cv: { ...k.cv, summary: editField(k.cv.summary, t) } }))}
              />

              {kit.cv.skills.length > 0 && (
                <div className="space-y-1">
                  <p className="m-0 text-xs font-semibold text-[var(--k-ink)]">
                    Competências{" "}
                    <span className="font-normal text-[var(--k-ink-muted)]">
                      {isReordered(kit.cv.skills_original_order) ? "· ordem ajustada para a vaga" : "· igual ao perfil"}
                    </span>
                  </p>
                  <p className="m-0 text-xs leading-relaxed text-[var(--k-ink-2)]">{kit.cv.skills.join(" · ")}</p>
                </div>
              )}

              {kit.cv.experience.map((exp, i) => (
                <div key={`${exp.company}-${i}`} className="space-y-2 pt-1 border-t border-[var(--k-border-subtle)]">
                  <p className="m-0 pt-2 text-xs font-bold text-[var(--k-ink)]">
                    {[exp.role, exp.company, exp.period].filter(Boolean).join(" — ")}{" "}
                    <span className="font-normal text-[var(--k-ink-muted)]">· copiado do perfil</span>
                  </p>
                  {exp.highlights.map((h, j) => (
                    <FieldEditor
                      key={j}
                      label={`Destaque ${j + 1} · ${exp.company || exp.role}`}
                      field={h}
                      aiLabel={kitAiLabel}
                      rows={2}
                      onChange={(t) =>
                        edit((k) => ({
                          ...k,
                          cv: {
                            ...k.cv,
                            experience: k.cv.experience.map((e, ei) =>
                              ei !== i
                                ? e
                                : { ...e, highlights: e.highlights.map((hh, hj) => (hj === j ? editField(hh, t) : hh)) }
                            ),
                          },
                        }))
                      }
                    />
                  ))}
                </div>
              ))}

              <LiteralList title="Formação" items={kit.cv.education} />
              <LiteralList title="Certificações" items={kit.cv.certifications} />
              {Object.keys(kit.cv.languages || {}).length > 0 && (
                <p className="m-0 text-xs text-[var(--k-ink-2)]">
                  <span className="font-semibold text-[var(--k-ink)]">Idiomas: </span>
                  {Object.entries(kit.cv.languages)
                    .filter(([k]) => k.trim())
                    .map(([k, v]) => (v.trim() ? `${k} (${v})` : k))
                    .join(" · ")}
                  <span className="text-[var(--k-ink-muted)]"> · copiado do perfil</span>
                </p>
              )}
            </Block>

            <Block title="Mensagem ao recrutador">
              <FieldEditor
                label="Mensagem"
                field={kit.recruiter_message}
                aiLabel={kitAiLabel}
                rows={5}
                onChange={(t) => edit((k) => ({ ...k, recruiter_message: editField(k.recruiter_message, t) }))}
              />
            </Block>

            {kit.answers.length > 0 && (
              <Block title="Respostas às perguntas comuns">
                {kit.answers.map((a, i) => (
                  <div key={a.id} className="space-y-1.5">
                    {a.id === "salary" && kit.salary_suggestion && (
                      <p data-kit-salary className="m-0 flex flex-wrap items-center gap-1.5 text-xs text-[var(--k-ink-2)]">
                        <span className="k-mono font-semibold text-[var(--k-ink)]">{kit.salary_suggestion.text}</span>
                        <span>· origem: {kit.salary_suggestion.source_label}</span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.6875rem] font-semibold border border-dashed border-[var(--k-warm-text)] text-[var(--k-warm-text)]">
                          <AlertTriangle size={11} strokeWidth={2} aria-hidden="true" />
                          confirme o valor
                        </span>
                      </p>
                    )}
                    <FieldEditor
                      label={a.question}
                      field={a.answer}
                      aiLabel={kitAiLabel}
                      rows={3}
                      onChange={(t) =>
                        edit((k) => ({
                          ...k,
                          answers: k.answers.map((aa, ai) => (ai === i ? { ...aa, answer: editField(aa.answer, t) } : aa)),
                        }))
                      }
                    />
                  </div>
                ))}
              </Block>
            )}

            {kit.checklist.length > 0 && (
              <Block title="Checklist de requisitos">
                <ul className="list-none p-0 m-0 space-y-2" aria-label="Requisitos da vaga">
                  {kit.checklist.map((c, i) => {
                    const Icon = c.status === "met" ? CheckCircle2 : c.status === "gap" ? CircleSlash : HelpCircle;
                    const tone =
                      c.status === "met"
                        ? "text-[var(--k-primary-text)]"
                        : c.status === "gap"
                          ? "text-[var(--k-ink-2)]"
                          : "text-[var(--k-warm-text)]";
                    return (
                      <li key={i} data-kit-check={c.status} className="flex items-start gap-2 text-xs leading-relaxed">
                        <span className={`inline-flex items-center gap-1 font-semibold shrink-0 ${tone}`}>
                          <Icon size={13} strokeWidth={1.9} aria-hidden="true" />
                          {STATUS_TEXT[c.status]}
                        </span>
                        <span className="text-[var(--k-ink)]">
                          {c.requirement}
                          {c.evidence && <span className="text-[var(--k-ink-muted)]"> — {c.evidence}</span>}
                          {c.origin === "ai" && <span className="text-[var(--k-ink-muted)]"> · sugerido pela IA</span>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </Block>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <CopyButton text={kitToPlainText(kit, job)} label="pacote inteiro" />
              <button type="button" className={btnGhost} onClick={() => void download(api.kitMarkdownUrl(job.id))}>
                <FileText size={14} strokeWidth={1.9} aria-hidden="true" />
                Baixar .md
              </button>
              {link && (
                <a href={link} target="_blank" rel="noopener noreferrer" className={`${btnGhost} no-underline`}>
                  Abrir vaga <ExternalLink size={13} strokeWidth={1.9} aria-hidden="true" />
                </a>
              )}
              {alreadySent ? (
                <span className="text-xs font-semibold text-[var(--k-ink-muted)]">Vaga já marcada como aplicada</span>
              ) : confirmSent ? (
                <span role="group" aria-label="Confirmar envio" className="inline-flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-[var(--k-ink)]">Mover só esta vaga para Aplicada?</span>
                  <button type="button" className={btnGhost} onClick={() => setConfirmSent(false)}>
                    Cancelar
                  </button>
                  <button
                    type="button"
                    className={btnPrimary}
                    onClick={async () => {
                      setConfirmSent(false);
                      await state.flush();
                      await onMarkSent(job.id);
                    }}
                  >
                    Confirmar: enviei
                  </button>
                </span>
              ) : (
                <button type="button" className={btnGhost} onClick={() => setConfirmSent(true)}>
                  <Send size={14} strokeWidth={1.9} aria-hidden="true" />
                  Marquei como enviada
                </button>
              )}
            </div>

            <div className="pt-2 border-t border-[var(--k-border-subtle)]">{generateButtons(true)}</div>
          </>
        )}
      </div>

      {kit && (
        <CvPreviewModal
          open={previewOpen}
          onClose={() => setPreviewOpen(false)}
          title="Prévia do currículo"
          subtitle={`${job.title} · ${job.company}`}
          data={{
            name: profile?.name || "",
            location: profile?.location || "",
            contact: profile?.contact,
            headline: kit.cv.headline?.text || "",
            summary: kit.cv.summary?.text || "",
            skills: kit.cv.skills || [],
            experience: (kit.cv.experience || []).map((e) => ({
              role: e.role,
              company: e.company,
              period: e.period,
              highlights: (e.highlights || []).map((h) => h.text),
            })),
            education: kit.cv.education || [],
            certifications: kit.cv.certifications || [],
            languages: kit.cv.languages || {},
          }}
          onDownloadDocx={() => requestCvDownload("docx")}
          onDownloadPdf={() => requestCvDownload("pdf")}
        />
      )}
    </ModalDialog>
  );
}

function isReordered(order?: number[]): boolean {
  return Array.isArray(order) && order.some((v, i) => v !== i);
}

function LiteralList({
  title,
  items,
  formatter = formatValue,
}: {
  title: string;
  items: unknown[];
  formatter?: (v: unknown) => string;
}) {
  const lines = (items || []).map(formatter).filter(Boolean);
  if (lines.length === 0) return null;
  return (
    <div className="space-y-1">
      <p className="m-0 text-xs font-semibold text-[var(--k-ink)]">
        {title} <span className="font-normal text-[var(--k-ink-muted)]">· copiado do perfil</span>
      </p>
      <ul className="m-0 pl-4 text-xs text-[var(--k-ink-2)] space-y-0.5">
        {lines.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
    </div>
  );
}
