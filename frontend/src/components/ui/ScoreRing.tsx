import { motion } from "framer-motion";

interface ScoreRingProps {
  score: number;
  size?: "sm" | "md" | "lg";
  showGlow?: boolean;
}

const SIZE_MAP = {
  sm: { px: 44, stroke: 3.5, textClass: "text-[11px]" },
  md: { px: 56, stroke: 4, textClass: "text-xs" },
  lg: { px: 82, stroke: 5.5, textClass: "text-lg" },
};

export function ScoreRing({ score, size = "sm", showGlow = false }: ScoreRingProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(score || 0)));
  const cfg = SIZE_MAP[size];
  const center = cfg.px / 2;
  const radius = center - cfg.stroke;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference - (clamped / 100) * circumference;

  const toneColor =
    clamped >= 75
      ? "var(--status-success)"
      : clamped >= 50
        ? "var(--status-warn)"
        : "var(--text-muted)";

  const glowFilter =
    showGlow && clamped >= 75
      ? "drop-shadow(0 0 8px rgba(104, 115, 84, 0.36))"
      : undefined;

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0 select-none"
      style={{ width: cfg.px, height: cfg.px }}
      aria-label={`Compatibilidade de ${clamped}%`}
    >
      <svg
        width={cfg.px}
        height={cfg.px}
        viewBox={`0 0 ${cfg.px} ${cfg.px}`}
        className="-rotate-90"
        style={{ filter: glowFilter }}
      >
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="var(--border-hairline)"
          strokeWidth={cfg.stroke}
        />
        <motion.circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={toneColor}
          strokeWidth={cfg.stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: targetOffset }}
          transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
        />
      </svg>
      <span
        className={`absolute font-mono-num font-bold leading-none ${cfg.textClass}`}
        style={{ color: toneColor }}
      >
        {clamped}%
      </span>
    </div>
  );
}
