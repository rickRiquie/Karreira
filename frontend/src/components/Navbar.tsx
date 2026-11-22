import type { RefObject } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Briefcase,
  History,
  Moon,
  Plus,
  Radar,
  Search,
  Sliders,
  Sun,
  UserCheck,
  X,
  Zap,
} from "lucide-react";
import type { HealthResponse, TabKey } from "../types";

interface NavbarProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  searchQuery: string;
  onSearchQueryChange: (val: string) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  newJobsCount: number;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  health: HealthResponse | null;
  searchRunning: boolean;
  onStartSearch: () => void;
  onOpenManual: () => void;
  onGoToSettings: () => void;
}

const NAV_ITEMS: Array<{
  key: TabKey;
  label: string;
  Icon: typeof Briefcase;
}> = [
  { key: "jobs", label: "Vagas", Icon: Briefcase },
  { key: "runs", label: "Histórico", Icon: History },
  { key: "profile", label: "Perfil", Icon: UserCheck },
  { key: "settings", label: "Configurações", Icon: Sliders },
];

export function Navbar({
  activeTab,
  onSelectTab,
  searchQuery,
  onSearchQueryChange,
  searchInputRef,
  newJobsCount,
  theme,
  onToggleTheme,
  health,
  searchRunning,
  onStartSearch,
  onOpenManual,
  onGoToSettings,
}: NavbarProps) {
  return (
    <header
      className="sticky top-0 z-30 glass-panel border-x-0 border-t-0"
      style={{
        backgroundColor: "var(--bg-nav)",
      }}
    >
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 h-[72px] flex items-center justify-between gap-3">
        {/* Esquerda: Marca + Busca global estilo LinkedIn/Glassdoor */}
        <div className="flex items-center gap-3.5 min-w-0">
          <button
            type="button"
            onClick={() => onSelectTab("jobs")}
            className="flex items-center gap-2.5 cursor-pointer shrink-0 group text-left"
          >
            <motion.span
              whileHover={{ rotate: -6, scale: 1.06 }}
              whileTap={{ scale: 0.95 }}
              transition={{ type: "spring", stiffness: 420, damping: 24 }}
              className="w-10 h-10 rounded-xl flex items-center justify-center shadow-md shrink-0"
              style={{
                background: "linear-gradient(135deg, var(--accent-emerald) 0%, #0a66c2 100%)",
                color: "#ffffff",
              }}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M6.5 4.5V19.5M6.5 12L15.5 4.5M10.2 9.2L17.5 19.5"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="17.5" cy="5.5" r="2" fill="#d2f801" />
              </svg>
            </motion.span>
            <div className="hidden sm:flex flex-col leading-none">
              <span className="font-display font-extrabold text-[18px] tracking-tight">
                Karreira
              </span>
              <span
                className="text-[10px] font-semibold uppercase tracking-[0.12em] mt-0.5"
                style={{ color: "var(--accent-emerald)" }}
              >
                AI Career Hub
              </span>
            </div>
          </button>

          {/* Barra de busca global (sempre visível em md+) */}
          <div className="relative hidden md:block w-60 lg:w-72 xl:w-80">
            <Search
              className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: "var(--text-muted)" }}
            />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => {
                onSearchQueryChange(e.target.value);
                if (activeTab !== "jobs") onSelectTab("jobs");
              }}
              placeholder="Buscar cargo, empresa ou stack..."
              className="input-modern w-full rounded-full pl-9 pr-16 py-2 text-sm"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => onSearchQueryChange("")}
                aria-label="Limpar busca"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full flex items-center justify-center cursor-pointer transition-colors"
                style={{
                  backgroundColor: "var(--bg-hover)",
                  color: "var(--text-muted)",
                }}
              >
                <X className="w-3 h-3" />
              </button>
            ) : (
              <kbd
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-mono-num font-semibold px-1.5 py-0.5 rounded-md hidden lg:inline-flex items-center"
                style={{
                  backgroundColor: "var(--bg-card)",
                  border: "1px solid var(--border-hairline)",
                  color: "var(--text-muted)",
                }}
              >
                ⌘K
              </kbd>
            )}
          </div>
        </div>

        {/* Centro: Navegação estilo LinkedIn com pílula deslizante */}
        <nav className="hidden lg:flex items-center gap-1 p-1 rounded-2xl" role="tablist">
          {NAV_ITEMS.map(({ key, label, Icon }) => {
            const active = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectTab(key)}
                className="relative px-3.5 py-2 rounded-xl text-sm font-semibold transition-colors cursor-pointer flex items-center gap-2"
                style={{
                  color: active ? "var(--text-primary)" : "var(--text-muted)",
                }}
              >
                {active && (
                  <motion.span
                    layoutId="nav-active-pill"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-xl"
                    style={{
                      backgroundColor: "var(--bg-card)",
                      border: "1px solid var(--border-hairline)",
                      boxShadow: "var(--shadow-card)",
                    }}
                  />
                )}
                <Icon
                  className="relative z-10 w-4 h-4 transition-colors"
                  style={{
                    color: active ? "var(--accent-emerald)" : "currentColor",
                  }}
                />
                <span className="relative z-10">{label}</span>
                {key === "jobs" && newJobsCount > 0 && (
                  <span
                    className="relative z-10 font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded-full leading-none"
                    style={{
                      backgroundColor: "var(--accent-emerald-soft)",
                      color: "var(--status-success)",
                    }}
                  >
                    {newJobsCount}
                  </span>
                )}
                {active && (
                  <motion.span
                    layoutId="nav-active-underline"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className="absolute left-3 right-3 -bottom-[11px] h-[2.5px] rounded-full"
                    style={{ backgroundColor: "var(--accent-emerald)" }}
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Direita: Status IA, Tema e Ações */}
        <div className="flex items-center gap-2 shrink-0">
          {health && (
            <button
              type="button"
              onClick={onGoToSettings}
              className="hidden xl:inline-flex items-center gap-2 text-xs font-semibold px-3 py-1.5 rounded-full cursor-pointer transition-all hover:scale-[1.02]"
              style={{
                backgroundColor: "var(--bg-card)",
                border: "1px solid var(--border-hairline)",
                color: "var(--text-secondary)",
              }}
              title={
                health.gemini_configured
                  ? `IA ativa: ${health.gemini_model} — clique para configurar`
                  : "Modo heurístico local — clique para configurar Gemini"
              }
            >
              <span className="relative flex h-2 w-2">
                {health.gemini_configured && (
                  <span
                    className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75"
                    style={{ backgroundColor: "var(--accent-emerald)" }}
                  />
                )}
                <span
                  className="relative inline-flex rounded-full h-2 w-2"
                  style={{
                    backgroundColor: health.gemini_configured
                      ? "var(--accent-emerald)"
                      : "var(--text-muted)",
                  }}
                />
              </span>
              <span className="max-w-[140px] truncate">
                {health.gemini_configured ? health.gemini_model : "IA offline"}
              </span>
            </button>
          )}

          <motion.button
            type="button"
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.92 }}
            onClick={onToggleTheme}
            aria-label="Alternar tema"
            title={theme === "light" ? "Ativar modo escuro" : "Ativar modo claro"}
            className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors overflow-hidden"
            style={{
              backgroundColor: "var(--bg-card)",
              border: "1px solid var(--border-hairline)",
              color: "var(--text-secondary)",
            }}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={theme}
                initial={{ opacity: 0, rotate: -45, scale: 0.7 }}
                animate={{ opacity: 1, rotate: 0, scale: 1 }}
                exit={{ opacity: 0, rotate: 45, scale: 0.7 }}
                transition={{ duration: 0.18 }}
                className="flex items-center justify-center"
              >
                {theme === "light" ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              </motion.span>
            </AnimatePresence>
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.96 }}
            onClick={onOpenManual}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-sm font-semibold cursor-pointer transition-colors"
            style={{
              backgroundColor: "var(--bg-card)",
              border: "1px solid var(--border-hairline)",
              color: "var(--text-primary)",
            }}
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Manual</span>
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.96 }}
            disabled={searchRunning}
            onClick={onStartSearch}
            className="btn-shimmer inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-bold cursor-pointer disabled:opacity-65"
          >
            {searchRunning ? (
              <Radar className="w-4 h-4 animate-spin" />
            ) : (
              <Zap className="w-4 h-4" />
            )}
            <span>{searchRunning ? "Buscando..." : "Buscar vagas"}</span>
          </motion.button>
        </div>
      </div>

      {/* Sub-navegação mobile */}
      <div
        className="flex lg:hidden items-center gap-1.5 px-4 py-2 overflow-x-auto clean-scroll"
        style={{ borderTop: "1px solid var(--border-hairline)" }}
      >
        {NAV_ITEMS.map(({ key, label, Icon }) => {
          const active = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelectTab(key)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors"
              style={{
                backgroundColor: active ? "var(--accent-emerald)" : "var(--bg-card)",
                color: active ? "var(--accent-emerald-ink)" : "var(--text-secondary)",
                border: active
                  ? "1px solid var(--accent-emerald)"
                  : "1px solid var(--border-hairline)",
              }}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
              {key === "jobs" && newJobsCount > 0 && (
                <span className="font-mono-num text-[10px] opacity-90">({newJobsCount})</span>
              )}
            </button>
          );
        })}
      </div>
    </header>
  );
}
