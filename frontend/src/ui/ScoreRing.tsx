import { Cpu, Sparkles } from "lucide-react";
import { analysisProviderLabel } from "../utils";

/** Só match >= 85 ganha a cor de acento; o resto fica neutro. */
const HOT = 85;

export function ScoreRing({
  score,
  size = 48,
  variant = "ring",
}: {
  score: number;
  size?: number;
  variant?: "ring" | "plain";
}) {
  const value = Math.max(0, Math.min(100, Math.round(score || 0)));
  const hot = value >= HOT;
  if (variant === "plain") {
    return (
      <span
        role="img"
        aria-label={`Nota ${value} de 100`}
        className={`k-mono text-[0.9375rem] leading-none font-semibold tabular-nums ${
          hot ? "text-[var(--k-primary-text)]" : "text-[var(--k-ink-2)]"
        }`}
      >
        {value}
      </span>
    );
  }
  const r = 24;
  const full = 2 * Math.PI * r;
  const offset = full * (1 - value / 100);

  return (
    <span
      role="img"
      aria-label={`Nota ${value} de 100`}
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox="0 0 56 56" className="block" aria-hidden="true">
        <circle cx="28" cy="28" r={r} fill="none" stroke="var(--k-ring-track)" strokeWidth="3" />
        <circle
          cx="28"
          cy="28"
          r={r}
          fill="none"
          stroke={hot ? "var(--k-primary-bright)" : "var(--k-ink-muted)"}
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={full.toFixed(1)}
          strokeDashoffset={offset.toFixed(1)}
          transform="rotate(-90 28 28)"
          className="k-ring-fill transition-[stroke-dashoffset] duration-300 ease-out"
          style={{ ["--k-ring-full" as string]: full.toFixed(1) }}
        />
        <text
          x="28"
          y="28"
          dy="0.04em"
          textAnchor="middle"
          dominantBaseline="central"
          fill="var(--k-ink)"
          className="k-mono font-bold select-none"
          style={{ fontSize: size >= 70 ? "15.2px" : size >= 50 ? "13.5px" : "14px" }}
        >
          {value}
        </text>
      </svg>
    </span>
  );
}

export { analysisProviderLabel };

/** Selo explícito diferenciando avaliação semântica por IA de cálculo heurístico local. */
export function AnalysisOriginBadge({
  source,
  label,
  compact = false,
}: {
  source?: string;
  /** `job.analysis_label` (opcional). */
  label?: string;
  compact?: boolean;
}) {
  const provider = analysisProviderLabel(source, label);
  const isAi = Boolean(provider);
  const title = isAi
    ? provider === "IA"
      ? "Nota e análise geradas por IA"
      : `Análise ${provider}: nota e leitura geradas pelo ${provider}`
    : "Nota calculada localmente pelas tecnologias da trilha";
  return (
    <span
      title={title}
      data-analysis-provider={provider || "local"}
      className={`inline-flex items-center gap-1 whitespace-nowrap text-[var(--k-ink-muted)] ${
        compact ? "text-[0.625rem]" : "text-[0.6875rem] font-medium"
      }`}
    >
      {isAi ? (
        <Sparkles size={compact ? 10 : 12} strokeWidth={2} aria-hidden="true" />
      ) : (
        <Cpu size={compact ? 10 : 12} strokeWidth={1.9} aria-hidden="true" />
      )}
      <span>{isAi ? "IA" : "Local"}</span>
      {isAi && provider !== "IA" && <span className="sr-only">{` · Análise ${provider}`}</span>}
    </span>
  );
}
