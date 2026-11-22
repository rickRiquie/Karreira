import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  Briefcase,
  Moon,
  Plus,
  Radar,
  Sliders,
  Sun,
  UserCheck,
  Zap,
} from "lucide-react";
import type { HealthResponse, Profile, TabKey } from "../types";
import { ScoreRing } from "./ui/ScoreRing";

const THEME_TITLES = {
  light: "Tema claro (clique para escuro)",
  dark: "Tema escuro (clique para seguir o sistema)",
  system: "Tema do sistema (clique para claro)",
} as const;

interface SidebarRailProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  newJobsCount: number;
  highMatchRatio: number;
  profile: Profile | null;
  health: HealthResponse | null;
  theme: "light" | "dark";
  themeChoice: "light" | "dark" | "system";
  onToggleTheme: () => void;
  searchRunning: boolean;
  onStartSearch: () => void;
  onOpenManual: () => void;
  onGoToSettings: () => void;
}

const RAIL_ITEMS: Array<{
  key: TabKey;
  label: string;
  mobileLabel: string;
  Icon: typeof Briefcase;
}> = [
  { key: "jobs", label: "Explorar Vagas", mobileLabel: "Vagas", Icon: Briefcase },
  { key: "runs", label: "Telemetria", mobileLabel: "Coletas", Icon: Activity },
  { key: "profile", label: "Estúdio de Perfil", mobileLabel: "Perfil", Icon: UserCheck },
  { key: "settings", label: "Central de IA", mobileLabel: "IA", Icon: Sliders },
];

