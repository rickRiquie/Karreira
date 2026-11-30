import { OctagonAlert, TriangleAlert } from "lucide-react";
import { useId } from "react";
import type { RedFlag, RedFlagSummary } from "../types";
import { redFlagSummaryText } from "./RedFlagBadge";

const SEVERITY_TEXT = { strong: "Forte", attention: "Atenção" } as const;

/** Monta o trecho com <mark> por fatiamento de string (nós de texto do React; nada de HTML).
 *  Os offsets vêm do back-end em code points (Python), então o texto é fatiado com Array.from,
 *  e não em unidades UTF-16 (emoji antes do trecho deslocaria o destaque).
 *  Offsets inválidos (fora do texto, negativos, invertidos ou não inteiros) mostram o trecho sem destaque. */
export function EvidenceText({ text, start, end }: { text: string; start: number | null; end: number | null }) {
  const chars = Array.from(text);
  const valid =
    typeof start === "number" &&
    typeof end === "number" &&
    Number.isInteger(start) &&
    Number.isInteger(end) &&
    start >= 0 &&
    start < end &&
    end <= chars.length;
  if (!valid) return <>{text}</>;
  return (
    <>
      {chars.slice(0, start).join("")}
      <mark className="rounded-sm px-0.5 bg-[var(--k-danger-soft)] text-[var(--k-ink)] font-semibold underline decoration-dotted underline-offset-2">
        {chars.slice(start, end).join("")}
      </mark>
      {chars.slice(end).join("")}
    </>
  );
}

function RedFlagItem({ flag }: { flag: RedFlag }) {
  const strong = flag.severity === "strong";
  const Icon = strong ? OctagonAlert : TriangleAlert;
  const evidence = flag.evidence?.text?.trim() ? flag.evidence : null;
  return (
    <li data-red-flag={flag.id} data-severity={flag.severity} className="py-4 first:pt-0 last:pb-0 flex flex-col gap-2.5 min-w-0">
      <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <Icon
          size={14}
          strokeWidth={2}
          aria-hidden="true"
          data-icon-fill={strong ? "filled" : "outline"}
          fill={strong ? "currentColor" : "none"}
          stroke={strong ? "var(--k-surface-2)" : "currentColor"}
          className={`shrink-0 ${strong ? "text-[var(--k-danger-text)]" : "text-[var(--k-ink-2)]"}`}
        />
        <strong className="font-bold text-[var(--k-ink)]">{flag.label}</strong>
        <span
          className={`px-1.5 py-0.5 rounded-md border text-[0.6875rem] font-semibold leading-none ${
            strong
              ? "border-[var(--k-danger-text)] text-[var(--k-danger-text)]"
              : "border-[var(--k-border-control)] text-[var(--k-ink-2)]"
          }`}
        >
          {SEVERITY_TEXT[flag.severity] || SEVERITY_TEXT.attention}
        </span>
      </p>
      <p className="m-0 text-xs text-[var(--k-ink-2)] leading-relaxed break-words">{flag.message}</p>
      {evidence && (
        <blockquote className="m-0 pl-3 py-0.5 border-l-2 border-[var(--k-border-strong)] text-xs text-[var(--k-ink-2)] leading-relaxed break-words">
          <EvidenceText text={evidence.text} start={evidence.match_start} end={evidence.match_end} />
        </blockquote>
      )}
    </li>
  );
}

/** Seção "Sinais de alerta" da ficha. Some quando não há sinal local (back-end antigo: nada). */
export function RedFlagsSection({ flags }: { flags?: RedFlagSummary | null }) {
  const headingId = useId();
  const items = (flags?.items || []).filter((f) => f && f.origin !== "ai");
  if (!flags || !(flags.count > 0) || items.length === 0) return null;
  return (
    <section
      aria-labelledby={headingId}
      data-red-flags-section
      className="rounded-2xl p-5 flex flex-col gap-4 bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)]"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={headingId} className="m-0 text-sm font-bold text-[var(--k-ink)]">
          Sinais de alerta
        </h3>
        <span className="text-xs text-[var(--k-ink-muted)]">{redFlagSummaryText(flags)}</span>
      </div>
      <ul className="m-0 p-0 list-none divide-y divide-[var(--k-border-subtle)]">
        {items.map((f, i) => (
          <RedFlagItem key={`${f.id}-${i}`} flag={f} />
        ))}
      </ul>
      <p className="m-0 pt-1 text-[0.6875rem] text-[var(--k-ink-muted)] leading-snug">
        Sinais calculados localmente a partir do texto da vaga. Confira antes de descartar.
      </p>
    </section>
  );
}
