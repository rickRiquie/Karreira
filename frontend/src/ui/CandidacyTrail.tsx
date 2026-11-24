import { motion, useAnimationControls, useReducedMotion } from "framer-motion";
import { Check } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { Job, JobStatus } from "../types";
import { BRAND } from "./brand";
import { Stamp } from "./Stamp";

const STEPS: Array<{ key: JobStatus; label: string }> = [
  { key: "nova", label: "Nova" },
  { key: "salva", label: "Salva" },
  { key: "aplicada", label: "Aplicada" },
  { key: "entrevista", label: "Entrevista" },
];

const PRINTS = 4;

/** Trilha da candidatura: pegadas entre as etapas, a capivara na etapa atual e o carimbo da ficha. */
export function CandidacyTrail({
  job,
  onChangeStatus,
}: {
  job: Job;
  onChangeStatus: (jobId: number, status: JobStatus) => void;
}) {
  const reduce = useReducedMotion();
  const uid = useId();
  const stepIdx = STEPS.findIndex((s) => s.key === job.status);
  const ignored = job.status === "ignorada";

  // Só anima o carimbo/pegadas quando o status muda com a ficha aberta (não ao trocar de vaga).
  const prev = useRef<{ id: number; status: JobStatus }>({ id: job.id, status: job.status });
  const [fresh, setFresh] = useState<{ from: number; to: number } | null>(null);
  const shake = useAnimationControls();
  useEffect(() => {
    const before = prev.current;
    if (before.id === job.id && before.status !== job.status) {
      const from = STEPS.findIndex((s) => s.key === before.status);
      setFresh({ from, to: stepIdx });
      if (!reduce && job.status !== "nova") {
        void shake.start({
          x: [0, 0, -2, 2, -1, 0],
          y: [0, 0, 1, -1, 0, 0],
          transition: { duration: 0.6, times: [0, 0.45, 0.58, 0.7, 0.82, 1] },
        });
      }
    } else if (before.id !== job.id) {
      setFresh(null);
    }
    prev.current = { id: job.id, status: job.status };
  }, [job.id, job.status, stepIdx, reduce, shake]);

  return (
    <motion.div
      animate={shake}
      className="k-ficha relative p-3.5 sm:p-4 rounded-2xl bg-[var(--k-surface-2)] border border-[var(--k-border)]"
    >
      <div className="flex items-start justify-between gap-3 mb-3 min-h-[28px]">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--k-ink-muted)] pt-1">
          Trilha da candidatura
        </span>
        <div className="flex items-center gap-3">
          <Stamp key={job.status} status={job.status} date={job.updated_at} fresh={Boolean(fresh)} />
          <button
            type="button"
            onClick={() => onChangeStatus(job.id, ignored ? "nova" : "ignorada")}
            className="text-[11px] font-medium cursor-pointer bg-transparent border-0 p-0 text-[var(--k-ink-muted)] hover:text-[var(--k-ink)] whitespace-nowrap"
          >
            {ignored ? "Reativar vaga" : "Ignorar vaga"}
          </button>
        </div>
      </div>

      <ol
        aria-label="Etapa da candidatura"
        className={`flex items-start list-none m-0 p-0 ${ignored ? "opacity-55 grayscale" : ""}`}
      >
        {STEPS.map((s, idx) => {
          const current = job.status === s.key;
          const reached = stepIdx >= idx;
          const segmentDone = stepIdx > idx;
          const walking = fresh && fresh.to > fresh.from && idx >= fresh.from && idx < fresh.to;
          return (
            <li
              key={s.key}
              className={`flex items-start ${idx < STEPS.length - 1 ? "flex-1 min-w-0" : "shrink-0"}`}
            >
              <button
                type="button"
                aria-current={current ? "step" : undefined}
                aria-pressed={current}
                onClick={() => onChangeStatus(job.id, s.key)}
                className="flex flex-col items-center gap-1.5 cursor-pointer bg-transparent border-0 p-0 shrink-0 w-[52px] sm:w-[60px]"
              >
                <span className="relative w-10 h-10 flex items-center justify-center">
                  {current ? (
                    <motion.span
                      layoutId={`trail-capy-${uid}`}
                      transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 26 }}
                      className="absolute inset-0 rounded-full overflow-hidden flex items-end justify-center bg-[var(--k-capy-disc)] ring-[3px] ring-[var(--k-warm)]"
                    >
                      <img
                        src={BRAND.capyWaving}
                        alt="Capivara nesta etapa"
                        className="w-[46px] h-[46px] max-w-none object-cover object-top translate-y-[6px] select-none"
                        draggable={false}
                      />
                    </motion.span>
                  ) : (
                    <span
                      className={`w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold transition-colors ${
                        reached
                          ? "bg-[var(--k-primary)] text-[var(--k-on-primary)]"
                          : "border-2 border-dashed border-[var(--k-border-strong)] text-[var(--k-ink-muted)] bg-[var(--k-surface)]"
                      }`}
                    >
                      {reached ? <Check size={14} aria-hidden="true" /> : idx + 1}
                    </span>
                  )}
                </span>
                <span
                  className={`text-[11px] sm:text-xs font-semibold leading-none ${
                    current ? "text-[var(--k-warm)] font-extrabold" : reached ? "text-[var(--k-ink)]" : "text-[var(--k-ink-muted)]"
                  }`}
                >
                  {s.label}
                </span>
              </button>

              {idx < STEPS.length - 1 && (
                <span
                  aria-hidden="true"
                  data-trail-segment={segmentDone ? "done" : "todo"}
                  className={`k-trail-seg flex-1 min-w-0 h-10 flex items-center justify-around px-0.5 ${
                    segmentDone ? "is-done" : ""
                  }`}
                >
                  {Array.from({ length: PRINTS }, (_, p) => (
                    <span
                      key={p}
                      className={`k-print ${p % 2 ? "k-print-up" : ""} ${walking && !reduce ? "k-print-walk" : ""}`}
                      style={
                        walking
                          ? { animationDelay: `${((idx - (fresh?.from ?? 0)) * PRINTS + p) * 90}ms` }
                          : undefined
                      }
                    />
                  ))}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </motion.div>
  );
}
