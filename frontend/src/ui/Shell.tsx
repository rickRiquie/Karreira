import {
  Briefcase,
  Compass,
  Cpu,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  TriangleAlert,
  UserRound,
} from "lucide-react";
import { useState } from "react";
import type { ThemeChoice } from "../theme";
import type { Profile, Stats, TabKey } from "../types";
import { shortcutKeyLabel } from "../utils";

const ITEMS: Array<{ key: TabKey; label: string; short: string; Icon: typeof Briefcase }> = [
  { key: "jobs", label: "Vagas", short: "Vagas", Icon: Briefcase },
  { key: "runs", label: "Radar", short: "Radar", Icon: Compass },
  { key: "profile", label: "Perfil", short: "Perfil", Icon: UserRound },
  { key: "settings", label: "Ajustes", short: "Ajustes", Icon: SlidersHorizontal },
];

const THEME_ICON = { light: Sun, dark: Moon, system: Monitor } as const;
const THEME_LABEL = { light: "Claro", dark: "Escuro", system: "Sistema" } as const;

const SIDEBAR_STORAGE_KEY = "karreira_sidebar_collapsed";

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function LogoMark({ className = "h-7 w-auto" }: { className?: string }) {
  return (
    <svg
      role="img"
      aria-label="Logo Karreira"
      viewBox="12 10 42 44"
      className={`${className} shrink-0 select-none`}
      fill="none"
    >
      <rect x="16" y="14" width="9.5" height="36" rx="2" fill="var(--k-ink)" />
      <path d="M27.5 29L40.5 14H50.5L32.5 34.5L27.5 29Z" fill="var(--k-primary-bright)" />
      <path d="M32.5 34.5L50.5 50H39.5L27.5 39.5L32.5 34.5Z" fill="var(--k-ink-muted)" />
    </svg>
  );
}

export interface ShellNavProps {
  active: TabKey;
  onNavigate: (tab: TabKey) => void;
  newCount: number;
  geminiOn: boolean;
  /** Rótulo do provedor de IA ativo (health.ai_label). Sem ele, vale o comportamento antigo via geminiOn. */
  aiLabel?: string;
  /** Provedor escolhido em Ajustes mas indisponível (ex.: "Codex"): o selo mostra "IA: Codex · indisponível". */
  aiUnavailableName?: string;
  searchRunning: boolean;
  query: string;
  themeChoice: ThemeChoice;
  onToggleTheme: () => void;
  onOpenCommand: () => void;
  onStartSearch: () => void;
  onManual: () => void;
  profile?: Profile | null;
  stats?: Stats | null;
}

/** Selo de IA: usa o rótulo do provedor ativo quando vier; senão Gemini/Local pelo estado da chave. */
function resolveAiBadge(geminiOn: boolean, aiLabel?: string, aiUnavailableName?: string) {
  const name = aiLabel?.trim() || (geminiOn ? "Gemini" : "Local");
  const on = name.toLowerCase() !== "local";
  const unavailable = !on && Boolean(aiUnavailableName?.trim());
  const fullName = unavailable ? `${aiUnavailableName!.trim()} · indisponível` : name;
  return {
    name: fullName,
    /* Nome curto para a topbar do celular: sem o complemento entre parênteses. */
    shortName: (unavailable ? aiUnavailableName!.trim() : name).split(" (")[0] || fullName,
    on,
    unavailable,
  };
}

