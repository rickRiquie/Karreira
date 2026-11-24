/** Caminhos das imagens da marca e paleta de avatares das empresas. */
const base = import.meta.env.BASE_URL;

export const BRAND = {
  logo: `${base}brand/logo-full.png`,
  logoHorizontal: `${base}brand/logo-horizontal.png`,
  capyWaving: `${base}brand/mascot-front.png`,
  capyRunning: `${base}brand/mascot-running.png`,
  capySleeping: `${base}brand/mascot-sleeping.png`,
  capyCelebrating: `${base}brand/mascot-celebrating.png`,
};

const AVATARS = [
  { bg: "#54582f", fg: "#f6f4ee" },
  { bg: "#40574D", fg: "#f6f4ee" },
  { bg: "#AC7B70", fg: "#f6f4ee" },
  { bg: "#716d71", fg: "#f6f4ee" },
  { bg: "#646938", fg: "#f6f4ee" },
  { bg: "#8a6552", fg: "#f6f4ee" },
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
