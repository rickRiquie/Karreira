import type { RefObject } from "react";
import { motion } from "framer-motion";
import { Columns3, LayoutGrid, PanelLeft, Plus, Search, X } from "lucide-react";
import type { TabKey } from "../types";

export type JobsViewMode = "grid" | "kanban" | "split";

interface CommandBarProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  searchQuery: string;
  onSearchQueryChange: (val: string) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  viewMode: JobsViewMode;
  onViewModeChange: (mode: JobsViewMode) => void;
  onOpenManual: () => void;
}

const VIEW_MODES: Array<{
  key: JobsViewMode;
  label: string;
  Icon: typeof LayoutGrid;
}> = [
  { key: "grid", label: "Grade", Icon: LayoutGrid },
  { key: "kanban", label: "Quadro", Icon: Columns3 },
  { key: "split", label: "Foco", Icon: PanelLeft },
];

export function CommandBar({
  activeTab,
  onSelectTab,
  searchQuery,
  onSearchQueryChange,
  searchInputRef,
  viewMode,
  onViewModeChange,
  onOpenManual,
}: CommandBarProps) {
  return (
    <div className="glass-panel rounded-2xl p-2.5 sm:px-3.5 sm:py-2.5 flex flex-wrap items-center justify-between gap-3">
      {/* Spotlight Search Input */}
      <div className="relative flex-1 min-w-[210px]">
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
          placeholder="Buscar cargo, empresa, stack ou cidade..."
          className="input-modern w-full rounded-xl pl-10 pr-16 py-2 text-sm"
          style={{ backgroundColor: "var(--bg-card)" }}
        />
        {searchQuery ? (
          <button
            type="button"
            onClick={() => onSearchQueryChange("")}
            aria-label="Limpar busca"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full flex items-center justify-center cursor-pointer"
            style={{
              backgroundColor: "var(--bg-subtle)",
              color: "var(--text-muted)",
            }}
          >
            <X className="w-3 h-3" />
          </button>
        ) : (
          <kbd
            className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono-num font-semibold px-1.5 py-0.5 rounded-md hidden sm:inline-flex items-center"
            style={{
              backgroundColor: "var(--bg-subtle)",
              border: "1px solid var(--border-hairline)",
              color: "var(--text-muted)",
            }}
          >
            ⌘K
          </kbd>
        )}
      </div>

      {/* Right Controls: 3-Mode View Switcher + Quick Manual */}
      <div className="flex items-center gap-2 shrink-0">
        {activeTab === "jobs" && (
          <div
            className="inline-flex items-center gap-1 p-1 rounded-xl"
            style={{
              backgroundColor: "var(--bg-subtle)",
              border: "1px solid var(--border-hairline)",
            }}
            role="group"
            aria-label="Modo de visualização"
          >
            {VIEW_MODES.map(({ key, label, Icon }) => {
              const active = viewMode === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onViewModeChange(key)}
                  aria-pressed={active}
                  className="relative inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors"
                  style={{
                    color: active ? "var(--text-primary)" : "var(--text-muted)",
                  }}
                >
                  {active && (
                    <motion.span
                      layoutId="view-mode-pill"
                      transition={{ type: "spring", stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-lg"
                      style={{
                        backgroundColor: "var(--bg-card)",
                        boxShadow: "var(--shadow-card)",
                        border: "1px solid var(--border-hairline)",
                      }}
                    />
                  )}
                  <Icon
                    className="relative z-10 w-3.5 h-3.5"
                    style={{
                      color: active ? "var(--accent-emerald)" : "currentColor",
                    }}
                  />
                  <span className="relative z-10">{label}</span>
                </button>
              );
            })}
          </div>
        )}

        <motion.button
          type="button"
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.96 }}
          onClick={onOpenManual}
          className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold cursor-pointer"
          style={{
            backgroundColor: "var(--bg-card)",
            border: "1px solid var(--border-hairline)",
            color: "var(--text-primary)",
          }}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Adicionar vaga</span>
        </motion.button>
      </div>
    </div>
  );
}
