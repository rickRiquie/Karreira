import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bookmark,
  CalendarCheck,
  ChevronDown,
  ChevronUp,
  EyeOff,
  Globe,
  MapPin,
  Send,
  Sparkles,
} from "lucide-react";
import type { Job, JobStatus } from "../types";
import {
  companyAvatar,
  isRemoteModality,
  modalityLabel as formatModality,
  STATUS_META,
} from "../utils";
import { ScoreRing } from "./ui/ScoreRing";

interface KanbanBoardProps {
  jobs: Job[];
  selectedJobId: number | null;
  onSelectJob: (jobId: number) => void;
  onChangeJobStatus: (jobId: number, status: JobStatus) => Promise<void>;
  trackNames: Record<string, string>;
}

const COLUMNS: Array<{
  status: JobStatus;
  title: string;
  accent: string;
  nextActions: Array<{ target: JobStatus; label: string; Icon: typeof Bookmark }>;
}> = [
  {
    status: "nova",
    title: "Novas",
    accent: "var(--accent-emerald)",
    nextActions: [
      { target: "salva", label: "Salvar", Icon: Bookmark },
      { target: "aplicada", label: "Aplicar", Icon: Send },
    ],
  },
  {
    status: "salva",
    title: "Salvas",
    accent: "var(--accent-indigo)",
    nextActions: [
      { target: "aplicada", label: "Aplicar", Icon: Send },
      { target: "entrevista", label: "Entrevista", Icon: CalendarCheck },
    ],
  },
  {
    status: "aplicada",
    title: "Aplicadas",
    accent: "var(--accent-cobalt)",
    nextActions: [
      { target: "entrevista", label: "Entrevista", Icon: CalendarCheck },
      { target: "salva", label: "Salvar", Icon: Bookmark },
    ],
  },
  {
    status: "entrevista",
    title: "Entrevistas",
    accent: "var(--status-warn)",
    nextActions: [{ target: "aplicada", label: "Aplicada", Icon: Send }],
  },
];

