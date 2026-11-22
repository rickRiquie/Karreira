import { RefreshCw } from "lucide-react";
import type { SearchRun } from "../types";
import { formatRelativeDate, SOURCE_LABELS } from "../utils";
import { BRAND } from "./brand";

interface SearchScreenProps {
  running: boolean;
  sources: string[];
  runs: SearchRun[];
  onBack: () => void;
  onRefresh: () => void;
}

/** A API ainda não informa o progresso por fonte: a tela mostra as fontes escolhidas e o resultado no fim. */
export function SearchScreen({ running, sources, runs, onBack, onRefresh }: SearchScreenProps) {
  const last = runs[0] ?? null;
  return (
    <>
      <div className="k-topbar">
        <button type="button" className="k-btn" onClick={onBack}>
          ← Voltar às vagas
        </button>
        <div style={{ flex: "1 1 300px" }}>
          <h1 style={{ fontSize: 26, fontWeight: 800 }}>{running ? "A capivara saiu para buscar vagas" : "Histórico de buscas"}</h1>
          <p className="k-muted" style={{ margin: "4px 0 0" }}>
            {running ? "Pode voltar às vagas: a busca continua e você recebe um aviso quando terminar." : "O que cada busca trouxe para você."}
          </p>
        </div>
        <button type="button" className="k-btn small" onClick={onRefresh}>
          <RefreshCw size={16} aria-hidden="true" /> Atualizar
        </button>
      </div>

      {running && (
        <section className="k-card" style={{ padding: "24px 28px", display: "flex", flexDirection: "column", gap: 18 }} aria-label="Busca em andamento" aria-live="polite">
          <div className="k-race">
            <span className="k-ground" />
            <span className="k-shadow" />
            <img className="k-runner" src={BRAND.capyRunning} alt="Capivara correndo com a pasta" />
          </div>
          {sources.length > 0 && (
            <ul className="k-sources" aria-label="Fontes desta busca">
              {sources.map((s) => (
                <li key={s} className="k-source">
                  <span className="k-dot off" />
                  <span style={{ flex: 1, fontWeight: 600 }}>{SOURCE_LABELS[s] || s}</span>
                  <span className="k-muted" style={{ fontSize: 14 }}>procurando</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {!running && last && (
        <section className="k-card" style={{ padding: "20px 24px" }} aria-label="Última busca">
          <p style={{ margin: 0, fontSize: 16 }}>
            Última busca {formatRelativeDate(last.finished_at || last.started_at)}: <strong>{last.total_fetched} vagas lidas</strong> · {last.filtered_out} não combinavam ·{" "}
            <strong style={{ color: "var(--primary-text)" }}>{last.new_jobs} novas para você</strong>
          </p>
        </section>
      )}

      <section className="k-card" aria-label="Buscas anteriores" style={{ overflow: "hidden" }}>
        <h2 style={{ fontSize: 17, fontWeight: 800, padding: "18px 18px 12px" }}>Buscas anteriores</h2>
        {runs.length === 0 ? (
          <div className="k-empty">
            <img src={BRAND.capyWaving} alt="" className="k-breathe" />
            <p className="k-muted" style={{ margin: 0 }}>Nenhuma busca feita ainda.</p>
          </div>
        ) : (
          runs.map((r) => (
            <div key={r.id} className="k-run">
              <span>
                <strong style={{ fontSize: 15 }}>{formatRelativeDate(r.started_at)}</strong>
                <br />
                <span className="k-muted">{r.sources.map((s) => SOURCE_LABELS[s] || s).join(", ")}</span>
              </span>
              <span><strong>{r.total_fetched}</strong> lidas</span>
              <span><strong style={{ color: "var(--primary-text)" }}>{r.new_jobs}</strong> novas</span>
              <span><strong>{r.ai_analyzed}</strong> pela IA</span>
            </div>
          ))
        )}
      </section>
    </>
  );
}
