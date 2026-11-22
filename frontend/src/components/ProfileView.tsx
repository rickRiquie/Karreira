import { useEffect, useState, type FormEvent } from "react";
import { motion } from "framer-motion";
import { Briefcase, Compass, Cpu, MapPin, Save, Sliders } from "lucide-react";
import type { Profile, TrackInfo } from "../types";
import { defaultMaxYears, LEVEL_OPTIONS } from "../utils";
import { SpatialTilt } from "./ui/SpatialTilt";
import { ToggleSwitch } from "./ui/ToggleSwitch";

interface ProfileViewProps {
  profile: Profile | null;
  tracks: TrackInfo[];
  onSave: (profile: Profile) => Promise<void>;
}

type ProfileSectionTab = "all" | "identity" | "stack" | "tracks" | "rules";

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

const SECTION_TABS: Array<{ key: ProfileSectionTab; label: string }> = [
  { key: "all", label: "Tudo" },
  { key: "identity", label: "Identidade" },
  { key: "stack", label: "Stack" },
  { key: "tracks", label: "Trilhas & Níveis" },
  { key: "rules", label: "Locais & Regras" },
];

export function ProfileView({ profile, tracks, onSave }: ProfileViewProps) {
  const [sectionTab, setSectionTab] = useState<ProfileSectionTab>("all");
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

  const loadFrom = (profile: Profile) => {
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
  };

  const formSnapshot = JSON.stringify([
    name, location, targetRole, summary, skills, differentials, queries, minScore, maxYears,
    selectedTracks, levels, cities, states, allowRemote, allowInternational, allowHybrid, allowOnsite,
  ]);
  const [loadedSnapshot, setLoadedSnapshot] = useState<string | null>(null);
  const [pendingCapture, setPendingCapture] = useState(false);

  useEffect(() => {
    if (!profile) return;
    loadFrom(profile);
    setPendingCapture(true);
  }, [profile]);

  // Guarda o estado "como carregado" depois que os campos foram preenchidos
  useEffect(() => {
    if (pendingCapture) {
      setLoadedSnapshot(formSnapshot);
      setPendingCapture(false);
    }
  }, [pendingCapture, formSnapshot]);

  const dirty = loadedSnapshot !== null && formSnapshot !== loadedSnapshot;
  const handleUndo = () => {
    if (!profile) return;
    loadFrom(profile);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    try {
      // Campos do formato antigo saem: tracks/target_levels passam a valer
      const {
        exclude_seniority: _oldExclude,
        preferred_seniority: _oldPreferred,
        ...prevPrefs
      } = profile.preferences || {};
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
  const trackMap = Object.fromEntries(tracks.map((t) => [t.id, t.name]));
  const levelMap = Object.fromEntries(LEVEL_OPTIONS.map((l) => [l.value, l.label]));

  const showIdentity = sectionTab === "all" || sectionTab === "identity";
  const showStack = sectionTab === "all" || sectionTab === "stack";
  const showTracks = sectionTab === "all" || sectionTab === "tracks";
  const showRules = sectionTab === "all" || sectionTab === "rules";

  return (
    <div className="pt-1 flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">Seu perfil</h1>
          <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>
            Quem você é e o que procura: é isso que a capivara usa para escolher as vagas.
          </p>
          <button
            type="button"
            disabled
            title="Em breve"
            className="mt-3 min-h-[44px] px-4 rounded-xl text-sm font-bold cursor-not-allowed"
            style={{ border: "1px dashed #b9a88e", color: "var(--accent-indigo)", backgroundColor: "transparent" }}
          >
            Importar currículo (em breve)
          </button>
        </div>

        {/* Section Filter Bar */}
        <div
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-2xl"
          style={{
            backgroundColor: "var(--bg-subtle)",
            border: "1px solid var(--border-hairline)",
          }}
        >
          {SECTION_TABS.map((t) => {
            const active = sectionTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setSectionTab(t.key)}
                className="relative px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors"
                style={{
                  color: active ? "var(--text-primary)" : "var(--text-muted)",
                }}
              >
                {active && (
                  <motion.span
                    layoutId="profile-section-pill"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-xl"
                    style={{
                      backgroundColor: "var(--bg-card)",
                      boxShadow: "var(--shadow-card)",
                      border: "1px solid var(--border-hairline)",
                    }}
                  />
                )}
                <span className="relative z-10">{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2-Column Sticky Pass + Studio Sections */}
      <div className="grid grid-cols-1 xl:grid-cols-[340px_minmax(0,1fr)] gap-6 items-start">
        {/* Left Sticky Column: 3D Floating Candidate Pass */}
        <div className="xl:sticky xl:top-4">
          <SpatialTilt maxTilt={4} liftPx={4}>
            <aside className="glass-panel-strong rounded-3xl overflow-hidden">
              <div
                className="h-24 w-full relative overflow-hidden"
                style={{
                  background:
                    "linear-gradient(125deg, var(--accent-emerald) 0%, var(--accent-indigo) 52%, var(--accent-cobalt) 100%)",
                }}
              >
                <div className="hero-grid-pattern absolute inset-0 opacity-45" />
                <img
                  src={`${import.meta.env.BASE_URL}brand/mascot-front.png`}
                  alt="Mascote Karreira"
                  className="float-weightless absolute right-4 bottom-1 w-16 h-16 object-contain opacity-95"
                />
              </div>

              <div className="px-6 pb-6">
                <div className="flex items-end justify-between gap-3 -mt-9 relative z-10">
                  <div
                    className="w-18 h-18 rounded-2xl flex items-center justify-center font-display font-extrabold text-2xl shadow-lg ring-4"
                    style={{
                      background:
                        "linear-gradient(135deg, var(--accent-cobalt), var(--accent-emerald))",
                      color: "#ffffff",
                      // @ts-expect-error Tailwind ring color token
                      "--tw-ring-color": "var(--bg-card)",
                    }}
                  >
                    {initials || "KR"}
                  </div>
                  <span
                    className="text-[11px] font-bold px-2.5 py-1 rounded-full"
                    style={{
                      backgroundColor: "var(--accent-emerald-soft)",
                      color: "var(--status-success)",
                    }}
                  >
                    Passaporte ativo
                  </span>
                </div>

                <div className="mt-4">
                  <h2 className="text-xl font-extrabold leading-tight">
                    {name || "Seu Nome Profissional"}
                  </h2>
                  <p
                    className="text-sm font-semibold mt-1"
                    style={{ color: "var(--accent-emerald)" }}
                  >
                    {targetRole || "Cargo / Objetivo"}
                  </p>
                  {location && (
                    <p
                      className="inline-flex items-center gap-1 text-xs mt-1.5"
                      style={{ color: "var(--text-muted)" }}
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>{location}</span>
                    </p>
                  )}
                </div>

                {/* Live Selected Tracks & Levels */}
                <div
                  className="mt-4 pt-4 flex flex-col gap-3"
                  style={{ borderTop: "1px solid var(--border-hairline)" }}
                >
                  <div>
                    <span
                      className="text-[10px] font-bold uppercase tracking-wider"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Trilhas ativas
                    </span>
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {selectedTracks.map((id) => (
                        <span
                          key={id}
                          className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full"
                          style={{
                            backgroundColor: "var(--accent-cobalt-soft)",
                            color: "var(--accent-link)",
                          }}
                        >
                          {trackMap[id] || id}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div>
                    <span
                      className="text-[10px] font-bold uppercase tracking-wider"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Níveis alvo
                    </span>
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {levels.length > 0 ? (
                        levels.map((lvl) => (
                          <span
                            key={lvl}
                            className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full"
                            style={{
                              backgroundColor: "var(--accent-indigo-soft)",
                              color: "var(--accent-indigo)",
                            }}
                          >
                            {levelMap[lvl] || lvl}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                          Todos os níveis
                        </span>
                      )}
                    </div>
                  </div>

                  {parsedSkills.length > 0 && (
                    <div>
                      <span
                        className="text-[10px] font-bold uppercase tracking-wider"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Competências ({parsedSkills.length})
                      </span>
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {parsedSkills.slice(0, 10).map((sk) => (
                          <span
                            key={sk}
                            className="text-[11px] font-semibold px-2 py-0.5 rounded-md"
                            style={{
                              backgroundColor: "var(--bg-subtle)",
                              color: "var(--text-secondary)",
                            }}
                          >
                            {sk}
                          </span>
                        ))}
                        {parsedSkills.length > 10 && (
                          <span className="text-[11px] px-1.5 py-0.5" style={{ color: "var(--text-muted)" }}>
                            +{parsedSkills.length - 10}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <motion.button
                  type="submit"
                  form="profile-studio-form"
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.97 }}
                  disabled={saving}
                  className="btn-shimmer w-full mt-5 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-2xl text-sm font-bold cursor-pointer disabled:opacity-55"
                >
                  <Save className="w-4 h-4" />
                  <span>{saving ? "Salvando..." : "Salvar perfil"}</span>
                </motion.button>
              </div>
            </aside>
          </SpatialTilt>
        </div>

        {/* Right Column: Studio Section Cards */}
        <form
          id="profile-studio-form"
          onSubmit={handleSubmit}
          className="flex flex-col gap-5"
        >
          {/* Seção 1: Identidade & Resumo */}
          <div className={`glass-panel rounded-3xl p-6 sm:p-7 flex-col gap-5 ${showIdentity ? "flex" : "hidden"}`}>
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
          <div className={`glass-panel rounded-3xl p-6 sm:p-7 flex-col gap-5 ${showStack ? "flex" : "hidden"}`}>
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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

          {/* Seção 3: Trilhas & Níveis */}
          <div className={`glass-panel rounded-3xl p-6 sm:p-7 flex-col gap-5 ${showTracks ? "flex" : "hidden"}`}>
            <div className="flex items-center gap-2.5">
              <span
                className="w-8 h-8 rounded-xl flex items-center justify-center"
                style={{
                  backgroundColor: "var(--accent-indigo-soft)",
                  color: "var(--accent-indigo)",
                }}
              >
                <Compass className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-lg font-bold">Trilhas & Níveis</h2>
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                  Escolha as áreas de atuação e níveis desejados nas buscas.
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
                  <ChipToggle
                    key={lvl.value}
                    active={levels.includes(lvl.value)}
                    onClick={() => toggleLevel(lvl.value)}
                  >
                    {lvl.label}
                  </ChipToggle>
                ))}
              </div>
            </div>
          </div>

          {/* Seção 4: Locais & Regras */}
          <div className={`glass-panel rounded-3xl p-6 sm:p-7 flex-col gap-5 ${showRules ? "flex" : "hidden"}`}>
            <div className="flex items-center gap-2.5">
              <span
                className="w-8 h-8 rounded-xl flex items-center justify-center"
                style={{
                  backgroundColor: "var(--accent-cobalt-soft)",
                  color: "var(--accent-link)",
                }}
              >
                <Sliders className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-lg font-bold">Locais, Limites & Modalidades</h2>
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                  Configure cidades permitidas, termos de busca e regras de filtragem.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span style={{ color: "var(--text-secondary)" }}>
                  Cidades para híbrido/presencial (vírgula)
                </span>
                <input
                  type="text"
                  value={cities}
                  onChange={(e) => setCities(e.target.value)}
                  placeholder="Ex.: Recife, Olinda"
                  className="input-modern rounded-xl px-3.5 py-2.5 text-sm"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span style={{ color: "var(--text-secondary)" }}>
                  Estados dessas cidades (vírgula)
                </span>
                <input
                  type="text"
                  value={states}
                  onChange={(e) => setStates(e.target.value)}
                  placeholder="Ex.: PE"
                  className="input-modern rounded-xl px-3.5 py-2.5 text-sm"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
                <span style={{ color: "var(--text-secondary)" }}>
                  Máximo de anos exigidos (0 = sem limite)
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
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
                  description="Vagas em inglês que contratam no Brasil"
                />
              </div>
            </div>
          </div>

          {dirty && (
            <div
              className="sticky bottom-20 lg:bottom-4 z-20 flex flex-wrap items-center gap-3 px-4 py-3 rounded-2xl"
              style={{ backgroundColor: "#3d4d5a", color: "#f7f4ee" }}
            >
              <span className="flex-1 min-w-[200px] text-sm">Você mudou o perfil · vale para a próxima busca</span>
              <button
                type="button"
                onClick={handleUndo}
                className="min-h-[44px] px-4 rounded-xl text-sm font-semibold cursor-pointer"
                style={{ border: "1px solid #5e6d79" }}
              >
                Desfazer
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-5 rounded-xl text-sm font-extrabold cursor-pointer disabled:opacity-55"
                style={{ backgroundColor: "#e1a95f", color: "#2f3b45" }}
              >
                {saving ? "Salvando..." : "Salvar perfil"}
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <span className="text-xs" style={{ color: "var(--text-muted)" }}>
              Alterações valem para as próximas buscas e análises.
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
        </form>
      </div>
    </div>
  );
}
