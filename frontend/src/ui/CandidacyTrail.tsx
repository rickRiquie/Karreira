import { motion, useAnimationControls, useReducedMotion } from "framer-motion";
import { Check } from "lucide-react";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import type { Job, JobStatus } from "../types";
import { CapyMascot } from "./CapyMascot";
import { Stamp } from "./Stamp";

const STEPS: Array<{ key: JobStatus; label: string; colorVar: string }> = [
  { key: "nova", label: "Nova", colorVar: "var(--k-status-nova)" },
  { key: "salva", label: "Salva", colorVar: "var(--k-status-salva)" },
  { key: "aplicada", label: "Aplicada", colorVar: "var(--k-status-aplicada)" },
  { key: "entrevista", label: "Entrevista", colorVar: "var(--k-status-entrevista)" },
];

const PRINTS = 3;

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
          transform: [
            "translate3d(0px, 0px, 0)",
            "translate3d(-1.5px, 0.5px, 0)",
            "translate3d(1.5px, -0.5px, 0)",
            "translate3d(0px, 0px, 0)",
          ],
          transition: { duration: 0.28 },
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
      className="k-ficha relative p-3.5 sm:p-4 rounded-2xl bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 min-h-[28px]">
        <h3 className="text-xs font-bold text-[var(--k-ink-2)] m-0">
          Etapa da candidatura
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <Stamp key={job.status} status={job.status} date={job.updated_at} fresh={Boolean(fresh)} />
          <button
            type="button"
            onClick={() => onChangeStatus(job.id, ignored ? "nova" : "ignorada")}
            className="k-press min-h-10 sm:min-h-8 px-3 py-1 rounded-full text-xs font-semibold cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink-2)] hover:text-[var(--k-ink)] hover:border-[var(--k-border-strong)] whitespace-nowrap"
          >
            {ignored ? "Reativar vaga" : "Ignorar vaga"}
          </button>
        </div>
      </div>

      <ol
        aria-label="Etapa da candidatura"
        className="flex items-start list-none m-0 p-0"
      >
        {STEPS.map((s, idx) => {
          const current = job.status === s.key;
          const reached = !ignored && stepIdx >= idx;
          const segmentDone = !ignored && stepIdx > idx;
          const walking = !ignored && fresh && fresh.to > fresh.from && idx >= fresh.from && idx < fresh.to;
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
                className="k-press flex flex-col items-center gap-1.5 cursor-pointer bg-transparent border-0 px-1 py-0.5 rounded-xl shrink-0 min-w-[56px] sm:min-w-[68px]"
              >
                <span className="relative w-10 h-10 flex items-center justify-center">
                  {current ? (
                    <motion.span
                      layoutId={reduce ? undefined : `trail-capy-${uid}`}
                      transition={reduce ? { duration: 0 } : { type: "spring", duration: 0.38, bounce: 0.15 }}
                      className="absolute inset-0 rounded-full overflow-hidden flex items-center justify-center bg-[var(--k-capy-disc)]"
                      style={{ boxShadow: `0 0 0 2px ${s.colorVar}` }}
                    >
                      <CapyMascot pose="portrait" alt="Capivara nesta etapa" size={40} />
                    </motion.span>
                  ) : (
                    <span
                      className={`k-mono w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-colors ${
                        reached
                          ? "text-[var(--k-on-primary)]"
                          : "border-2 border-dashed border-[var(--k-border-control)] text-[var(--k-ink-muted)] bg-[var(--k-surface)]"
                      }`}
                      style={reached ? { backgroundColor: s.colorVar } : undefined}
                    >
                      {reached ? <Check size={14} strokeWidth={2.2} aria-hidden="true" /> : idx + 1}
                    </span>
                  )}
                </span>
                <span
                  className={`text-[0.6875rem] sm:text-xs leading-tight text-center ${
                    current
                      ? "font-bold"
                      : reached
                        ? "text-[var(--k-ink)] font-semibold"
                        : "text-[var(--k-ink-muted)] font-medium"
                  }`}
                  style={current ? { color: s.colorVar } : undefined}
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
                  style={
                    segmentDone
                      ? ({ ["--k-trail-color" as string]: STEPS[idx + 1].colorVar } as CSSProperties)
                      : undefined
                  }
                >
                  {Array.from({ length: PRINTS }, (_, p) => (
                    <span
                      key={p}
                      className={`k-print ${p % 2 ? "k-print-up" : ""} ${
                        p === PRINTS - 1 ? "hidden sm:inline-block" : ""
                      } ${walking && !reduce ? "k-print-walk" : ""}`}
                      style={
                        walking
                          ? { animationDelay: `${((idx - (fresh?.from ?? 0)) * PRINTS + p) * 75}ms` }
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
