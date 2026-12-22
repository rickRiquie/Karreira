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

/** Fontes que só entram na busca quando a pessoa liga de propósito. O LinkedIn usa a API pública de
 *  visitante, que pode ir contra os termos de uso do site e quebra quando ele muda. */
export const OPT_IN_SEARCH_SOURCES: readonly string[] = ["linkedin"];

/** Fontes ligadas por padrão na tela de busca (todas as diretas, menos as opcionais). */
export const DEFAULT_SEARCH_SOURCES: string[] = DIRECT_SEARCH_SOURCES.filter(
  (src) => !OPT_IN_SEARCH_SOURCES.includes(src),
);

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

export const STATUS_ORDER: JobStatus[] = [
  "nova",
  "salva",
  "aplicada",
  "entrevista",
  "ignorada",
];

export const STATUS_LABELS: Record<JobStatus, string> = {
  nova: "Nova",
  salva: "Salva",
  aplicada: "Aplicada",
  entrevista: "Entrevista",
  ignorada: "Ignorada",
};

export const STATUS_COLOR_TOKEN: Record<JobStatus, string> = {
  nova: "var(--k-status-nova)",
  salva: "var(--k-status-salva)",
  aplicada: "var(--k-status-aplicada)",
  entrevista: "var(--k-status-entrevista)",
  ignorada: "var(--k-status-ignorada)",
};

export function shortcutKeyLabel(): string {
  if (typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || "")) {
    return "⌘K";
  }
  return "Ctrl K";
}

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

export function formatElapsed(startedAtMs: number | null, nowMs = Date.now()): string {
  if (!startedAtMs) return "00:00";
  const secs = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
  const mm = String(Math.floor(secs / 60)).padStart(2, "0");
  const ss = String(secs % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

/** Comparador alinhado ao SQLite (`job_agent/db.py`): `position > 0` (1-based) vem antes de `0`/indefinido. */
export function compareKanbanPosition(
  posA: number | undefined,
  posB: number | undefined,
  indexA = 0,
  indexB = 0
): number {
  const aPos = posA && posA > 0 ? posA : 0;
  const bPos = posB && posB > 0 ? posB : 0;
  const aHas = aPos > 0;
  const bHas = bPos > 0;
  if (aHas && bHas && aPos !== bPos) return aPos - bPos;
  if (aHas && !bHas) return -1;
  if (!aHas && bHas) return 1;
  return indexA - indexB;
}

/** Padrões da busca a partir do /api/health.
 *  "Usar IA" (análise das vagas) liga com qualquer provedor pronto (`ai_active`), com fallback
 *  para `gemini_configured` no back-end antigo. A fonte de busca web com IA (grounding) continua
 *  exigindo a chave da Gemini API. */
export function searchDefaultsFromHealth(health: {
  gemini_configured?: boolean;
  ai_active?: boolean;
  ai_provider?: string;
}): { sources: string[]; useAi: boolean } {
  const geminiKey = Boolean(health.gemini_configured);
  const useAi = typeof health.ai_active === "boolean" ? health.ai_active : geminiKey;
  return {
    sources: geminiGroundingAvailable(health)
      ? [...DEFAULT_SEARCH_SOURCES, "gemini_search"]
      : [...DEFAULT_SEARCH_SOURCES],
    useAi,
  };
}

/** Aplica as escolhas salvas da pessoa sobre as fontes padrão. Guardar só o que ela mudou deixa fontes
 *  novas seguirem o padrão; a busca web com IA continua exigindo a chave, mesmo se foi ligada antes. */
export function applySourceChoices(defaults: string[], choices: Record<string, boolean>): string[] {
  const available = [...DIRECT_SEARCH_SOURCES, ...defaults.filter((src) => src === "gemini_search")];
  return available.filter((src) => choices[src] ?? defaults.includes(src));
}

/** A fonte Glassdoor & Indeed (grounding) só roda com a chave da Gemini API e com ela como IA escolhida
 *  (o back-end pula a fonte com outros provedores). Back-end antigo sem ai_provider: basta a chave. */
export function geminiGroundingAvailable(health?: {
  gemini_configured?: boolean;
  ai_provider?: string;
} | null): boolean {
  if (!health?.gemini_configured) return false;
  return !health.ai_provider || health.ai_provider === "gemini_api";
}

/** Rótulo curto do Gemini pela assinatura (agy_cli): evita confundir com a Gemini API em selos e botões. */
export const AGY_SHORT_LABEL = "Gemini (assinatura)";

const AI_SOURCE_LABELS: Record<string, string> = {
  gemini: "Gemini",
  gemini_api: "Gemini",
  claude_cli: "Claude",
  agy_cli: AGY_SHORT_LABEL,
  codex_cli: "Codex",
  gemini_cli: "Gemini CLI",
};

/** Nome do provedor que gerou a análise ("Claude", "Gemini", "Codex"…) ou "" quando a nota é local.
 *  Prefere `analysis_label` do back-end; qualquer origem diferente de "heuristic" conta como IA. */
export function analysisProviderLabel(source?: string, label?: string): string {
  if (!source || source === "heuristic" || source === "local") return "";
  if (source === "agy_cli") return AGY_SHORT_LABEL;
  const fromApi = label?.trim();
  if (fromApi && fromApi.toLowerCase() !== "heurística" && fromApi.toLowerCase() !== "heuristica") {
    return fromApi;
  }
  return AI_SOURCE_LABELS[source] || "IA";
}

/** "do Claude", "do Gemini", "do Codex", "da IA" — para textos como "Análise do Claude concluída". */
export function ofProvider(name: string): string {
  return !name || name === "IA" ? "da IA" : `do ${name}`;
}

/** Nome curto do provedor para selos e botões. agy_cli vira "Gemini (assinatura)" mesmo que o back-end mande "Gemini". */
export function providerShortLabel(id?: string | null, label?: string | null): string {
  if (id === "agy_cli") return AGY_SHORT_LABEL;
  return label?.trim() || (id ? AI_SOURCE_LABELS[id] || "" : "");
}

/** Provedor de IA escolhido em Ajustes (nulo no modo local), pronto ou não. */
export function chosenAiProvider(
  health?: { ai_provider?: string } | null,
  providers?: { providers: Array<{ id: string; label: string; state: string }> } | null
): { id: string; name: string; state?: string } | null {
  const id = health?.ai_provider;
  if (!id || id === "local") return null;
  const p = providers?.providers.find((x) => x.id === id);
  return { id, name: providerShortLabel(id, p?.label) || "IA", state: p?.state };
}

/** Por que a IA não pode gerar algo agora (botão desabilitado com motivo); o modo local sempre funciona.
 *  `tail` diz o que continua funcionando (pacote local, leitura local…). */
export function aiUnavailableReason(
  health?: { ai_provider?: string } | null,
  providers?: { providers: Array<{ id: string; label: string; state: string }> } | null,
  tail = " O pacote local funciona sem IA."
): string {
  const chosen = chosenAiProvider(health, providers);
  if (!chosen) return `Nenhuma IA escolhida em Ajustes.${tail}`;
  const { name } = chosen;
  switch (chosen.state) {
    case "quota_exhausted":
      return `Cota ${ofProvider(name)} esgotada; tente mais tarde.${tail}`;
    case "not_logged_in":
      return `${name} precisa entrar na conta (veja Ajustes).${tail}`;
    case "not_installed":
      return `${name} não está instalado neste computador.${tail}`;
    case "needs_key":
      return `Falta a chave da Gemini API em Ajustes.${tail}`;
    default:
      return `${name} não está pronto agora (veja Ajustes).${tail}`;
  }
}
