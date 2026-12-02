import { FileUp, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { ResumeImportResponse } from "../types";
import { CapyMascot } from "./CapyMascot";
import { ModalDialog } from "./Overlay";
import {
  applyRows,
  buildPreviewRows,
  importSectionSummary,
  type FieldKey,
  type MergeForm,
  type PreviewRow,
} from "./resumeMerge";

export const MAX_RESUME_BYTES = 5 * 1024 * 1024;

export const GEMINI_NOTICE =
  "O arquivo será enviado ao Google Gemini para ser lido. Ele não fica guardado no Karreira.";
export const LOCAL_NOTICE =
  "Leitura local: vou reconhecer as tecnologias e sugerir trilhas. Nome, resumo e experiências você confere depois.";
export const LOCAL_PDF_NOTICE =
  "Leitura local do PDF (sem IA): vou reconhecer tecnologias, idiomas e cidade; se for PDF escaneado, configure uma IA em Ajustes ou envie em Word (.docx).";

const AI_VENDOR: Record<string, string> = {
  Claude: "Anthropic",
  Codex: "OpenAI",
  "Gemini CLI": "Google",
  "Gemini (assinatura)": "Google",
};

/** Aviso antes de enviar o currículo: diz para qual provedor (e empresa) o texto vai. */
export function aiImportNotice(aiLabel = "Gemini"): string {
  if (!aiLabel || aiLabel === "Gemini") return GEMINI_NOTICE;
  const vendor = AI_VENDOR[aiLabel];
  return `O texto do arquivo é extraído aqui e enviado ao ${aiLabel}${
    vendor ? ` (${vendor}) pela sua conta` : ""
  } para ser lido. Ele não fica guardado no Karreira.`;
}

/** Campos que se juntam ao que já existe (os outros substituem). */
const MERGED = new Set<FieldKey>([
  "skills",
  "differentials",
  "tracks",
  "languages",
  "experience",
  "education",
  "certifications",
]);

export type ImportRequest = { filename: string; content_base64: string; use_ai: boolean };

type Stage =
  | { kind: "idle" }
  | { kind: "confirm"; file: File; type: "pdf" | "docx" }
  | { kind: "reading" }
  | { kind: "preview"; result: ResumeImportResponse; checked: Set<FieldKey>; replaceTracks: boolean };

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result || "");
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(new Error("Não consegui ler o arquivo no navegador."));
    reader.readAsDataURL(file);
  });
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const titleId = useId();
  return (
    <ModalDialog open onClose={onClose} ariaLabelledBy={titleId} maxWidthClass="sm:max-w-xl">
      <div className="p-5 sm:p-6 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="text-lg font-bold text-[var(--k-ink)] m-0">
            {title}
          </h2>
          <button
            type="button"
            aria-label="Fechar"
            onClick={onClose}
            className="k-press min-w-11 min-h-11 sm:min-w-9 sm:min-h-9 rounded-xl inline-flex items-center justify-center cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink-2)] hover:text-[var(--k-ink)]"
          >
            <X size={15} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </ModalDialog>
  );
}

const btnPrimary =
  "k-press min-h-10 px-4 py-2 rounded-full text-sm font-semibold cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)] disabled:opacity-60";
const btnGhost =
  "k-press min-h-10 px-4 py-2 rounded-full text-sm font-semibold cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)] disabled:opacity-60";

