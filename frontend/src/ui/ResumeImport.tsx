import { FileUp, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { ResumeImportResponse } from "../types";
import { BRAND } from "./brand";
import { applyRows, buildPreviewRows, type FieldKey, type MergeForm, type PreviewRow } from "./resumeMerge";

export const MAX_RESUME_BYTES = 5 * 1024 * 1024;

export const GEMINI_NOTICE =
  "O arquivo será enviado ao Google Gemini para ser lido. Ele não fica guardado no Karreira.";
export const LOCAL_NOTICE =
  "Leitura local: vou reconhecer as tecnologias e sugerir trilhas. Nome, resumo e experiências você confere depois.";

/** Campos que se juntam ao que já existe (os outros substituem). */
const MERGED = new Set<FieldKey>(["skills", "differentials", "tracks", "languages"]);

export type ImportRequest = { filename: string; content_base64: string; use_ai: boolean };

type Stage =
  | { kind: "idle" }
  | { kind: "confirm"; file: File; type: "pdf" | "docx" }
  | { kind: "reading" }
  | { kind: "preview"; result: ResumeImportResponse; checked: Set<FieldKey> };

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
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="k-panel w-full h-full sm:h-auto sm:max-h-[86vh] sm:max-w-xl sm:rounded-2xl overflow-y-auto k-scroll p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="k-display text-base font-extrabold text-[var(--k-ink)] m-0">
            {title}
          </h2>
          <button
            type="button"
            aria-label="Fechar"
            onClick={onClose}
            className="p-1.5 rounded-full cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink-2)]"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const btnPrimary =
  "px-4 py-2 rounded-full text-xs font-semibold cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)]";
const btnGhost =
  "px-4 py-2 rounded-full text-xs font-semibold cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink)]";

/** Botão "Importar currículo" + aviso antes de enviar + prévia campo a campo. */
export function ResumeImportFlow({
  geminiConfigured,
  trackNames,
  current,
  onImport,
  onApply,
}: {
  geminiConfigured: boolean;
  trackNames: Record<string, string>;
  current: MergeForm;
  onImport: (body: ImportRequest) => Promise<ResumeImportResponse>;
  onApply: (next: MergeForm) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [stage, setStage] = useState<Stage>({ kind: "idle" });
  const [localOnly, setLocalOnly] = useState(false);
  const [error, setError] = useState("");
  // O formulário pode mudar enquanto o currículo é lido: a prévia sempre compara com o valor atual.
  const currentRef = useRef(current);
  currentRef.current = current;
  const rows: PreviewRow[] =
    stage.kind === "preview" ? buildPreviewRows(current, stage.result.proposal, trackNames) : [];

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
      const initial = buildPreviewRows(currentRef.current, result.proposal, trackNames);
      setStage({
        kind: "preview",
        result,
        checked: new Set(initial.filter((r) => r.defaultChecked).map((r) => r.key)),
      });
    } catch (err) {
      setStage({ kind: "idle" });
      setError(err instanceof Error ? err.message : String(err));
    }
  };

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
        className="px-3.5 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)] disabled:opacity-60"
      >
        <FileUp size={14} aria-hidden="true" />
        {stage.kind === "reading" ? "Lendo seu currículo..." : "Importar currículo"}
      </button>

      {error && (
        <p
          role="alert"
          className="basis-full m-0 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-[var(--k-danger-soft)] border border-[var(--k-danger)] text-[var(--k-danger)]"
        >
          {error}
        </p>
      )}

      {stage.kind === "confirm" && (
        <Dialog title="Importar currículo" onClose={close}>
          <p className="text-xs text-[var(--k-ink-2)] m-0">
            Arquivo: <strong className="text-[var(--k-ink)]">{stage.file.name}</strong>
          </p>
          {stage.type === "pdf" && !geminiConfigured ? (
            <>
              <p className="text-sm text-[var(--k-ink)] m-0">
                Para ler PDF eu preciso da chave do Gemini. Configure em Ajustes ou envie o currículo em Word
                (.docx).
              </p>
              <div className="flex justify-end">
                <button type="button" className={btnGhost} onClick={close}>
                  Cancelar
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-[var(--k-ink)] m-0">
                {geminiConfigured && !(stage.type === "docx" && localOnly) ? GEMINI_NOTICE : LOCAL_NOTICE}
              </p>
              {stage.type === "docx" && geminiConfigured && (
                <label className="flex items-center gap-2 text-xs text-[var(--k-ink-2)] cursor-pointer">
                  <input type="checkbox" checked={localOnly} onChange={(e) => setLocalOnly(e.target.checked)} />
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
            </>
          )}
        </Dialog>
      )}

      {stage.kind === "reading" && (
        <div
          role="status"
          className="fixed inset-x-0 bottom-24 md:bottom-6 z-40 mx-auto w-fit k-panel rounded-full pl-2 pr-4 py-1.5 flex items-center gap-2 text-xs font-semibold text-[var(--k-ink)]"
        >
          <img src={BRAND.capyRunning} alt="" className="w-9 h-9 object-contain k-stride" />
          Lendo seu currículo...
        </div>
      )}

      {stage.kind === "preview" && (
        <Dialog title="O que encontrei no seu currículo" onClose={close}>
          {stage.result.warnings.map((w) => (
            <p
              key={w}
              className="m-0 px-3 py-2 rounded-xl text-xs bg-[var(--k-warm-soft)] text-[var(--k-ink)]"
            >
              {w}
            </p>
          ))}
          {rows.length === 0 ? (
            <p className="text-sm text-[var(--k-ink-2)] m-0">
              Não achei nada novo em relação ao seu perfil atual.
            </p>
          ) : (
            <ul className="list-none m-0 p-0 space-y-2">
              {rows.map((row) => {
                const on = stage.checked.has(row.key);
                return (
                  <li key={row.key}>
                    <label
                      className={`flex items-start gap-3 p-3 rounded-xl cursor-pointer border transition-colors ${
                        on
                          ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)]"
                          : "bg-[var(--k-surface-2)] border-[var(--k-border)]"
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={on}
                        onChange={() => {
                          const next = new Set(stage.checked);
                          if (on) next.delete(row.key);
                          else next.add(row.key);
                          setStage({ ...stage, checked: next });
                        }}
                      />
                      <span className="min-w-0 text-xs space-y-1">
                        <strong className="block text-[var(--k-ink)]">{row.label}</strong>
                        {row.current && (
                          <span
                            className={`block text-[var(--k-ink-muted)] break-words ${
                              MERGED.has(row.key) ? "" : "line-through decoration-1"
                            }`}
                          >
                            {row.current}
                          </span>
                        )}
                        <span className="block text-[var(--k-ink)] break-words">
                          {MERGED.has(row.key) ? "+ " : ""}
                          {row.proposed}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={btnGhost} onClick={close}>
              Cancelar
            </button>
            <button
              type="button"
              className={btnPrimary}
              disabled={rows.length === 0}
              onClick={() => {
                const visible = new Set(rows.map((r) => r.key));
                onApply(applyRows(current, stage.result.proposal, [...stage.checked].filter((k) => visible.has(k))));
                close();
              }}
            >
              Aplicar ao perfil
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
