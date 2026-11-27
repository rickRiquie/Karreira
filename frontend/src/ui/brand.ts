/** Paleta de avatares das empresas e tons de nota. As capivaras ficam em `capyPoses.ts`. */

/** Avatares neutros em pedra: o acento fica reservado ao fio areia/bronze e às etapas. */
const AVATARS = [{ bg: "var(--k-surface-2)", fg: "var(--k-ink-2)" }];

export function avatarFor(company: string): { initials: string; bg: string; fg: string } {
  const clean = (company || "?").trim();
  const words = clean.split(/\s+/).filter(Boolean);
  const initials = (words.length >= 2 ? words[0][0] + words[1][0] : clean.slice(0, 2)).toUpperCase();
  let hash = 0;
  for (const ch of clean) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return { initials, ...AVATARS[hash % AVATARS.length] };
}

export function scoreTone(score: number): "high" | "mid" | "low" {
  return score >= 75 ? "high" : score >= 60 ? "mid" : "low";
}

export const FIT_TEXT = {
  high: "Combina muito com você",
  mid: "Combina em parte",
  low: "Combina pouco",
} as const;
