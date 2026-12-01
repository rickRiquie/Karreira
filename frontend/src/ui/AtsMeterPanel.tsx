import { AlertTriangle, CheckCircle2, CircleSlash, Info, Plus } from "lucide-react";
import { useId } from "react";
import type { AtsCheckStatus, AtsReport } from "../types";
import { ScoreRing } from "./ScoreRing";

export interface AtsMeterPanelProps {
  report: AtsReport | null;
  loading?: boolean;
  error?: string;
  /** Callback de 1 clique apenas para o Grupo 2 (missing_from_cv_in_profile). */
  onIncludeSkill?: (value: string) => void;
  /** Lista atual de competências no CV (evita duplicar ou exibir botão redundante). */
  currentSkills?: string[];
}

const CHECK_UI: Record<
  AtsCheckStatus,
  { label: string; Icon: typeof CheckCircle2; tone: string }
> = {
  pass: { label: "OK", Icon: CheckCircle2, tone: "text-[var(--k-primary-text)]" },
  warn: { label: "Atenção", Icon: AlertTriangle, tone: "text-[var(--k-warm-text)]" },
  fail: { label: "Falta", Icon: CircleSlash, tone: "text-[var(--k-danger-text)]" },
};

function normSkill(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLocaleLowerCase("pt-BR");
}

/** Painel do Termômetro ATS determinístico (Fase 2).
 *  Renderiza todos os textos e termos da vaga como nós de texto puros do React (zero HTML/dangerouslySetInnerHTML). */
