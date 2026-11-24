import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import type { Job, SearchRun } from "../types";
import type { KarreiraState } from "../useKarreira";
import { BRAND } from "./brand";

export type CapyMood = "idle" | "celebrating" | "running" | "sleeping" | "announcing";

const HOT_SCORE = 85;
const SLEEP_AFTER_MS = 2 * 24 * 60 * 60 * 1000;

function lastRunTime(runs: SearchRun[]): number | null {
  let best: number | null = null;
  for (const r of runs) {
    const t = new Date(r.finished_at || r.started_at).getTime();
    if (!Number.isNaN(t) && (best === null || t > best)) best = t;
  }
  return best;
}

/** Decide o humor da capivara a partir do que está acontecendo no painel. */
export function pickCapyMood({
  searchRunning,
  jobs,
  newCount,
  runs,
  now = Date.now(),
}: {
  searchRunning: boolean;
  jobs: Job[];
  newCount: number;
  runs: SearchRun[];
  now?: number;
}): { mood: CapyMood; job?: Job } {
  if (searchRunning) return { mood: "running" };
  const hot = jobs
    .filter((j) => j.status === "nova" && (j.match_score || 0) >= HOT_SCORE)
    .sort((a, b) => (b.match_score || 0) - (a.match_score || 0))[0];
  if (hot) return { mood: "celebrating", job: hot };
  if (newCount > 0) return { mood: "announcing" };
  const last = lastRunTime(runs);
  if (last === null || now - last >= SLEEP_AFTER_MS) return { mood: "sleeping" };
  return { mood: "idle" };
}

const IMAGE: Record<CapyMood, { src: string; alt: string }> = {
  idle: { src: BRAND.capyWaving, alt: "Capivara parada, acenando" },
  celebrating: { src: BRAND.capyCelebrating, alt: "Capivara comemorando" },
  running: { src: BRAND.capyRunning, alt: "Capivara correndo atrás de vagas" },
  sleeping: { src: BRAND.capySleeping, alt: "Capivara cochilando" },
  announcing: { src: BRAND.capyWaving, alt: "Capivara segurando uma placa" },
};

const LEAVES = [
  { left: "14%", dx: "10px", delay: "0s", warm: false },
  { left: "48%", dx: "-14px", delay: ".7s", warm: true },
  { left: "78%", dx: "6px", delay: "1.3s", warm: false },
];

/** A capivara do painel: reage à busca, às vagas novas e às notas altas. */
export function CapyGuide({ k }: { k: KarreiraState }) {
  const reduce = useReducedMotion();
  const newCount = k.stats?.by_status?.nova ?? 0;
  const { mood, job } = pickCapyMood({
    searchRunning: k.searchRunning,
    jobs: k.jobs,
    newCount,
    runs: k.runs,
  });
  const img = IMAGE[mood];
  const hotScore = Math.round(job?.match_score || 0);

  let title = "";
  let text = "";
  let action: { label: string; run: () => void } | null = null;
  switch (mood) {
    case "running":
      title = "Farejando vagas...";
      text = "Estou passando pelas fontes do seu perfil. Pode continuar navegando.";
      action = { label: "Acompanhar no Radar", run: () => k.setActiveTab("runs") };
      break;
    case "celebrating":
      title = `Achei uma de ${hotScore}!`;
      text = job ? `${job.title} — ${job.company}` : "";
      action = job ? { label: "Ver a vaga", run: () => void k.handleSelectJob(job.id) } : null;
      break;
    case "announcing":
      title = newCount === 1 ? "1 vaga nova!" : `${newCount} vagas novas!`;
      text = "Chegaram desde a última vez. Dá uma olhada antes que esfriem.";
      action = {
        label: "Ver as novas",
        run: () => {
          k.setActiveStatus("nova");
          k.setMinScore(0);
          k.setModality("");
        },
      };
      break;
    case "sleeping":
      title = "Zzz... nada novo por aqui";
      text = "Faz um tempo que não procuro. Me acorda?";
      action = { label: "Buscar vagas", run: () => void k.handleStartSearch() };
      break;
    default:
      title = "Tudo em dia";
      text = "Você já viu todas as novidades. Eu aviso quando chegar mais.";
  }

  return (
    <section
      aria-label="Capivara guia"
      data-mood={mood}
      className="k-panel rounded-2xl px-3 sm:px-4 py-2.5 flex items-center gap-3 sm:gap-4 overflow-hidden"
    >
      <div className="k-capy-stage relative w-[72px] h-[64px] sm:w-[84px] shrink-0">
        {mood === "running" && <span className="k-capy-ground" aria-hidden="true" />}
        {mood === "celebrating" &&
          LEAVES.map((l) => (
            <span
              key={l.left}
              aria-hidden="true"
              className={`k-capy-leaf ${l.warm ? "k-capy-leaf-warm" : ""}`}
              style={{ left: l.left, animationDelay: l.delay, ["--dx" as string]: l.dx }}
            />
          ))}
        {mood === "sleeping" && (
          <span aria-hidden="true" className="k-capy-zzz">
            <span>z</span>
            <span>z</span>
            <span>Z</span>
          </span>
        )}
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={mood}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.94 }}
            transition={{ duration: 0.22 }}
            className="absolute inset-0 block origin-bottom"
          >
            <img
              src={img.src}
              alt={img.alt}
              className={`k-capy-img k-capy-${mood} select-none`}
              draggable={false}
            />
          </motion.span>
        </AnimatePresence>
      </div>

      <div className="flex-1 min-w-0" role="status" aria-live="polite">
        {mood === "announcing" ? (
          <span className="k-capy-sign k-display">{title}</span>
        ) : (
          <p className="k-display font-extrabold text-sm text-[var(--k-ink)] m-0 truncate">{title}</p>
        )}
        {text && <p className="text-xs text-[var(--k-ink-2)] m-0 mt-1 line-clamp-2">{text}</p>}
      </div>

      {action && (
        <button
          type="button"
          onClick={action.run}
          className="shrink-0 px-3 sm:px-3.5 py-2 rounded-full text-xs font-semibold cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)] transition-colors"
        >
          {action.label}
        </button>
      )}
    </section>
  );
}
