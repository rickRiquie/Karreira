import { useEffect, useRef, type MouseEvent } from "react";
import { motion } from "framer-motion";
import { Bookmark, Globe, MapPin, Sparkles } from "lucide-react";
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

interface JobCardProps {
  job: Job;
  index: number;
  selected: boolean;
  onSelect: (jobId: number) => void;
  onToggleSave: (jobId: number, nextStatus: JobStatus) => void;
  trackName?: string;
}

export function JobCard({ job, index, selected, onSelect, onToggleSave, trackName }: JobCardProps) {
  const cardRef = useRef<HTMLElement | null>(null);
  const wasSelectedRef = useRef(selected);

  useEffect(() => {
    if (selected && !wasSelectedRef.current && cardRef.current) {
      cardRef.current.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
    wasSelectedRef.current = selected;
  }, [selected]);

  const handleMouseMove = (e: MouseEvent<HTMLElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - rect.left}px`);
    el.style.setProperty("--my", `${e.clientY - rect.top}px`);
  };

  const avatar = companyAvatar(job.company);
  const modalityLabel = formatModality(job.modality, job.location);
  const sourceLabel = SOURCE_LABELS[job.source] || job.source;
  const dateLabel = formatRelativeDate(job.published_at || job.created_at);
  const isSaved = job.status === "salva";
  const tags = Array.isArray(job.tags) ? job.tags.filter(Boolean).slice(0, 3) : [];
  const seniorityLabel =
    job.seniority && job.seniority !== "nao_informado"
      ? SENIORITY_LABELS[job.seniority] || job.seniority
      : "";
  const statusMeta = STATUS_META[job.status];

  return (
    <SpatialTilt maxTilt={2.5} liftPx={2}>
      <motion.article
        ref={cardRef}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{
          duration: 0.28,
          delay: Math.min(index, 10) * 0.03,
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
        className="spotlight-card rounded-2xl p-4 sm:p-5 cursor-pointer outline-none"
        style={{
          backgroundColor: selected ? "var(--bg-card)" : "var(--bg-glass)",
          border: selected
            ? "1px solid var(--accent-emerald)"
            : "1px solid var(--border-hairline)",
          boxShadow: selected ? "var(--shadow-elevated)" : "var(--shadow-card)",
        }}
      >
        {selected && (
          <motion.span
            layoutId="active-job-bar"
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            className="absolute left-0 top-3.5 bottom-3.5 w-1 rounded-r-full z-20"
            style={{
              background: "linear-gradient(180deg, var(--accent-emerald), var(--accent-cobalt))",
              boxShadow: "0 0 10px rgba(104, 115, 84, 0.45)",
            }}
          />
        )}

      <div className="flex items-start gap-3.5">
        <div
          className="w-11 h-11 rounded-xl flex items-center justify-center font-display font-extrabold text-sm shrink-0 shadow-sm"
          style={{
            background: `linear-gradient(135deg, ${avatar.from}, ${avatar.to})`,
            color: avatar.fg,
          }}
          aria-hidden="true"
        >
          {avatar.initials}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0">
              <h3
                className="text-[15.5px] font-bold leading-snug line-clamp-2"
                style={{ color: "var(--text-primary)" }}
              >
                {job.title}
              </h3>
              <p
                className="text-[13px] font-medium mt-0.5 truncate"
                style={{ color: "var(--text-secondary)" }}
              >
                {job.company}
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <ScoreRing
                score={job.match_score}
                size="sm"
                showGlow={job.match_score >= 75}
              />
              <motion.button
                type="button"
                whileTap={{ scale: 0.82 }}
                whileHover={{ scale: 1.08 }}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSave(job.id, isSaved ? "nova" : "salva");
                }}
                aria-label={isSaved ? "Remover dos salvos" : "Salvar vaga"}
                title={isSaved ? "Remover dos salvos" : "Salvar vaga"}
                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-colors"
                style={{
                  backgroundColor: isSaved ? "var(--accent-indigo-soft)" : "var(--bg-subtle)",
                  color: isSaved ? "var(--accent-indigo)" : "var(--text-muted)",
                }}
              >
                <Bookmark
                  className="w-4 h-4"
                  fill={isSaved ? "currentColor" : "none"}
                />
              </motion.button>
            </div>
          </div>

          {/* Localização, salário e senioridade */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-xs">
            <span
              className="inline-flex items-center gap-1 truncate max-w-[210px]"
              style={{ color: "var(--text-muted)" }}
            >
              {isRemoteModality(job.modality) ? (
                <Globe className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--accent-emerald)" }} />
              ) : (
                <MapPin className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--accent-cobalt)" }} />
              )}
              <span className="truncate">{modalityLabel}</span>
            </span>

            {trackName && (
              <span
                className="text-[11px] font-semibold px-2 py-0.5 rounded-full"
                style={{ backgroundColor: "var(--accent-cobalt-soft)", color: "var(--accent-link)" }}
              >
                {trackName}
              </span>
            )}

            {job.salary && (
              <span
                className="font-mono-num text-[11px] font-semibold px-2 py-0.5 rounded-full"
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
                className="text-[11px] font-semibold px-2 py-0.5 rounded-full"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  color: "var(--text-secondary)",
                }}
              >
                {seniorityLabel}
              </span>
            )}
          </div>

          {/* Tech tags + Fonte + IA + Status / Data */}
          <div className="flex flex-wrap items-center gap-1.5 mt-3 text-[11px]">
            {tags.map((tag) => (
              <span
                key={tag}
                className="px-2 py-0.5 rounded-md font-medium"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  color: "var(--text-secondary)",
                }}
              >
                {tag}
              </span>
            ))}

            <span
              className="px-2 py-0.5 rounded-full font-medium"
              style={{
                backgroundColor: "var(--bg-subtle)",
                color: "var(--text-muted)",
              }}
            >
              {sourceLabel}
            </span>

            {job.analysis_source === "gemini" && (
              <span className="ai-badge-gradient inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold">
                <Sparkles className="w-3 h-3" />
                <span>Gemini IA</span>
              </span>
            )}

            <div className="ml-auto flex items-center gap-2">
              {job.status !== "nova" && statusMeta && (
                <span
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-semibold"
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
              {dateLabel && (
                <span className="font-mono-num" style={{ color: "var(--text-muted)" }}>
                  {dateLabel}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
      </motion.article>
    </SpatialTilt>
  );
}
