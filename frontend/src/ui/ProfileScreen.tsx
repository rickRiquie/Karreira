import {
  ArrowDown,
  ArrowUp,
  Check,
  FileText,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api } from "../api";
import type {
  Profile,
  ProfileCertificationEntry,
  ProfileCertificationItem,
  ProfileContact,
  ProfileEducationEntry,
  ProfileEducationItem,
  ResumeImportResponse,
  TrackInfo,
} from "../types";
import { defaultMaxYears, LEVEL_OPTIONS } from "../utils";
import { triggerDownload } from "./ApplicationKitPanel";
import { CapyMascot } from "./CapyMascot";
import { CvPreviewModal } from "./CvPreviewModal";
import { ResumeImportFlow, type ImportRequest } from "./ResumeImport";
import type { MergeForm } from "./resumeMerge";

function splitComma(v: string): string[] {
  return v
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

const CONTACT_CANONICAL_KEYS = ["email", "phone", "linkedin", "github", "portfolio"] as const;
type ContactFieldKey = (typeof CONTACT_CANONICAL_KEYS)[number];
const CONTACT_LINK_KEYS: ReadonlySet<ContactFieldKey> = new Set(["linkedin", "github", "portfolio"]);

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE_RE = /^[0-9+\-()\s/]{1,40}$/;
const DOMAIN_RE = /^[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?:\/[^\s]*)?$/;
const CTRL_RE = /[\u0000-\u001f\u007f-\u009f]/;

export interface ContactForm {
  email: string;
  phone: string;
  linkedin: string;
  github: string;
  portfolio: string;
}

export interface LanguageRow {
  lang: string;
  level: string;
}

interface EducationRow extends ProfileEducationItem {
  /** Veio como string legada: mantém como string enquanto os demais campos continuarem vazios. */
  fromString?: boolean;
  /** Chaves originais encontradas (aliases legados) para round-trip sem duplicação. */
  courseKey?: string;
  institutionKey?: string;
  periodKey?: string;
  statusKey?: string;
  /** Valor original de period/ano quando numérico (ex.: 2023), preservado se não alterado. */
  rawPeriod?: unknown;
  /** Chaves extras não canônicas (ex.: gpa) preservadas intactas ao salvar. */
  extras?: Record<string, unknown>;
  /** Dict sem nenhuma chave conhecida: devolvido intacto se a linha não for editada. */
  rawUnknown?: Record<string, unknown>;
  rawDisplay?: string;
}

interface CertificationRow extends ProfileCertificationItem {
  fromString?: boolean;
  nameKey?: string;
  issuerKey?: string;
  yearKey?: string;
  /** Se o valor original de year/ano era numérico (ex.: 2020), preserva se não alterado. */
  rawYear?: unknown;
  extras?: Record<string, unknown>;
  rawUnknown?: Record<string, unknown>;
  rawDisplay?: string;
}

interface Form {
  name: string;
  location: string;
  targetRole: string;
  summary: string;
  skills: string;
  tracks: string[];
  levels: string[];
  maxYears: number;
  cities: string;
  states: string;
  remote: boolean;
  international: boolean;
  hybrid: boolean;
  onsite: boolean;
  contact: ContactForm;
  /** Chaves legadas extras em contact, preservadas sem perda ao salvar. */
  contactExtras: Record<string, string>;
  differentials: string[];
  languages: LanguageRow[];
  experience: NonNullable<Profile["experience"]>;
  education: EducationRow[];
  certifications: CertificationRow[];
}

export function normalizeContactUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (!trimmed.includes("://") && DOMAIN_RE.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export function validateContactFields(contact: ContactForm): Partial<Record<ContactFieldKey, string>> {
  const errors: Partial<Record<ContactFieldKey, string>> = {};

  const email = contact.email.trim();
  if (email) {
    if (email.length > 200 || CTRL_RE.test(email) || !EMAIL_RE.test(email)) {
      errors.email = "Informe um e-mail válido (ex.: nome@dominio.com).";
    }
  }

  const phone = contact.phone.trim();
  if (phone) {
    if (phone.length > 40 || CTRL_RE.test(phone) || !PHONE_RE.test(phone)) {
      errors.phone = "Use até 40 caracteres com números, +, -, (), / ou espaços.";
    }
  }

  for (const key of CONTACT_LINK_KEYS) {
    const raw = contact[key].trim();
    if (!raw) continue;
    if (raw.length > 300 || CTRL_RE.test(raw) || /\s/.test(raw)) {
      errors[key] = "Remova espaços ou caracteres inválidos do link.";
      continue;
    }
    if (!raw.includes("://")) {
      const beforeSlash = raw.split("/")[0];
      if (beforeSlash.includes(":")) {
        errors[key] = "Use apenas links http:// ou https://.";
        continue;
      }
      if (!DOMAIN_RE.test(raw)) {
        errors[key] = "Informe uma URL válida (ex.: https://linkedin.com/in/voce).";
        continue;
      }
      continue;
    }
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        errors[key] = "Use apenas links http:// ou https://.";
      } else if (!parsed.hostname || parsed.username || parsed.password) {
        errors[key] = "Informe uma URL válida sem usuário ou senha embutidos.";
      }
    } catch {
      errors[key] = "Informe uma URL válida (ex.: https://github.com/voce).";
    }
  }

  return errors;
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

function firstKey(obj: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const k of keys) {
    if (k in obj) return k;
  }
  return undefined;
}

