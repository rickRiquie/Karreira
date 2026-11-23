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

export const DIRECT_SEARCH_SOURCES = [
  "linkedin",
  "programathor",
  "vagas_com",
  "gupy",
  "github",
  "catho",
  "geekhunter",
  "remotar",
  "99jobs",
] as const;

export const SOURCE_LABELS: Record<string, string> = {
  linkedin: "LinkedIn",
  programathor: "ProgramaThor",
  vagas_com: "Vagas.com",
  gupy: "Gupy",
  github: "GitHub",
  catho: "Catho",
  geekhunter: "GeekHunter",
  remotar: "Remotar",
  "99jobs": "99jobs",
  gemini_search: "Glassdoor & Indeed (IA)",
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
    softBg: "var(--accent-indigo-soft)",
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
  { from: "#687354", to: "#545e43", fg: "#ffffff", softBg: "rgba(104, 115, 84, 0.14)", accent: "#687354" },
  { from: "#3b4a55", to: "#2b363f", fg: "#ffffff", softBg: "rgba(59, 74, 85, 0.14)", accent: "#3b4a55" },
  { from: "#a47a52", to: "#85603e", fg: "#ffffff", softBg: "rgba(164, 122, 82, 0.15)", accent: "#a47a52" },
  { from: "#c29b59", to: "#9e7b3e", fg: "#ffffff", softBg: "rgba(194, 155, 89, 0.16)", accent: "#c29b59" },
  { from: "#7f916c", to: "#5e704c", fg: "#ffffff", softBg: "rgba(127, 145, 108, 0.15)", accent: "#7f916c" },
  { from: "#4a6b73", to: "#365158", fg: "#ffffff", softBg: "rgba(74, 107, 115, 0.14)", accent: "#4a6b73" },
  { from: "#b35c47", to: "#8f4534", fg: "#ffffff", softBg: "rgba(179, 92, 71, 0.14)", accent: "#b35c47" },
  { from: "#7c634d", to: "#5e4937", fg: "#ffffff", softBg: "rgba(124, 99, 77, 0.15)", accent: "#7c634d" },
];

const BLOCKED_URL_HOSTS = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "0.0.0.0",
  "::1",
]);

function isPrivateOrLocalHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "");
  if (!host) return true;
  if (
    BLOCKED_URL_HOSTS.has(host) ||
    host.endsWith(".local") ||
    host.endsWith(".localhost") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  const parts = host.split(".");
  if (parts.length === 4 && parts.every((p) => /^\d+$/.test(p))) {
    const nums = parts.map(Number);
    if (nums.some((n) => n < 0 || n > 255)) return true;
    const [a, b] = nums;
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  if (
    host.includes(":") &&
    (host === "::1" ||
      host.startsWith("fe80:") ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("::ffff:127.") ||
      host.startsWith("::ffff:10.") ||
      host.startsWith("::ffff:192.168."))
  ) {
    return true;
  }
  return false;
}

export function safeHttpUrl(raw?: string): string {
  if (!raw || typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    if (parsed.username || parsed.password) return "";
    if (isPrivateOrLocalHost(parsed.hostname)) return "";
    return trimmed;
  } catch {
    return "";
  }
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
