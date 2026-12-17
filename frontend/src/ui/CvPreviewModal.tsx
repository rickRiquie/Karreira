import { AlertTriangle, Download, FileText, X } from "lucide-react";
import { useId } from "react";
import type { ProfileContact } from "../types";
import { ModalDialog } from "./Overlay";

export interface CvPreviewExperience {
  role: string;
  company: string;
  period: string;
  highlights: string[];
}

export interface CvPreviewData {
  name: string;
  location: string;
  contact?: ProfileContact;
  headline: string;
  summary: string;
  skills: string[];
  experience: CvPreviewExperience[];
  education: unknown[];
  certifications: unknown[];
  languages: Record<string, string>;
}

const CONTACT_ORDER = ["email", "phone", "linkedin", "github", "portfolio"] as const;
const LINK_KEYS = ["linkedin", "github", "portfolio"] as const;
const PROFILE_PREFIX: Record<string, string> = { linkedin: "linkedin.com/in/", github: "github.com/" };
const HANDLE_RE = /^@?[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;

/** Mesmo formato do CV gerado: `https://www.linkedin.com/in/ana/` vira `linkedin.com/in/ana`. */
export function prettyContactLink(key: string, value: string): string {
  let raw = value.trim().replace(/\s+/g, " ");
  if (!raw) return "";
  const prefix = PROFILE_PREFIX[key.toLowerCase()];
  if (prefix && HANDLE_RE.test(raw)) raw = prefix + raw.replace(/^@/, "");
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return raw;
  }
  if (!["http:", "https:"].includes(url.protocol) || !url.hostname.includes(".") || raw.includes(" ") || url.username) {
    return raw;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    /* mantém codificado */
  }
  return `${host}${path.replace(/\/+$/, "")}`.slice(0, 120);
}

/** Telefone brasileiro só com dígitos ganha espaços e hífen; outro formato fica como veio. */
export function formatPhone(value: string): string {
  const raw = value.trim().replace(/\s+/g, " ");
  if (!/^\+?\d+$/.test(raw)) return raw;
  const digits = raw.replace(/\D/g, "");
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) {
    const num = digits.slice(4);
    return `+55 ${digits.slice(2, 4)} ${num.slice(0, -4)}-${num.slice(-4)}`;
  }
  if ((digits.length === 10 || digits.length === 11) && !raw.startsWith("+")) {
    const num = digits.slice(2);
    return `(${digits.slice(0, 2)}) ${num.slice(0, -4)}-${num.slice(-4)}`;
  }
  return raw;
}

/** Contato em até 2 linhas, como no CV: local, e-mail e telefone; depois links e extras. */
export function contactLines(location: string, contact?: ProfileContact | null): string[][] {
  const seen = new Set<string>();
  const first: string[] = [];
  const second: string[] = [];
  const add = (target: string[], val: string) => {
    if (val && !seen.has(val.toLowerCase())) {
      seen.add(val.toLowerCase());
      target.push(val);
    }
  };
  if (location?.trim()) add(first, location.trim());
  if (contact && typeof contact === "object") {
    const get = (key: string) => {
      const raw = (contact as Record<string, unknown>)[key];
      return typeof raw === "string" ? raw.trim() : "";
    };
    add(first, get("email"));
    add(first, formatPhone(get("phone")));
    for (const key of LINK_KEYS) add(second, prettyContactLink(key, get(key)));
    for (const [key, raw] of Object.entries(contact)) {
      if ((CONTACT_ORDER as readonly string[]).includes(key)) continue;
      add(second, typeof raw === "string" ? raw.trim() : "");
    }
  }
  return [first, second].filter((line) => line.length > 0);
}

/** Linha de contato em texto simples, na ordem canônica: location, email, phone, links, extras. */
export function formatContactLine(location: string, contact?: ProfileContact | null): string {
  return contactLines(location, contact)
    .map((line) => line.join(" · "))
    .join(" · ");
}

function cleanStr(v: unknown): string {
  return typeof v === "string" || typeof v === "number" ? String(v).trim() : "";
}

