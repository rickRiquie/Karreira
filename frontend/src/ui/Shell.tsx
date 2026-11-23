import { motion } from "framer-motion";
import { Briefcase, Compass, Monitor, Moon, Plus, Search, SlidersHorizontal, Sun, UserRound } from "lucide-react";
import type { ThemeChoice } from "../theme";
import type { TabKey } from "../types";

const ITEMS: Array<{ key: TabKey; label: string; short: string; Icon: typeof Briefcase }> = [
  { key: "jobs", label: "Vagas", short: "Vagas", Icon: Briefcase },
  { key: "runs", label: "Radar", short: "Radar", Icon: Compass },
  { key: "profile", label: "Perfil", short: "Perfil", Icon: UserRound },
  { key: "settings", label: "Ajustes", short: "Ajustes", Icon: SlidersHorizontal },
];

const THEME_ICON = { light: Sun, dark: Moon, system: Monitor } as const;
const THEME_LABEL = { light: "Claro", dark: "Escuro", system: "Sistema" } as const;
const THEME_TITLE = { light: "Tema claro", dark: "Tema escuro", system: "Tema do sistema" } as const;

interface TopNavProps {
  active: TabKey;
  onNavigate: (tab: TabKey) => void;
  newCount: number;
  geminiOn: boolean;
  searchRunning: boolean;
  query: string;
  themeChoice: ThemeChoice;
  onToggleTheme: () => void;
  onOpenCommand: () => void;
  onStartSearch: () => void;
  onManual: () => void;
}