function normalizeEducationList(raw?: ProfileEducationEntry[]): EducationRow[] {
  if (!Array.isArray(raw)) return [];
  const out: EducationRow[] = [];
  for (const item of raw) {
    if (typeof item === "string") {
      if (item.trim()) {
        out.push({ course: item.trim(), institution: "", period: "", status: "", fromString: true });
      }
    } else if (item && typeof item === "object" && !Array.isArray(item)) {
      const obj = item as Record<string, unknown>;
      const courseKey = firstKey(obj, EDU_COURSE_KEYS);
      const institutionKey = firstKey(obj, EDU_INSTITUTION_KEYS);
      const periodKey = firstKey(obj, EDU_PERIOD_KEYS);
      const statusKey = firstKey(obj, EDU_STATUS_KEYS);
      const hasKnown = Boolean(courseKey || institutionKey || periodKey || statusKey);
      if (hasKnown) {
        const known = new Set<string>(
          [courseKey, institutionKey, periodKey, statusKey].filter((k): k is string => Boolean(k))
        );
        const extras: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(obj)) {
          if (!known.has(k)) extras[k] = v;
        }
        out.push({
          course: courseKey ? cleanStr(obj[courseKey]) : "",
          institution: institutionKey ? cleanStr(obj[institutionKey]) : "",
          period: periodKey ? cleanStr(obj[periodKey]) : "",
          status: statusKey ? cleanStr(obj[statusKey]) : "",
          courseKey,
          institutionKey,
          periodKey,
          statusKey,
          rawPeriod: periodKey ? obj[periodKey] : undefined,
          extras: Object.keys(extras).length > 0 ? extras : undefined,
        });
      } else {
        const joined = Object.values(obj).map(cleanStr).filter(Boolean).join(" — ");
        if (joined) {
          out.push({
            course: joined,
            institution: "",
            period: "",
            status: "",
            rawUnknown: { ...obj },
            rawDisplay: joined,
          });
        }
      }
    }
  }
  return out;
}

function serializeEducationList(rows: EducationRow[]): ProfileEducationEntry[] {
  const out: ProfileEducationEntry[] = [];
  for (const row of rows) {
    const course = row.course.trim();
    const institution = row.institution.trim();
    const period = row.period.trim();
    const status = (row.status || "").trim();
    if (row.rawUnknown) {
      if (course === (row.rawDisplay || "") && !institution && !period && !status) {
        out.push({ ...row.rawUnknown });
        continue;
      }
      if (!course && !institution && !period && !status) continue;
      out.push({ course, institution, period, status });
      continue;
    }
    const hasExtras = Boolean(row.extras && Object.keys(row.extras).length > 0);
    if (!course && !institution && !period && !status && !hasExtras) continue;
    if (row.fromString && !institution && !period && !status && !hasExtras) {
      out.push(course);
      continue;
    }
    const isCanonicalNew =
      !row.courseKey && !row.institutionKey && !row.periodKey && !row.statusKey && !hasExtras;
    const courseKey = row.courseKey || "course";
    const institutionKey = row.institutionKey || "institution";
    const periodKey = row.periodKey || "period";
    const statusKey = row.statusKey || "status";
    const obj: Record<string, unknown> = { ...(row.extras || {}) };
    if (course || row.courseKey || isCanonicalNew) obj[courseKey] = course;
    if (institution || row.institutionKey || isCanonicalNew) obj[institutionKey] = institution;
    if (period || row.periodKey || isCanonicalNew) {
      obj[periodKey] =
        typeof row.rawPeriod === "number" && String(row.rawPeriod) === period ? row.rawPeriod : period;
    }
    if (status || row.statusKey || isCanonicalNew) obj[statusKey] = status;
    out.push(obj);
  }
  return out;
}

function normalizeCertificationList(raw?: ProfileCertificationEntry[]): CertificationRow[] {
  if (!Array.isArray(raw)) return [];
  const out: CertificationRow[] = [];
  for (const item of raw) {
    if (typeof item === "string") {
      if (item.trim()) out.push({ name: item.trim(), issuer: "", year: "", fromString: true });
    } else if (item && typeof item === "object" && !Array.isArray(item)) {
      const obj = item as Record<string, unknown>;
      const nameKey = firstKey(obj, CERT_NAME_KEYS);
      const issuerKey = firstKey(obj, CERT_ISSUER_KEYS);
      const yearKey = firstKey(obj, CERT_YEAR_KEYS);
      const hasKnown = Boolean(nameKey || issuerKey || yearKey);
      if (hasKnown) {
        const known = new Set<string>(
          [nameKey, issuerKey, yearKey].filter((k): k is string => Boolean(k))
        );
        const extras: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(obj)) {
          if (!known.has(k)) extras[k] = v;
        }
        out.push({
          name: nameKey ? cleanStr(obj[nameKey]) : "",
          issuer: issuerKey ? cleanStr(obj[issuerKey]) : "",
          year: yearKey ? cleanStr(obj[yearKey]) : "",
          nameKey,
          issuerKey,
          yearKey,
          rawYear: yearKey ? obj[yearKey] : undefined,
          extras: Object.keys(extras).length > 0 ? extras : undefined,
        });
      } else {
        const joined = Object.values(obj).map(cleanStr).filter(Boolean).join(" — ");
        if (joined) {
          out.push({
            name: joined,
            issuer: "",
            year: "",
            rawUnknown: { ...obj },
            rawDisplay: joined,
          });
        }
      }
    }
  }
  return out;
}

function serializeCertificationList(rows: CertificationRow[]): ProfileCertificationEntry[] {
  const out: ProfileCertificationEntry[] = [];
  for (const row of rows) {
    const name = row.name.trim();
    const issuer = row.issuer.trim();
    const year = row.year.trim();
    if (row.rawUnknown) {
      if (name === (row.rawDisplay || "") && !issuer && !year) {
        out.push({ ...row.rawUnknown });
        continue;
      }
      if (!name && !issuer && !year) continue;
      out.push({ name, issuer, year });
      continue;
    }
    const hasExtras = Boolean(row.extras && Object.keys(row.extras).length > 0);
    if (!name && !issuer && !year && !hasExtras) continue;
    if (row.fromString && !issuer && !year && !hasExtras) {
      out.push(name);
      continue;
    }
    const isCanonicalNew = !row.nameKey && !row.issuerKey && !row.yearKey && !hasExtras;
    const nameKey = row.nameKey || "name";
    const issuerKey = row.issuerKey || "issuer";
    const yearKey = row.yearKey || "year";
    const obj: Record<string, unknown> = { ...(row.extras || {}) };
    if (name || row.nameKey || isCanonicalNew) obj[nameKey] = name;
    if (issuer || row.issuerKey || isCanonicalNew) obj[issuerKey] = issuer;
    if (year || row.yearKey || isCanonicalNew) {
      obj[yearKey] =
        typeof row.rawYear === "number" && String(row.rawYear) === year ? row.rawYear : year;
    }
    out.push(obj);
  }
  return out;
}

function languagesToRecord(rows: LanguageRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of rows) {
    const lang = row.lang.trim();
    if (!lang) continue;
    out[lang] = row.level.trim();
  }
  return out;
}

