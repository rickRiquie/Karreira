import { OctagonAlert, TriangleAlert } from "lucide-react";
import type { RedFlagSummary } from "../types";

/** Texto acessível: "2 sinais de alerta, 1 forte" / "1 sinal de alerta". */
export function redFlagSummaryText(flags: RedFlagSummary): string {
  const count = Math.max(0, flags.count || 0);
  const strong = Math.max(0, flags.strong_count || 0);
  const base = `${count} ${count === 1 ? "sinal de alerta" : "sinais de alerta"}`;
  return strong > 0 ? `${base}, ${strong} ${strong === 1 ? "forte" : "fortes"}` : base;
}

/** Selo discreto da lista: só aparece com count > 0. A severidade vai em texto e na forma do ícone,
 *  não só na cor (forte: octógono + "forte"; atenção: triângulo, monocromático). */
export function RedFlagBadge({ flags }: { flags?: RedFlagSummary | null }) {
  if (!flags || !(flags.count > 0)) return null;
  const strong = flags.strong_count > 0;
  const Icon = strong ? OctagonAlert : TriangleAlert;
  const label = redFlagSummaryText(flags);
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      data-red-flag-badge={strong ? "strong" : "attention"}
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[0.6875rem] font-semibold leading-none whitespace-nowrap ${
        strong
          ? "border-[var(--k-danger-text)] text-[var(--k-danger-text)]"
          : "border-[var(--k-border-control)] text-[var(--k-ink-2)]"
      }`}
    >
      {/* Forte: octógono preenchido (o traço da exclamação usa a cor do fundo); atenção: triângulo só com contorno. */}
      <Icon
        size={12}
        strokeWidth={2}
        aria-hidden="true"
        className="shrink-0"
        data-icon-fill={strong ? "filled" : "outline"}
        fill={strong ? "currentColor" : "none"}
        stroke={strong ? "var(--k-surface)" : "currentColor"}
      />
      <span aria-hidden="true">
        {flags.count}
        {strong ? " · forte" : ""}
      </span>
    </span>
  );
}
