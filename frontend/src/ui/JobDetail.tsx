import { useEffect, useState } from "react";
import { Bookmark, ExternalLink, Sparkles, Trash2, X } from "lucide-react";
import type { Job, JobStatus } from "../types";
import { formatRelativeDate, modalityLabel, safeHttpUrl, SENIORITY_LABELS } from "../utils";
import { avatarFor, FIT_TEXT, scoreTone } from "./brand";
import { ScoreRing } from "./ScoreRing";

const STEPS: Array<{ key: JobStatus; label: string }> = [
  { key: "nova", label: "Nova" },
  { key: "salva", label: "Salva" },
  { key: "aplicada", label: "Aplicada" },
  { key: "entrevista", label: "Entrevista" },
];

interface JobDetailProps {
  job: Job;
  trackName?: string;
  analyzing: boolean;
  feedback: { text: string; type: "success" | "error" } | null;
  onChangeStatus: (jobId: number, status: JobStatus) => void;
  onSaveNotes: (jobId: number, notes: string) => void;
  onAnalyze: (jobId: number) => void;
  onDelete: (jobId: number) => void;
  open: boolean;
  onClose: () => void;
}

export function JobDetail({ job, trackName, analyzing, feedback, onChangeStatus, onSaveNotes, onAnalyze, onDelete, open, onClose }: JobDetailProps) {
  const [notes, setNotes] = useState(job.notes || "");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setNotes(job.notes || "");
    setCopied(false);
  }, [job.id, job.notes]);

  const avatar = avatarFor(job.company);
  const tone = scoreTone(job.match_score);
  const link = safeHttpUrl(job.url);
  const level = job.seniority && job.seniority !== "nao_informado" ? SENIORITY_LABELS[job.seniority] || job.seniority : "";
  const meta = [job.company, modalityLabel(job.modality, job.location), level, formatRelativeDate(job.published_at || job.created_at)]
    .filter(Boolean)
    .join(" · ");

  const copyPitch = async () => {
    try {
      await navigator.clipboard.writeText(job.ai_pitch);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Área de transferência bloqueada pelo navegador
    }
  };

  return (
    <section className={`k-card k-detail k-rise${open ? "" : " closed"}`} aria-label="Detalhe da vaga">
      <div className="k-detail-head">
        <span className="k-avatar" style={{ width: 56, height: 56, borderRadius: 16, fontSize: 19, background: avatar.bg, color: avatar.fg }}>
          {avatar.initials}
        </span>
        <div style={{ flex: "1 1 260px", display: "flex", flexDirection: "column", gap: 6 }}>
          <h2>{job.title}</h2>
          <span className="k-muted">{meta}</span>
          {trackName && (
            <span className="k-chips">
              <span className="k-chip track">{trackName}</span>
            </span>
          )}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="k-btn icon k-only-mobile" aria-label="Fechar" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
          {link && (
            <a className="k-btn dark" href={link} target="_blank" rel="noopener noreferrer">
              Ver vaga <ExternalLink size={16} aria-hidden="true" />
            </a>
          )}
        </div>
      </div>

      <ol className="k-steps" aria-label="Etapa da candidatura">
        {STEPS.map((s) => (
          <li key={s.key}>
            <button type="button" className="k-step" aria-pressed={job.status === s.key} onClick={() => onChangeStatus(job.id, s.key)}>
              {s.label}
            </button>
          </li>
        ))}
      </ol>

      <div className="k-fit">
        <ScoreRing score={job.match_score} size={104} />
        <div style={{ flex: "1 1 260px", display: "flex", flexDirection: "column", gap: 8 }}>
          <span className={`k-fit-badge${tone === "high" ? "" : ` ${tone}`}`}>{FIT_TEXT[tone]}</span>
          <p style={{ margin: 0 }}>{job.ai_summary || "Ainda sem análise. Peça para a IA ler a vaga."}</p>
          <button type="button" className="k-btn small" onClick={() => onAnalyze(job.id)} disabled={analyzing} style={{ alignSelf: "flex-start" }}>
            <Sparkles size={16} aria-hidden="true" /> {analyzing ? "Analisando..." : job.analysis_source === "gemini" ? "Analisar de novo" : "Analisar com IA"}
          </button>
        </div>
      </div>
      {feedback && <div className={`k-feedback${feedback.type === "error" ? " error" : ""}`}>{feedback.text}</div>}

      {(job.ai_strengths.length > 0 || job.ai_gaps.length > 0) && (
        <div className="k-two">
          {job.ai_strengths.length > 0 && (
            <div className="k-box">
              <h3 style={{ color: "var(--primary-text)" }}>Você já tem</h3>
              <ul>
                {job.ai_strengths.map((s) => (
                  <li key={s}>
                    <span aria-hidden="true" style={{ color: "var(--primary)", fontWeight: 800 }}>✓</span>
                    {s}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {job.ai_gaps.length > 0 && (
            <div className="k-box">
              <h3 style={{ color: "var(--accent-text)" }}>Vale estudar</h3>
              <ul>
                {job.ai_gaps.map((s) => (
                  <li key={s}>
                    <span aria-hidden="true" style={{ color: "var(--accent)", fontWeight: 800 }}>→</span>
                    {s}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {job.ai_pitch && (
        <div className="k-pitch">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <h3>Mensagem pronta para o recrutador</h3>
            <button type="button" className="k-btn small primary" style={{ marginLeft: "auto" }} onClick={copyPitch}>
              {copied ? "Copiado!" : "Copiar"}
            </button>
          </div>
          <p style={{ margin: 0, lineHeight: 1.65 }}>{job.ai_pitch}</p>
        </div>
      )}

      <label className="k-field">
        Suas anotações
        <textarea className="k-input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex.: falei com a recrutadora em 22/11" />
      </label>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <button type="button" className="k-btn small" disabled={notes === (job.notes || "")} onClick={() => onSaveNotes(job.id, notes)}>
          Salvar anotações
        </button>
        <button type="button" className="k-btn small" onClick={() => onChangeStatus(job.id, job.status === "salva" ? "nova" : "salva")}>
          <Bookmark size={16} aria-hidden="true" /> {job.status === "salva" ? "Tirar dos salvos" : "Salvar vaga"}
        </button>
        <button type="button" className="k-btn small" onClick={() => onChangeStatus(job.id, job.status === "ignorada" ? "nova" : "ignorada")}>
          {job.status === "ignorada" ? "Voltar a mostrar" : "Não tenho interesse"}
        </button>
        <button type="button" className="k-btn small" style={{ marginLeft: "auto" }} onClick={() => onDelete(job.id)}>
          <Trash2 size={16} aria-hidden="true" /> Excluir
        </button>
      </div>
    </section>
  );
}
