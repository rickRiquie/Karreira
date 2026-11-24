import { motion } from "framer-motion";
import { Check, RotateCcw, Save, Search } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api } from "../api";
import type { Profile, ResumeImportResponse, TrackInfo } from "../types";
import { defaultMaxYears, LEVEL_OPTIONS } from "../utils";
import { BRAND } from "./brand";
import { ResumeImportFlow, type ImportRequest } from "./ResumeImport";
import type { MergeForm } from "./resumeMerge";

function splitComma(v: string): string[] {
  return v
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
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
  differentials: string[];
  languages: Record<string, string>;
  experience: NonNullable<Profile["experience"]>;
}

function fromProfile(p: Profile): Form {
  const prefs = p.preferences || {};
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
    differentials: p.differentials || [],
    languages: p.languages || {},
    experience: p.experience || [],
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
      className="w-full flex items-center justify-between gap-3 p-3 rounded-xl text-left cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] hover:border-[var(--k-border-strong)] transition-colors"
    >
      <span className="min-w-0">
        <strong className="block text-xs font-bold text-[var(--k-ink)]">{label}</strong>
        <small className="block text-[11px] text-[var(--k-ink-muted)] mt-0.5">{hint}</small>
      </span>
      <span
        aria-hidden="true"
        className={`w-10 h-6 rounded-full p-0.5 shrink-0 transition-colors flex items-center ${
          checked ? "bg-[var(--k-primary-bright)] justify-end" : "bg-[var(--k-ring-track)] justify-start"
        }`}
      >
        <span className="w-5 h-5 rounded-full bg-[var(--k-on-primary)] shadow-xs" />
      </span>
    </button>
  );
}