export function SidebarRail({
  activeTab,
  onSelectTab,
  newJobsCount,
  highMatchRatio,
  profile,
  health,
  theme,
  themeChoice,
  onToggleTheme,
  searchRunning,
  onStartSearch,
  onOpenManual,
  onGoToSettings,
}: SidebarRailProps) {
  const activeTrackCount = profile?.preferences?.tracks?.length || 1;

  return (
    <>
      {/* Desktop Floating Spatial Rail */}
      <aside
        aria-label="Navegação principal"
        className="hidden lg:flex lg:flex-col lg:sticky lg:top-4 lg:w-[256px] lg:h-[calc(100vh-32px)] shrink-0 rounded-3xl glass-panel-strong p-4 justify-between gap-4 overflow-y-auto clean-scroll"
      >
        {/* Top: Brand Identity + Live Gemini Status */}
        <div className="flex flex-col gap-4">
          <button
            type="button"
            onClick={() => onSelectTab("jobs")}
            className="flex items-center gap-3 cursor-pointer text-left group p-1 rounded-2xl"
          >
            <motion.span
              whileHover={{ rotate: -6, scale: 1.08, y: -2 }}
              whileTap={{ scale: 0.94 }}
              transition={{ type: "spring", stiffness: 420, damping: 22 }}
              className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 overflow-hidden p-1.5 shadow-sm"
              style={{
                background:
                  "linear-gradient(145deg, rgba(249, 231, 168, 0.58) 0%, var(--bg-card) 100%)",
                border: "1px solid var(--border-hairline)",
              }}
            >
              <img
                src={`${import.meta.env.BASE_URL}brand/mascot-running.png`}
                alt="Mascote Karreira"
                className="w-full h-full object-contain"
              />
            </motion.span>
            <div className="flex flex-col leading-none min-w-0">
              <span
                className="font-display font-extrabold text-[18px] tracking-[0.05em]"
                style={{ color: "var(--text-primary)" }}
              >
                KARREIRA
              </span>
              <span
                className="text-[10px] font-bold uppercase tracking-[0.12em] mt-1"
                style={{ color: "var(--accent-emerald)" }}
              >
                Estúdio de Carreira
              </span>
            </div>
          </button>

          {health && (
            <button
              type="button"
              onClick={onGoToSettings}
              className="w-full flex items-center justify-between gap-2 text-xs font-semibold px-3 py-2 rounded-xl cursor-pointer transition-all hover:scale-[1.01]"
              style={{
                backgroundColor: "var(--bg-subtle)",
                border: "1px solid var(--border-hairline)",
                color: "var(--text-secondary)",
              }}
              title={
                health.gemini_configured
                  ? `IA ativa: ${health.gemini_model}`
                  : "Modo heurístico — clique para configurar"
              }
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className="relative flex h-2 w-2 shrink-0">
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
                <span className="truncate">
                  {health.gemini_configured ? health.gemini_model : "IA offline"}
                </span>
              </span>
              <span
                className="text-[10px] font-bold uppercase"
                style={{ color: "var(--accent-emerald)" }}
              >
                {health.gemini_configured ? "Ativa" : "Config"}
              </span>
            </button>
          )}

          {/* Vertical Nav Stack */}
          <nav className="flex flex-col gap-1.5 pt-1" role="tablist" aria-orientation="vertical">
            {RAIL_ITEMS.map(({ key, label, Icon }) => {
              const active = activeTab === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectTab(key)}
                  className="relative w-full px-3.5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer flex items-center justify-between gap-2 transition-colors text-left"
                  style={{
                    color: active ? "var(--text-primary)" : "var(--text-secondary)",
                  }}
                >
                  {active && (
                    <motion.span
                      layoutId="rail-active"
                      transition={{ type: "spring", stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-xl"
                      style={{
                        backgroundColor: "var(--bg-card)",
                        border: "1px solid var(--border-strong)",
                        boxShadow: "var(--shadow-card)",
                      }}
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                    <Icon
                      className="w-4 h-4 shrink-0"
                      style={{
                        color: active ? "var(--accent-emerald)" : "var(--text-muted)",
                      }}
                    />
                    <span className="truncate">{label}</span>
                  </span>
                  {key === "jobs" && newJobsCount > 0 && (
                    <span
                      className="relative z-10 font-mono-num text-[11px] font-bold px-2 py-0.5 rounded-full leading-none"
                      style={{
                        backgroundColor: "var(--accent-emerald-soft)",
                        color: "var(--status-success)",
                      }}
                    >
                      {newJobsCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom: Career Snapshot + Action Dock */}
        <div className="flex flex-col gap-3">
          {/* Persistent Career Snapshot Card */}
          <button
            type="button"
            onClick={() => onSelectTab("profile")}
            className="w-full rounded-2xl p-3 text-left cursor-pointer transition-transform hover:scale-[1.01]"
            style={{
              backgroundColor: "var(--bg-subtle)",
              border: "1px solid var(--border-hairline)",
            }}
          >
            <div className="flex items-center justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <p
                  className="text-xs font-bold truncate"
                  style={{ color: "var(--text-primary)" }}
                >
                  {profile?.name || "Seu Perfil"}
                </p>
                <p
                  className="text-[11px] truncate mt-0.5"
                  style={{ color: "var(--text-muted)" }}
                >
                  {profile?.target_role || "Objetivo profissional"}
                </p>
                <span
                  className="inline-flex items-center mt-2 text-[10px] font-bold px-2 py-0.5 rounded-full"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    color: "var(--accent-link)",
                    border: "1px solid var(--border-hairline)",
                  }}
                >
                  {activeTrackCount} {activeTrackCount === 1 ? "trilha ativa" : "trilhas ativas"}
                </span>
              </div>
              <ScoreRing
                score={highMatchRatio}
                size="sm"
                showGlow={highMatchRatio >= 50}
              />
            </div>
          </button>

          {/* Action Dock */}
          <motion.button
            type="button"
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.97 }}
            disabled={searchRunning}
            onClick={onStartSearch}
            className="btn-shimmer w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl text-sm font-bold cursor-pointer disabled:opacity-65"
          >
            {searchRunning ? (
              <Radar className="w-4 h-4 animate-spin" />
            ) : (
              <Zap className="w-4 h-4" />
            )}
            <span>{searchRunning ? "Varredura ativa..." : "Buscar vagas"}</span>
          </motion.button>

          <div className="flex items-center gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={onOpenManual}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors"
              style={{
                backgroundColor: "var(--bg-card)",
                border: "1px solid var(--border-hairline)",
                color: "var(--text-primary)",
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Manual</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={onToggleTheme}
              aria-label="Alternar tema"
              title={THEME_TITLES[themeChoice]}
              className="w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer transition-colors overflow-hidden shrink-0"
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
                  transition={{ duration: 0.16 }}
                  className="flex items-center justify-center"
                >
                  {theme === "light" ? (
                    <Moon className="w-4 h-4" />
                  ) : (
                    <Sun className="w-4 h-4" />
                  )}
                </motion.span>
              </AnimatePresence>
            </motion.button>
          </div>
        </div>
      </aside>

      {/* Mobile Top Strip */}
      <header className="lg:hidden w-full glass-panel rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onSelectTab("jobs")}
          className="flex items-center gap-2 cursor-pointer"
        >
          <span
            className="w-9 h-9 rounded-xl flex items-center justify-center overflow-hidden p-1"
            style={{
              background:
                "linear-gradient(145deg, rgba(249, 231, 168, 0.55) 0%, var(--bg-card) 100%)",
              border: "1px solid var(--border-hairline)",
            }}
          >
            <img
              src={`${import.meta.env.BASE_URL}brand/mascot-running.png`}
              alt="Mascote Karreira"
              className="w-full h-full object-contain"
            />
          </span>
          <span className="font-display font-extrabold text-base tracking-[0.04em]">
            KARREIRA
          </span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Alternar tema"
            className="w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer"
            style={{
              backgroundColor: "var(--bg-card)",
              border: "1px solid var(--border-hairline)",
              color: "var(--text-secondary)",
            }}
          >
            {theme === "light" ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>

          <button
            type="button"
            disabled={searchRunning}
            onClick={onStartSearch}
            className="btn-shimmer inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-65"
          >
            {searchRunning ? (
              <Radar className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Zap className="w-3.5 h-3.5" />
            )}
            <span>{searchRunning ? "Buscando" : "Buscar"}</span>
          </button>
        </div>
      </header>

      {/* Mobile Floating Glass Bottom Dock */}
      <nav
        aria-label="Navegação mobile"
        className="lg:hidden fixed bottom-3 inset-x-3 z-40 rounded-2xl glass-panel-strong px-2 py-1.5 flex items-center justify-around gap-1"
      >
        {RAIL_ITEMS.map(({ key, mobileLabel, Icon }) => {
          const active = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelectTab(key)}
              className="relative flex-1 py-1.5 px-2 rounded-xl flex flex-col items-center gap-0.5 text-[11px] font-semibold cursor-pointer"
              style={{
                color: active ? "var(--text-primary)" : "var(--text-muted)",
              }}
            >
              {active && (
                <motion.span
                  layoutId="mobile-dock-active"
                  transition={{ type: "spring", stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-xl"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    border: "1px solid var(--border-hairline)",
                  }}
                />
              )}
              <span className="relative z-10 flex items-center">
                <Icon
                  className="w-4 h-4"
                  style={{ color: active ? "var(--accent-emerald)" : "currentColor" }}
                />
              </span>
              <span className="relative z-10 truncate">{mobileLabel}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={onOpenManual}
          className="py-1.5 px-3 rounded-xl flex flex-col items-center gap-0.5 text-[11px] font-bold cursor-pointer"
          style={{
            backgroundColor: "var(--accent-emerald-soft)",
            color: "var(--status-success)",
          }}
        >
          <Plus className="w-4 h-4" />
          <span>Manual</span>
        </button>
      </nav>
    </>
  );
}