/** Botão "Importar currículo" + aviso antes de enviar + prévia campo a campo. */
export function ResumeImportFlow({
  geminiConfigured,
  aiLabel = "Gemini",
  trackNames,
  current,
  onImport,
  onApply,
  onApplyAndSearch,
  autoOpenSeq = 0,
  onAutoOpenHandled,
}: {
  geminiConfigured: boolean;
  /** Provedor de IA ativo ("Gemini", "Claude"…), para o aviso de privacidade. */
  aiLabel?: string;
  trackNames: Record<string, string>;
  current: MergeForm;
  onImport: (body: ImportRequest) => Promise<ResumeImportResponse>;
  onApply: (next: MergeForm) => void;
  onApplyAndSearch?: (next: MergeForm) => Promise<void> | void;
  autoOpenSeq?: number;
  onAutoOpenHandled?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastSeqRef = useRef(0);
  const [stage, setStage] = useState<Stage>({ kind: "idle" });
  const [localOnly, setLocalOnly] = useState(false);
  const [applyingSearch, setApplyingSearch] = useState(false);
  const [error, setError] = useState("");
  const currentRef = useRef(current);
  currentRef.current = current;

  useEffect(() => {
    if (autoOpenSeq === 0) {
      lastSeqRef.current = 0;
      return;
    }
    if (autoOpenSeq !== lastSeqRef.current) {
      lastSeqRef.current = autoOpenSeq;
      inputRef.current?.click();
      onAutoOpenHandled?.();
    }
  }, [autoOpenSeq, onAutoOpenHandled]);

  const replaceTracks = stage.kind === "preview" ? stage.replaceTracks : false;
  const rows: PreviewRow[] =
    stage.kind === "preview"
      ? buildPreviewRows(current, stage.result.proposal, trackNames, { replaceTracks })
      : [];

  const close = () => setStage({ kind: "idle" });

  const onPick = (file: File | undefined) => {
    if (inputRef.current) inputRef.current.value = "";
    if (!file) return;
    setError("");
    const ext = file.name.split(".").pop()?.toLowerCase();
    if (ext !== "pdf" && ext !== "docx") {
      setError("Envie o currículo em PDF ou Word (.docx).");
      return;
    }
    if (file.size > MAX_RESUME_BYTES) {
      setError("O arquivo passa de 5 MB. Tente exportar uma versão mais leve.");
      return;
    }
    setLocalOnly(false);
    setStage({ kind: "confirm", file, type: ext });
  };

  const send = async (file: File, useAi: boolean) => {
    setStage({ kind: "reading" });
    try {
      const content_base64 = await readAsBase64(file);
      const result = await onImport({ filename: file.name, content_base64, use_ai: useAi });
      const cur = currentRef.current;
      const proposalTracks = result.proposal.tracks;
      const noIntersection = cur.tracks.every((t) => !proposalTracks.includes(t));
      const initialReplace = proposalTracks.length > 0 && (!cur.skills.trim() || noIntersection);
      const initial = buildPreviewRows(cur, result.proposal, trackNames, { replaceTracks: initialReplace });
      setStage({
        kind: "preview",
        result,
        checked: new Set(initial.filter((r) => r.defaultChecked).map((r) => r.key)),
        replaceTracks: initialReplace,
      });
    } catch (err) {
      setStage({ kind: "idle" });
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const hasTrackOutsideProposal =
    stage.kind === "preview" &&
    stage.result.proposal.tracks.length > 0 &&
    current.tracks.some((t) => !stage.result.proposal.tracks.includes(t));

  const visibleKeys =
    stage.kind === "preview"
      ? [...stage.checked].filter((k) => rows.some((r) => r.key === k))
      : [];
  const nextPreview =
    stage.kind === "preview"
      ? applyRows(current, stage.result.proposal, visibleKeys, { replaceTracks })
      : null;
  const canSaveAndSearch = Boolean(nextPreview?.name.trim() && nextPreview?.targetRole.trim());

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        aria-label="Arquivo do currículo"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => onPick(e.target.files?.[0])}
      />
      <button
        type="button"
        disabled={stage.kind === "reading"}
        onClick={() => inputRef.current?.click()}
        className="k-press min-h-10 px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)] disabled:opacity-60"
      >
        <FileUp size={15} strokeWidth={1.85} aria-hidden="true" />
        {stage.kind === "reading" ? "Lendo seu currículo..." : "Importar currículo"}
      </button>

      {error && (
        <p
          role="alert"
          className="basis-full m-0 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-[var(--k-danger-soft)] border border-[var(--k-danger-text)] text-[var(--k-danger-text)]"
        >
          {error}
        </p>
      )}

      {stage.kind === "confirm" && (
        <Dialog title="Importar currículo" onClose={close}>
          <p className="text-xs text-[var(--k-ink-2)] m-0">
            Arquivo: <strong className="text-[var(--k-ink)]">{stage.file.name}</strong>
          </p>
          <p className="text-sm text-[var(--k-ink)] m-0">
            {geminiConfigured && !localOnly
              ? aiImportNotice(aiLabel)
              : stage.type === "pdf"
                ? LOCAL_PDF_NOTICE
                : LOCAL_NOTICE}
          </p>
          {geminiConfigured && (
            <label className="flex items-center gap-2.5 min-h-9 text-xs text-[var(--k-ink-2)] cursor-pointer">
              <input
                type="checkbox"
                className="w-4 h-4 accent-[var(--k-primary)]"
                checked={localOnly}
                onChange={(e) => setLocalOnly(e.target.checked)}
              />
              Só leitura local
            </label>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className={btnGhost} onClick={close}>
              Cancelar
            </button>
            <button
              type="button"
              className={btnPrimary}
              onClick={() => void send(stage.file, geminiConfigured && !localOnly)}
            >
              Enviar
            </button>
          </div>
        </Dialog>
      )}

      {stage.kind === "reading" && (
        <div
          role="status"
          className="fixed inset-x-0 bottom-24 md:bottom-6 z-40 mx-auto w-fit k-panel rounded-full pl-2.5 pr-4 py-1.5 flex items-center gap-2 text-xs font-semibold text-[var(--k-ink)] shadow-[var(--k-shadow-dialog)]"
        >
          <CapyMascot pose="reading" size={40} />
          Lendo seu currículo...
        </div>
      )}

      {stage.kind === "preview" && (
        <Dialog title="O que encontrei no seu currículo" onClose={close}>
          {stage.result.warnings.map((w) => (
            <p
              key={w}
              className="m-0 px-3.5 py-2.5 rounded-xl text-sm leading-relaxed bg-[var(--k-warm-soft)] text-[var(--k-ink)]"
            >
              {w}
            </p>
          ))}
          <p data-import-summary className="m-0 text-sm font-semibold text-[var(--k-ink)]">
            Veio do currículo: {importSectionSummary(stage.result.proposal)}
          </p>
          {hasTrackOutsideProposal && (
            <label className="flex items-center gap-2.5 min-h-9 text-sm text-[var(--k-ink-2)] cursor-pointer">
              <input
                type="checkbox"
                className="w-4 h-4 accent-[var(--k-primary)]"
                checked={stage.replaceTracks}
                onChange={(e) => {
                  const nextReplace = e.target.checked;
                  const nextRows = buildPreviewRows(current, stage.result.proposal, trackNames, {
                    replaceTracks: nextReplace,
                  });
                  const nextChecked = new Set(stage.checked);
                  if (nextRows.some((r) => r.key === "tracks")) nextChecked.add("tracks");
                  setStage({ ...stage, replaceTracks: nextReplace, checked: nextChecked });
                }}
              />
              Substituir áreas atuais pelas do currículo
            </label>
          )}
          {rows.length === 0 ? (
            <p className="text-sm text-[var(--k-ink-2)] m-0">
              Não achei nada novo em relação ao seu perfil atual.
            </p>
          ) : (
            <ul className="list-none m-0 p-0 flex flex-col gap-2.5">
              {rows.map((row) => {
                const on = stage.checked.has(row.key);
                const merged = MERGED.has(row.key) && !(row.key === "tracks" && stage.replaceTracks);
                return (
                  <li key={row.key}>
                    <label
                      className={`flex items-start gap-3 p-3.5 rounded-xl cursor-pointer border transition-colors ${
                        on
                          ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)]"
                          : "bg-[var(--k-surface-2)] border-[var(--k-border-subtle)]"
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="mt-1 w-4 h-4 accent-[var(--k-primary)] shrink-0"
                        checked={on}
                        onChange={() => {
                          const next = new Set(stage.checked);
                          if (on) next.delete(row.key);
                          else next.add(row.key);
                          setStage({ ...stage, checked: next });
                        }}
                      />
                      <span className="min-w-0 text-sm leading-relaxed flex flex-col gap-0.5">
                        <strong className="block text-sm font-bold text-[var(--k-ink)]">{row.label}</strong>
                        {row.current && (
                          <span
                            className={`block text-xs text-[var(--k-ink-muted)] break-words ${
                              merged ? "" : "line-through decoration-1"
                            }`}
                          >
                            {row.current}
                          </span>
                        )}
                        <span className="block text-xs font-medium text-[var(--k-ink)] break-words">
                          {merged ? "+ " : ""}
                          {row.proposed}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          {onApplyAndSearch && rows.length > 0 && !canSaveAndSearch && (
            <p className="text-xs text-[var(--k-ink-muted)] m-0">
              Para salvar e buscar direto, preencha nome e cargo antes ou complete no perfil depois de aplicar.
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button type="button" className={btnGhost} disabled={applyingSearch} onClick={close}>
              Cancelar
            </button>
            <button
              type="button"
              className={onApplyAndSearch && canSaveAndSearch ? btnGhost : btnPrimary}
              disabled={rows.length === 0 || applyingSearch}
              onClick={() => {
                if (nextPreview) onApply(nextPreview);
                close();
              }}
            >
              Aplicar ao perfil
            </button>
            {onApplyAndSearch && canSaveAndSearch && nextPreview && (
              <button
                type="button"
                className={btnPrimary}
                disabled={rows.length === 0 || applyingSearch}
                onClick={async () => {
                  setApplyingSearch(true);
                  try {
                    await onApplyAndSearch(nextPreview);
                    close();
                  } catch (err) {
                    setStage({ kind: "idle" });
                    setError(err instanceof Error ? err.message : String(err));
                  } finally {
                    setApplyingSearch(false);
                  }
                }}
              >
                {applyingSearch ? "Salvando e buscando..." : "Aplicar e buscar vagas"}
              </button>
            )}
          </div>
        </Dialog>
      )}
    </>
  );
}
