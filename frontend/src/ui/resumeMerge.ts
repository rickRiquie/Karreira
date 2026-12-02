/** Regras da prévia do currículo: o que mostrar, o que vem marcado e como aplicar ao formulário. */
import type { ProfileCertificationItem, ProfileEducationItem, ResumeProposal } from "../types";
import { LEVEL_OPTIONS } from "../utils";

export const MAX_TRACKS = 6;

export type MergeForm = {
  name: string;
  targetRole: string;
  location: string;
  summary: string;
  /** Tecnologias separadas por vírgula, como no formulário do Perfil. */
  skills: string;
  tracks: string[];
  levels: string[];
  cities?: string;
  states?: string;
  differentials: string[];
  languages: Record<string, string>;
  experience: ResumeProposal["experience"];
  /** Formação atual (vista normalizada; só usada para comparar e acrescentar itens novos). */
  education?: ProfileEducationItem[];
  /** Certificações atuais (vista normalizada; só usada para comparar e acrescentar itens novos). */
  certifications?: ProfileCertificationItem[];
};

export type MergeOptions = {
  replaceTracks?: boolean;
};

export type FieldKey =
  | "name"
  | "targetRole"
  | "location"
  | "localRegion"
  | "summary"
  | "skills"
  | "differentials"
  | "tracks"
  | "levels"
  | "languages"
  | "experience"
  | "education"
  | "certifications";

export type PreviewRow = {
  key: FieldKey;
  label: string;
  current: string;
  proposed: string;
  defaultChecked: boolean;
};

const LEVEL_LABEL: Record<string, string> = Object.fromEntries(LEVEL_OPTIONS.map((l) => [l.value, l.label]));

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("pt-BR");

const STATE_NAME_TO_UF: Record<string, string> = {
  ac: "AC",
  acre: "AC",
  al: "AL",
  alagoas: "AL",
  ap: "AP",
  amapa: "AP",
  am: "AM",
  amazonas: "AM",
  ba: "BA",
  bahia: "BA",
  ce: "CE",
  ceara: "CE",
  df: "DF",
  "distrito federal": "DF",
  es: "ES",
  "espirito santo": "ES",
  go: "GO",
  goias: "GO",
  ma: "MA",
  maranhao: "MA",
  mt: "MT",
  "mato grosso": "MT",
  ms: "MS",
  "mato grosso do sul": "MS",
  mg: "MG",
  "minas gerais": "MG",
  pa: "PA",
  para: "PA",
  pb: "PB",
  paraiba: "PB",
  pr: "PR",
  parana: "PR",
  pe: "PE",
  pernambuco: "PE",
  pi: "PI",
  piaui: "PI",
  rj: "RJ",
  "rio de janeiro": "RJ",
  rn: "RN",
  "rio grande do norte": "RN",
  rs: "RS",
  "rio grande do sul": "RS",
  ro: "RO",
  rondonia: "RO",
  rr: "RR",
  roraima: "RR",
  sc: "SC",
  "santa catarina": "SC",
  sp: "SP",
  "sao paulo": "SP",
  se: "SE",
  sergipe: "SE",
  to: "TO",
  tocantins: "TO",
};

const GENERIC_LOCATIONS = new Set([
  "remoto",
  "remote",
  "home office",
  "home-office",
  "brasil",
  "brazil",
  "anywhere",
  "global",
  "worldwide",
  "hibrido",
  "presencial",
]);

/** Extrai { city, state } de textos como 'Curitiba - PR, Brasil' ou 'Santos, São Paulo'. */
export function parseBrazilianLocation(raw: string): { city: string; state: string } | null {
  const cleaned = raw
    .trim()
    .replace(/(?:\s*[-–,/|]\s*|\s+)(?:brasil|brazil|br)\s*$/i, "")
    .trim();
  if (!cleaned || GENERIC_LOCATIONS.has(norm(cleaned))) return null;

  const sepMatch = cleaned.match(/^(.+?)\s*(?:[-–,/|])\s*([^–,/|()]+)$/);
  const parenMatch = cleaned.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  const match = sepMatch || parenMatch;
  if (!match) return null;

  const city = match[1].trim();
  const stateRaw = match[2].trim();
  if (!city || GENERIC_LOCATIONS.has(norm(city))) return null;

  const uf = STATE_NAME_TO_UF[norm(stateRaw)];
  if (!uf) return null;
  return { city, state: uf };
}