const EDU_COURSE_KEYS = ["course", "degree", "curso", "title", "titulo"] as const;
const EDU_INSTITUTION_KEYS = ["institution", "instituicao", "school", "escola"] as const;
const EDU_PERIOD_KEYS = ["period", "periodo", "year", "ano", "date"] as const;
const EDU_STATUS_KEYS = ["status", "situacao"] as const;

const CERT_NAME_KEYS = ["name", "nome", "title", "titulo"] as const;
const CERT_ISSUER_KEYS = ["issuer", "emissor", "organization", "organizacao"] as const;
const CERT_YEAR_KEYS = ["year", "ano", "date", "period", "periodo"] as const;

function firstKey(obj: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const k of keys) {
    if (k in obj) return k;
  }
  return null;
}

/** Formata item de formação (dict canônico, dict legado com aliases ou string legada) conforme spec §4.2. */
export function formatEducationEntry(entry: unknown): string {
  if (entry === null || entry === undefined) return "";
  if (typeof entry === "string" || typeof entry === "number") return String(entry).trim();
  if (typeof entry === "object" && !Array.isArray(entry)) {
    const obj = entry as Record<string, unknown>;
    const courseKey = firstKey(obj, EDU_COURSE_KEYS);
    const institutionKey = firstKey(obj, EDU_INSTITUTION_KEYS);
    const periodKey = firstKey(obj, EDU_PERIOD_KEYS);
    const statusKey = firstKey(obj, EDU_STATUS_KEYS);
    const hasKnown = Boolean(courseKey || institutionKey || periodKey || statusKey);
    if (hasKnown) {
      const used = new Set<string>(
        [courseKey, institutionKey, periodKey, statusKey].filter((k): k is string => Boolean(k))
      );
      const course = courseKey ? cleanStr(obj[courseKey]) : "";
      const institution = institutionKey ? cleanStr(obj[institutionKey]) : "";
      const period = periodKey ? cleanStr(obj[periodKey]) : "";
      const status = statusKey ? cleanStr(obj[statusKey]) : "";
      const extras = Object.entries(obj)
        .filter(([k]) => !used.has(k))
        .map(([, v]) => cleanStr(v))
        .filter(Boolean);
      const head = [course, institution].filter(Boolean).join(" — ");
      const withPeriod = period ? (head ? `${head} (${period})` : period) : head;
      return [withPeriod, status, ...extras].filter(Boolean).join(" · ");
    }
    return Object.values(obj).map(cleanStr).filter(Boolean).join(" — ");
  }
  return "";
}

/** Formata item de certificação (dict canônico, dict legado com aliases ou string legada) conforme spec §4.2. */
export function formatCertificationEntry(entry: unknown): string {
  if (entry === null || entry === undefined) return "";
  if (typeof entry === "string" || typeof entry === "number") return String(entry).trim();
  if (typeof entry === "object" && !Array.isArray(entry)) {
    const obj = entry as Record<string, unknown>;
    const nameKey = firstKey(obj, CERT_NAME_KEYS);
    const issuerKey = firstKey(obj, CERT_ISSUER_KEYS);
    const yearKey = firstKey(obj, CERT_YEAR_KEYS);
    const hasKnown = Boolean(nameKey || issuerKey || yearKey);
    if (hasKnown) {
      const used = new Set<string>(
        [nameKey, issuerKey, yearKey].filter((k): k is string => Boolean(k))
      );
      const name = nameKey ? cleanStr(obj[nameKey]) : "";
      const issuer = issuerKey ? cleanStr(obj[issuerKey]) : "";
      const year = yearKey ? cleanStr(obj[yearKey]) : "";
      const extras = Object.entries(obj)
        .filter(([k]) => !used.has(k))
        .map(([, v]) => cleanStr(v))
        .filter(Boolean);
      const head = [name, issuer].filter(Boolean).join(" — ");
      const withYear = year ? (head ? `${head} (${year})` : year) : head;
      return [withYear, ...extras].filter(Boolean).join(" · ");
    }
    return Object.values(obj).map(cleanStr).filter(Boolean).join(" — ");
  }
  return "";
}

export interface CvPreviewModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  data: CvPreviewData;
  onDownloadDocx: () => void | Promise<void>;
  onDownloadPdf: () => void | Promise<void>;
  unsavedChanges?: boolean;
  downloadDisabled?: boolean;
  downloadDisabledReason?: string;
}

