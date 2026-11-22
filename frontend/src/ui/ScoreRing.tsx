import { scoreTone } from "./brand";

const COLORS = { high: "var(--primary)", mid: "var(--accent)", low: "#8a939c" } as const;

export function ScoreRing({ score, size = 56 }: { score: number; size?: number }) {
  const value = Math.max(0, Math.min(100, Math.round(score || 0)));
  const r = 24;
  const full = 2 * Math.PI * r;
  const offset = full * (1 - value / 100);
  return (
    <span role="img" aria-label={`Nota ${value} de 100`} style={{ position: "relative", width: size, height: size, display: "block" }}>
      <svg width={size} height={size} viewBox="0 0 56 56" aria-hidden="true">
        <circle cx="28" cy="28" r={r} fill="none" stroke="var(--ring-track)" strokeWidth="5" />
        <circle
          className="k-ring-fill"
          cx="28"
          cy="28"
          r={r}
          fill="none"
          stroke={COLORS[scoreTone(value)]}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={full.toFixed(1)}
          strokeDashoffset={offset.toFixed(1)}
          transform="rotate(-90 28 28)"
          style={{ ["--ring-full" as string]: full.toFixed(1) }}
        />
      </svg>
      <span
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: "Montserrat, sans-serif",
          fontWeight: 800,
          fontSize: size >= 90 ? 28 : 15,
          color: "var(--title)",
        }}
      >
        {value}
      </span>
    </span>
  );
}