export function splitSkills(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Itens da proposta que ainda não existem na lista atual (sem diferenciar caixa e acento). */
function newItems(current: string[], proposed: string[]): string[] {
  const seen = new Set(current.map(norm));
  const out: string[] = [];
  for (const item of proposed) {
    const key = norm(item);
    if (key && !seen.has(key)) {
      seen.add(key);
      out.push(item.trim());
    }
  }
  return out;
}

const fmtLanguages = (langs: Record<string, string>) =>
  Object.entries(langs)
    .map(([k, v]) => `${k}: ${v}`)
    .join(" · ");

const fmtExperience = (exp: ResumeProposal["experience"]) =>
  exp.map((e) => [e.role, e.company].filter(Boolean).join(" — ")).join(" · ");

const fmtEducation = (items: ProfileEducationItem[]) =>
  items.map((e) => [e.course, e.institution].filter(Boolean).join(" — ")).join(" · ");

const fmtCertifications = (items: ProfileCertificationItem[]) =>
  items.map((c) => [c.name, c.issuer].filter(Boolean).join(" — ")).join(" · ");

const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/** Proposta de formação limpa (ignora itens sem curso nem instituição). */
export function proposalEducation(p: ResumeProposal): ProfileEducationItem[] {
  if (!Array.isArray(p.education)) return [];
  return p.education
    .filter((e) => e && typeof e === "object")
    .map((e) => ({
      course: str(e.course),
      institution: str(e.institution),
      period: str(e.period),
      status: str(e.status),
    }))
    .filter((e) => e.course || e.institution);
}

/** Proposta de certificações limpa (ignora itens sem nome). */
export function proposalCertifications(p: ResumeProposal): ProfileCertificationItem[] {
  if (!Array.isArray(p.certifications)) return [];
  return p.certifications
    .filter((c) => c && typeof c === "object")
    .map((c) => ({ name: str(c.name), issuer: str(c.issuer), year: str(c.year) }))
    .filter((c) => c.name);
}

const expKey = (e: { role?: string; company?: string }) => `${norm(e.role || "")}|${norm(e.company || "")}`;
const eduKey = (e: { course?: string; institution?: string }) =>
  `${norm(e.course || "")}|${norm(e.institution || "")}`;
const certKey = (c: { name?: string }) => norm(c.name || "");

/** Separadores comuns em itens legados salvos como texto ("Curso — Instituição (2020)"). */
const LEGACY_SEP_RE = /\s[—–\-|·]\s|\(/;

/** Texto sem acento, minúsculo, sem separadores e com espaços colapsados. */
const loose = (s: string) =>
  norm(s)
    .replace(/[—–\-|·()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Formas de comparar um item já salvo que só tem o campo principal (string legada ou
 * dict desconhecido): texto inteiro e o trecho antes do primeiro separador.
 */
function legacyForms(whole: string): Set<string> {
  const forms = new Set<string>();
  const w = norm(whole);
  if (w) forms.add(w);
  const head = norm(whole.split(LEGACY_SEP_RE)[0] || "");
  if (head) forms.add(head);
  return forms;
}

/**
 * Itens da proposta que ainda não existem no perfil, sem repetir entre si.
 * `primary`/`secondary` são os campos comparados (curso+instituição, nome+emissor…).
 */
function newItemsFor<T>(
  current: T[],
  proposed: T[],
  key: (item: T) => string,
  primary: (item: T) => string,
  secondary: (item: T) => string,
  legacyAware = true
): T[] {
  const seen = new Set(current.map(key));
  const legacy = (legacyAware ? current : [])
    .filter((c) => primary(c).trim() && !secondary(c).trim())
    .map((c) => ({ forms: legacyForms(primary(c)), whole: loose(primary(c)) }));
  const out: T[] = [];
  for (const item of proposed) {
    const k = key(item);
    if (!k.replace(/\|/g, "") || seen.has(k)) continue;
    const main = norm(primary(item));
    const joined = loose(`${primary(item)} ${secondary(item)}`);
    const dupLegacy = legacy.some((l) => (main && l.forms.has(main)) || (joined && l.whole === joined));
    if (dupLegacy) continue;
    seen.add(k);
    out.push(item);
  }
  return out;
}

export function newExperience(form: MergeForm, p: ResumeProposal) {
  return newItemsFor(form.experience, p.experience || [], expKey, (e) => e.role || "", (e) => e.company || "", false);
}
export function newEducation(form: MergeForm, p: ResumeProposal) {
  return newItemsFor(
    form.education || [],
    proposalEducation(p),
    eduKey,
    (e) => e.course || "",
    (e) => e.institution || ""
  );
}
export function newCertifications(form: MergeForm, p: ResumeProposal) {
  return newItemsFor(
    form.certifications || [],
    proposalCertifications(p),
    (c) => certKey(c),
    (c) => c.name || "",
    (c) => c.issuer || ""
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Resumo do que veio em cada seção, ex.: "2 experiências · 2 formações · 4 certificações". */
export function importSectionSummary(p: ResumeProposal): string {
  return [
    plural((p.experience || []).length, "experiência", "experiências"),
    plural(proposalEducation(p).length, "formação", "formações"),
    plural(proposalCertifications(p).length, "certificação", "certificações"),
  ].join(" · ");
}

function mergedLanguages(current: Record<string, string>, proposed: Record<string, string>) {
  const out: Record<string, string> = { ...current };
  for (const [k, v] of Object.entries(proposed)) {
    const existing = Object.keys(out).find((ck) => norm(ck) === norm(k));
    if (existing && existing !== k) delete out[existing];
    out[existing ?? k] = v;
  }
  return out;
}

export function buildPreviewRows(
  form: MergeForm,
  p: ResumeProposal,
  trackNames: Record<string, string>,
  opts?: MergeOptions
): PreviewRow[] {
  const rows: PreviewRow[] = [];

  const text = (key: FieldKey, label: string, current: string, proposed: string) => {
    const prop = proposed.trim();
    if (!prop || norm(prop) === norm(current)) return;
    rows.push({ key, label, current, proposed: prop, defaultChecked: !current.trim() });
  };
  text("name", "Nome", form.name, p.name);
  text("targetRole", "Cargo", form.targetRole, p.target_role);
  text("location", "Cidade", form.location, p.location);

  if (form.cities !== undefined) {
    const loc = parseBrazilianLocation(p.location);
    if (loc) {
      const currentCities = splitSkills(form.cities);
      const currentStates = splitSkills(form.states || "");
      const hasCity = currentCities.some((c) => norm(c) === norm(loc.city));
      const hasState = currentStates.some((s) => (STATE_NAME_TO_UF[norm(s)] || norm(s).toUpperCase()) === loc.state);
      if (!hasCity || !hasState) {
        const curCitiesText = currentCities.join(", ");
        const curStatesText = currentStates.join(", ");
        const currentLabel = curCitiesText
          ? curStatesText
            ? `${curCitiesText} (${curStatesText})`
            : curCitiesText
          : curStatesText;
        rows.push({
          key: "localRegion",
          label: "Filtro híbrido/presencial",
          current: currentLabel,
          proposed: `${loc.city} (${loc.state})`,
          defaultChecked: !form.cities.trim(),
        });
      }
    }
  }

  text("summary", "Resumo", form.summary, p.summary);

  const currentSkills = splitSkills(form.skills);
  const addSkills = newItems(currentSkills, p.core_skills);
  if (addSkills.length) {
    rows.push({
      key: "skills",
      label: "Tecnologias",
      current: currentSkills.join(", "),
      proposed: addSkills.join(", "),
      defaultChecked: true,
    });
  }

  const addDiff = newItems(form.differentials, p.differentials);
  if (addDiff.length) {
    rows.push({
      key: "differentials",
      label: "Diferenciais",
      current: form.differentials.join(", "),
      proposed: addDiff.join(", "),
      defaultChecked: true,
    });
  }

  const name = (id: string) => trackNames[id] || id;
  if (opts?.replaceTracks && p.tracks.length > 0) {
    const nextTracks = p.tracks.slice(0, MAX_TRACKS);
    const sameTracks =
      nextTracks.length === form.tracks.length && nextTracks.every((t) => form.tracks.includes(t));
    if (!sameTracks) {
      rows.push({
        key: "tracks",
        label: "Trilhas",
        current: form.tracks.map(name).join(", "),
        proposed: nextTracks.map(name).join(", "),
        defaultChecked: true,
      });
    }
  } else {
    const addTracks = p.tracks
      .filter((t) => !form.tracks.includes(t))
      .slice(0, Math.max(0, MAX_TRACKS - form.tracks.length));
    if (addTracks.length) {
      rows.push({
        key: "tracks",
        label: "Trilhas",
        current: form.tracks.map(name).join(", "),
        proposed: addTracks.map(name).join(", "),
        defaultChecked: true,
      });
    }
  }

  const sameLevels =
    p.target_levels.length === form.levels.length && p.target_levels.every((l) => form.levels.includes(l));
  if (p.target_levels.length && !sameLevels) {
    const label = (ids: string[]) => ids.map((l) => LEVEL_LABEL[l] || l).join(", ");
    rows.push({
      key: "levels",
      label: "Níveis",
      current: label(form.levels),
      proposed: label(p.target_levels),
      defaultChecked: form.levels.length === 0,
    });
  }

  const merged = mergedLanguages(form.languages, p.languages);
  if (Object.keys(p.languages).length && JSON.stringify(merged) !== JSON.stringify(form.languages)) {
    // Idioma que já existe com outro nível é uma troca, não um acréscimo: mostra e não marca sozinho.
    let overwrites = false;
    const proposedText = Object.entries(p.languages)
      .map(([k, v]) => {
        const key = Object.keys(form.languages).find((ck) => norm(ck) === norm(k));
        const before = key ? form.languages[key] : undefined;
        if (before !== undefined && norm(before) !== norm(v)) {
          overwrites = true;
          return `${k}: ${before} → ${v}`;
        }
        return `${k}: ${v}`;
      })
      .join(" · ");
    rows.push({
      key: "languages",
      label: "Idiomas",
      current: fmtLanguages(form.languages),
      proposed: proposedText,
      defaultChecked: !overwrites,
    });
  }

  // Seções em lista: só acrescentam o que ainda não existe; nunca apagam o que a pessoa já tem.
  const listRow = (key: FieldKey, label: string, currentCount: number, currentText: string, added: number, addedText: string) => {
    if (!added) return;
    rows.push({
      key,
      label,
      current: currentCount ? `${currentCount} · ${currentText}` : "",
      proposed: `${added} · ${addedText}`,
      defaultChecked: true,
    });
  };
  const addExp = newExperience(form, p);
  listRow("experience", "Experiências", form.experience.length, fmtExperience(form.experience), addExp.length, fmtExperience(addExp));
  const curEdu = form.education || [];
  const addEdu = newEducation(form, p);
  listRow("education", "Formação", curEdu.length, fmtEducation(curEdu), addEdu.length, fmtEducation(addEdu));
  const curCert = form.certifications || [];
  const addCert = newCertifications(form, p);
  listRow("certifications", "Certificações", curCert.length, fmtCertifications(curCert), addCert.length, fmtCertifications(addCert));

  return rows;
}

export function applyRows(
  form: MergeForm,
  p: ResumeProposal,
  keys: FieldKey[],
  opts?: MergeOptions
): MergeForm {
  const next: MergeForm = { ...form };
  const on = new Set(keys);
  if (on.has("name") && p.name.trim()) next.name = p.name.trim();
  if (on.has("targetRole") && p.target_role.trim()) next.targetRole = p.target_role.trim();
  if (on.has("location") && p.location.trim()) next.location = p.location.trim();
  if (on.has("localRegion") && form.cities !== undefined) {
    const loc = parseBrazilianLocation(p.location);
    if (loc) {
      next.cities = loc.city;
      next.states = loc.state;
    }
  }
  if (on.has("summary") && p.summary.trim()) next.summary = p.summary.trim();
  if (on.has("skills")) {
    const current = splitSkills(form.skills);
    next.skills = [...current, ...newItems(current, p.core_skills)].join(", ");
  }
  if (on.has("differentials")) {
    next.differentials = [...form.differentials, ...newItems(form.differentials, p.differentials)];
  }
  if (on.has("tracks")) {
    if (opts?.replaceTracks && p.tracks.length > 0) {
      next.tracks = p.tracks.slice(0, MAX_TRACKS);
    } else {
      const extra = p.tracks.filter((t) => !form.tracks.includes(t));
      next.tracks = [...form.tracks, ...extra].slice(0, Math.max(MAX_TRACKS, form.tracks.length));
    }
  }
  if (on.has("levels") && p.target_levels.length) next.levels = [...p.target_levels];
  if (on.has("languages")) next.languages = mergedLanguages(form.languages, p.languages);
  if (on.has("experience")) {
    const added = newExperience(form, p);
    if (added.length) {
      next.experience = [
        ...form.experience,
        ...added.map((e) => ({ ...e, highlights: [...(e.highlights || [])] })),
      ];
    }
  }
  if (on.has("education")) {
    const added = newEducation(form, p);
    if (added.length) next.education = [...(form.education || []), ...added.map((e) => ({ ...e }))];
  }
  if (on.has("certifications")) {
    const added = newCertifications(form, p);
    if (added.length) next.certifications = [...(form.certifications || []), ...added.map((c) => ({ ...c }))];
  }
  return next;
}
