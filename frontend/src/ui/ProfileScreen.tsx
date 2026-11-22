import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { Profile, TrackInfo } from "../types";
import { defaultMaxYears, LEVEL_OPTIONS } from "../utils";
import { BRAND } from "./brand";

function splitComma(v: string): string[] {
  return v.split(",").map((s) => s.trim()).filter(Boolean);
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
  };
}

function Switch({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="k-switch" onClick={() => onChange(!checked)}>
      <span className="k-switch-text">
        <strong>{label}</strong>
        <small>{hint}</small>
      </span>
      <span className="k-switch-track" aria-hidden="true">
        <span className="k-switch-knob" />
      </span>
    </button>
  );
}

export function ProfileScreen({ profile, tracks, onSave }: { profile: Profile | null; tracks: TrackInfo[]; onSave: (p: Profile) => Promise<void> }) {
  const loaded = useMemo(() => (profile ? fromProfile(profile) : null), [profile]);
  const [form, setForm] = useState<Form | null>(loaded);
  const [saving, setSaving] = useState(false);
  useEffect(() => setForm(loaded), [loaded]);

  if (!form || !profile || !loaded) {
    return <p className="k-muted">Carregando perfil...</p>;
  }
  const dirty = JSON.stringify(form) !== JSON.stringify(loaded);
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm({ ...form, [key]: value });

  const toggleTrack = (id: string) => {
    const has = form.tracks.includes(id);
    if (has && form.tracks.length === 1) return; // pelo menos uma área
    set("tracks", has ? form.tracks.filter((t) => t !== id) : [...form.tracks, id]);
  };
  const toggleLevel = (value: string) => {
    const next = form.levels.includes(value) ? form.levels.filter((l) => l !== value) : [...form.levels, value];
    setForm({ ...form, levels: next, maxYears: defaultMaxYears(next) });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { exclude_seniority: _a, preferred_seniority: _b, ...prev } = profile.preferences || {};
      await onSave({
        ...profile,
        name: form.name.trim(),
        location: form.location.trim(),
        target_role: form.targetRole.trim(),
        summary: form.summary.trim(),
        core_skills: splitComma(form.skills),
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
      });
    } finally {
      setSaving(false);
    }
  };

  const initials = form.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";

  return (
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 22, maxWidth: 1180 }}>
      <header className="k-card" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 18, padding: 22 }}>
        <span className="k-avatar" style={{ width: 64, height: 64, borderRadius: 18, fontSize: 22, background: "#3d4d5a", color: "#f2d4a8" }}>{initials}</span>
        <div style={{ flex: "1 1 260px" }}>
          <h1 style={{ fontSize: 24, fontWeight: 800 }}>{form.name || "Seu perfil"}</h1>
          <span className="k-muted">{[form.targetRole, form.location].filter(Boolean).join(" · ")}</span>
        </div>
        <button type="button" className="k-btn" disabled title="Em breve">
          Importar currículo (em breve)
        </button>
      </header>

      <section className="k-card" style={{ padding: 22, display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 16 }} aria-label="Quem é você">
        <label className="k-field">Nome<input className="k-input" value={form.name} onChange={(e) => set("name", e.target.value)} /></label>
        <label className="k-field">Cargo que você busca<input className="k-input" value={form.targetRole} onChange={(e) => set("targetRole", e.target.value)} /></label>
        <label className="k-field">Cidade<input className="k-input" value={form.location} onChange={(e) => set("location", e.target.value)} /></label>
        <label className="k-field">O que você já sabe<small>separe por vírgula</small><input className="k-input" value={form.skills} onChange={(e) => set("skills", e.target.value)} /></label>
        <label className="k-field" style={{ gridColumn: "1 / -1" }}>Resumo<textarea className="k-input" value={form.summary} onChange={(e) => set("summary", e.target.value)} /></label>
      </section>

      <section aria-labelledby="t-areas" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <h2 id="t-areas" style={{ fontSize: 19, fontWeight: 800 }}>
          Quais áreas você busca? <span className="k-muted" style={{ fontSize: 14, fontWeight: 400 }}>{form.tracks.length} de {tracks.length} escolhidas</span>
        </h2>
        <div className="k-tracks">
          {tracks.map((t) => (
            <button key={t.id} type="button" className="k-tile" aria-pressed={form.tracks.includes(t.id)} onClick={() => toggleTrack(t.id)}>
              <strong>{t.name}</strong>
              <span>{t.description}</span>
            </button>
          ))}
        </div>
      </section>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 20 }}>
        <section className="k-card" style={{ flex: "1 1 380px", padding: 22, display: "flex", flexDirection: "column", gap: 14 }} aria-labelledby="t-niveis">
          <h2 id="t-niveis" style={{ fontSize: 17, fontWeight: 800 }}>Em que nível?</h2>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }} role="group" aria-label="Níveis">
            {LEVEL_OPTIONS.map((l) => (
              <button key={l.value} type="button" className="k-level" aria-pressed={form.levels.includes(l.value)} onClick={() => toggleLevel(l.value)}>
                {l.label}
              </button>
            ))}
          </div>
          <label className="k-field">
            Máximo de anos de experiência exigidos
            <small>Ajustado ao nível mais alto quando você muda os níveis · 0 = sem limite</small>
            <input className="k-input" type="number" min={0} max={20} value={form.maxYears} onChange={(e) => set("maxYears", Number(e.target.value))} style={{ width: 100 }} />
          </label>
        </section>

        <section className="k-card" style={{ flex: "1 1 380px", padding: 22, display: "flex", flexDirection: "column", gap: 12 }} aria-labelledby="t-onde">
          <h2 id="t-onde" style={{ fontSize: 17, fontWeight: 800 }}>Onde você quer trabalhar?</h2>
          <Switch checked={form.remote} onChange={(v) => set("remote", v)} label="Remoto (Brasil)" hint="Vagas 100% remotas no país" />
          <Switch checked={form.international} onChange={(v) => set("international", v)} label="Remoto internacional" hint="Empresas de fora que contratam no Brasil" />
          <Switch checked={form.hybrid} onChange={(v) => set("hybrid", v)} label="Híbrido nas suas cidades" hint="Alguns dias no escritório" />
          <Switch checked={form.onsite} onChange={(v) => set("onsite", v)} label="Presencial nas suas cidades" hint="Todos os dias no escritório" />
          <label className="k-field">Suas cidades<small>separe por vírgula</small><input className="k-input" value={form.cities} onChange={(e) => set("cities", e.target.value)} placeholder="Ex.: Santos, São Vicente" /></label>
          <label className="k-field">Estados dessas cidades<input className="k-input" value={form.states} onChange={(e) => set("states", e.target.value)} placeholder="Ex.: SP" /></label>
        </section>
      </div>

      {dirty ? (
        <div className="k-savebar">
          <span style={{ flex: "1 1 240px" }}>Você mudou o perfil · vale para a próxima busca</span>
          <button type="button" className="k-btn small" style={{ background: "transparent", color: "#f7f4ee", borderColor: "#5e6d79" }} onClick={() => setForm(loaded)}>
            Desfazer
          </button>
          <button type="submit" className="k-btn small capy" disabled={saving}>
            {saving ? "Salvando..." : "Salvar perfil"}
          </button>
        </div>
      ) : (
        <div className="k-card" style={{ padding: 18, display: "flex", alignItems: "center", gap: 16 }}>
          <img src={BRAND.capyWaving} alt="" style={{ width: 72, height: 72, objectFit: "contain", mixBlendMode: "multiply" }} />
          <span className="k-muted">Tudo salvo. É com isso que a capivara escolhe as vagas para você.</span>
        </div>
      )}
    </form>
  );
}
