import type { JobStatus } from "../types";

/** Carimbo de andamento da candidatura ("Salva", "Aplicada"...). Vaga nova não tem carimbo. */
export const STAMP_LABELS: Record<JobStatus, string> = {
  nova: "",
  salva: "Salva",
  aplicada: "Aplicada",
  entrevista: "Entrevista",
  ignorada: "Ignorada",
};

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export function stampDate(value: string | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** Leve inclinação fixa por status, para parecer carimbado à mão (sempre a mesma). */
const TILT: Record<JobStatus, number> = { nova: 0, salva: -3, aplicada: -5, entrevista: -2, ignorada: 3 };

export function Stamp({
  status,
  date,
  size = "md",
  fresh = false,
  showNova = false,
}: {
  status: JobStatus;
  date?: string;
  size?: "sm" | "md";
  /** true quando o status acabou de mudar: o carimbo "cai" na ficha. */
  fresh?: boolean;
  /** true para exibir carimbo também no status "nova" (ex.: lista de vagas). */
  showNova?: boolean;
}) {
  const label = status === "nova" ? (showNova ? "Nova" : "") : STAMP_LABELS[status];
  if (!label) return null;
  const when = size === "md" ? stampDate(date) : "";

  return (
    <span
      aria-label={`Carimbo: ${label}`}
      data-status={status}
      className={`k-stamp k-stamp-${size} ${fresh ? "k-stamp-in" : ""}`}
      style={{ ["--k-stamp-tilt" as string]: `${TILT[status]}deg` }}
    >
      <span>{label}</span>
      {when && <span className="k-stamp-date">{when}</span>}
    </span>
  );
}