function recordToLanguages(rec?: Record<string, string>): LanguageRow[] {
  if (!rec || typeof rec !== "object") return [];
  return Object.entries(rec).map(([lang, level]) => ({
    lang,
    level: typeof level === "string" ? level : "",
  }));
}

function extractContact(raw?: ProfileContact): { contact: ContactForm; extras: Record<string, string> } {
  const contact: ContactForm = {
    email: "",
    phone: "",
    linkedin: "",
    github: "",
    portfolio: "",
  };
  const extras: Record<string, string> = {};
  if (!raw || typeof raw !== "object") return { contact, extras };
  const canonicalSet = new Set<string>(CONTACT_CANONICAL_KEYS);
  for (const [k, v] of Object.entries(raw)) {
    const val = typeof v === "string" ? v : "";
    if (canonicalSet.has(k)) {
      contact[k as ContactFieldKey] = val;
    } else if (val.trim()) {
      extras[k] = val;
    }
  }
  return { contact, extras };
}

function buildContactPayload(contact: ContactForm, extras: Record<string, string>): ProfileContact {
  const out: ProfileContact = { ...extras };
  if (contact.email.trim()) out.email = contact.email.trim();
  if (contact.phone.trim()) out.phone = contact.phone.trim();
  if (contact.linkedin.trim()) out.linkedin = normalizeContactUrl(contact.linkedin);
  if (contact.github.trim()) out.github = normalizeContactUrl(contact.github);
  if (contact.portfolio.trim()) out.portfolio = normalizeContactUrl(contact.portfolio);
  return out;
}

function fromProfile(p: Profile): Form {
  const prefs = p.preferences || {};
  const { contact, extras } = extractContact(p.contact);
  return {
    name: p.name || "",
    location: p.location || "",
    targetRole: p.target_role || "",
    summary: p.summary || "",
    skills: (p.core_skills || []).join(", "),
    tracks: prefs.tracks?.length ? prefs.tracks : ["backend-node"],
    levels: prefs.target_levels || [],
    maxYears: prefs.max_required_years ?? 2,
    cities: (prefs.allowed_local_cities || []).join(", "),
    states: (prefs.allowed_local_states || []).join(", "),
    remote: Boolean(prefs.allow_remote_brazil ?? true),
    international: Boolean(prefs.allow_remote_international ?? false),
    hybrid: Boolean(prefs.accept_hybrid_in_allowed_cities ?? true),
    onsite: Boolean(prefs.accept_onsite_in_allowed_cities ?? true),
    contact,
    contactExtras: extras,
    differentials: p.differentials || [],
    languages: recordToLanguages(p.languages),
    experience: (p.experience || []).map((e) => ({
      role: e.role || "",
      company: e.company || "",
      period: e.period || "",
      highlights: Array.isArray(e.highlights) ? [...e.highlights] : [],
    })),
    education: normalizeEducationList(p.education),
    certifications: normalizeCertificationList(p.certifications),
  };
}

function Switch({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`k-press w-full flex items-center justify-between gap-3 p-3 rounded-xl text-left cursor-pointer border ${
        checked
          ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)]"
          : "bg-[var(--k-surface-2)] border-[var(--k-border-control)] hover:border-[var(--k-border-strong)]"
      }`}
    >
      <span className="min-w-0">
        <strong className="block text-xs font-bold text-[var(--k-ink)]">{label}</strong>
        <small className="block text-[0.6875rem] text-[var(--k-ink-muted)] mt-0.5">{hint}</small>
      </span>
      <span
        aria-hidden="true"
        className={`w-11 h-6 rounded-full p-0.5 shrink-0 transition-colors border flex items-center ${
          checked
            ? "bg-[var(--k-primary)] border-transparent justify-end"
            : "bg-[var(--k-surface)] border-[var(--k-border-control)] justify-start"
        }`}
      >
        <span className="w-5 h-5 rounded-full bg-[var(--k-on-primary)] border border-[var(--k-border-subtle)] flex items-center justify-center text-[var(--k-primary)]">
          {checked && <Check size={11} strokeWidth={2.5} />}
        </span>
      </span>
    </button>
  );
}

function toProfilePayload(profile: Profile, form: Form): Profile {
  const {
    exclude_seniority: _a,
    preferred_seniority: _b,
    search_queries: _c,
    ...prev
  } = profile.preferences || {};
  const { search_queries: _topQueries, ...baseProfile } = profile as Profile & {
    search_queries?: unknown;
  };
  const cleanExperience = form.experience
    .map((e) => ({
      role: e.role.trim(),
      company: e.company.trim(),
      period: e.period.trim(),
      highlights: (e.highlights || []).map((h) => h.trim()).filter(Boolean),
    }))
    .filter((e) => e.role || e.company || e.period || e.highlights.length > 0);

  const cleanEducation = serializeEducationList(form.education);
  const cleanCertifications = serializeCertificationList(form.certifications);

  return {
    ...baseProfile,
    name: form.name.trim(),
    location: form.location.trim(),
    target_role: form.targetRole.trim(),
    summary: form.summary.trim(),
    core_skills: splitComma(form.skills),
    differentials: form.differentials.map((d) => d.trim()).filter(Boolean),
    contact: buildContactPayload(form.contact, form.contactExtras),
    languages: languagesToRecord(form.languages),
    experience: cleanExperience,
    education: cleanEducation,
    certifications: cleanCertifications,
    preferences: {
      ...prev,
      tracks: form.tracks,
      target_levels: form.levels,
      max_required_years: Math.max(0, Number(form.maxYears) || 0),
      allowed_local_cities: splitComma(form.cities),
      allowed_local_states: splitComma(form.states),
      allow_remote_brazil: form.remote,
      allow_remote_international: form.international,
      accept_hybrid_in_allowed_cities: form.hybrid,
      accept_onsite_in_allowed_cities: form.onsite,
    },
  };
}

/**
 * Aplica a prévia da importação. Contato fica intacto; formação e certificações existentes
 * ficam exatamente como estão (incluindo chaves legadas) e só recebem as linhas novas no fim.
 */
