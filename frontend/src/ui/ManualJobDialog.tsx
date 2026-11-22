import { useState, type FormEvent } from "react";
import { X } from "lucide-react";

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

export function ManualJobDialog({ onClose, onSubmit }: { onClose: () => void; onSubmit: (p: ManualJobPayload) => Promise<void> }) {
  const [p, setP] = useState<ManualJobPayload>({ title: "", company: "", url: "", location: "", modality: "remoto", seniority: "junior", description: "", run_ai: true });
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
    <div className="k-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="k-card k-dialog k-rise" role="dialog" aria-modal="true" aria-labelledby="t-manual" onSubmit={submit}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <h2 id="t-manual" style={{ fontSize: 20, fontWeight: 800, flex: 1 }}>Adicionar vaga</h2>
          <button type="button" className="k-btn icon" aria-label="Fechar" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <p className="k-muted" style={{ margin: 0 }}>Cole uma vaga do LinkedIn, Gupy ou outro site para ver se combina com você.</p>
        <label className="k-field">Cargo<input className="k-input" required value={p.title} onChange={(e) => set("title", e.target.value)} /></label>
        <label className="k-field">Empresa<input className="k-input" required value={p.company} onChange={(e) => set("company", e.target.value)} /></label>
        <label className="k-field">Link da vaga<input className="k-input" type="url" value={p.url} onChange={(e) => set("url", e.target.value)} placeholder="https://..." /></label>
        <div className="k-two">
          <label className="k-field">
            Modalidade
            <select className="k-input" value={p.modality} onChange={(e) => set("modality", e.target.value)}>
              <option value="remoto">Remoto (Brasil)</option>
              <option value="remoto_internacional">Remoto internacional</option>
              <option value="hibrido">Híbrido</option>
              <option value="presencial">Presencial</option>
              <option value="nao_informado">Não informado</option>
            </select>
          </label>
          <label className="k-field">
            Nível
            <select className="k-input" value={p.seniority} onChange={(e) => set("seniority", e.target.value)}>
              <option value="estagio">Estágio</option>
              <option value="junior">Júnior</option>
              <option value="pleno">Pleno</option>
              <option value="senior">Sênior</option>
              <option value="lideranca">Liderança</option>
              <option value="nao_informado">Não informado</option>
            </select>
          </label>
        </div>
        <label className="k-field">Cidade (se híbrido ou presencial)<input className="k-input" value={p.location} onChange={(e) => set("location", e.target.value)} placeholder="Ex.: Santos - SP" /></label>
        <label className="k-field">Descrição da vaga<textarea className="k-input" required value={p.description} onChange={(e) => set("description", e.target.value)} /></label>
        <label style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <input type="checkbox" checked={p.run_ai} onChange={(e) => set("run_ai", e.target.checked)} /> Analisar com IA agora
        </label>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" className="k-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="k-btn primary" disabled={busy}>{busy ? "Salvando..." : "Adicionar vaga"}</button>
        </div>
      </form>
    </div>
  );
}