export function AtsMeterPanel({
  report,
  loading = false,
  error = "",
  onIncludeSkill,
  currentSkills = [],
}: AtsMeterPanelProps) {
  const headingId = useId();

  if (!report && !loading && !error) return null;

  const existingSkills = new Set(currentSkills.map(normSkill).filter(Boolean));
  const present = report?.keywords?.present ?? [];
  const missingInProfile = report?.keywords?.missing_from_cv_in_profile ?? [];
  const gaps = report?.keywords?.profile_gaps ?? [];
  const checklist = report?.checklist ?? [];

  return (
    <section
      aria-labelledby={headingId}
      data-ats-meter
      className="rounded-2xl p-4 sm:p-5 flex flex-col gap-4 bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          {report && <ScoreRing score={report.score} size={58} />}
          <div className="min-w-0 flex flex-col gap-0.5">
            <h3 id={headingId} className="m-0 text-sm font-bold text-[var(--k-ink)]">
              Termômetro ATS
            </h3>
            {report ? (
              <>
                <p className="m-0 text-xs text-[var(--k-ink-2)] leading-relaxed">
                  {report.score_basis === "full" && report.breakdown.keyword_points !== null
                    ? `Palavras-chave: ${report.breakdown.keyword_points}/${report.breakdown.keyword_max} · Estrutura: ${report.breakdown.structure_points}/${report.breakdown.structure_max}`
                    : `Estrutura: ${report.breakdown.structure_points}/${report.breakdown.structure_max}`}
                </p>
                <p className="m-0 k-mono text-[0.6875rem] text-[var(--k-ink-muted)]">
                  {report.stats.word_count}{" "}
                  {report.stats.word_count === 1 ? "palavra" : "palavras"} · ~
                  {report.stats.estimated_pages}{" "}
                  {report.stats.estimated_pages === 1 ? "página A4" : "páginas A4"}
                </p>
              </>
            ) : (
              <p className="m-0 text-xs text-[var(--k-ink-muted)]">
                {loading ? "Calculando aderência ATS localmente…" : error}
              </p>
            )}
          </div>
        </div>

        <span
          role="status"
          aria-live="polite"
          className="text-xs text-[var(--k-ink-muted)]"
          data-ats-loading={loading ? "true" : "false"}
        >
          {loading && report ? "Atualizando…" : ""}
        </span>
      </div>

      {error && report && (
        <p role="status" className="m-0 text-xs text-[var(--k-ink-muted)]">
          Não foi possível recalcular agora: {error}
        </p>
      )}

      {report?.score_basis === "structure_only" && (
        <p
          role="status"
          data-ats-structure-only
          className="m-0 flex items-start gap-2 px-3 py-2.5 rounded-xl text-xs leading-relaxed bg-[var(--k-surface)] border border-[var(--k-border-subtle)] text-[var(--k-ink-2)]"
        >
          <Info size={14} strokeWidth={1.9} aria-hidden="true" className="shrink-0 mt-0.5 text-[var(--k-ink-muted)]" />
          <span>
            Esta vaga não trouxe palavras-chave técnicas catalogadas; a nota reflete apenas a
            estrutura do currículo.
          </span>
        </p>
      )}

      {report && report.score_basis === "full" && (
        <div className="flex flex-col gap-3.5">
          {/* Grupo 1: Presentes no currículo */}
          <div className="flex flex-col gap-2" data-ats-group="present">
            <h4 className="m-0 flex items-center gap-1.5 text-xs font-bold text-[var(--k-ink)]">
              <CheckCircle2
                size={14}
                strokeWidth={2}
                aria-hidden="true"
                className="text-[var(--k-primary-text)] shrink-0"
              />
              <span>Presentes no currículo ({present.length})</span>
            </h4>
            {present.length === 0 ? (
              <p className="m-0 text-xs text-[var(--k-ink-muted)]">
                Nenhuma palavra-chave da vaga encontrada ainda neste currículo.
              </p>
            ) : (
              <ul className="m-0 p-0 list-none flex flex-wrap gap-1.5">
                {present.map((kw) => {
                  const excessive = kw.density === "excessive";
                  return (
                    <li
                      key={kw.label}
                      data-ats-density={kw.density}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs border ${
                        excessive
                          ? "bg-[var(--k-warm-soft)] border-[var(--k-warm-text)] text-[var(--k-warm-text)] font-semibold"
                          : "bg-[var(--k-surface)] border-[var(--k-border-subtle)] text-[var(--k-ink)] font-medium"
                      }`}
                    >
                      {excessive && (
                        <AlertTriangle size={12} strokeWidth={2} aria-hidden="true" className="shrink-0" />
                      )}
                      <span>{kw.label}</span>
                      <span className="k-mono text-[0.6875rem] text-[var(--k-ink-muted)]">
                        ×{kw.cv_count}
                      </span>
                      {excessive && (
                        <span className="text-[0.6875rem] font-bold">· excesso</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Grupo 2: Você tem no perfil, mas faltou citar (+ Incluir em 1 clique) */}
          <div className="flex flex-col gap-2 pt-3 border-t border-[var(--k-border-subtle)]" data-ats-group="missing_in_profile">
            <h4 className="m-0 flex items-center gap-1.5 text-xs font-bold text-[var(--k-ink)]">
              <Plus
                size={14}
                strokeWidth={2.2}
                aria-hidden="true"
                className="text-[var(--k-primary-text)] shrink-0"
              />
              <span>Você tem no perfil, mas faltou citar ({missingInProfile.length})</span>
            </h4>
            {missingInProfile.length === 0 ? (
              <p className="m-0 text-xs text-[var(--k-ink-muted)]">
                Todas as competências do seu perfil que a vaga pediu já aparecem no currículo.
              </p>
            ) : (
              <ul className="m-0 p-0 list-none flex flex-col gap-2">
                {missingInProfile.map((kw) => {
                  const valueToAdd = (kw.add_value || kw.label).trim();
                  const alreadyInSkills = existingSkills.has(normSkill(valueToAdd));
                  return (
                    <li
                      key={kw.label}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--k-surface)] border border-[var(--k-border-subtle)]"
                    >
                      <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                        <span className="text-xs font-semibold text-[var(--k-ink)] break-words">
                          {kw.label}
                        </span>
                        {kw.profile_evidence && (
                          <span className="text-[0.6875rem] text-[var(--k-ink-muted)] leading-snug break-words">
                            {kw.profile_evidence}
                          </span>
                        )}
                      </div>
                      {onIncludeSkill && (
                        <button
                          type="button"
                          disabled={alreadyInSkills}
                          aria-label={`Incluir ${valueToAdd} em Competências`}
                          onClick={() => onIncludeSkill(valueToAdd)}
                          className="k-press min-h-11 sm:min-h-8 px-3 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer bg-[var(--k-primary-soft)] border border-[var(--k-border-strong)] text-[var(--k-primary-text)] hover:bg-[var(--k-surface-hover)] disabled:opacity-55 disabled:cursor-not-allowed shrink-0"
                        >
                          <Plus size={12} strokeWidth={2.2} aria-hidden="true" />
                          <span>{alreadyInSkills ? "Incluído" : "Incluir"}</span>
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Grupo 3: Lacunas reais da vaga (informativo apenas, sem botão de inclusão) */}
          <div className="flex flex-col gap-2 pt-3 border-t border-[var(--k-border-subtle)]" data-ats-group="profile_gaps">
            <h4 className="m-0 flex items-center gap-1.5 text-xs font-bold text-[var(--k-ink)]">
              <CircleSlash
                size={14}
                strokeWidth={2}
                aria-hidden="true"
                className="text-[var(--k-ink-muted)] shrink-0"
              />
              <span>Lacunas reais da vaga ({gaps.length})</span>
            </h4>
            {gaps.length === 0 ? (
              <p className="m-0 text-xs text-[var(--k-ink-muted)]">
                Nenhuma lacuna catalogada fora do seu perfil.
              </p>
            ) : (
              <>
                <p className="m-0 text-[0.6875rem] text-[var(--k-ink-muted)] leading-snug">
                  Apenas informativo: termos pedidos pela vaga que não constam no seu perfil. Nunca
                  adicionamos competências que você não possui.
                </p>
                <ul className="m-0 p-0 list-none flex flex-wrap gap-1.5">
                  {gaps.map((kw) => (
                    <li
                      key={kw.label}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs bg-[var(--k-surface)] border border-[var(--k-border-subtle)] text-[var(--k-ink-2)]"
                    >
                      <span>{kw.label}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      )}

      {/* Checklist estrutural ATS (6 itens) */}
      {checklist.length > 0 && (
        <div className="flex flex-col gap-2 pt-3 border-t border-[var(--k-border-subtle)]" data-ats-checklist>
          <h4 className="m-0 text-xs font-bold text-[var(--k-ink)]">Checklist estrutural</h4>
          <ul className="m-0 p-0 list-none flex flex-col gap-2">
            {checklist.map((item) => {
              const ui = CHECK_UI[item.status] || CHECK_UI.warn;
              const Icon = ui.Icon;
              return (
                <li
                  key={item.id}
                  data-ats-check={item.id}
                  data-ats-status={item.status}
                  className="flex items-start gap-2 text-xs leading-relaxed"
                >
                  <span className={`inline-flex items-center gap-1 font-semibold shrink-0 ${ui.tone}`}>
                    <Icon size={13} strokeWidth={2} aria-hidden="true" />
                    <span>{ui.label}</span>
                  </span>
                  <span className="text-[var(--k-ink)] min-w-0 break-words">
                    <strong>{item.label}</strong>
                    {item.detail ? (
                      <span className="text-[var(--k-ink-2)]"> — {item.detail}</span>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
