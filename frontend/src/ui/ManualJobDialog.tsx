import { X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ModalDialog } from "./Overlay";

export interface ManualJobPayload {
  title: string;
  company: string;
  url: string;
  location: string;
  modality: string;
  seniority: string;
  description: string;
  run_ai: boolean;
}

export function ManualJobDialog({
  open = true,
  geminiConfigured = false,
  aiLabel = "Gemini",
  onClose,
  onSubmit,
}: {
  open?: boolean;
  geminiConfigured?: boolean;
  /** Provedor de IA ativo ("Claude", "Gemini"…). */
  aiLabel?: string;
  onClose: () => void;
  onSubmit: (p: ManualJobPayload) => Promise<void>;
}) {
  const [p, setP] = useState<ManualJobPayload>({
    title: "",
    company: "",
    url: "",
    location: "",
    modality: "remoto",
    seniority: "junior",
    description: "",
    run_ai: geminiConfigured,
  });
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof ManualJobPayload>(k: K, v: ManualJobPayload[K]) =>
    setP((prev) => ({ ...prev, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onSubmit({
        ...p,
        run_ai: geminiConfigured ? p.run_ai : false,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalDialog open={open} onClose={onClose} ariaLabelledBy="t-manual" maxWidthClass="sm:max-w-xl">
      <form onSubmit={submit} className="p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="t-manual" className="text-lg font-bold text-[var(--k-ink)] m-0">
              Adicionar vaga manual
            </h2>
            <p className="text-xs mt-1 text-[var(--k-ink-muted)] m-0">
              Cole uma vaga do LinkedIn, Gupy ou outro portal para calcular a aderência ao seu perfil.
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar"
            onClick={onClose}
            className="k-press min-w-11 min-h-11 sm:min-w-9 sm:min-h-9 rounded-xl inline-flex items-center justify-center cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink-2)] hover:text-[var(--k-ink)]"
          >
            <X size={16} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)]">
            Cargo
            <input
              className="k-input"
              required
              value={p.title}
              onChange={(e) => set("title", e.target.value)}
              placeholder="Ex.: Desenvolvedora Fullstack"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)]">
            Empresa
            <input
              className="k-input"
              required
              value={p.company}
              onChange={(e) => set("company", e.target.value)}
              placeholder="Nome da empresa"
            />
          </label>
        </div>

        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)]">
          Link da vaga
          <input
            className="k-input"
            type="url"
            value={p.url}
            onChange={(e) => set("url", e.target.value)}
            placeholder="https://..."
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)]">
            Modalidade
            <select
              className="k-input"
              value={p.modality}
              onChange={(e) => set("modality", e.target.value)}
            >
              <option value="remoto">Remoto (Brasil)</option>
              <option value="remoto_internacional">Remoto internacional</option>
              <option value="hibrido">Híbrido</option>
              <option value="presencial">Presencial</option>
              <option value="nao_informado">Não informado</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)]">
            Nível
            <select
              className="k-input"
              value={p.seniority}
              onChange={(e) => set("seniority", e.target.value)}
            >
              <option value="estagio">Estágio</option>
              <option value="junior">Júnior</option>
              <option value="pleno">Pleno</option>
              <option value="senior">Sênior</option>
              <option value="lideranca">Liderança</option>
              <option value="nao_informado">Não informado</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)]">
            Cidade (se local)
            <input
              className="k-input"
              value={p.location}
              onChange={(e) => set("location", e.target.value)}
              placeholder="Ex.: Santos - SP"
            />
          </label>
        </div>

        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)]">
          Descrição da vaga
          <textarea
            rows={4}
            className="k-input resize-y"
            required
            value={p.description}
            onChange={(e) => set("description", e.target.value)}
            placeholder="Cole os requisitos e responsabilidades da vaga..."
          />
        </label>

        {geminiConfigured ? (
          <label className="flex items-center gap-2.5 min-h-9 text-xs font-medium text-[var(--k-ink-2)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={p.run_ai}
              onChange={(e) => set("run_ai", e.target.checked)}
              className="w-4 h-4 accent-[var(--k-primary)] rounded"
            />
            {`Analisar compatibilidade profunda com ${aiLabel && aiLabel !== "Local" ? aiLabel : "IA"} agora`}
          </label>
        ) : (
          <p className="text-xs text-[var(--k-ink-muted)] m-0">
            Modo local ativo: a vaga receberá pontuação instantânea pelas suas trilhas e skills.
          </p>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--k-border-subtle)]">
          <button
            type="button"
            onClick={onClose}
            className="k-press min-h-10 px-4 py-2 rounded-full text-xs font-semibold cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)]"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={busy}
            className="k-press min-h-10 px-5 py-2 rounded-full text-xs font-semibold cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)] disabled:opacity-60"
          >
            {busy ? "Salvando..." : "Adicionar vaga"}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
