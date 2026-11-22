import type { SearchRun } from "../types";
import { SOURCE_LABELS } from "../utils";

interface SearchProgressProps {
  running: boolean;
  sources: string[];
  lastRun: SearchRun | null;
  onBack: () => void;
}

/** Tela de busca: a capivara corre no lugar enquanto o chão desliza (a API ainda não informa o progresso por fonte). */
export function SearchProgress({ running, sources, lastRun, onBack }: SearchProgressProps) {
  if (!running && !lastRun) return null;
  const base = import.meta.env.BASE_URL;
  return (
    <section
      aria-label="Busca de vagas"
      className="rounded-3xl p-5 sm:p-7 flex flex-col gap-5"
      style={{ backgroundColor: "var(--bg-card)", border: "1px solid var(--border-hairline)" }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[220px]">
          <h2 className="text-2xl font-extrabold" style={{ color: "var(--text-primary)" }}>
            {running ? "A capivara saiu para buscar vagas" : "Última busca"}
          </h2>
          <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>
            {running
              ? "Pode continuar usando o painel: a busca segue e o menu avisa quando terminar."
              : "Veja o que a capivara trouxe na última volta."}
          </p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] px-4 rounded-2xl text-sm font-semibold cursor-pointer"
          style={{ border: "1px solid var(--border-hairline)", color: "var(--text-primary)" }}
        >
          ← Voltar às vagas
        </button>
      </div>

      {running && (
        <div className="relative h-40 overflow-hidden" aria-live="polite">
          <span className="search-ground absolute left-0 right-0 bottom-4 h-[3px]" />
          <span className="search-shadow absolute left-1/2 bottom-2 w-24 h-2.5 -ml-12 rounded-full" />
          <span className="mascot-disc absolute left-1/2 bottom-3 -ml-[72px] w-36 h-36 rounded-full flex items-end justify-center">
            <img
              src={`${base}brand/mascot-running.png`}
              alt="Capivara correndo com a pasta"
              role="img"
              className="search-trot w-32 h-32 object-contain"
            />
          </span>
        </div>
      )}

      {running && sources.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Fontes desta busca">
          {sources.map((src) => (
            <li
              key={src}
              className="px-3 py-1.5 rounded-full text-sm font-semibold"
              style={{ backgroundColor: "var(--bg-subtle)", color: "var(--text-secondary)" }}
            >
              {SOURCE_LABELS[src] || src}
            </li>
          ))}
        </ul>
      )}

      {!running && lastRun && (
        <p className="text-base" style={{ color: "var(--text-primary)" }}>
          <strong>{lastRun.total_fetched} vagas lidas</strong> · {lastRun.filtered_out} não combinavam ·{" "}
          <strong style={{ color: "var(--accent-emerald)" }}>{lastRun.new_jobs} novas para você</strong>
        </p>
      )}
    </section>
  );
}