export function TopNav({
  active,
  onNavigate,
  newCount,
  geminiOn,
  searchRunning,
  query,
  themeChoice,
  onToggleTheme,
  onOpenCommand,
  onStartSearch,
  onManual,
}: TopNavProps) {
  const ThemeIcon = THEME_ICON[themeChoice];

  return (
    <header className="k-nav-glass sticky top-0 z-30">
      <div className="max-w-[1480px] mx-auto px-3 sm:px-6 h-[62px] flex items-center justify-between gap-2 sm:gap-3">
        {/* Marca (sem caixa arredondada e sem efeito de hover) + Command Bar */}
        <div className="flex items-center gap-2.5 sm:gap-4 flex-1 min-w-0">
          <button
            type="button"
            onClick={() => onNavigate("jobs")}
            className="flex items-center gap-2 shrink-0 cursor-pointer bg-transparent border-0 p-0"
          >
            <svg
              role="img"
              aria-label="Logo Karreira"
              viewBox="12 10 42 44"
              className="h-7 sm:h-8 w-auto shrink-0 select-none"
              fill="none"
            >
              <rect x="16" y="14" width="9.5" height="36" rx="2" fill="var(--k-ink)" />
              <path d="M27.5 29L40.5 14H50.5L32.5 34.5L27.5 29Z" fill="var(--k-primary-bright)" />
              <path d="M32.5 34.5L50.5 50H39.5L27.5 39.5L32.5 34.5Z" fill="var(--k-warm)" />
            </svg>
            <span className="k-display font-extrabold text-[16px] sm:text-[17px] tracking-[0.07em] text-[var(--k-ink)]">
              KARREIRA
            </span>
          </button>

          {/* Gatilho Command Bar desktop/tablet */}
          <button
            type="button"
            onClick={onOpenCommand}
            className="hidden sm:flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl text-xs max-w-[290px] w-full cursor-pointer transition-colors bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink-muted)] hover:border-[var(--k-border-strong)]"
          >
            <span className="flex items-center gap-2 truncate">
              <Search size={14} aria-hidden="true" className="shrink-0" />
              <span className="truncate">{query.trim() ? query : "Buscar vagas ou comandos..."}</span>
            </span>
            <kbd className="px-1.5 py-0.5 rounded font-mono text-[10px] shrink-0 hidden md:inline bg-[var(--k-surface)] border border-[var(--k-border)] text-[var(--k-ink-2)]">
              ⌘K
            </kbd>
          </button>
        </div>

        {/* Navegação central estilo LinkedIn (ícone empilhado acima do rótulo) */}
        <nav className="hidden md:flex items-stretch h-[62px] gap-1" aria-label="Navegação principal">
          {ITEMS.map(({ key, label, Icon }) => {
            const isActive = active === key;
            return (
              <button
                key={key}
                type="button"
                aria-current={isActive ? "page" : undefined}
                onClick={() => onNavigate(key)}
                className={`relative px-4 lg:px-5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer bg-transparent border-0 transition-colors ${
                  isActive
                    ? "text-[var(--k-ink)]"
                    : "text-[var(--k-ink-muted)] hover:text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)]"
                }`}
              >
                <span className="relative">
                  <Icon size={19} strokeWidth={1.9} aria-hidden="true" />
                  {key === "jobs" && newCount > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-bold flex items-center justify-center bg-[var(--k-primary)] text-[var(--k-on-primary)]">
                      {newCount}
                    </span>
                  )}
                  {key === "runs" && searchRunning && (
                    <span
                      className="k-pulse absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-[var(--k-warm)]"
                      aria-hidden="true"
                    />
                  )}
                </span>
                <span>{label}</span>
                {isActive && (
                  <motion.span
                    layoutId="nav-active-bar"
                    className="absolute bottom-0 left-3 right-3 h-[2.5px] rounded-t-full bg-[var(--k-primary-bright)]"
                    transition={{ type: "spring", stiffness: 460, damping: 34 }}
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Ações à direita */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenCommand}
            aria-label="Buscar vagas ou comandos"
            className="sm:hidden p-2 rounded-full cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink-2)]"
          >
            <Search size={16} aria-hidden="true" />
          </button>

          <div
            className="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-medium bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink-2)]"
            title={geminiOn ? "Gemini conectado" : "Sem chave Gemini (modo local)"}
          >
            <span className="relative flex h-2 w-2">
              {geminiOn && (
                <span className="k-pulse absolute inline-flex h-full w-full rounded-full bg-[var(--k-primary-bright)]" />
              )}
              <span
                className={`relative inline-flex rounded-full h-2 w-2 ${
                  geminiOn ? "bg-[var(--k-primary-bright)]" : "bg-[var(--k-ink-muted)]"
                }`}
              />
            </span>
            {geminiOn ? "Gemini ativo" : "Modo local"}
          </div>

          <button
            type="button"
            onClick={onManual}
            className="hidden lg:inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-semibold cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)] hover:border-[var(--k-border-strong)] transition-colors"
          >
            <Plus size={14} aria-hidden="true" /> Vaga manual
          </button>

          <button
            type="button"
            onClick={onStartSearch}
            disabled={searchRunning}
            className="px-3 sm:px-3.5 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)] disabled:opacity-65 transition-colors"
          >
            <Search size={14} aria-hidden="true" />
            <span className="hidden sm:inline">{searchRunning ? "Buscando..." : "Buscar vagas"}</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Alternar tema"
            title={THEME_TITLE[themeChoice]}
            className="p-2 sm:px-2.5 sm:py-2 rounded-full inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)] hover:border-[var(--k-border-strong)] transition-colors"
          >
            <ThemeIcon size={16} aria-hidden="true" />
            <span className="text-xs font-semibold hidden lg:inline">{THEME_LABEL[themeChoice]}</span>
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
      className="md:hidden fixed bottom-0 inset-x-0 z-30 k-nav-glass border-t border-[var(--k-border)] border-b-0 pb-[env(safe-area-inset-bottom)]"
      aria-label="Navegação no celular"
    >
      <div className="grid grid-cols-4 h-16">
        {ITEMS.map(({ key, short, Icon }) => {
          const isActive = active === key;
          return (
            <button
              key={key}
              type="button"
              aria-current={isActive ? "page" : undefined}
              onClick={() => onNavigate(key)}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold bg-transparent border-0 cursor-pointer transition-colors ${
                isActive ? "text-[var(--k-primary-bright)]" : "text-[var(--k-ink-muted)]"
              }`}
            >
              <span className="relative">
                <Icon size={18} aria-hidden="true" />
                {key === "jobs" && newCount > 0 && (
                  <span className="absolute -top-1 -right-2.5 min-w-[15px] h-[15px] px-1 rounded-full text-[9px] font-bold flex items-center justify-center bg-[var(--k-primary)] text-[var(--k-on-primary)]">
                    {newCount}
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
