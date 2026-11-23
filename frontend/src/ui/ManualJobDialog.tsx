import { motion } from "framer-motion";
import { X } from "lucide-react";
import { useState, type FormEvent } from "react";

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

const inputCls =
  "w-full rounded-xl px-3.5 py-2.5 text-sm bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink)] placeholder:text-[var(--k-ink-muted)] focus:border-[var(--k-primary-bright)] outline-none transition-colors";

export function ManualJobDialog({
  onClose,
  onSubmit,
}: {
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
    run_ai: true,
  });
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof ManualJobPayload>(k: K, v: ManualJobPayload[K]) => setP({ ...p, [k]: v });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onSubmit(p);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.form
        initial={{ opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.18 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="t-manual"
        onSubmit={submit}
        className="w-full sm:max-w-xl max-h-[92vh] overflow-y-auto k-scroll k-panel rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 id="t-manual" className="k-display text-lg font-extrabold text-[var(--k-ink)]">
              Adicionar vaga manual
            </h2>
            <p className="text-xs mt-0.5 text-[var(--k-ink-muted)]">
              Cole uma vaga do LinkedIn, Gupy ou outro site para analisar o match.
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar"
            onClick={onClose}
            className="p-2 rounded-xl cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink-2)] hover:bg-[var(--k-surface-hover)]"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
            Cargo
            <input
              className={inputCls}
              required
              value={p.title}
              onChange={(e) => set("title", e.target.value)}
              placeholder="Ex.: Desenvolvedor(a) Fullstack"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
            Empresa
            <input
              className={inputCls}
              required
              value={p.company}
              onChange={(e) => set("company", e.target.value)}
              placeholder="Nome da empresa"
            />
          </label>
        </div>

        <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
          Link da vaga
          <input
            className={inputCls}
            type="url"
            value={p.url}
            onChange={(e) => set("url", e.target.value)}
            placeholder="https://..."
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
            Modalidade
            <select
              className={inputCls}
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
          <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
            Nível
            <select
              className={inputCls}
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
          <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
            Cidade (se local)
            <input
              className={inputCls}
              value={p.location}
              onChange={(e) => set("location", e.target.value)}
              placeholder="Ex.: Santos - SP"
            />
          </label>
        </div>

        <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
          Descrição da vaga
          <textarea
            rows={4}
            className={`${inputCls} resize-y`}
            required
            value={p.description}
            onChange={(e) => set("description", e.target.value)}
            placeholder="Cole os requisitos e responsabilidades da vaga..."
          />
        </label>

        <label className="flex items-center gap-2.5 text-xs font-medium text-[var(--k-ink-2)] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={p.run_ai}
            onChange={(e) => set("run_ai", e.target.checked)}
            className="w-4 h-4 accent-[var(--k-primary-bright)] rounded"
          />
          Analisar compatibilidade com Gemini agora
        </label>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--k-border)]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full text-xs font-semibold cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)]"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={busy}
            className="px-5 py-2 rounded-full text-xs font-semibold cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)] disabled:opacity-60"
          >
            {busy ? "Salvando..." : "Adicionar vaga"}
          </button>
        </div>
      </motion.form>
    </div>
  );
}