function appliedForm(form: Form, next: MergeForm): Form {
  const addedEducation = (next.education || []).slice(form.education.length).map(
    (e): EducationRow => ({
      course: e.course || "",
      institution: e.institution || "",
      period: e.period || "",
      status: e.status || "",
    })
  );
  const addedCertifications = (next.certifications || []).slice(form.certifications.length).map(
    (c): CertificationRow => ({ name: c.name || "", issuer: c.issuer || "", year: c.year || "" })
  );
  return {
    ...form,
    ...next,
    languages: recordToLanguages(next.languages),
    contact: form.contact,
    contactExtras: form.contactExtras,
    education: [...form.education, ...addedEducation],
    certifications: [...form.certifications, ...addedCertifications],
    cities: next.cities ?? form.cities,
    states: next.states ?? form.states,
    maxYears:
      next.levels.join() === form.levels.join() ? form.maxYears : defaultMaxYears(next.levels),
  };
}

function toMergeForm(form: Form): MergeForm {
  return {
    name: form.name,
    targetRole: form.targetRole,
    location: form.location,
    summary: form.summary,
    skills: form.skills,
    tracks: form.tracks,
    levels: form.levels,
    cities: form.cities,
    states: form.states,
    differentials: form.differentials,
    languages: languagesToRecord(form.languages),
    experience: form.experience,
    education: form.education.map((e) => ({
      course: e.course,
      institution: e.institution,
      period: e.period,
      status: e.status || "",
    })),
    certifications: form.certifications.map((c) => ({ name: c.name, issuer: c.issuer, year: c.year })),
  };
}

const smallBtnClass =
  "k-press min-h-11 sm:min-h-9 px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)] disabled:opacity-45 disabled:cursor-not-allowed";

const iconBtnClass =
  "k-press min-w-11 min-h-11 sm:min-w-9 sm:min-h-9 rounded-lg inline-flex items-center justify-center cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink-2)] hover:text-[var(--k-ink)] hover:border-[var(--k-border-strong)] disabled:opacity-40 disabled:cursor-not-allowed";

