import { Search } from "lucide-react";
import type { RefObject } from "react";
import type { Job, Profile, Stats, TrackInfo } from "../types";
import { formatRelativeDate, modalityLabel, SENIORITY_LABELS } from "../utils";
import { avatarFor, BRAND } from "./brand";
import { JobDetail } from "./JobDetail";
import { ScoreRing } from "./ScoreRing";
import type { KarreiraState } from "../useKarreira";

const STATUS_TABS: Array<{ value: string; label: string; key: keyof Stats["by_status"] | "" }> = [
  { value: "", label: "Todas", key: "" },
  { value: "nova", label: "Novas", key: "nova" },
  { value: "salva", label: "Salvas", key: "salva" },
  { value: "aplicada", label: "Aplicadas", key: "aplicada" },
  { value: "entrevista", label: "Entrevista", key: "entrevista" },
];

function greeting(now = new Date()): string {
  const h = now.getHours();
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

export function JobRow({ job, selected, index, trackName, onSelect }: { job: Job; selected: boolean; index: number; trackName?: string; onSelect: (id: number) => void }) {
  const avatar = avatarFor(job.company);
  const level = job.seniority && job.seniority !== "nao_informado" ? SENIORITY_LABELS[job.seniority] || job.seniority : "";
  const salary = job.salary?.trim();
  const place = modalityLabel(job.modality, job.location);
  return (
    <button
      type="button"
      className="k-job k-rise"
      aria-current={selected ? "true" : undefined}
      onClick={() => onSelect(job.id)}
      style={{ animationDelay: `${Math.min(index, 12) * 40}ms` }}
    >
      <span className="k-avatar" style={{ background: avatar.bg, color: avatar.fg }} aria-hidden="true">
        {avatar.initials}
      </span>
      <span className="k-job-main">
        <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <span className="k-job-title">{job.title}</span>
          {job.status === "nova" && <span className="k-chip new">nova</span>}
        </span>
        <span className="k-muted" style={{ fontSize: 14 }}>
          {[job.company, place !== "Não informado" ? place : ""].filter(Boolean).join(" · ")}
        </span>
        <span className="k-chips">
          {trackName && <span className="k-chip track">{trackName}</span>}
          {level && <span className="k-chip">{level}</span>}
          {salary && <span className="k-chip money">{salary}</span>}
        </span>
      </span>
      <span className="k-score">
        <ScoreRing score={job.match_score} />
        {formatRelativeDate(job.published_at || job.created_at)}
      </span>
    </button>
  );
}

interface JobsScreenProps {
  k: KarreiraState;
  profile: Profile | null;
  tracks: TrackInfo[];
  searchRef: RefObject<HTMLInputElement | null>;
}

export function JobsScreen({ k, profile, searchRef }: JobsScreenProps) {
  const stats = k.stats;
  const newCount = stats?.by_status?.nova ?? 0;
  const firstName = (profile?.name || "").split(/\s+/)[0];
  const inProcess = (stats?.by_status?.aplicada ?? 0) + (stats?.by_status?.entrevista ?? 0);
  const profileTracks = k.trackOptions;

  return (
    <>
      <div className="k-topbar">
        <label className="k-search">
          <Search size={18} aria-hidden="true" color="var(--text-2)" />
          <span className="sr-only">Buscar vagas</span>
          <input
            ref={searchRef}
            type="search"
            value={k.query}
            onChange={(e) => k.setQuery(e.target.value)}
            placeholder="Cargo, empresa, tecnologia ou cidade"
          />
          <kbd className="k-kbd k-desktop-only">Ctrl K</kbd>
        </label>
        <button type="button" className="k-btn primary" style={{ marginLeft: "auto" }} onClick={k.handleStartSearch} disabled={k.searchRunning}>
          <Search size={18} aria-hidden="true" /> {k.searchRunning ? "Buscando..." : "Buscar vagas agora"}
        </button>
      </div>

      <section className="k-card k-welcome" aria-label="Boas-vindas">
        <div className="k-welcome-text">
          <div>
            <p className="k-muted" style={{ margin: 0, fontSize: 14 }}>
              {new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}
            </p>
            <h1>
              {greeting()}
              {firstName ? `, ${firstName}` : ""}! {newCount > 0 ? `Saíram ${newCount} ${newCount === 1 ? "vaga nova" : "vagas novas"}.` : "Vamos buscar vagas?"}
            </h1>
          </div>
          <p className="k-mobile-only" style={{ margin: 0, fontWeight: 700, color: "var(--primary-text)" }}>
            {stats?.high_match ?? 0} combinam muito com você
          </p>
          <div className="k-stats">
            <button type="button" className="k-stat" onClick={() => k.setActiveStatus("")}>
              <span>No seu radar</span>
              <strong>{stats?.total ?? 0}</strong>
            </button>
            <button type="button" className="k-stat hl" onClick={() => k.setMinScore(k.minScore === 75 ? 0 : 75)}>
              <span>Combinam muito</span>
              <strong>{stats?.high_match ?? 0}</strong>
            </button>
            <button type="button" className="k-stat" onClick={() => k.setActiveStatus("aplicada")}>
              <span>Em processo</span>
              <strong>{inProcess}</strong>
            </button>
            <div className="k-stat" style={{ cursor: "default" }}>
              <span>Lidas pela IA</span>
              <strong>{stats?.gemini_analyzed ?? 0}</strong>
            </div>
          </div>
        </div>
        <span className="k-mascot-wrap">
          <img className="k-mascot k-breathe" src={BRAND.capyWaving} alt="Capivara de terno acenando" />
        </span>
      </section>

      <section className="k-filters" aria-label="Filtros">
        <div className="k-tabs" role="tablist" aria-label="Status">
          {STATUS_TABS.map((t) => (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={k.activeStatus === t.value}
              className="k-tab"
              onClick={() => k.setActiveStatus(t.value)}
            >
              {t.label} {t.key ? stats?.by_status?.[t.key] ?? 0 : stats?.total ?? 0}
            </button>
          ))}
        </div>
        {profileTracks.length > 1 &&
          profileTracks.map((t) => (
            <button key={t.id} type="button" className="k-pill" aria-pressed={k.track === t.id} onClick={() => k.setTrack(k.track === t.id ? "" : t.id)}>
              {t.name}
            </button>
          ))}
        <button type="button" className="k-pill" aria-pressed={k.modality === "remoto"} onClick={() => k.setModality(k.modality === "remoto" ? "" : "remoto")}>
          Remoto
        </button>
        <button type="button" className="k-pill" aria-pressed={k.minScore === 75} onClick={() => k.setMinScore(k.minScore === 75 ? 0 : 75)}>
          Nota ≥ 75
        </button>
        <label style={{ marginLeft: "auto" }}>
          <span className="sr-only">Ordenar</span>
          <select className="k-input" style={{ minHeight: 38, width: "auto" }} value={k.sort} onChange={(e) => k.setSort(e.target.value)}>
            <option value="score">Mais compatíveis primeiro</option>
            <option value="recent">Mais recentes</option>
            <option value="published">Data de publicação</option>
          </select>
        </label>
      </section>

      {k.jobs.length === 0 ? (
        <section className="k-card k-empty" aria-label="Nenhuma vaga">
          <img src={BRAND.capyWaving} alt="Capivara de terno acenando" className="k-breathe" />
          <h2 style={{ fontSize: 20 }}>Nenhuma vaga por aqui ainda</h2>
          <p className="k-muted" style={{ margin: 0 }}>
            Peça para a capivara buscar vagas no seu perfil ou ajuste os filtros.
          </p>
          <button type="button" className="k-btn primary" onClick={k.handleStartSearch} disabled={k.searchRunning}>
            Buscar vagas agora
          </button>
        </section>
      ) : (
        <div className="k-split">
          <section className="k-list" aria-label="Lista de vagas">
            {k.jobs.map((job, i) => (
              <JobRow
                key={job.id}
                job={job}
                index={i}
                selected={job.id === k.selectedJobId}
                trackName={job.track ? k.trackNames[job.track] : undefined}
                onSelect={k.handleSelectJob}
              />
            ))}
          </section>
          {k.selectedJob && (
            <JobDetail
              job={k.selectedJob}
              trackName={k.selectedJob.track ? k.trackNames[k.selectedJob.track] : undefined}
              analyzing={k.analyzingJobId === k.selectedJob.id}
              feedback={k.detailFeedback}
              onChangeStatus={k.handleChangeJobStatus}
              onSaveNotes={k.handleSaveNotes}
              onAnalyze={k.handleAnalyzeAi}
              onDelete={k.handleDeleteJob}
              open={k.detailOpen}
              onClose={() => k.setDetailOpen(false)}
            />
          )}
        </div>
      )}
    </>
  );
}