function SectionHeading({ children }: { children: string }) {
  return (
    <h4 className="m-0 text-xs font-bold uppercase tracking-wider text-[var(--k-ink)] pb-1 border-b border-[var(--k-border)]">
      {children}
    </h4>
  );
}

/** Prévia editorial ATS-safe em 1 coluna reutilizada no Perfil (currículo base) e no Pacote (por vaga). */
export function CvPreviewModal({
  open,
  onClose,
  title = "Prévia do currículo",
  subtitle,
  data,
  onDownloadDocx,
  onDownloadPdf,
  unsavedChanges = false,
  downloadDisabled = false,
  downloadDisabledReason,
}: CvPreviewModalProps) {
  const titleId = useId();
  const disabledReasonId = useId();

  const contactRows = contactLines(data.location, data.contact);
  const educationLines = (data.education || []).map(formatEducationEntry).filter(Boolean);
  const certLines = (data.certifications || []).map(formatCertificationEntry).filter(Boolean);
  const langEntries = Object.entries(data.languages || {}).filter(([k]) => k.trim());
  const experiences = (data.experience || []).filter(
    (e) =>
      e.role?.trim() ||
      e.company?.trim() ||
      e.period?.trim() ||
      (e.highlights || []).some((h) => h.trim())
  );
  const skills = (data.skills || []).map((s) => s.trim()).filter(Boolean);

  const hasContent = Boolean(
    data.name.trim() ||
      data.headline.trim() ||
      data.summary.trim() ||
      skills.length ||
      experiences.length ||
      educationLines.length ||
      certLines.length ||
      langEntries.length
  );

  return (
    <ModalDialog open={open} onClose={onClose} ariaLabelledBy={titleId} maxWidthClass="sm:max-w-3xl">
      <div className="p-4 sm:p-6 flex flex-col gap-4" data-cv-preview-modal>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-bold text-[var(--k-ink)] m-0">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-[var(--k-ink-2)] m-0 mt-0.5 truncate">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            aria-label="Fechar prévia"
            onClick={onClose}
            className="k-press min-w-11 min-h-11 rounded-full inline-flex items-center justify-center cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink-2)] hover:text-[var(--k-ink)] shrink-0"
          >
            <X size={16} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>

        {unsavedChanges && (
          <p
            role="status"
            data-cv-unsaved-warning
            className="m-0 flex items-start gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold leading-relaxed bg-[var(--k-warm-soft)] border border-[var(--k-border-strong)] text-[var(--k-warm-text)]"
          >
            <AlertTriangle size={14} strokeWidth={2} aria-hidden="true" className="shrink-0 mt-0.5" />
            <span>
              Há alterações não salvas no perfil. Salve antes de baixar para que elas entrem no
              arquivo .docx e no .pdf.
            </span>
          </p>
        )}

        {/* Folha A4 editorial simulada em 1 coluna */}
        <article
          aria-label="Folha do currículo"
          data-cv-preview-sheet
          className="rounded-xl p-5 sm:p-8 bg-[var(--k-surface-2)] border border-[var(--k-border)] flex flex-col gap-5 text-[var(--k-ink)]"
        >
          {!hasContent ? (
            <p className="m-0 text-sm text-[var(--k-ink-muted)] text-center py-8">
              Preencha seu nome, cargo e experiências no perfil para visualizar o currículo.
            </p>
          ) : (
            <>
              <header className="flex flex-col gap-1">
                {data.name.trim() && (
                  <h3 className="m-0 text-xl font-bold tracking-tight text-[var(--k-ink)] break-words">
                    {data.name.trim()}
                  </h3>
                )}
                {contactRows.map((row) => (
                  <p key={row.join("|")} className="m-0 text-xs text-[var(--k-ink-2)] leading-relaxed break-words">
                    {row.join(" · ")}
                  </p>
                ))}
                {data.headline.trim() && (
                  <p className="m-0 pt-1 text-sm font-bold text-[var(--k-ink)] break-words">
                    {data.headline.trim()}
                  </p>
                )}
              </header>

              {data.summary.trim() && (
                <section className="flex flex-col gap-2">
                  <SectionHeading>Resumo</SectionHeading>
                  <p className="m-0 text-xs sm:text-sm leading-relaxed text-[var(--k-ink-2)] whitespace-pre-wrap break-words max-w-[68ch]">
                    {data.summary.trim()}
                  </p>
                </section>
              )}

              {skills.length > 0 && (
                <section className="flex flex-col gap-2">
                  <SectionHeading>Competências</SectionHeading>
                  <p className="m-0 text-xs sm:text-sm leading-relaxed text-[var(--k-ink-2)] break-words">
                    {skills.join(" · ")}
                  </p>
                </section>
              )}

              {experiences.length > 0 && (
                <section className="flex flex-col gap-3">
                  <SectionHeading>Experiência</SectionHeading>
                  <div className="flex flex-col gap-3.5">
                    {experiences.map((exp, i) => {
                      const header = [exp.role, exp.company, exp.period]
                        .map((s) => (s || "").trim())
                        .filter(Boolean)
                        .join(" — ");
                      const bullets = (exp.highlights || []).map((h) => h.trim()).filter(Boolean);
                      return (
                        <div key={`${header}-${i}`} className="flex flex-col gap-1.5">
                          {header && (
                            <p className="m-0 text-xs sm:text-sm font-bold text-[var(--k-ink)] break-words">
                              {header}
                            </p>
                          )}
                          {bullets.length > 0 && (
                            <ul className="m-0 pl-4 list-disc flex flex-col gap-1 text-xs sm:text-sm text-[var(--k-ink-2)] leading-relaxed">
                              {bullets.map((b, j) => (
                                <li key={j} className="break-words">
                                  {b}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {educationLines.length > 0 && (
                <section className="flex flex-col gap-2">
                  <SectionHeading>Formação</SectionHeading>
                  <ul className="m-0 pl-4 list-disc flex flex-col gap-1 text-xs sm:text-sm text-[var(--k-ink-2)] leading-relaxed">
                    {educationLines.map((line, i) => (
                      <li key={i} className="break-words">
                        {line}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {certLines.length > 0 && (
                <section className="flex flex-col gap-2">
                  <SectionHeading>Certificações</SectionHeading>
                  <ul className="m-0 pl-4 list-disc flex flex-col gap-1 text-xs sm:text-sm text-[var(--k-ink-2)] leading-relaxed">
                    {certLines.map((line, i) => (
                      <li key={i} className="break-words">
                        {line}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {langEntries.length > 0 && (
                <section className="flex flex-col gap-2">
                  <SectionHeading>Idiomas</SectionHeading>
                  <p className="m-0 text-xs sm:text-sm text-[var(--k-ink-2)] leading-relaxed break-words">
                    {langEntries
                      .map(([k, v]) => (v.trim() ? `${k.trim()} (${v.trim()})` : k.trim()))
                      .join(" · ")}
                  </p>
                </section>
              )}
            </>
          )}
        </article>

        <footer className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-1">
          <div className="text-xs text-[var(--k-ink-muted)]">
            {downloadDisabled && downloadDisabledReason ? (
              <span id={disabledReasonId}>{downloadDisabledReason}</span>
            ) : (
              <span>Layout ATS-safe em 1 coluna, sem tabelas ou imagens.</span>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={downloadDisabled}
              aria-describedby={downloadDisabled && downloadDisabledReason ? disabledReasonId : undefined}
              onClick={() => void onDownloadDocx()}
              className="k-press min-h-11 sm:min-h-10 px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)] disabled:opacity-55 disabled:cursor-not-allowed"
            >
              <FileText size={14} strokeWidth={1.9} aria-hidden="true" />
              Baixar .docx
            </button>
            <button
              type="button"
              disabled={downloadDisabled}
              aria-describedby={downloadDisabled && downloadDisabledReason ? disabledReasonId : undefined}
              onClick={() => void onDownloadPdf()}
              className="k-press min-h-11 sm:min-h-10 px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)] disabled:opacity-55 disabled:cursor-not-allowed"
            >
              <Download size={14} strokeWidth={1.9} aria-hidden="true" />
              Baixar .pdf
            </button>
          </div>
        </footer>
      </div>
    </ModalDialog>
  );
}