export function AppSidebar({
  active,
  onNavigate,
  newCount,
  geminiOn,
  aiLabel,
  aiUnavailableName,
  searchRunning,
  query,
  themeChoice,
  onToggleTheme,
  onOpenCommand,
  onStartSearch,
  onManual,
  profile,
  stats,
}: ShellNavProps) {
  const ai = resolveAiBadge(geminiOn, aiLabel, aiUnavailableName);
  const [collapsed, setCollapsed] = useState<boolean>(readCollapsed);
  const ThemeIcon = THEME_ICON[themeChoice];
  const shortcut = shortcutKeyLabel();

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignora bloqueio de localStorage
      }
      return next;
    });
  };

  const totalJobs = stats?.total ?? 0;
  const advancedCount = (stats?.by_status?.aplicada ?? 0) + (stats?.by_status?.entrevista ?? 0);
  const profileTitle = profile?.name?.trim() || "Seu perfil";
  const profileSub = profile?.target_role?.trim() || "Configure área e nível";

  return (
    <aside
      aria-label="Barra lateral"
      className={`hidden lg:flex flex-col shrink-0 sticky top-0 h-dvh border-r k-rail-surface select-none transition-[width] duration-200 ease-out ${
        collapsed ? "w-[4.5rem]" : "w-[15rem]"
      }`}
    >
      {/* Topo: Marca + Recolher */}
      <div
        className={`h-15 flex items-center border-b border-[var(--k-border-subtle)] ${
          collapsed ? "justify-center px-2" : "justify-between gap-2 px-3.5"
        }`}
      >
        <button
          type="button"
          onClick={() => onNavigate("jobs")}
          title="Ir para Vagas"
          className="flex items-center gap-2.5 cursor-pointer bg-transparent border-0 p-1 rounded-lg min-w-0"
        >
          <LogoMark className="h-7 w-auto" />
          {!collapsed && (
            <span className="font-extrabold text-[0.9375rem] tracking-[0.06em] text-[var(--k-ink)] truncate">
              KARREIRA
            </span>
          )}
        </button>

        {!collapsed && (
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label="Recolher barra lateral"
            title="Recolher barra lateral"
            className="k-press min-w-8 min-h-8 rounded-lg inline-flex items-center justify-center cursor-pointer bg-transparent border border-transparent text-[var(--k-ink-muted)] hover:text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)]"
          >
            <PanelLeftClose size={16} strokeWidth={1.85} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Ação Primária + Busca/Comandos */}
      <div className={collapsed ? "px-2 py-3 space-y-2 flex flex-col items-center" : "p-3 space-y-2"}>
        <button
          type="button"
          onClick={onStartSearch}
          disabled={searchRunning}
          aria-label={collapsed ? (searchRunning ? "Busca em andamento" : "Buscar vagas") : undefined}
          title={searchRunning ? "Busca em andamento" : "Buscar vagas"}
          className={`k-press rounded-full text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)] disabled:opacity-65 ${
            collapsed ? "w-10 h-10 mx-auto px-0" : "w-full min-h-10 px-3.5"
          }`}
        >
          <Search size={15} strokeWidth={1.9} aria-hidden="true" />
          {!collapsed && <span>{searchRunning ? "Buscando..." : "Buscar vagas"}</span>}
        </button>

        <button
          type="button"
          onClick={onOpenCommand}
          aria-label="Buscar vagas ou comandos"
          title={`Buscar vagas ou comandos (${shortcut})`}
          className={`k-press rounded-xl text-xs flex items-center cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink-muted)] hover:text-[var(--k-ink)] hover:border-[var(--k-border-strong)] ${
            collapsed ? "w-10 h-10 mx-auto justify-center px-0" : "w-full min-h-9 justify-between gap-2 px-3"
          }`}
        >
          <span className="flex items-center gap-2 min-w-0 truncate">
            <Search size={14} strokeWidth={1.85} aria-hidden="true" className="shrink-0" />
            {!collapsed && (
              <span className="truncate">{query.trim() ? query : "Buscar ou comando..."}</span>
            )}
          </span>
          {!collapsed && (
            <kbd className="k-mono px-1.5 py-0.5 rounded text-[0.625rem] font-semibold shrink-0 bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)] text-[var(--k-ink-2)]">
              {shortcut}
            </kbd>
          )}
        </button>
      </div>

      {/* Navegação Principal */}
      <nav
        aria-label="Navegação principal"
        className={collapsed ? "px-2 py-1 space-y-1 flex-1 flex flex-col items-center" : "px-2.5 py-1 space-y-1 flex-1"}
      >
        {ITEMS.map(({ key, label, Icon }) => {
          const isActive = active === key;
          return (
            <button
              key={key}
              type="button"
              aria-current={isActive ? "page" : undefined}
              aria-label={collapsed ? (key === "jobs" && newCount > 0 ? `${label} (${newCount} novas)` : label) : undefined}
              title={collapsed ? label : undefined}
              onClick={() => onNavigate(key)}
              className={`k-press rounded-xl text-[0.8125rem] flex items-center cursor-pointer border transition-colors ${
                collapsed ? "w-10 h-10 mx-auto justify-center px-0" : "w-full min-h-10 justify-between px-3"
              } ${
                isActive
                  ? "bg-[var(--k-surface-2)] border-[var(--k-border)] text-[var(--k-ink)] font-semibold"
                  : "bg-transparent border-transparent text-[var(--k-ink-2)] hover:text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)] font-medium"
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span className="relative inline-flex">
                  <Icon
                    size={18}
                    strokeWidth={1.85}
                    aria-hidden="true"
                    className={isActive ? "text-[var(--k-primary-text)]" : ""}
                  />
                  {key === "runs" && searchRunning && (
                    <span
                      className="k-pulse absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[var(--k-warm)]"
                      aria-hidden="true"
                    />
                  )}
                </span>
                {!collapsed && <span className="truncate">{label}</span>}
              </span>

              {!collapsed && key === "jobs" && newCount > 0 && (
                <span className="k-mono px-1.5 py-0.5 rounded-full text-[0.6875rem] font-bold bg-[var(--k-primary-soft)] text-[var(--k-primary-text)]">
                  {newCount}
                </span>
              )}
              {collapsed && key === "jobs" && newCount > 0 && (
                <span className="sr-only">{newCount} novas</span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Rodapé Operacional da Sidebar */}
      <div
        className={
          collapsed
            ? "px-2 py-3 border-t border-[var(--k-border-subtle)] space-y-2 flex flex-col items-center"
            : "p-3 border-t border-[var(--k-border-subtle)] space-y-2.5"
        }
      >
        {!collapsed && (
          <div className="px-2.5 py-2 rounded-xl bg-[var(--k-surface)] border border-[var(--k-border-subtle)]">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-[var(--k-ink)] m-0 truncate">{profileTitle}</p>
              <span className="k-mono text-[0.6875rem] font-semibold text-[var(--k-primary-text)] shrink-0">
                {advancedCount}/{totalJobs}
              </span>
            </div>
            <p className="text-[0.6875rem] text-[var(--k-ink-muted)] m-0 mt-0.5 truncate">{profileSub}</p>
          </div>
        )}

        <button
          type="button"
          onClick={() => onNavigate("settings")}
          aria-label={
            collapsed
              ? ai.on || ai.unavailable
                ? `IA: ${ai.name} — abrir configurações`
                : "Modo local — abrir configurações"
              : undefined
          }
          title={
            ai.on
              ? `IA ativa: ${ai.name} — abrir configurações`
              : ai.unavailable
                ? `IA: ${ai.name} — abrir configurações para ver o motivo`
                : "Modo local ativo — escolher uma IA opcional"
          }
          className={`k-press rounded-xl text-xs font-semibold flex items-center cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-subtle)] text-[var(--k-ink-2)] hover:text-[var(--k-ink)] hover:border-[var(--k-border-control)] ${
            collapsed ? "w-10 h-10 mx-auto justify-center px-0" : "w-full min-h-9 justify-between px-3"
          }`}
        >
          <span className="flex items-center gap-2 truncate">
            {ai.on ? (
              <Sparkles size={14} strokeWidth={1.85} className="text-[var(--k-primary-text)] shrink-0" aria-hidden="true" />
            ) : (
              <Cpu size={14} strokeWidth={1.85} className="text-[var(--k-info)] shrink-0" aria-hidden="true" />
            )}
            {!collapsed && (
              <span className="truncate">{ai.on || ai.unavailable ? `IA: ${ai.name}` : "Modo local"}</span>
            )}
          </span>
          {!collapsed && (
            <span
              aria-hidden="true"
              className={`w-2 h-2 rounded-full shrink-0 ${
                ai.on
                  ? "bg-[var(--k-primary-bright)]"
                  : ai.unavailable
                    ? "bg-[var(--k-ink-muted)]"
                    : "bg-[var(--k-info)]"
              }`}
            />
          )}
        </button>

        <div className={`flex items-center ${collapsed ? "flex-col gap-2" : "gap-1.5"}`}>
          <button
            type="button"
            onClick={onManual}
            aria-label="Adicionar vaga manual"
            title="Adicionar vaga manual"
            className={`k-press rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)] ${
              collapsed ? "w-10 h-10 mx-auto px-0" : "flex-1 min-h-9 px-2.5"
            }`}
          >
            <Plus size={14} strokeWidth={1.9} aria-hidden="true" />
            {!collapsed && <span className="truncate">Vaga manual</span>}
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={`Alternar tema (atual: ${THEME_LABEL[themeChoice]})`}
            title={`Tema: ${THEME_LABEL[themeChoice]} (clique para alternar)`}
            className={`k-press rounded-xl inline-flex items-center justify-center cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink-2)] hover:text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)] ${
              collapsed ? "w-10 h-10 mx-auto px-0" : "min-w-9 min-h-9 px-2.5"
            }`}
          >
            <ThemeIcon size={15} strokeWidth={1.85} aria-hidden="true" />
          </button>

          {collapsed && (
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label="Expandir barra lateral"
              title="Expandir barra lateral"
              className="k-press w-10 h-10 mx-auto rounded-xl inline-flex items-center justify-center cursor-pointer bg-transparent border border-transparent text-[var(--k-ink-muted)] hover:text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)]"
            >
              <PanelLeftOpen size={16} strokeWidth={1.85} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}

export function TopNav({
  active,
  onNavigate,
  newCount,
  geminiOn,
  aiLabel,
  aiUnavailableName,
  searchRunning,
  themeChoice,
  onToggleTheme,
  onOpenCommand,
  onStartSearch,
  onManual,
}: ShellNavProps) {
  const ai = resolveAiBadge(geminiOn, aiLabel, aiUnavailableName);
  const ThemeIcon = THEME_ICON[themeChoice];

  return (
    <header className="lg:hidden sticky top-0 z-30 border-b k-rail-surface">
      <div className="px-3 sm:px-5 h-14 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => onNavigate("jobs")}
            className="flex items-center gap-2 shrink-0 cursor-pointer bg-transparent border-0 p-1 min-h-11"
          >
            <LogoMark className="h-6 sm:h-7 w-auto" />
            {/* No celular a marca fica só no símbolo, para caber o status da IA sem rolagem lateral. */}
            <span className="hidden sm:inline font-extrabold text-[0.9375rem] tracking-[0.06em] text-[var(--k-ink)]">
              KARREIRA
            </span>
            <span className="sr-only sm:hidden">Karreira</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate("settings")}
            aria-label={ai.on || ai.unavailable ? `Status da IA: ${ai.name}` : "Status da IA: Modo local"}
            title={ai.on || ai.unavailable ? `IA: ${ai.name}` : "Modo local"}
            data-topnav-ai={ai.on ? "on" : ai.unavailable ? "unavailable" : "local"}
            className="k-press inline-flex items-center gap-1.5 min-w-0 max-w-[9rem] sm:max-w-none min-h-11 sm:min-h-8 px-2.5 py-1 rounded-full text-[0.6875rem] font-semibold cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-subtle)] text-[var(--k-ink-2)]"
          >
            {ai.on ? (
              <Sparkles size={12} strokeWidth={1.85} className="text-[var(--k-primary-text)] shrink-0" aria-hidden="true" />
            ) : ai.unavailable ? (
              <TriangleAlert size={12} strokeWidth={2} className="text-[var(--k-ink-2)] shrink-0" aria-hidden="true" />
            ) : (
              <Cpu size={12} strokeWidth={1.85} className="text-[var(--k-info)] shrink-0" aria-hidden="true" />
            )}
            {/* Celular: nome curto ("Codex", "Gemini"); o nome completo fica no aria-label e no title. */}
            <span aria-hidden="true" className="sm:hidden truncate">
              {ai.on || ai.unavailable ? ai.shortName : "Local"}
            </span>
            <span aria-hidden="true" className="hidden sm:inline truncate">
              {ai.on || ai.unavailable ? ai.name : "Local"}
            </span>
          </button>
        </div>

        {/* Navegação inline em tablets (768px - 1023px) */}
        <nav className="hidden md:flex items-center gap-1" aria-label="Navegação tablet">
          {ITEMS.map(({ key, label, Icon }) => {
            const isActive = active === key;
            return (
              <button
                key={key}
                type="button"
                aria-current={isActive ? "page" : undefined}
                onClick={() => onNavigate(key)}
                className={`k-press min-h-10 px-3 rounded-xl text-xs inline-flex items-center gap-1.5 cursor-pointer border ${
                  isActive
                    ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-ink)] font-bold"
                    : "bg-transparent border-transparent text-[var(--k-ink-2)] hover:text-[var(--k-ink)] font-medium"
                }`}
              >
                <Icon size={15} strokeWidth={1.85} aria-hidden="true" />
                <span>{label}</span>
                {key === "jobs" && newCount > 0 && (
                  <span className="k-mono px-1.5 py-0.2 rounded-full text-[0.625rem] font-bold bg-[var(--k-primary)] text-[var(--k-on-primary)]">
                    {newCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenCommand}
            aria-label="Buscar vagas ou comandos"
            className="k-press min-w-11 min-h-11 rounded-full inline-flex items-center justify-center cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink-2)]"
          >
            <Search size={17} strokeWidth={1.85} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onManual}
            aria-label="Adicionar vaga manual"
            title="Adicionar vaga manual"
            className="k-press min-w-11 min-h-11 rounded-full inline-flex items-center justify-center cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink)]"
          >
            <Plus size={17} strokeWidth={1.9} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={`Alternar tema (atual: ${THEME_LABEL[themeChoice]})`}
            className="k-press min-w-11 min-h-11 rounded-full inline-flex items-center justify-center cursor-pointer bg-[var(--k-surface)] border border-[var(--k-border-control)] text-[var(--k-ink-2)]"
          >
            <ThemeIcon size={17} strokeWidth={1.85} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onStartSearch}
            disabled={searchRunning}
            aria-label={searchRunning ? "Buscando vagas" : "Buscar vagas"}
            className="k-press min-h-11 px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)] disabled:opacity-65"
          >
            <Search size={15} strokeWidth={1.9} aria-hidden="true" />
            <span className="hidden sm:inline">{searchRunning ? "Buscando..." : "Buscar"}</span>
          </button>
        </div>
      </div>
    </header>
  );
}

export function BottomNav({
  active,
  onNavigate,
  newCount = 0,
  searchRunning = false,
}: {
  active: TabKey;
  onNavigate: (tab: TabKey) => void;
  newCount?: number;
  searchRunning?: boolean;
}) {
  return (
    <nav
      className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t k-rail-surface pb-[env(safe-area-inset-bottom)]"
      aria-label="Navegação no celular"
    >
      <div className="grid grid-cols-4 h-15">
        {ITEMS.map(({ key, short, Icon }) => {
          const isActive = active === key;
          return (
            <button
              key={key}
              type="button"
              aria-current={isActive ? "page" : undefined}
              onClick={() => onNavigate(key)}
              className={`k-press relative min-h-11 flex flex-col items-center justify-center gap-0.5 text-[0.6875rem] bg-transparent border-0 cursor-pointer transition-colors ${
                isActive ? "text-[var(--k-primary-text)] font-bold" : "text-[var(--k-ink-muted)] font-medium"
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                <Icon size={19} strokeWidth={isActive ? 2.1 : 1.85} aria-hidden="true" />
                {key === "jobs" && newCount > 0 && (
                  <span className="k-mono absolute -top-1.5 left-3.5 min-w-[16px] h-4 px-1 rounded-full text-[0.625rem] leading-none font-bold flex items-center justify-center bg-[var(--k-primary)] text-[var(--k-on-primary)] ring-2 ring-[var(--k-rail)]">
                    {newCount > 99 ? "99+" : newCount}
                  </span>
                )}
                {key === "runs" && searchRunning && (
                  <span className="k-pulse absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-[var(--k-warm)]" />
                )}
              </span>
              <span>{short}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
