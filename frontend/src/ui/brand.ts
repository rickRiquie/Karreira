/** Caminhos das imagens da marca e paleta de avatares das empresas. */
const base = import.meta.env.BASE_URL;
export const BRAND = {
  logo: `${base}brand/logo-full.png`,
  capyWaving: `${base}brand/mascot-front.png`,
  capyRunning: `${base}brand/mascot-running.png`,
};

const AVATARS = [
  { bg: "#3d4d5a", fg: "#f2d4a8" },
  { bg: "#e3e8d5", fg: "#3f4a2d" },
  { bg: "#f6ebdd", fg: "#6b4a2a" },
  { bg: "#e4e9ed", fg: "#3d4d5a" },
  { bg: "#f2d4a8", fg: "#3d4d5a" },
];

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
