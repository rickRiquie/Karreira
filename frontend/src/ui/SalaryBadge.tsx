import { Cpu, Sparkles } from "lucide-react";
import type { SalaryInfo, SalarySource } from "../types";
import { AGY_SHORT_LABEL } from "../utils";

export interface SalaryBadgeProps {
  salaryInfo?: SalaryInfo | null;
  fallbackSalary?: string;
  variant?: "compact" | "detailed";
}

interface ResolvedSalary {
  source: SalarySource;
  isEstimate: boolean;
  valueText: string;
  shortOrigin: string;
  sourceLabel: string;
  regimeLabel: string;
  explanation: string;
}

function resolveSalary(
  salaryInfo?: SalaryInfo | null,
  fallbackSalary?: string
): ResolvedSalary | null {
  if (salaryInfo && salaryInfo.display?.trim()) {
    const isEstimate = Boolean(salaryInfo.is_estimate) || salaryInfo.source !== "reported";
    const cleanDisplay = salaryInfo.display.trim().replace(/^~\s*/, "");
    const valueText = isEstimate ? `~${cleanDisplay}` : cleanDisplay;
    const isGemini = salaryInfo.source === "gemini";
    const isAi = salaryInfo.source === "ai";
    const rawLabel = salaryInfo.source_label?.trim() || "";
    const isAgy = isAi && salaryInfo.ai_provider === "agy_cli";
    const aiProviderName = isAgy
      ? AGY_SHORT_LABEL
      : rawLabel.replace(/^Estimativa\s+(d[aeo]\s+)?/i, "").trim();
    const shortOrigin = !isEstimate
      ? ""
      : isGemini
        ? "Est. Gemini"
        : isAi
          ? `Est. ${aiProviderName && (isAgy || aiProviderName !== rawLabel) ? aiProviderName : "IA"}`
          : "Est. local";
    const sourceLabel =
      (isAgy ? `Estimativa ${AGY_SHORT_LABEL}` : rawLabel) ||
      (!isEstimate
        ? "Informado na vaga"
        : isGemini
          ? "Estimativa Gemini"
          : isAi
            ? "Estimativa por IA"
            : "Estimativa local");

    return {
      source: salaryInfo.source,
      isEstimate,
      valueText,
      shortOrigin,
      sourceLabel,
      regimeLabel: salaryInfo.regime_label?.trim() || "",
      explanation: salaryInfo.explanation?.trim() || "",
    };
  }

  const fallback = fallbackSalary?.trim();
  if (!fallback) return null;

  return {
    source: "reported",
    isEstimate: false,
    valueText: fallback,
    shortOrigin: "",
    sourceLabel: "Informado na vaga",
    regimeLabel: "",
    explanation: "",
  };
}

/** Frase lida pelo leitor de tela: origem, valor completo (sem truncar), regime e explicação. */
export function spokenSalary(
  data: ResolvedSalary,
  { withExplanation = true }: { withExplanation?: boolean } = {}
): string {
  const value = data.isEstimate ? `cerca de ${data.valueText.replace(/^~\s*/, "")}` : data.valueText;
  const regime = data.regimeLabel ? `, ${data.regimeLabel}` : "";
  const explanation = withExplanation && data.explanation ? ` ${data.explanation}` : "";
  return `${data.sourceLabel}: ${value}${regime}.${explanation}`;
}

/** Espaço inseparável entre símbolo e número: a quebra de linha só acontece entre os valores. */
export function keepCurrencyTogether(value: string): string {
  return value.replace(/(R\$|US\$|€)\s+/g, "$1 ");
}

/** Selo salarial transparente: distingue visualmente valor informado na vaga de estimativa local/Gemini. */
export function SalaryBadge({
  salaryInfo,
  fallbackSalary,
  variant = "compact",
}: SalaryBadgeProps) {
  const data = resolveSalary(salaryInfo, fallbackSalary);
  if (!data) return null;

  /* Gemini e demais provedores de IA (source "ai") usam Sparkles; estimativas locais usam Cpu. */
  const isGeminiEstimate = data.isEstimate && (data.source === "gemini" || data.source === "ai");
  const tooltip = data.explanation
    ? `${data.sourceLabel} · ${data.explanation}`
    : data.sourceLabel;

  const chipStyle = data.isEstimate
    ? "bg-[var(--k-surface-2)] border border-dashed border-[var(--k-border-control)] text-[var(--k-ink-2)]"
    : "bg-[var(--k-primary-soft)] border border-[var(--k-border-strong)] text-[var(--k-primary-text)]";

  if (variant === "compact") {
    return (
      <span
        data-salary-badge="compact"
        data-salary-source={data.source}
        data-salary-estimate={data.isEstimate ? "true" : "false"}
        title={tooltip}
        className={`inline-flex items-center gap-1 max-w-full min-w-0 px-2 py-0.5 rounded-lg text-[0.6875rem] leading-tight ${chipStyle}`}
      >
        {/* Compacto: o valor nunca é truncado. Estimativa é sinalizada por ícone, tracejado e `~`;
            a origem por extenso fica na ficha (detailed), no title e no texto para leitor de tela. */}
        {data.isEstimate &&
          (isGeminiEstimate ? (
            <Sparkles size={11} strokeWidth={2} aria-hidden="true" className="shrink-0" />
          ) : (
            <Cpu size={11} strokeWidth={1.9} aria-hidden="true" className="shrink-0" />
          ))}
        <span aria-hidden="true" data-salary-value className="k-mono font-semibold min-w-0 break-words">
          {keepCurrencyTogether(data.valueText)}
        </span>
        {!data.isEstimate && data.regimeLabel && (
          <span aria-hidden="true" className="font-semibold shrink-0">
            {data.regimeLabel}
          </span>
        )}
        {/* Curto de propósito: entra no nome acessível da linha/card inteiro. */}
        <span className="sr-only" data-salary-spoken>
          {spokenSalary(data, { withExplanation: false })}
        </span>
      </span>
    );
  }

  return (
    <div
      data-salary-badge="detailed"
      data-salary-source={data.source}
      data-salary-estimate={data.isEstimate ? "true" : "false"}
      className="space-y-1"
    >
      <span
        title={tooltip}
        className={`inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-full text-xs leading-snug ${chipStyle}`}
      >
        {data.isEstimate &&
          (isGeminiEstimate ? (
            <Sparkles size={12} strokeWidth={2} aria-hidden="true" className="shrink-0" />
          ) : (
            <Cpu size={12} strokeWidth={1.9} aria-hidden="true" className="shrink-0" />
          ))}
        <span className="k-mono font-semibold">{data.valueText}</span>
        {data.regimeLabel && <span className="font-semibold">{data.regimeLabel}</span>}
        <span
          aria-hidden="true"
          className={data.isEstimate ? "text-[var(--k-ink-muted)]" : "text-[var(--k-primary-text)]"}
        >
          ·
        </span>
        <span
          className={
            data.isEstimate
              ? "text-[var(--k-ink-muted)] font-medium"
              : "font-medium"
          }
        >
          {data.isEstimate ? data.shortOrigin : data.sourceLabel}
        </span>
      </span>

      {data.explanation && (
        <p className="text-xs text-[var(--k-ink-muted)] m-0 leading-relaxed max-w-[65ch]">
          {data.explanation}
        </p>
      )}
    </div>
  );
}
