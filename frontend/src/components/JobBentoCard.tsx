import { useRef, type MouseEvent } from "react";
import { motion } from "framer-motion";
import { ArrowRight, Bookmark, Globe, MapPin, Sparkles } from "lucide-react";
import type { Job, JobStatus } from "../types";
import {
  companyAvatar,
  formatRelativeDate,
  isRemoteModality,
  modalityLabel as formatModality,
  SENIORITY_LABELS,
  SOURCE_LABELS,
  STATUS_META,
} from "../utils";
import { ScoreRing } from "./ui/ScoreRing";
import { SpatialTilt } from "./ui/SpatialTilt";

interface JobBentoCardProps {
  job: Job;
  index: number;
  selected: boolean;
  onSelect: (jobId: number) => void;
  onToggleSave: (jobId: number, nextStatus: JobStatus) => void;
  trackName?: string;
}

export function JobBentoCard({
  job,
  index,
  selected,
  onSelect,
  onToggleSave,
  trackName,
}: JobBentoCardProps) {
  const cardRef = useRef<HTMLElement | null>(null);

  const handleMouseMove = (e: MouseEvent<HTMLElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - rect.left}px`);
    el.style.setProperty("--my", `${e.clientY - rect.top}px`);
  };

  const avatar = companyAvatar(job.company);
  const modLabel = formatModality(job.modality, job.location);
  const sourceLabel = SOURCE_LABELS[job.source] || job.source;
  const dateLabel = formatRelativeDate(job.published_at || job.created_at);
  const isSaved = job.status === "salva";
  const tags = Array.isArray(job.tags) ? job.tags.filter(Boolean).slice(0, 4) : [];
  const seniorityLabel =
    job.seniority && job.seniority !== "nao_informado"
      ? SENIORITY_LABELS[job.seniority] || job.seniority
      : "";
  const statusMeta = STATUS_META[job.status];

  return (
    <SpatialTilt maxTilt={4} liftPx={5} className="h-full">
      <motion.article
        ref={cardRef}
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{
          duration: 0.34,
          delay: Math.min(index, 12) * 0.055,
          ease: [0.22, 1, 0.36, 1],
        }}
        onMouseMove={handleMouseMove}
        onClick={() => onSelect(job.id)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(job.id);
          }
        }}
        tabIndex={0}
        role="button"
        aria-pressed={selected}
        className="spotlight-card h-full rounded-3xl flex flex-col justify-between cursor-pointer outline-none overflow-hidden"
        style={{
          backgroundColor: selected ? "var(--bg-card)" : "var(--bg-glass)",
          border: selected
            ? "1px solid var(--accent-emerald)"
            : "1px solid var(--border-hairline)",
          boxShadow: selected ? "var(--shadow-elevated)" : "var(--shadow-card)",
        }}
      >
        {/* Top accent gradient hairline */}
        <div
          className="h-1 w-full shrink-0"
          style={{
            background: `linear-gradient(90deg, ${avatar.from}, ${avatar.to})`,
          }}
        />

        <div className="p-5 flex-1 flex flex-col gap-3.5">
          {/* Header Row */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className="w-11 h-11 rounded-2xl flex items-center justify-center font-display font-extrabold text-sm shrink-0 shadow-sm"
                style={{
                  background: `linear-gradient(135deg, ${avatar.from}, ${avatar.to})`,
                  color: avatar.fg,
                }}
                aria-hidden="true"
              >
                {avatar.initials}
              </div>

              <div className="min-w-0">
                <h3
                  className="text-[16px] font-bold leading-snug line-clamp-2"
                  style={{ color: "var(--text-primary)" }}
                >
                  {job.title}
                  {job.status === "nova" && (
                    <span
                      className="ml-2 align-middle text-[11px] font-extrabold px-2 py-0.5 rounded-full"
                      style={{ backgroundColor: "#F2D4A8", color: "#3D4D5A" }}
                    >
                      nova
                    </span>
                  )}
                </h3>
                <p
                  className="text-xs font-semibold mt-0.5 truncate"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {job.company}
                </p>
              </div>
            </div>

            <ScoreRing
              score={job.match_score}
              size="md"
              showGlow={job.match_score >= 75}
            />
          </div>

          {/* Metadata Chips */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-medium max-w-full truncate"
              style={{
                backgroundColor: "var(--bg-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              {isRemoteModality(job.modality) ? (
                <Globe className="w-3 h-3 shrink-0" style={{ color: "var(--accent-emerald)" }} />
              ) : (
                <MapPin className="w-3 h-3 shrink-0" style={{ color: "var(--accent-cobalt)" }} />
              )}
              <span className="truncate">{modLabel}</span>
            </span>

            {trackName && (
              <span
                className="px-2.5 py-0.5 rounded-full font-semibold"
                style={{
                  backgroundColor: "var(--accent-cobalt-soft)",
                  color: "var(--accent-link)",
                }}
              >
                {trackName}
              </span>
            )}

            {job.salary && (
              <span
                className="font-mono-num font-bold px-2.5 py-0.5 rounded-full"
                style={{
                  backgroundColor: "var(--status-success-bg)",
                  color: "var(--status-success)",
                }}
              >
                {job.salary}
              </span>
            )}

            {seniorityLabel && (
              <span
                className="px-2.5 py-0.5 rounded-full font-semibold"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                {seniorityLabel}
              </span>
            )}
          </div>

          {/* AI Summary Teaser */}
          <div
            className="rounded-2xl p-3 text-xs leading-relaxed"
            style={{
              backgroundColor: "var(--bg-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            <p className="line-clamp-2">
              {job.ai_summary || "Abra a vaga para ver se combina com você."}
            </p>
          </div>

          {/* Tech Tags */}
          {tags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {tags.map((tag) => (
                <span
                  key={tag}
                  className="text-[11px] font-semibold px-2 py-0.5 rounded-md"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    border: "1px solid var(--border-hairline)",
                    color: "var(--text-secondary)",
                  }}
                >
                  {tag}
                </span>
              ))}
            </div>
          )}

          {/* Footer Bar */}
          <div
            className="mt-auto pt-3 flex items-center justify-between gap-2 text-[11px]"
            style={{ borderTop: "1px solid var(--border-hairline)" }}
          >
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="font-semibold" style={{ color: "var(--text-muted)" }}>
                {sourceLabel}
              </span>
              {dateLabel && (
                <span className="font-mono-num" style={{ color: "var(--text-muted)" }}>
                  · {dateLabel}
                </span>
              )}
              {job.analysis_source === "gemini" && (
                <span className="ai-badge-gradient inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold">
                  <Sparkles className="w-2.5 h-2.5" />
                  <span>Gemini IA</span>
                </span>
              )}
              {job.status !== "nova" && statusMeta && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold"
                  style={{
                    backgroundColor: statusMeta.softBg,
                    color: statusMeta.textColor,
                  }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: statusMeta.dotColor }}
                  />
                  {statusMeta.label}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <motion.button
                type="button"
                whileTap={{ scale: 0.84 }}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSave(job.id, isSaved ? "nova" : "salva");
                }}
                aria-label={isSaved ? "Remover dos salvos" : "Salvar vaga"}
                title={isSaved ? "Remover dos salvos" : "Salvar vaga"}
                className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors"
                style={{
                  backgroundColor: isSaved ? "var(--accent-indigo-soft)" : "var(--bg-subtle)",
                  color: isSaved ? "var(--accent-indigo)" : "var(--text-muted)",
                }}
              >
                <Bookmark className="w-3.5 h-3.5" fill={isSaved ? "currentColor" : "none"} />
              </motion.button>

              <span
                className="inline-flex items-center gap-1 font-bold px-2.5 py-1 rounded-full"
                style={{
                  backgroundColor: "var(--accent-emerald-soft)",
                  color: "var(--status-success)",
                }}
              >
                <span>Detalhes</span>
                <ArrowRight className="w-3 h-3" />
              </span>
            </div>
          </div>
        </div>
      </motion.article>
    </SpatialTilt>
  );
}
