import type { JobStatus } from "./types";

/** Rótulos curtos de modalidade (filtros); para vagas use modalityLabel, que inclui a cidade. */
export const MODALITY_LABELS: Record<string, string> = {
  remoto: "Remoto (Brasil)",
  remoto_internacional: "Remoto · Internacional",
  hibrido: "Híbrido",
  presencial: "Presencial",
  nao_informado: "Local não informado",
};

/** Mesmos textos de exporter.modality_label no back-end. */
export function modalityLabel(modality: string, location: string): string {
  const place = (location || "").trim();
  if (modality === "remoto") return "Remoto (Brasil)";
  if (modality === "remoto_internacional") return "Remoto (Internacional)";
  if (modality === "hibrido") return place ? `Híbrido · ${place}` : "Híbrido";
  if (modality === "presencial") return place ? `Presencial · ${place}` : "Presencial";
  return "Não informado";
}

export function isRemoteModality(modality: string): boolean {
  return modality === "remoto" || modality === "remoto_internacional";
}

export const LEVEL_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "estagio", label: "Estágio" },
  { value: "junior", label: "Júnior" },
  { value: "pleno", label: "Pleno" },
  { value: "senior", label: "Sênior" },
  { value: "lideranca", label: "Liderança" },
];

/** Mesmos padrões de profile_prefs.DEFAULT_MAX_YEARS (0 = sem limite). */
const LEVEL_DEFAULT_MAX_YEARS: Record<string, number> = {
  estagio: 2,
  junior: 2,
  pleno: 5,
  senior: 0,
  lideranca: 0,
};

/** Limite padrão de anos para o nível mais alto escolhido; nenhum nível = todos = sem limite. */
export function defaultMaxYears(levels: string[]): number {
  const ordered = LEVEL_OPTIONS.map((l) => l.value).filter((v) => levels.includes(v));
  if (ordered.length === 0) return 0;
  return LEVEL_DEFAULT_MAX_YEARS[ordered[ordered.length - 1]] ?? 0;
}

export const SENIORITY_LABELS: Record<string, string> = {
  junior: "Júnior",
  pleno: "Pleno",
  senior: "Sênior",
  estagio: "Estágio",
  lideranca: "Liderança",
  nao_informado: "Não informado",
};

export const SOURCE_LABELS: Record<string, string> = {
  linkedin: "LinkedIn",
  programathor: "ProgramaThor",
  vagas_com: "Vagas.com",
  gupy: "Gupy",
  github: "GitHub",
  gemini_search: "Gemini Web",
  manual: "Manual",
};

export const STATUS_LABELS: Record<JobStatus, string> = {
  nova: "Nova",
  salva: "Salva",
  aplicada: "Aplicada",
  entrevista: "Entrevista",
  ignorada: "Ignorada",
};

export const STATUS_META: Record<
  JobStatus,
  { label: string; dotColor: string; softBg: string; textColor: string }
> = {
  nova: {
    label: "Nova",
    dotColor: "var(--accent-emerald)",
    softBg: "var(--accent-emerald-soft)",
    textColor: "var(--status-success)",
  },
  salva: {
    label: "Salva",
    dotColor: "var(--accent-indigo)",
    softBg: "rgba(99, 102, 241, 0.14)",
    textColor: "var(--accent-indigo)",
  },
  aplicada: {
    label: "Aplicada",
    dotColor: "var(--accent-cobalt)",
    softBg: "var(--accent-cobalt-soft)",
    textColor: "var(--accent-link)",
  },
  entrevista: {
    label: "Entrevista",
    dotColor: "var(--status-warn)",
    softBg: "var(--status-warn-bg)",
    textColor: "var(--status-warn)",
  },
  ignorada: {
    label: "Ignorada",
    dotColor: "var(--text-muted)",
    softBg: "var(--bg-subtle)",
    textColor: "var(--text-muted)",
  },
};

export const ALL_STATUSES: JobStatus[] = [
  "nova",
  "salva",
  "aplicada",
  "entrevista",
  "ignorada",
];

const AVATAR_SWATCHES = [
  { from: "#00b85c", to: "#0d9488", fg: "#ffffff", softBg: "rgba(0, 184, 92, 0.14)", accent: "#00b85c" },
  { from: "#0a66c2", to: "#2563eb", fg: "#ffffff", softBg: "rgba(10, 102, 194, 0.14)", accent: "#0a66c2" },
  { from: "#6366f1", to: "#4f46e5", fg: "#ffffff", softBg: "rgba(99, 102, 241, 0.14)", accent: "#6366f1" },
  { from: "#0891b2", to: "#0284c7", fg: "#ffffff", softBg: "rgba(8, 145, 178, 0.14)", accent: "#0891b2" },
  { from: "#d97706", to: "#ea580c", fg: "#ffffff", softBg: "rgba(217, 119, 6, 0.14)", accent: "#d97706" },
  { from: "#e11d48", to: "#be185d", fg: "#ffffff", softBg: "rgba(225, 29, 72, 0.14)", accent: "#e11d48" },
  { from: "#7c3aed", to: "#9333ea", fg: "#ffffff", softBg: "rgba(124, 58, 237, 0.14)", accent: "#7c3aed" },
  { from: "#059669", to: "#10b981", fg: "#ffffff", softBg: "rgba(5, 150, 105, 0.14)", accent: "#059669" },
];

export function safeHttpUrl(raw?: string): string {
  if (!raw || typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return trimmed;
  }
  return "";
}

export function companyAvatar(name: string): {
  initials: string;
  from: string;
  to: string;
  fg: string;
  softBg: string;
  accent: string;
} {
  const clean = (name || "KR").trim();
  const words = clean.split(/\s+/).filter(Boolean);
  let initials = "KR";
  if (words.length >= 2) {
    initials = (words[0][0] + words[1][0]).toUpperCase();
  } else if (words.length === 1) {
    initials = words[0].slice(0, 2).toUpperCase();
  }
  let hash = 0;
  for (let i = 0; i < clean.length; i += 1) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  const swatch = AVATAR_SWATCHES[hash % AVATAR_SWATCHES.length];
  return {
    initials,
    from: swatch.from,
    to: swatch.to,
    fg: swatch.fg,
    softBg: swatch.softBg,
    accent: swatch.accent,
  };
}

export function formatShortDate(iso?: string): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
  }).format(parsed);
}

export function formatRelativeDate(iso?: string): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(
    parsed.getFullYear(),
    parsed.getMonth(),
    parsed.getDate()
  ).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / (1000 * 60 * 60 * 24));

  if (diffDays <= 0) return "Hoje";
  if (diffDays === 1) return "Ontem";
  if (diffDays <= 7) return `Há ${diffDays}d`;
  return formatShortDate(iso);
}
