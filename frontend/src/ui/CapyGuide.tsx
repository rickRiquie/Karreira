import { useState } from "react";
import { X } from "lucide-react";
import type { Job, SearchRun } from "../types";
import type { KarreiraState } from "../useKarreira";
import { CapyMascot } from "./CapyMascot";
import type { CapyPose } from "./capyPoses";

export type CapyMood = "idle" | "celebrating" | "running" | "sleeping" | "announcing" | "empty" | "error";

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
  totalJobs,
  hasError = false,
  now = Date.now(),
}: {
  searchRunning: boolean;
  jobs: Job[];
  newCount: number;
  runs: SearchRun[];
  totalJobs?: number;
  hasError?: boolean;
  now?: number;
}): { mood: CapyMood; job?: Job } {
  if (searchRunning) return { mood: "running" };
  if (hasError) return { mood: "error" };
  if (totalJobs === 0) return { mood: "empty" };
  const hot = jobs
    .filter((j) => j.status === "nova" && (j.match_score || 0) >= HOT_SCORE)
    .sort((a, b) => (b.match_score || 0) - (a.match_score || 0))[0];
  if (hot) return { mood: "celebrating", job: hot };
  if (newCount > 0) return { mood: "announcing" };
  const last = lastRunTime(runs);
  if (last === null || now - last >= SLEEP_AFTER_MS) return { mood: "sleeping" };
  return { mood: "idle" };
}

function toPose(mood: CapyMood): CapyPose {
  switch (mood) {
    case "running":
      return "searching";
    case "celebrating":
      return "excited";
    case "sleeping":
      return "sleeping";
    case "empty":
      return "empty";
    case "error":
      return "error";
    case "announcing":
      return "waving";
    default:
      return "idle";
  }
}

const ALT: Record<CapyMood, string> = {
  idle: "Capivara acenando, tudo em dia",
  celebrating: "Capivara comemorando vaga de alto match",
  running: "Capivara correndo e farejando vagas",
  sleeping: "Capivara cochilando esperando nova busca",
  announcing: "Capivara acenando para avisar sobre novas vagas",
  empty: "Capivara em postura calma pronta para buscar",
  error: "Capivara em postura calma de apoio",
};

/** Capivara guia: a pose e o recado acompanham o estado real do painel. */
export function CapyGuide({ k }: { k: KarreiraState }) {
  const newCount = k.stats?.by_status?.nova ?? 0;
  const totalJobs = k.stats?.total;
  const lastRunErrors = k.runs[0]?.errors ?? [];
  const hasError = Boolean(k.lastSearchError || (lastRunErrors.length > 0 && (totalJobs ?? 0) === 0));

  const { mood, job } = pickCapyMood({
    searchRunning: k.searchRunning,
    jobs: k.jobs,
    newCount,
    runs: k.runs,
    totalJobs,
    hasError,
  });
  const [dismissedKey, setDismissedKey] = useState<string>("");

  const stateKey = `${mood}-${newCount}-${job?.id ?? 0}`;
  const isDismissed =
    dismissedKey === stateKey &&
    (mood === "sleeping" || mood === "announcing" || mood === "celebrating");

  const effectiveMood: CapyMood = isDismissed ? "idle" : mood;
  const pose = toPose(effectiveMood);
  const hotScore = Math.round(job?.match_score || 0);

  let title = "";
  let text = "";
  let action: { label: string; run: () => void } | null = null;
  switch (effectiveMood) {
    case "running":
      title = "Farejando vagas...";
      text = "Consultando as fontes do seu perfil em segundo plano.";
      action = { label: "Acompanhar no Radar", run: () => k.setActiveTab("runs") };
      break;
    case "celebrating":
      title = `Achei uma de ${hotScore}%!`;
      text = job ? `${job.title} · ${job.company}` : "";
      action = job ? { label: "Ver a vaga", run: () => void k.handleSelectJob(job.id) } : null;
      break;
    case "announcing":
      title = newCount === 1 ? "1 vaga nova!" : `${newCount} vagas novas!`;
      text = "Chegaram na última coleta para o seu perfil.";
      action = {
        label: "Ver as novas",
        run: () => {
          k.setActiveStatus("nova");
        },
      };
      break;
    case "sleeping":
      title = "Faz um tempo desde a última busca";
      text = "Quer iniciar uma nova rodada nas fontes agora?";
      action = { label: "Buscar vagas", run: () => void k.handleStartSearch() };
      break;
    case "error":
      title = "Houve um contratempo na coleta";
      text = k.lastSearchError || lastRunErrors[0] || "Revise as fontes no Radar ou tente novamente.";
      action = { label: "Abrir Radar", run: () => k.setActiveTab("runs") };
      break;
    case "empty":
      title = "Pronta para farejar suas primeiras vagas";
      text = "Importe seu currículo ou rode sua primeira busca nas plataformas.";
      action = { label: "Buscar vagas", run: () => void k.handleStartSearch() };
      break;
    default:
      title = "Tudo em dia";
      text = "Você já conferiu as vagas recentes. Eu aviso quando chegar novidade.";
  }

  return (
    <section
      aria-label="Capivara guia"
      data-mood={effectiveMood}
      className="k-panel px-3.5 py-2 flex items-center gap-3 overflow-hidden"
    >
      <div className="w-12 h-12 sm:w-14 sm:h-14 shrink-0 rounded-xl bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)] flex items-center justify-center overflow-hidden">
        <CapyMascot pose={pose} alt={ALT[effectiveMood]} size={56} className="!w-full !h-full" />
      </div>

      <div className="flex-1 min-w-0" role="status" aria-live="polite">
        <p className="font-bold text-sm text-[var(--k-ink)] m-0 truncate">{title}</p>
        {text && <p className="text-xs text-[var(--k-ink-2)] m-0 mt-0.5 line-clamp-1">{text}</p>}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {action && (
          <button
            type="button"
            onClick={action.run}
            className="k-press min-h-9 px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer bg-[var(--k-primary-soft)] border border-[var(--k-border-strong)] text-[var(--k-primary-text)] hover:bg-[var(--k-surface-hover)]"
          >
            {action.label}
          </button>
        )}
        {(effectiveMood === "sleeping" ||
          effectiveMood === "announcing" ||
          effectiveMood === "celebrating") && (
          <button
            type="button"
            aria-label="Ocultar aviso"
            onClick={() => setDismissedKey(stateKey)}
            className="k-press min-w-11 min-h-11 sm:min-w-9 sm:min-h-9 rounded-lg inline-flex items-center justify-center cursor-pointer bg-transparent border-0 text-[var(--k-ink-muted)] hover:text-[var(--k-ink)]"
          >
            <X size={15} strokeWidth={1.85} aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}
