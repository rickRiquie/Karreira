import { useEffect, useState, type FormEvent } from "react";
import { motion } from "framer-motion";
import { Briefcase, Compass, Cpu, MapPin, Save, Sliders } from "lucide-react";
import type { Profile, TrackInfo } from "../types";
import { defaultMaxYears, LEVEL_OPTIONS } from "../utils";
import { ToggleSwitch } from "./ui/ToggleSwitch";

interface ProfileViewProps {
  profile: Profile | null;
  tracks: TrackInfo[];
  onSave: (profile: Profile) => Promise<void>;
}

function ChipToggle({
  active,
  onClick,
  children,
  title,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={active}
      className="px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all"
      style={{
        backgroundColor: active ? "var(--accent-cobalt)" : "var(--bg-card)",
        color: active ? "#ffffff" : "var(--text-secondary)",
        border: active ? "1px solid var(--accent-cobalt)" : "1px solid var(--border-hairline)",
      }}
    >
      {children}
    </button>
  );
}

function splitComma(val: string): string[] {
  return val
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function ProfileView({ profile, tracks, onSave }: ProfileViewProps) {
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [targetRole, setTargetRole] = useState("");
  const [summary, setSummary] = useState("");
  const [skills, setSkills] = useState("");
  const [differentials, setDifferentials] = useState("");
  const [queries, setQueries] = useState("");
  const [minScore, setMinScore] = useState(25);
  const [maxYears, setMaxYears] = useState(2);
  const [selectedTracks, setSelectedTracks] = useState<string[]>(["backend-node"]);
  const [levels, setLevels] = useState<string[]>([]);
  const [cities, setCities] = useState("");
  const [states, setStates] = useState("");
  const [allowRemote, setAllowRemote] = useState(true);
  const [allowInternational, setAllowInternational] = useState(false);
  const [allowHybrid, setAllowHybrid] = useState(true);
  const [allowOnsite, setAllowOnsite] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setName(profile.name || "");
    setLocation(profile.location || "");
    setTargetRole(profile.target_role || "");
    setSummary(profile.summary || "");
    setSkills((profile.core_skills || []).join(", "));
    setDifferentials((profile.differentials || []).join(", "));
    const prefs = profile.preferences || {};
    setQueries((prefs.search_queries || []).join(", "));
    setMinScore(prefs.min_keyword_score ?? 25);
    setMaxYears(prefs.max_required_years ?? 2);
    setSelectedTracks(prefs.tracks?.length ? prefs.tracks : ["backend-node"]);
    setLevels(prefs.target_levels || []);
    setCities((prefs.allowed_local_cities || []).join(", "));
    setStates((prefs.allowed_local_states || []).join(", "));
    setAllowRemote(Boolean(prefs.allow_remote_brazil ?? true));
    setAllowInternational(Boolean(prefs.allow_remote_international ?? false));
    setAllowHybrid(Boolean(prefs.accept_hybrid_in_allowed_cities ?? true));
    setAllowOnsite(Boolean(prefs.accept_onsite_in_allowed_cities ?? true));
  }, [profile]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    try {
      // Campos do formato antigo saem: tracks/target_levels passam a valer
      const { exclude_seniority: _oldExclude, preferred_seniority: _oldPreferred, ...prevPrefs } =
        profile.preferences || {};
      await onSave({
        ...profile,
        name: name.trim(),
        location: location.trim(),
        target_role: targetRole.trim(),
        summary: summary.trim(),
        core_skills: splitComma(skills),
        differentials: splitComma(differentials),
        preferences: {
          ...prevPrefs,
          tracks: selectedTracks,
          target_levels: levels,
          max_required_years: Math.max(0, Number(maxYears) || 0),
          search_queries: splitComma(queries),
          min_keyword_score: Number(minScore || 25),
          allowed_local_cities: splitComma(cities),
          allowed_local_states: splitComma(states),
          allow_remote_brazil: allowRemote,
          allow_remote_international: allowInternational,
          accept_hybrid_in_allowed_cities: allowHybrid,
          accept_onsite_in_allowed_cities: allowOnsite,
        },
      });
    } finally {
      setSaving(false);
    }
  };

  const toggleTrack = (id: string) =>
    setSelectedTracks((prev) =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter((t) => t !== id) : prev) : [...prev, id]
    );
  // Ao mudar os níveis, o limite de anos volta ao padrão do nível mais alto (continua editável)
  const toggleLevel = (value: string) => {
    const next = levels.includes(value) ? levels.filter((l) => l !== value) : [...levels, value];
    setLevels(next);
    setMaxYears(defaultMaxYears(next));
  };

  const parsedSkills = splitComma(skills);
  const initials = (name || "KR")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("");

  return (
    <div className="max-w-4xl mx-auto pt-2 flex flex-col gap-6">
      {/* Live Profile Preview Card estilo LinkedIn */}
      <section className="glass-panel rounded-3xl overflow-hidden">
        <div
          className="h-28 w-full relative overflow-hidden"
          style={{
            background:
              "linear-gradient(125deg, var(--accent-emerald) 0%, #0ea5a3 45%, var(--accent-cobalt) 100%)",
          }}
        >
          <div className="hero-grid-pattern absolute inset-0 opacity-40" />
        </div>

        <div className="px-6 sm:px-8 pb-7">
          <div className="flex flex-wrap items-end justify-between gap-4 -mt-10 relative z-10">
            <div
              className="w-20 h-20 rounded-2xl flex items-center justify-center font-display font-extrabold text-2xl shadow-xl ring-4"
              style={{
                background: "linear-gradient(135deg, var(--accent-cobalt), var(--accent-emerald))",
                color: "#ffffff",
                // @ts-expect-error Tailwind ring color token
                "--tw-ring-color": "var(--bg-card)",
              }}
            >
              {initials || "KR"}
            </div>

            <span
              className="text-xs font-semibold px-3 py-1 rounded-full"
              style={{
                backgroundColor: "var(--accent-emerald-soft)",
                color: "var(--status-success)",
              }}
            >
              Pré-visualização em tempo real
            </span>
          </div>

          <div className="mt-4">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              {name || "Seu Nome Profissional"}
            </h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-sm">
              <span className="font-semibold" style={{ color: "var(--accent-emerald)" }}>
                {targetRole || "Cargo / Objetivo"}
              </span>
              {location && (
                <>
                  <span style={{ color: "var(--border-strong)" }}>•</span>
                  <span
                    className="inline-flex items-center gap-1"
                    style={{ color: "var(--text-muted)" }}
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    {location}
                  </span>
                </>
              )}
            </div>

            {parsedSkills.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-4">
                {parsedSkills.slice(0, 12).map((sk) => (
                  <span
                    key={sk}
                    className="text-xs font-semibold px-2.5 py-1 rounded-lg"
                    style={{
                      backgroundColor: "var(--bg-subtle)",
                      color: "var(--text-secondary)",
                      border: "1px solid var(--border-hairline)",
                    }}
                  >
                    {sk}
                  </span>
                ))}
                {parsedSkills.length > 12 && (
                  <span
                    className="text-xs font-semibold px-2.5 py-1 rounded-lg"
                    style={{ color: "var(--text-muted)" }}
                  >
                    +{parsedSkills.length - 12} mais
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        {/* Seção 1: Identidade & Resumo */}
        <div className="glass-panel rounded-3xl p-6 sm:p-8 flex flex-col gap-5">
          <div className="flex items-center gap-2.5">
            <span
              className="w-8 h-8 rounded-xl flex items-center justify-center"
              style={{
                backgroundColor: "var(--accent-cobalt-soft)",
                color: "var(--accent-link)",
              }}
            >
              <Briefcase className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-lg font-bold">Identidade & Objetivo</h2>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                Base utilizada pelas avaliações automáticas e pelo Gemini.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span style={{ color: "var(--text-secondary)" }}>Nome completo</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="input-modern rounded-xl px-3.5 py-2.5 text-sm"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span style={{ color: "var(--text-secondary)" }}>Localização base</span>
              <input
                type="text"
                required
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="input-modern rounded-xl px-3.5 py-2.5 text-sm"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1.5 text-sm font-medium">
            <span style={{ color: "var(--text-secondary)" }}>Cargo / Objetivo profissional</span>
            <input
              type="text"
              required
              value={targetRole}
              onChange={(e) => setTargetRole(e.target.value)}
              className="input-modern rounded-xl px-3.5 py-2.5 text-sm"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-sm font-medium">
            <span style={{ color: "var(--text-secondary)" }}>Resumo profissional</span>
            <textarea
              rows={4}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              className="input-modern rounded-xl px-3.5 py-2.5 text-sm resize-y"
            />
          </label>
        </div>

        {/* Seção 2: Competências & Diferenciais */}
        <div className="glass-panel rounded-3xl p-6 sm:p-8 flex flex-col gap-5">
          <div className="flex items-center gap-2.5">
            <span
              className="w-8 h-8 rounded-xl flex items-center justify-center"
              style={{
                backgroundColor: "var(--accent-emerald-soft)",
                color: "var(--status-success)",
              }}
            >
              <Cpu className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-lg font-bold">Stack & Diferenciais</h2>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                Separe os itens por vírgula para alimentar o score de compatibilidade.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span style={{ color: "var(--text-secondary)" }}>Competências principais</span>
              <textarea
                rows={4}
                value={skills}
                onChange={(e) => setSkills(e.target.value)}
                className="input-modern rounded-xl px-3.5 py-2.5 text-sm resize-y"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span style={{ color: "var(--text-secondary)" }}>Diferenciais</span>
              <textarea
                rows={4}
                value={differentials}
                onChange={(e) => setDifferentials(e.target.value)}
                className="input-modern rounded-xl px-3.5 py-2.5 text-sm resize-y"
              />
            </label>
          </div>
        </div>

        {/* Seção 3: Critérios & Modalidades */}
        <div className="glass-panel rounded-3xl p-6 sm:p-8 flex flex-col gap-6">
          <div className="flex items-center gap-2.5">
            <span
              className="w-8 h-8 rounded-xl flex items-center justify-center"
              style={{
                backgroundColor: "rgba(99, 102, 241, 0.14)",
                color: "var(--accent-indigo)",
              }}
            >
              <Sliders className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-lg font-bold">Critérios de Busca & Modalidades</h2>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                Defina áreas, níveis, locais, limites de experiência e formatos aceitos.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium" style={{ color: "var(--text-secondary)" }}>
              Áreas (trilhas) — escolha uma ou mais
            </span>
            <div className="flex flex-wrap gap-1.5">
              {tracks.map((t) => (
                <ChipToggle
                  key={t.id}
                  active={selectedTracks.includes(t.id)}
                  onClick={() => toggleTrack(t.id)}
                  title={t.description}
                >
                  {t.name}
                </ChipToggle>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium" style={{ color: "var(--text-secondary)" }}>
              Níveis buscados (nenhum marcado = todos)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {LEVEL_OPTIONS.map((lvl) => (
                <ChipToggle key={lvl.value} active={levels.includes(lvl.value)} onClick={() => toggleLevel(lvl.value)}>
                  {lvl.label}
                </ChipToggle>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span style={{ color: "var(--text-secondary)" }}>Cidades para híbrido/presencial (vírgula)</span>
              <input
                type="text"
                value={cities}
                onChange={(e) => setCities(e.target.value)}
                placeholder="Ex.: Recife, Olinda"
                className="input-modern rounded-xl px-3.5 py-2.5 text-sm"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span style={{ color: "var(--text-secondary)" }}>Estados dessas cidades (vírgula)</span>
              <input
                type="text"
                value={states}
                onChange={(e) => setStates(e.target.value)}
                placeholder="Ex.: PE"
                className="input-modern rounded-xl px-3.5 py-2.5 text-sm"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span style={{ color: "var(--text-secondary)" }}>Termos de busca (vírgula)</span>
              <input
                type="text"
                value={queries}
                onChange={(e) => setQueries(e.target.value)}
                className="input-modern rounded-xl px-3.5 py-2.5 text-sm"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span style={{ color: "var(--text-secondary)" }}>
                Score mínimo heurístico (0–100)
              </span>
              <input
                type="number"
                min={0}
                max={100}
                value={minScore}
                onChange={(e) => setMinScore(Number(e.target.value))}
                className="input-modern rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span style={{ color: "var(--text-secondary)" }}>Máximo de anos exigidos (0 = sem limite)</span>
              <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                Ajustado ao nível mais alto quando você muda os níveis.
              </span>
              <input
                type="number"
                min={0}
                max={20}
                value={maxYears}
                onChange={(e) => setMaxYears(Number(e.target.value))}
                className="input-modern rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div
              className="rounded-2xl p-4"
              style={{
                backgroundColor: "var(--bg-subtle)",
                border: "1px solid var(--border-hairline)",
              }}
            >
              <ToggleSwitch
                checked={allowRemote}
                onChange={setAllowRemote}
                label="Aceitar Remoto (Brasil)"
                description="Coleta vagas 100% remotas em todo o país"
              />
            </div>

            <div
              className="rounded-2xl p-4"
              style={{
                backgroundColor: "var(--bg-subtle)",
                border: "1px solid var(--border-hairline)",
              }}
            >
              <ToggleSwitch
                checked={allowHybrid}
                onChange={setAllowHybrid}
                label="Aceitar Híbrido nas cidades permitidas"
                description="Inclui vagas híbridas nas cidades informadas acima"
              />
            </div>

            <div
              className="rounded-2xl p-4"
              style={{
                backgroundColor: "var(--bg-subtle)",
                border: "1px solid var(--border-hairline)",
              }}
            >
              <ToggleSwitch
                checked={allowOnsite}
                onChange={setAllowOnsite}
                label="Aceitar Presencial nas cidades permitidas"
                description="Inclui vagas presenciais nas cidades informadas acima"
              />
            </div>

            <div
              className="rounded-2xl p-4"
              style={{
                backgroundColor: "var(--bg-subtle)",
                border: "1px solid var(--border-hairline)",
              }}
            >
              <ToggleSwitch
                checked={allowInternational}
                onChange={setAllowInternational}
                label="Aceitar remoto internacional"
                description="Vagas em inglês de empresas do exterior que contratam no Brasil"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="inline-flex items-center gap-1.5 text-xs" style={{ color: "var(--text-muted)" }}>
              <Compass className="w-3.5 h-3.5" />
              Alterações valem para as próximas varreduras e análises.
            </span>

            <motion.button
              type="submit"
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.96 }}
              disabled={saving}
              className="btn-shimmer inline-flex items-center gap-2 px-6 py-2.5 rounded-full text-sm font-bold cursor-pointer disabled:opacity-55"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? "Salvando..." : "Salvar perfil"}</span>
            </motion.button>
          </div>
        </div>
      </form>
    </div>
  );
}