export function ProfileScreen({
  profile,
  tracks,
  onSave,
  onSaveAndSearch,
  geminiConfigured = false,
  aiLabel,
  onImport = api.importResume,
  onDownload = triggerDownload,
  autoOpenImportSeq = 0,
  onAutoOpenImportHandled,
}: {
  profile: Profile | null;
  tracks: TrackInfo[];
  onSave: (p: Profile) => Promise<void>;
  onSaveAndSearch?: (p: Profile) => Promise<void>;
  geminiConfigured?: boolean;
  aiLabel?: string;
  onImport?: (body: ImportRequest) => Promise<ResumeImportResponse>;
  onDownload?: (url: string) => void;
  autoOpenImportSeq?: number;
  onAutoOpenImportHandled?: () => void;
}) {
  const loaded = useMemo(() => (profile ? fromProfile(profile) : null), [profile]);
  const [form, setForm] = useState<Form | null>(loaded);
  const [saving, setSaving] = useState(false);
  const [cvPreviewOpen, setCvPreviewOpen] = useState(false);
  const [newDiff, setNewDiff] = useState("");

  useEffect(() => setForm(loaded), [loaded]);

  if (!form || !profile || !loaded) {
    return (
      <div className="k-panel p-8 text-center text-sm text-[var(--k-ink-muted)]">
        Carregando perfil...
      </div>
    );
  }

  const dirty = JSON.stringify(form) !== JSON.stringify(loaded);
  const contactErrors = validateContactFields(form.contact);
  const hasContactErrors = Object.keys(contactErrors).length > 0;
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm({ ...form, [key]: value });

  const setContactField = (key: ContactFieldKey, value: string) => {
    set("contact", { ...form.contact, [key]: value });
  };

  const toggleTrack = (id: string) => {
    const has = form.tracks.includes(id);
    if (has && form.tracks.length === 1) return;
    set("tracks", has ? form.tracks.filter((t) => t !== id) : [...form.tracks, id]);
  };

  const toggleLevel = (value: string) => {
    const next = form.levels.includes(value)
      ? form.levels.filter((l) => l !== value)
      : [...form.levels, value];
    setForm({ ...form, levels: next, maxYears: defaultMaxYears(next) });
  };

  const moveExperience = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= form.experience.length) return;
    const next = [...form.experience];
    [next[idx], next[target]] = [next[target], next[idx]];
    set("experience", next);
  };

  const updateExperience = (
    idx: number,
    patch: Partial<NonNullable<Profile["experience"]>[number]>
  ) => {
    set(
      "experience",
      form.experience.map((e, i) => (i === idx ? { ...e, ...patch } : e))
    );
  };

  const addDifferential = () => {
    const trimmed = newDiff.trim();
    if (!trimmed) return;
    set("differentials", [...form.differentials, trimmed]);
    setNewDiff("");
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (hasContactErrors) return;
    setSaving(true);
    try {
      await onSave(toProfilePayload(profile, form));
    } finally {
      setSaving(false);
    }
  };

  const initials =
    form.name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join("") || "?";

  const canDownloadCv = Boolean(form.name.trim());

  return (
    <form onSubmit={submit} className="space-y-5 max-w-5xl mx-auto">
      {/* Cabeçalho Operacional Limpo (sem eyebrow decorativo) */}
      <header className="k-panel p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <span
            aria-hidden="true"
            className="w-14 h-14 rounded-2xl flex items-center justify-center text-lg font-extrabold bg-[var(--k-surface-2)] border border-[var(--k-border-strong)] text-[var(--k-primary-text)] shrink-0"
          >
            {initials}
          </span>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-[1.375rem] font-bold text-[var(--k-ink)] m-0 truncate">
              {form.name || "Seu perfil de busca"}
            </h1>
            <p className="text-xs text-[var(--k-ink-2)] m-0 mt-0.5 truncate">
              {[form.targetRole, form.location].filter(Boolean).join(" · ") ||
                "Defina seu cargo, habilidades e região para calibrar o filtro de vagas"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setCvPreviewOpen(true)}
            className="k-press min-h-11 sm:min-h-10 px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)]"
          >
            <FileText size={14} strokeWidth={1.9} aria-hidden="true" />
            Ver e baixar currículo
          </button>

          <ResumeImportFlow
            geminiConfigured={geminiConfigured}
            aiLabel={aiLabel}
            trackNames={Object.fromEntries(tracks.map((t) => [t.id, t.name]))}
            current={toMergeForm(form)}
            onImport={onImport}
            autoOpenSeq={autoOpenImportSeq}
            onAutoOpenHandled={onAutoOpenImportHandled}
            onApply={(next) => setForm(appliedForm(form, next))}
            onApplyAndSearch={
              onSaveAndSearch
                ? async (next) => {
                    const updated = appliedForm(form, next);
                    setForm(updated);
                    if (Object.keys(validateContactFields(updated.contact)).length > 0) return;
                    await onSaveAndSearch(toProfilePayload(profile, updated));
                  }
                : undefined
            }
          />
        </div>
      </header>

      {/* Dados básicos */}
      <section
        aria-label="Quem é você"
        className="k-panel p-5 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-4"
      >
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)]">
          Nome
          <input
            className="k-input"
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)]">
          Cargo que você busca
          <input
            className="k-input"
            value={form.targetRole}
            onChange={(e) => set("targetRole", e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)]">
          Cidade
          <input
            className="k-input"
            value={form.location}
            onChange={(e) => set("location", e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)]">
          <span>
            O que você já sabe{" "}
            <small className="font-normal text-[var(--k-ink-muted)]">(separe por vírgula)</small>
          </span>
          <input
            className="k-input"
            value={form.skills}
            onChange={(e) => set("skills", e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)] md:col-span-2">
          Resumo
          <textarea
            rows={3}
            className="k-input resize-y"
            value={form.summary}
            onChange={(e) => set("summary", e.target.value)}
          />
        </label>
      </section>

      {/* Contato e links */}
      <section aria-labelledby="t-contato" className="k-panel p-5 sm:p-6 flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <h2 id="t-contato" className="text-base font-bold text-[var(--k-ink)] m-0">
            Contato e links
          </h2>
          <p className="m-0 flex items-start gap-2 text-xs text-[var(--k-ink-muted)] leading-relaxed">
            <ShieldCheck size={14} strokeWidth={1.9} aria-hidden="true" className="shrink-0 mt-0.5 text-[var(--k-primary-text)]" />
            <span>
              Estes dados entram apenas no cabeçalho do seu currículo (.docx e .pdf), ficam salvos
              neste computador e nunca são enviados para provedores de IA.
            </span>
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="k-contact-email" className="text-xs font-semibold text-[var(--k-ink-2)]">
              E-mail
            </label>
            <input
              id="k-contact-email"
              type="email"
              className="k-input"
              value={form.contact.email}
              aria-invalid={contactErrors.email ? true : undefined}
              aria-describedby={contactErrors.email ? "k-contact-email-err" : undefined}
              onChange={(e) => setContactField("email", e.target.value)}
              placeholder="voce@exemplo.com"
            />
            {contactErrors.email && (
              <p id="k-contact-email-err" role="alert" className="m-0 text-xs text-[var(--k-danger-text)]">
                {contactErrors.email}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="k-contact-phone" className="text-xs font-semibold text-[var(--k-ink-2)]">
              Telefone
            </label>
            <input
              id="k-contact-phone"
              type="tel"
              className="k-input"
              value={form.contact.phone}
              aria-invalid={contactErrors.phone ? true : undefined}
              aria-describedby={contactErrors.phone ? "k-contact-phone-err" : undefined}
              onChange={(e) => setContactField("phone", e.target.value)}
              placeholder="(11) 99999-9999"
            />
            {contactErrors.phone && (
              <p id="k-contact-phone-err" role="alert" className="m-0 text-xs text-[var(--k-danger-text)]">
                {contactErrors.phone}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="k-contact-linkedin" className="text-xs font-semibold text-[var(--k-ink-2)]">
              LinkedIn
            </label>
            <input
              id="k-contact-linkedin"
              type="text"
              className="k-input"
              value={form.contact.linkedin}
              aria-invalid={contactErrors.linkedin ? true : undefined}
              aria-describedby={contactErrors.linkedin ? "k-contact-linkedin-err" : undefined}
              onChange={(e) => setContactField("linkedin", e.target.value)}
              placeholder="https://linkedin.com/in/voce"
            />
            {contactErrors.linkedin && (
              <p id="k-contact-linkedin-err" role="alert" className="m-0 text-xs text-[var(--k-danger-text)]">
                {contactErrors.linkedin}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="k-contact-github" className="text-xs font-semibold text-[var(--k-ink-2)]">
              GitHub
            </label>
            <input
              id="k-contact-github"
              type="text"
              className="k-input"
              value={form.contact.github}
              aria-invalid={contactErrors.github ? true : undefined}
              aria-describedby={contactErrors.github ? "k-contact-github-err" : undefined}
              onChange={(e) => setContactField("github", e.target.value)}
              placeholder="https://github.com/voce"
            />
            {contactErrors.github && (
              <p id="k-contact-github-err" role="alert" className="m-0 text-xs text-[var(--k-danger-text)]">
                {contactErrors.github}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5 md:col-span-2">
            <label htmlFor="k-contact-portfolio" className="text-xs font-semibold text-[var(--k-ink-2)]">
              Portfólio / Site
            </label>
            <input
              id="k-contact-portfolio"
              type="text"
              className="k-input"
              value={form.contact.portfolio}
              aria-invalid={contactErrors.portfolio ? true : undefined}
              aria-describedby={contactErrors.portfolio ? "k-contact-portfolio-err" : undefined}
              onChange={(e) => setContactField("portfolio", e.target.value)}
              placeholder="https://seusite.dev"
            />
            {contactErrors.portfolio && (
              <p id="k-contact-portfolio-err" role="alert" className="m-0 text-xs text-[var(--k-danger-text)]">
                {contactErrors.portfolio}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Experiências */}
      <section aria-labelledby="t-experiencias" className="k-panel p-5 sm:p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-baseline gap-2.5">
            <h2 id="t-experiencias" className="text-base font-bold text-[var(--k-ink)] m-0">
              Experiências
            </h2>
            <span className="k-mono text-xs text-[var(--k-ink-muted)]">
              {form.experience.length}{" "}
              {form.experience.length === 1 ? "experiência" : "experiências"}
            </span>
          </div>
          <button
            type="button"
            disabled={form.experience.length >= 15}
            onClick={() =>
              set("experience", [
                ...form.experience,
                { role: "", company: "", period: "", highlights: [""] },
              ])
            }
            className={smallBtnClass}
          >
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            Adicionar experiência
          </button>
        </div>

        {form.experience.length === 0 ? (
          <p className="m-0 text-xs text-[var(--k-ink-muted)]">
            Nenhuma experiência cadastrada. Adicione suas experiências ou projetos relevantes para
            enriquecer o currículo.
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            {form.experience.map((exp, idx) => (
              <div
                key={idx}
                data-experience-item={idx}
                className="rounded-xl p-4 bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)] flex flex-col gap-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[var(--k-ink)]">
                    Experiência {idx + 1}
                    {exp.role.trim() ? ` · ${exp.role.trim()}` : ""}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      aria-label={`Mover experiência ${idx + 1} para cima`}
                      onClick={() => moveExperience(idx, -1)}
                      className={iconBtnClass}
                    >
                      <ArrowUp size={14} strokeWidth={2} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === form.experience.length - 1}
                      aria-label={`Mover experiência ${idx + 1} para baixo`}
                      onClick={() => moveExperience(idx, 1)}
                      className={iconBtnClass}
                    >
                      <ArrowDown size={14} strokeWidth={2} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remover experiência ${exp.role || idx + 1}`}
                      onClick={() =>
                        set(
                          "experience",
                          form.experience.filter((_, i) => i !== idx)
                        )
                      }
                      className="k-press min-w-11 min-h-11 sm:min-w-9 sm:min-h-9 rounded-lg inline-flex items-center justify-center cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink-2)] hover:text-[var(--k-danger-text)] hover:border-[var(--k-danger-text)]"
                    >
                      <Trash2 size={14} strokeWidth={1.9} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
                    Cargo
                    <input
                      className="k-input"
                      value={exp.role}
                      onChange={(e) => updateExperience(idx, { role: e.target.value })}
                      placeholder="Ex.: Desenvolvedor Back-end"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
                    Empresa
                    <input
                      className="k-input"
                      value={exp.company}
                      onChange={(e) => updateExperience(idx, { company: e.target.value })}
                      placeholder="Ex.: Acme Tech"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
                    Período
                    <input
                      className="k-input"
                      value={exp.period}
                      onChange={(e) => updateExperience(idx, { period: e.target.value })}
                      placeholder="Ex.: Jan/2024 – Atual"
                    />
                  </label>
                </div>

                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--k-ink-2)]">
                      Destaques e resultados (bullets)
                    </span>
                    <button
                      type="button"
                      disabled={(exp.highlights || []).length >= 15}
                      onClick={() =>
                        updateExperience(idx, { highlights: [...(exp.highlights || []), ""] })
                      }
                      className="k-press min-h-11 sm:min-h-8 px-2.5 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)] disabled:opacity-45"
                    >
                      <Plus size={12} strokeWidth={2} aria-hidden="true" />
                      Adicionar destaque
                    </button>
                  </div>
                  {(exp.highlights || []).map((bullet, bIdx) => (
                    <div key={bIdx} className="flex items-start gap-2">
                      <input
                        aria-label={`Destaque ${bIdx + 1} da experiência ${idx + 1}`}
                        className="k-input flex-1"
                        value={bullet}
                        onChange={(e) =>
                          updateExperience(idx, {
                            highlights: exp.highlights.map((h, hi) =>
                              hi === bIdx ? e.target.value : h
                            ),
                          })
                        }
                        placeholder="Ex.: Reduzi o tempo de resposta da API em 35% com índices SQL"
                      />
                      <button
                        type="button"
                        aria-label={`Remover destaque ${bIdx + 1} da experiência ${idx + 1}`}
                        onClick={() =>
                          updateExperience(idx, {
                            highlights: exp.highlights.filter((_, hi) => hi !== bIdx),
                          })
                        }
                        className="k-press min-w-11 min-h-11 sm:min-w-9 sm:min-h-9 rounded-lg inline-flex items-center justify-center cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink-muted)] hover:text-[var(--k-danger-text)] hover:border-[var(--k-danger-text)] shrink-0"
                      >
                        <X size={14} strokeWidth={2} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Formação e Certificações */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section aria-labelledby="t-formacao" className="k-panel p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="t-formacao" className="text-base font-bold text-[var(--k-ink)] m-0">
              Formação
            </h2>
            <button
              type="button"
              disabled={form.education.length >= 20}
              onClick={() =>
                set("education", [
                  ...form.education,
                  { course: "", institution: "", period: "", status: "" },
                ])
              }
              className={smallBtnClass}
            >
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
              Adicionar formação
            </button>
          </div>

          {form.education.length === 0 ? (
            <p className="m-0 text-xs text-[var(--k-ink-muted)]">
              Nenhuma formação cadastrada.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {form.education.map((edu, idx) => (
                <div
                  key={idx}
                  data-education-item={idx}
                  className="rounded-xl p-3.5 bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)] flex flex-col gap-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--k-ink)]">
                      Formação {idx + 1}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remover formação ${edu.course || idx + 1}`}
                      onClick={() =>
                        set(
                          "education",
                          form.education.filter((_, i) => i !== idx)
                        )
                      }
                      className="k-press min-w-11 min-h-11 sm:min-w-8 sm:min-h-8 rounded-lg inline-flex items-center justify-center cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink-muted)] hover:text-[var(--k-danger-text)] hover:border-[var(--k-danger-text)]"
                    >
                      <Trash2 size={13} strokeWidth={1.9} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
                      Curso
                      <input
                        className="k-input"
                        value={edu.course}
                        onChange={(e) =>
                          set(
                            "education",
                            form.education.map((item, i) =>
                              i === idx ? { ...item, course: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Ex.: Análise e Desenvolvimento de Sistemas"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
                      Instituição
                      <input
                        className="k-input"
                        value={edu.institution}
                        onChange={(e) =>
                          set(
                            "education",
                            form.education.map((item, i) =>
                              i === idx ? { ...item, institution: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Ex.: FATEC"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
                      Período
                      <input
                        className="k-input"
                        value={edu.period}
                        onChange={(e) =>
                          set(
                            "education",
                            form.education.map((item, i) =>
                              i === idx ? { ...item, period: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Ex.: 2022 – 2025"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
                      Situação
                      <input
                        className="k-input"
                        value={edu.status || ""}
                        onChange={(e) =>
                          set(
                            "education",
                            form.education.map((item, i) =>
                              i === idx ? { ...item, status: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Ex.: Concluído"
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section aria-labelledby="t-certificacoes" className="k-panel p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="t-certificacoes" className="text-base font-bold text-[var(--k-ink)] m-0">
              Certificações
            </h2>
            <button
              type="button"
              disabled={form.certifications.length >= 20}
              onClick={() =>
                set("certifications", [
                  ...form.certifications,
                  { name: "", issuer: "", year: "" },
                ])
              }
              className={smallBtnClass}
            >
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
              Adicionar certificação
            </button>
          </div>

          {form.certifications.length === 0 ? (
            <p className="m-0 text-xs text-[var(--k-ink-muted)]">
              Nenhuma certificação cadastrada.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {form.certifications.map((cert, idx) => (
                <div
                  key={idx}
                  data-certification-item={idx}
                  className="rounded-xl p-3.5 bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)] flex flex-col gap-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--k-ink)]">
                      Certificação {idx + 1}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remover certificação ${cert.name || idx + 1}`}
                      onClick={() =>
                        set(
                          "certifications",
                          form.certifications.filter((_, i) => i !== idx)
                        )
                      }
                      className="k-press min-w-11 min-h-11 sm:min-w-8 sm:min-h-8 rounded-lg inline-flex items-center justify-center cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink-muted)] hover:text-[var(--k-danger-text)] hover:border-[var(--k-danger-text)]"
                    >
                      <Trash2 size={13} strokeWidth={1.9} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)] sm:col-span-2">
                      Nome
                      <input
                        className="k-input"
                        value={cert.name}
                        onChange={(e) =>
                          set(
                            "certifications",
                            form.certifications.map((item, i) =>
                              i === idx ? { ...item, name: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Ex.: AWS Cloud Practitioner"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
                      Ano
                      <input
                        className="k-input k-mono"
                        value={cert.year}
                        onChange={(e) =>
                          set(
                            "certifications",
                            form.certifications.map((item, i) =>
                              i === idx ? { ...item, year: e.target.value } : item
                            )
                          )
                        }
                        placeholder="2025"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)] sm:col-span-3">
                      Emissor
                      <input
                        className="k-input"
                        value={cert.issuer}
                        onChange={(e) =>
                          set(
                            "certifications",
                            form.certifications.map((item, i) =>
                              i === idx ? { ...item, issuer: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Ex.: Amazon Web Services"
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Idiomas e Diferenciais */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section aria-labelledby="t-idiomas" className="k-panel p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="t-idiomas" className="text-base font-bold text-[var(--k-ink)] m-0">
              Idiomas
            </h2>
            <button
              type="button"
              disabled={form.languages.length >= 20}
              onClick={() => set("languages", [...form.languages, { lang: "", level: "" }])}
              className={smallBtnClass}
            >
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
              Adicionar idioma
            </button>
          </div>

          {form.languages.length === 0 ? (
            <p className="m-0 text-xs text-[var(--k-ink-muted)]">
              Nenhum idioma cadastrado.
            </p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {form.languages.map((row, idx) => (
                <div key={idx} className="flex items-end gap-2">
                  <label className="flex-1 flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
                    Idioma
                    <input
                      className="k-input"
                      value={row.lang}
                      onChange={(e) =>
                        set(
                          "languages",
                          form.languages.map((item, i) =>
                            i === idx ? { ...item, lang: e.target.value } : item
                          )
                        )
                      }
                      placeholder="Ex.: Inglês"
                    />
                  </label>
                  <label className="flex-1 flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
                    Nível
                    <input
                      className="k-input"
                      value={row.level}
                      onChange={(e) =>
                        set(
                          "languages",
                          form.languages.map((item, i) =>
                            i === idx ? { ...item, level: e.target.value } : item
                          )
                        )
                      }
                      placeholder="Ex.: Avançado"
                    />
                  </label>
                  <button
                    type="button"
                    aria-label={`Remover idioma ${row.lang || idx + 1}`}
                    onClick={() =>
                      set(
                        "languages",
                        form.languages.filter((_, i) => i !== idx)
                      )
                    }
                    className="k-press min-w-11 min-h-11 sm:min-w-9 sm:min-h-9 rounded-lg inline-flex items-center justify-center cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink-muted)] hover:text-[var(--k-danger-text)] hover:border-[var(--k-danger-text)] shrink-0"
                  >
                    <X size={14} strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section aria-labelledby="t-diferenciais" className="k-panel p-5 sm:p-6 flex flex-col gap-4">
          <h2 id="t-diferenciais" className="text-base font-bold text-[var(--k-ink)] m-0">
            Diferenciais
          </h2>
          <div className="flex items-stretch gap-2">
            <input
              aria-label="Novo diferencial"
              className="k-input flex-1"
              value={newDiff}
              onChange={(e) => setNewDiff(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addDifferential();
                }
              }}
              placeholder="Ex.: Experiência com produção e observabilidade"
            />
            <button
              type="button"
              disabled={!newDiff.trim() || form.differentials.length >= 40}
              onClick={addDifferential}
              className={smallBtnClass}
            >
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
              Adicionar
            </button>
          </div>
          {form.differentials.length === 0 ? (
            <p className="m-0 text-xs text-[var(--k-ink-muted)]">
              Nenhum diferencial cadastrado.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {form.differentials.map((diff, idx) => (
                <span
                  key={`${diff}-${idx}`}
                  className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-full text-xs bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)] text-[var(--k-ink)]"
                >
                  <span>{diff}</span>
                  <button
                    type="button"
                    aria-label={`Remover diferencial ${diff}`}
                    onClick={() =>
                      set(
                        "differentials",
                        form.differentials.filter((_, i) => i !== idx)
                      )
                    }
                    className="k-press min-w-7 min-h-7 rounded-full inline-flex items-center justify-center bg-transparent border-0 cursor-pointer text-[var(--k-ink-muted)] hover:text-[var(--k-danger-text)]"
                  >
                    <X size={12} strokeWidth={2} aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Áreas / Trilhas */}
      <section aria-labelledby="t-areas" className="k-panel p-5 sm:p-6 space-y-3.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="t-areas" className="text-base font-bold text-[var(--k-ink)] m-0">
            Quais áreas você busca?
          </h2>
          <span className="k-mono text-xs text-[var(--k-ink-muted)]">
            {form.tracks.length} de {tracks.length} escolhidas
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {tracks.map((t) => {
            const active = form.tracks.includes(t.id);
            const isOnlyActive = active && form.tracks.length === 1;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={active}
                title={isOnlyActive ? "Mantenha ao menos uma área selecionada" : undefined}
                onClick={() => toggleTrack(t.id)}
                className={`k-press p-3.5 rounded-xl text-left cursor-pointer border flex flex-col gap-1 ${
                  active
                    ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-ink)]"
                    : "bg-[var(--k-surface-2)] border-[var(--k-border-subtle)] text-[var(--k-ink-2)] hover:bg-[var(--k-surface-hover)] hover:border-[var(--k-border-control)]"
                }`}
              >
                <span className="flex items-center justify-between gap-2 text-xs font-bold">
                  <span>{t.name}</span>
                  {active && (
                    <Check size={14} strokeWidth={2.2} className="text-[var(--k-primary-text)] shrink-0" />
                  )}
                </span>
                <span className="text-[0.6875rem] text-[var(--k-ink-muted)] leading-snug">
                  {t.description}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Níveis e Modalidade */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section aria-labelledby="t-niveis" className="k-panel p-5 sm:p-6 space-y-4">
          <h2 id="t-niveis" className="text-base font-bold text-[var(--k-ink)] m-0">
            Em que nível?
          </h2>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Níveis">
            {LEVEL_OPTIONS.map((l) => {
              const active = form.levels.includes(l.value);
              return (
                <button
                  key={l.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleLevel(l.value)}
                  className={`k-press min-h-11 sm:min-h-9 px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer border ${
                    active
                      ? "bg-[var(--k-primary)] border-transparent text-[var(--k-on-primary)]"
                      : "bg-[var(--k-surface-2)] border-[var(--k-border-control)] text-[var(--k-ink-2)] hover:text-[var(--k-ink)] hover:border-[var(--k-border-strong)]"
                  }`}
                >
                  {l.label}
                </button>
              );
            })}
          </div>

          <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
            Máximo de anos de experiência exigidos
            <small className="font-normal text-[var(--k-ink-muted)]">
              Ajustado ao nível mais alto quando você muda os níveis · 0 = sem limite
            </small>
            <input
              type="number"
              min={0}
              max={20}
              value={form.maxYears}
              onChange={(e) => set("maxYears", Number(e.target.value))}
              className="k-input k-mono w-28 mt-1"
            />
          </label>
        </section>

        <section aria-labelledby="t-onde" className="k-panel p-5 sm:p-6 space-y-3">
          <h2 id="t-onde" className="text-base font-bold text-[var(--k-ink)] m-0">
            Onde você quer trabalhar?
          </h2>
          <div className="space-y-2">
            <Switch
              checked={form.remote}
              onChange={(v) => set("remote", v)}
              label="Remoto (Brasil)"
              hint="Vagas 100% remotas no país"
            />
            <Switch
              checked={form.international}
              onChange={(v) => set("international", v)}
              label="Remoto internacional"
              hint="Empresas de fora que contratam no Brasil"
            />
            <Switch
              checked={form.hybrid}
              onChange={(v) => set("hybrid", v)}
              label="Híbrido nas suas cidades"
              hint="Alguns dias no escritório"
            />
            <Switch
              checked={form.onsite}
              onChange={(v) => set("onsite", v)}
              label="Presencial nas suas cidades"
              hint="Todos os dias no escritório"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
              Suas cidades
              <input
                className="k-input"
                value={form.cities}
                onChange={(e) => set("cities", e.target.value)}
                placeholder="Ex.: Santos, São Vicente"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
              Estados dessas cidades
              <input
                className="k-input"
                value={form.states}
                onChange={(e) => set("states", e.target.value)}
                placeholder="Ex.: SP"
              />
            </label>
          </div>
        </section>
      </div>

      {/* Barra flutuante de alterações ou confirmação salva */}
      {dirty ? (
        <div className="sticky bottom-20 md:bottom-4 z-20 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-[var(--k-cover-bg)] border border-[var(--k-border-strong)] shadow-[var(--k-shadow-dialog)]">
          <span className="text-xs font-semibold text-[var(--k-cover-ink)]">
            {hasContactErrors
              ? "Corrija os campos de contato destacados antes de salvar."
              : "Você mudou o perfil · salve para aplicar na próxima busca"}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setForm(loaded)}
              className="k-press min-h-11 sm:min-h-9 px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink)]"
            >
              <RotateCcw size={13} strokeWidth={1.9} aria-hidden="true" /> Desfazer
            </button>
            <button
              type="submit"
              disabled={saving || hasContactErrors}
              className={`k-press min-h-11 sm:min-h-9 px-4 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                onSaveAndSearch
                  ? "bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)]"
                  : "border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)]"
              }`}
            >
              <Save size={13} strokeWidth={1.9} aria-hidden="true" />{" "}
              {saving ? "Salvando..." : "Salvar perfil"}
            </button>
            {onSaveAndSearch && (
              <button
                type="button"
                disabled={saving || hasContactErrors}
                onClick={async () => {
                  if (hasContactErrors) return;
                  setSaving(true);
                  try {
                    await onSaveAndSearch(toProfilePayload(profile, form));
                  } finally {
                    setSaving(false);
                  }
                }}
                className="k-press min-h-11 sm:min-h-9 px-4 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)] disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <Search size={13} strokeWidth={1.9} aria-hidden="true" />{" "}
                {saving ? "Salvando..." : "Salvar e buscar vagas"}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="k-panel p-4 flex items-center gap-3.5">
          <CapyMascot pose="approving" size={56} />
          <span className="text-xs sm:text-sm text-[var(--k-ink-2)]">
            Tudo salvo. É com este perfil que a capivara filtra e pontua cada vaga.
          </span>
        </div>
      )}

      <CvPreviewModal
        open={cvPreviewOpen}
        onClose={() => setCvPreviewOpen(false)}
        title="Currículo base"
        subtitle="Gerado a partir do seu perfil salvo neste computador"
        data={{
          name: form.name,
          location: form.location,
          contact: buildContactPayload(form.contact, form.contactExtras),
          headline: form.targetRole,
          summary: form.summary,
          skills: splitComma(form.skills),
          experience: form.experience,
          education: serializeEducationList(form.education),
          certifications: serializeCertificationList(form.certifications),
          languages: languagesToRecord(form.languages),
        }}
        unsavedChanges={dirty}
        downloadDisabled={!canDownloadCv}
        downloadDisabledReason="Preencha seu nome e salve o perfil para baixar o currículo."
        onDownloadDocx={() => onDownload(api.profileDocxUrl())}
        onDownloadPdf={() => onDownload(api.profilePdfUrl())}
      />
    </form>
  );
}