const inputCls =
  "w-full rounded-xl px-3.5 py-2.5 text-sm bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink)] placeholder:text-[var(--k-ink-muted)] focus:border-[var(--k-primary-bright)] outline-none transition-colors";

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
  return {
    ...baseProfile,
    name: form.name.trim(),
    location: form.location.trim(),
    target_role: form.targetRole.trim(),
    summary: form.summary.trim(),
    core_skills: splitComma(form.skills),
    differentials: form.differentials,
    languages: form.languages,
    experience: form.experience,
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

function appliedForm(form: Form, next: MergeForm): Form {
  return {
    ...form,
    ...next,
    cities: next.cities ?? form.cities,
    states: next.states ?? form.states,
    // Mesma regra do clique nos níveis: o limite de anos acompanha o nível escolhido.
    maxYears: next.levels.join() === form.levels.join() ? form.maxYears : defaultMaxYears(next.levels),
  };
}

export function ProfileScreen({
  profile,
  tracks,
  onSave,
  onSaveAndSearch,
  geminiConfigured = false,
  onImport = api.importResume,
  autoOpenImportSeq = 0,
  onAutoOpenImportHandled,
}: {
  profile: Profile | null;
  tracks: TrackInfo[];
  onSave: (p: Profile) => Promise<void>;
  onSaveAndSearch?: (p: Profile) => Promise<void>;
  geminiConfigured?: boolean;
  onImport?: (body: ImportRequest) => Promise<ResumeImportResponse>;
  autoOpenImportSeq?: number;
  onAutoOpenImportHandled?: () => void;
}) {
  const loaded = useMemo(() => (profile ? fromProfile(profile) : null), [profile]);
  const [form, setForm] = useState<Form | null>(loaded);
  const [saving, setSaving] = useState(false);

  useEffect(() => setForm(loaded), [loaded]);

  if (!form || !profile || !loaded) {
    return (
      <div className="k-panel rounded-2xl p-8 text-center text-sm text-[var(--k-ink-muted)]">
        Carregando perfil...
      </div>
    );
  }

  const dirty = JSON.stringify(form) !== JSON.stringify(loaded);
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm({ ...form, [key]: value });

  const toggleTrack = (id: string) => {
    const has = form.tracks.includes(id);
    if (has && form.tracks.length === 1) return; // pelo menos uma área
    set("tracks", has ? form.tracks.filter((t) => t !== id) : [...form.tracks, id]);
  };

  const toggleLevel = (value: string) => {
    const next = form.levels.includes(value)
      ? form.levels.filter((l) => l !== value)
      : [...form.levels, value];
    setForm({ ...form, levels: next, maxYears: defaultMaxYears(next) });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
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

  return (
    <motion.form
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      onSubmit={submit}
      className="space-y-5 max-w-5xl mx-auto"
    >
      {/* Cabeçalho com capa sólida topográfica (sem degradê) */}
      <header className="k-panel rounded-2xl overflow-hidden">
        <div className="h-24 sm:h-28 relative overflow-hidden border-b border-[var(--k-border)] bg-[var(--k-cover-bg)]">
          <svg
            viewBox="0 0 900 120"
            preserveAspectRatio="none"
            className="w-full h-full block"
            aria-hidden="true"
          >
            <path
              d="M-20,95 C140,35 280,115 440,52 C600,-10 740,75 920,25"
              fill="none"
              stroke="var(--k-cover-line)"
              strokeWidth="1.3"
            />
            <path
              d="M-20,70 C160,15 300,90 470,34 C620,-15 760,55 920,10"
              fill="none"
              stroke="var(--k-cover-line)"
              strokeWidth="1"
            />
            <path
              d="M-20,115 C180,62 340,128 510,75 C670,25 790,92 920,54"
              fill="none"
              stroke="var(--k-cover-line)"
              strokeWidth="1"
            />
            <circle cx="810" cy="48" r="32" fill="none" stroke="var(--k-cover-line)" strokeWidth="1" />
            <circle cx="810" cy="48" r="18" fill="none" stroke="var(--k-cover-line)" strokeWidth="1" />
          </svg>
          <span className="absolute top-3.5 right-4 sm:right-5 text-[10px] font-bold tracking-[0.16em] uppercase text-[var(--k-cover-ink)] opacity-75">
            PERFIL DE BUSCA · KARREIRA
          </span>
        </div>

        <div className="px-5 sm:px-6 pb-5 -mt-10 relative flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-end gap-4 min-w-0">
            <span
              aria-hidden="true"
              className="w-18 h-18 sm:w-20 sm:h-20 rounded-2xl flex items-center justify-center k-display text-2xl font-extrabold bg-[var(--k-surface)] border-2 border-[var(--k-border-strong)] text-[var(--k-primary-bright)] shrink-0"
            >
              {initials}
            </span>
            <div className="pb-1 min-w-0">
              <h1 className="k-display text-xl font-extrabold text-[var(--k-ink)] truncate">
                {form.name || "Seu perfil"}
              </h1>
              <p className="text-xs text-[var(--k-ink-2)] truncate">
                {[form.targetRole, form.location].filter(Boolean).join(" · ") ||
                  "Defina seu cargo e região de busca"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <ResumeImportFlow
              geminiConfigured={geminiConfigured}
              trackNames={Object.fromEntries(tracks.map((t) => [t.id, t.name]))}
              current={form}
              onImport={onImport}
              autoOpenSeq={autoOpenImportSeq}
              onAutoOpenHandled={onAutoOpenImportHandled}
              onApply={(next) => setForm(appliedForm(form, next))}
              onApplyAndSearch={
                onSaveAndSearch
                  ? async (next) => {
                      const updated = appliedForm(form, next);
                      setForm(updated);
                      await onSaveAndSearch(toProfilePayload(profile, updated));
                    }
                  : undefined
              }
            />
          </div>
        </div>
      </header>

      {/* Dados básicos */}
      <section
        aria-label="Quem é você"
        className="k-panel rounded-2xl p-5 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-4"
      >
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)]">
          Nome
          <input
            className={inputCls}
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)]">
          Cargo que você busca
          <input
            className={inputCls}
            value={form.targetRole}
            onChange={(e) => set("targetRole", e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)]">
          Cidade
          <input
            className={inputCls}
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
            className={inputCls}
            value={form.skills}
            onChange={(e) => set("skills", e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)] md:col-span-2">
          Resumo
          <textarea
            rows={3}
            className={`${inputCls} resize-y`}
            value={form.summary}
            onChange={(e) => set("summary", e.target.value)}
          />
        </label>
        {(form.experience.length > 0 ||
          Object.keys(form.languages).length > 0 ||
          form.differentials.length > 0) && (
          <p className="md:col-span-2 m-0 text-xs text-[var(--k-ink-2)]">
            {[
              form.experience.length
                ? `${form.experience.length} ${form.experience.length === 1 ? "experiência" : "experiências"}`
                : "",
              ...Object.entries(form.languages).map(([k, v]) => `${k}: ${v}`),
              form.differentials.length
                ? `${form.differentials.length} ${form.differentials.length === 1 ? "diferencial" : "diferenciais"}`
                : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
      </section>

      {/* Áreas / Trilhas */}
      <section aria-labelledby="t-areas" className="k-panel rounded-2xl p-5 sm:p-6 space-y-3.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="t-areas" className="k-display text-base font-extrabold text-[var(--k-ink)] m-0">
            Quais áreas você busca?
          </h2>
          <span className="text-xs text-[var(--k-ink-muted)]">
            {form.tracks.length} de {tracks.length} escolhidas
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {tracks.map((t) => {
            const active = form.tracks.includes(t.id);
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleTrack(t.id)}
                className={`p-3.5 rounded-xl text-left cursor-pointer border transition-colors flex flex-col gap-1 ${
                  active
                    ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-ink)]"
                    : "bg-[var(--k-surface-2)] border-[var(--k-border)] text-[var(--k-ink-2)] hover:bg-[var(--k-surface-hover)]"
                }`}
              >
                <span className="flex items-center justify-between gap-2 text-xs font-bold">
                  <span>{t.name}</span>
                  {active && <Check size={14} className="text-[var(--k-primary-bright)] shrink-0" />}
                </span>
                <span className="text-[11px] text-[var(--k-ink-muted)] leading-snug">
                  {t.description}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Níveis e Modalidade */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section
          aria-labelledby="t-niveis"
          className="k-panel rounded-2xl p-5 sm:p-6 space-y-4"
        >
          <h2 id="t-niveis" className="k-display text-base font-extrabold text-[var(--k-ink)] m-0">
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
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer border transition-colors ${
                    active
                      ? "bg-[var(--k-primary)] border-transparent text-[var(--k-on-primary)]"
                      : "bg-[var(--k-surface-2)] border-[var(--k-border)] text-[var(--k-ink-2)] hover:border-[var(--k-border-strong)]"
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
              className={`${inputCls} w-28 mt-1`}
            />
          </label>
        </section>

        <section
          aria-labelledby="t-onde"
          className="k-panel rounded-2xl p-5 sm:p-6 space-y-3"
        >
          <h2 id="t-onde" className="k-display text-base font-extrabold text-[var(--k-ink)] m-0">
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
                className={inputCls}
                value={form.cities}
                onChange={(e) => set("cities", e.target.value)}
                placeholder="Ex.: Santos, São Vicente"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
              Estados dessas cidades
              <input
                className={inputCls}
                value={form.states}
                onChange={(e) => set("states", e.target.value)}
                placeholder="Ex.: SP"
              />
            </label>
          </div>
        </section>
      </div>

      {/* Barra de alterações ou status salvo */}
      {dirty ? (
        <div className="sticky bottom-20 md:bottom-4 z-20 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-[var(--k-cover-bg)] border border-[var(--k-border-strong)] shadow-lg">
          <span className="text-xs font-semibold text-[var(--k-cover-ink)]">
            Você mudou o perfil · vale para a próxima busca
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setForm(loaded)}
              className="px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border)] text-[var(--k-ink)]"
            >
              <RotateCcw size={13} aria-hidden="true" /> Desfazer
            </button>
            <button
              type="submit"
              disabled={saving}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                onSaveAndSearch
                  ? "bg-[var(--k-surface)] border border-[var(--k-border)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)]"
                  : "border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)]"
              }`}
            >
              <Save size={13} aria-hidden="true" /> {saving ? "Salvando..." : "Salvar perfil"}
            </button>
            {onSaveAndSearch && (
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  try {
                    await onSaveAndSearch(toProfilePayload(profile, form));
                  } finally {
                    setSaving(false);
                  }
                }}
                className="px-4 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)] disabled:opacity-60"
              >
                <Search size={13} aria-hidden="true" /> {saving ? "Salvando..." : "Salvar e buscar vagas"}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="k-panel rounded-2xl p-4 flex items-center gap-4">
          <img
            src={BRAND.capyWaving}
            alt=""
            className="w-14 h-14 object-contain shrink-0 select-none"
          />
          <span className="text-xs sm:text-sm text-[var(--k-ink-2)]">
            Tudo salvo. É com isso que a capivara escolhe as vagas para você.
          </span>
        </div>
      )}
    </motion.form>
  );
}
