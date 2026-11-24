import { scoreTone } from "./brand";

const COLORS = {
  high: "var(--k-primary-bright)",
  mid: "var(--k-warm)",
  low: "var(--k-ink-muted)",
} as const;

export function ScoreRing({ score, size = 56 }: { score: number; size?: number }) {
  const value = Math.max(0, Math.min(100, Math.round(score || 0)));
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
      <svg width={size} height={size} viewBox="0 0 56 56" aria-hidden="true">
        <circle cx="28" cy="28" r={r} fill="none" stroke="var(--k-ring-track)" strokeWidth="4.5" />
        <circle
          cx="28"
          cy="28"
          r={r}
          fill="none"
          stroke={COLORS[scoreTone(value)]}
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeDasharray={full.toFixed(1)}
          strokeDashoffset={offset.toFixed(1)}
          transform="rotate(-90 28 28)"
          className="k-ring-fill transition-[stroke-dashoffset] duration-500 ease-out"
          style={{ ["--k-ring-full" as string]: full.toFixed(1) }}
        />
      </svg>
      <span
        aria-hidden="true"
        className="absolute inset-0 flex flex-col items-center justify-center leading-none k-display font-extrabold tabular-nums text-[var(--k-ink)]"
        style={{ fontSize: size >= 72 ? 20 : size >= 52 ? 14 : 12 }}
      >
        {value}
      </span>
    </span>
  );
}