export function KanbanBoard({
  jobs,
  selectedJobId,
  onSelectJob,
  onChangeJobStatus,
  trackNames,
}: KanbanBoardProps) {
  const [showIgnored, setShowIgnored] = useState(false);

  const grouped: Record<JobStatus, Job[]> = {
    nova: [],
    salva: [],
    aplicada: [],
    entrevista: [],
    ignorada: [],
  };

  for (const job of jobs) {
    const bucket = grouped[job.status] || grouped.nova;
    bucket.push(job);
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-4 gap-4 items-start">
        {COLUMNS.map((col, colIdx) => {
          const colJobs = grouped[col.status];
          const meta = STATUS_META[col.status];

          return (
            <motion.section
              key={col.status}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, delay: colIdx * 0.06, ease: [0.22, 1, 0.36, 1] }}
              className="glass-panel rounded-3xl overflow-hidden flex flex-col max-h-[calc(100vh-220px)]"
            >
              <div className="h-1.5 w-full shrink-0" style={{ backgroundColor: col.accent }} />

              <div
                className="px-4 py-3 flex items-center justify-between gap-2 shrink-0"
                style={{ borderBottom: "1px solid var(--border-hairline)" }}
              >
                <div className="flex items-center gap-2">
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: meta.dotColor }}
                  />
                  <h3 className="font-display font-bold text-sm">{col.title}</h3>
                </div>
                <span
                  className="font-mono-num text-xs font-bold px-2 py-0.5 rounded-full"
                  style={{
                    backgroundColor: meta.softBg,
                    color: meta.textColor,
                  }}
                >
                  {colJobs.length}
                </span>
              </div>

              <div className="p-3 flex flex-col gap-2.5 overflow-y-auto clean-scroll">
                {colJobs.length === 0 ? (
                  <div
                    className="rounded-2xl p-6 text-center text-xs"
                    style={{
                      backgroundColor: "var(--bg-subtle)",
                      color: "var(--text-muted)",
                    }}
                  >
                    Nenhuma vaga nesta etapa
                  </div>
                ) : (
                  colJobs.map((job) => {
                    const avatar = companyAvatar(job.company);
                    const modLabel = formatModality(job.modality, job.location);
                    const trackName = job.track ? trackNames[job.track] : "";
                    const isSelected = job.id === selectedJobId;

                    return (
                      <motion.div
                        key={job.id}
                        layout
                        whileHover={{ y: -2 }}
                        onClick={() => onSelectJob(job.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onSelectJob(job.id);
                          }
                        }}
                        tabIndex={0}
                        role="button"
                        className="rounded-2xl p-3.5 cursor-pointer flex flex-col gap-2.5 outline-none transition-colors"
                        style={{
                          backgroundColor: "var(--bg-card)",
                          border: isSelected
                            ? "1px solid var(--accent-emerald)"
                            : "1px solid var(--border-hairline)",
                          boxShadow: "var(--shadow-card)",
                        }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <span
                              className="w-8 h-8 rounded-xl flex items-center justify-center font-display font-extrabold text-xs shrink-0"
                              style={{
                                background: `linear-gradient(135deg, ${avatar.from}, ${avatar.to})`,
                                color: avatar.fg,
                              }}
                            >
                              {avatar.initials}
                            </span>
                            <div className="min-w-0">
                              <h4 className="text-[13.5px] font-bold leading-snug line-clamp-2">
                                {job.title}
                              </h4>
                              <p
                                className="text-xs truncate mt-0.5"
                                style={{ color: "var(--text-muted)" }}
                              >
                                {job.company}
                              </p>
                            </div>
                          </div>

                          <ScoreRing
                            score={job.match_score}
                            size="sm"
                            showGlow={job.match_score >= 75}
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium max-w-[170px] truncate"
                            style={{
                              backgroundColor: "var(--bg-subtle)",
                              color: "var(--text-secondary)",
                            }}
                          >
                            {isRemoteModality(job.modality) ? (
                              <Globe className="w-2.5 h-2.5 shrink-0" />
                            ) : (
                              <MapPin className="w-2.5 h-2.5 shrink-0" />
                            )}
                            <span className="truncate">{modLabel}</span>
                          </span>

                          {trackName && (
                            <span
                              className="px-2 py-0.5 rounded-full font-semibold"
                              style={{
                                backgroundColor: "var(--accent-cobalt-soft)",
                                color: "var(--accent-link)",
                              }}
                            >
                              {trackName}
                            </span>
                          )}

                          {job.analysis_source === "gemini" && (
                            <span className="ai-badge-gradient inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full font-bold">
                              <Sparkles className="w-2.5 h-2.5" />
                              <span>IA</span>
                            </span>
                          )}
                        </div>

                        {/* One-click stage actions */}
                        <div
                          className="flex flex-wrap items-center gap-1.5 pt-2"
                          style={{ borderTop: "1px solid var(--border-hairline)" }}
                        >
                          {col.nextActions.map(({ target, label, Icon }) => (
                            <button
                              key={target}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onChangeJobStatus(job.id, target);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors hover:opacity-85"
                              style={{
                                backgroundColor: "var(--bg-subtle)",
                                color: "var(--text-primary)",
                              }}
                            >
                              <Icon className="w-3 h-3" />
                              <span>{label}</span>
                            </button>
                          ))}

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onChangeJobStatus(job.id, "ignorada");
                            }}
                            title="Ignorar vaga"
                            aria-label="Ignorar vaga"
                            className="ml-auto p-1 rounded-lg cursor-pointer transition-colors hover:opacity-80"
                            style={{ color: "var(--text-muted)" }}
                          >
                            <EyeOff className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </motion.div>
                    );
                  })
                )}
              </div>
            </motion.section>
          );
        })}
      </div>

      {/* Collapsible Ignored Strip */}
      {grouped.ignorada.length > 0 && (
        <div className="glass-panel rounded-2xl p-4">
          <button
            type="button"
            onClick={() => setShowIgnored((v) => !v)}
            className="w-full flex items-center justify-between gap-2 text-xs font-bold cursor-pointer"
            style={{ color: "var(--text-muted)" }}
          >
            <span className="inline-flex items-center gap-2">
              <EyeOff className="w-4 h-4" />
              <span>Vagas ignoradas ({grouped.ignorada.length})</span>
            </span>
            {showIgnored ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          <AnimatePresence>
            {showIgnored && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-3">
                  {grouped.ignorada.map((job) => (
                    <div
                      key={job.id}
                      onClick={() => onSelectJob(job.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onSelectJob(job.id);
                        }
                      }}
                      className="rounded-xl p-3 flex items-center justify-between gap-2 cursor-pointer"
                      style={{
                        backgroundColor: "var(--bg-subtle)",
                        border: "1px solid var(--border-hairline)",
                      }}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{job.title}</p>
                        <p className="text-[11px] truncate" style={{ color: "var(--text-muted)" }}>
                          {job.company}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onChangeJobStatus(job.id, "nova");
                        }}
                        className="text-[11px] font-semibold px-2.5 py-1 rounded-full shrink-0 cursor-pointer"
                        style={{
                          backgroundColor: "var(--bg-card)",
                          color: "var(--text-primary)",
                        }}
                      >
                        Restaurar
                      </button>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
