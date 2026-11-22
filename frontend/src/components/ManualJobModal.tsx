import { useEffect, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { PlusCircle, Sparkles, X } from "lucide-react";
import { ToggleSwitch } from "./ui/ToggleSwitch";

interface ManualJobModalProps {
  open: boolean;
  geminiConfigured: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    title: string;
    company: string;
    url: string;
    location: string;
    modality: string;
    seniority: string;
    description: string;
    run_ai: boolean;
  }) => Promise<void>;
}

export function ManualJobModal({
  open,
  geminiConfigured,
  onClose,
  onSubmit,
}: ManualJobModalProps) {
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [url, setUrl] = useState("");
  const [location, setLocation] = useState("");
  const [modality, setModality] = useState("remoto");
  const [seniority, setSeniority] = useState("junior");
  const [description, setDescription] = useState("");
  const [runAi, setRunAi] = useState(geminiConfigured);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setRunAi(geminiConfigured);
    }
  }, [open, geminiConfigured]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !company.trim() || !description.trim()) return;
    setSubmitting(true);
    try {
      await onSubmit({
        title: title.trim(),
        company: company.trim(),
        url: url.trim(),
        location: location.trim(),
        modality,
        seniority,
        description: description.trim(),
        run_ai: runAi,
      });
      setTitle("");
      setCompany("");
      setUrl("");
      setLocation("");
      setModality("remoto");
      setSeniority("junior");
      setDescription("");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="manual-modal-title"
            className="glass-panel-strong w-full max-w-2xl max-h-[90vh] overflow-y-auto clean-scroll rounded-3xl overflow-hidden"
          >
            {/* Top gradient accent line */}
            <div
              className="h-1.5 w-full"
              style={{
                background:
                  "linear-gradient(90deg, var(--accent-emerald) 0%, var(--accent-cobalt) 100%)",
              }}
            />

            <div
              className="flex items-start justify-between gap-4 px-7 py-5"
              style={{ borderBottom: "1px solid var(--border-hairline)" }}
            >
              <div className="flex items-start gap-3">
                <span
                  className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                  style={{
                    backgroundColor: "var(--accent-emerald-soft)",
                    color: "var(--accent-emerald)",
                  }}
                >
                  <PlusCircle className="w-5 h-5" />
                </span>
                <div>
                  <h2 id="manual-modal-title" className="text-xl font-extrabold">
                    Analisar vaga externa
                  </h2>
                  <p className="text-xs sm:text-sm mt-0.5" style={{ color: "var(--text-muted)" }}>
                    Cole uma oportunidade do LinkedIn, Glassdoor ou Gupy para calcular o match.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar"
                className="p-2 rounded-full transition-colors cursor-pointer"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-7 flex flex-col gap-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="flex flex-col gap-1.5 text-sm font-medium">
                  <span style={{ color: "var(--text-secondary)" }}>Título da vaga *</span>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ex.: Desenvolvedor Back-end Node.js Jr"
                    className="input-modern rounded-xl px-3.5 py-2.5 text-sm"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-sm font-medium">
                  <span style={{ color: "var(--text-secondary)" }}>Empresa *</span>
                  <input
                    type="text"
                    required
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    placeholder="Ex.: Empresa Tech Ltda"
                    className="input-modern rounded-xl px-3.5 py-2.5 text-sm"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="flex flex-col gap-1.5 text-sm font-medium">
                  <span style={{ color: "var(--text-secondary)" }}>Link da vaga (opcional)</span>
                  <input
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://..."
                    className="input-modern rounded-xl px-3.5 py-2.5 text-sm"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-sm font-medium">
                  <span style={{ color: "var(--text-secondary)" }}>Localização</span>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Remoto - Brasil ou Cidade - UF"
                    className="input-modern rounded-xl px-3.5 py-2.5 text-sm"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="flex flex-col gap-1.5 text-sm font-medium">
                  <span style={{ color: "var(--text-secondary)" }}>Modalidade</span>
                  <select
                    value={modality}
                    onChange={(e) => setModality(e.target.value)}
                    className="input-modern rounded-xl px-3.5 py-2.5 text-sm"
                  >
                    <option value="remoto">Remoto (Brasil)</option>
                    <option value="remoto_internacional">Remoto · Internacional</option>
                    <option value="hibrido">Híbrido (informe a cidade)</option>
                    <option value="presencial">Presencial (informe a cidade)</option>
                    <option value="nao_informado">Não informado</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1.5 text-sm font-medium">
                  <span style={{ color: "var(--text-secondary)" }}>Senioridade</span>
                  <select
                    value={seniority}
                    onChange={(e) => setSeniority(e.target.value)}
                    className="input-modern rounded-xl px-3.5 py-2.5 text-sm"
                  >
                    <option value="estagio">Estágio</option>
                    <option value="junior">Júnior</option>
                    <option value="pleno">Pleno</option>
                    <option value="senior">Sênior</option>
                    <option value="lideranca">Liderança</option>
                    <option value="nao_informado">Não informado</option>
                  </select>
                </label>
              </div>

              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span style={{ color: "var(--text-secondary)" }}>Descrição e requisitos *</span>
                <textarea
                  rows={6}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Cole aqui os requisitos e responsabilidades da vaga..."
                  className="input-modern rounded-xl px-3.5 py-2.5 text-sm resize-y"
                />
              </label>

              <div
                className="rounded-2xl p-4"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  border: "1px solid var(--border-hairline)",
                }}
              >
                <ToggleSwitch
                  checked={runAi}
                  onChange={setRunAi}
                  label="Analisar imediatamente com Gemini IA"
                  description={
                    geminiConfigured
                      ? "Gera score semântico, pontos fortes, gaps e mensagem de abordagem"
                      : "Configure uma chave Gemini para habilitar análise com IA"
                  }
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-full text-sm font-semibold cursor-pointer transition-colors"
                  style={{
                    backgroundColor: "var(--bg-subtle)",
                    color: "var(--text-secondary)",
                  }}
                >
                  Cancelar
                </button>
                <motion.button
                  type="submit"
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.96 }}
                  disabled={submitting}
                  className="btn-shimmer inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-bold cursor-pointer disabled:opacity-55"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{submitting ? "Salvando..." : "Salvar e analisar"}</span>
                </motion.button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
