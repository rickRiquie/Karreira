import { Briefcase, History, Moon, Monitor, Plus, SlidersHorizontal, Sun, UserRound } from "lucide-react";
import type { TabKey } from "../types";
import type { ThemeChoice } from "../theme";
import { BRAND } from "./brand";

const ITEMS: Array<{ key: TabKey; label: string; short: string; Icon: typeof Briefcase }> = [
  { key: "jobs", label: "Vagas", short: "Vagas", Icon: Briefcase },
  { key: "profile", label: "Perfil", short: "Perfil", Icon: UserRound },
  { key: "runs", label: "Histórico", short: "Histórico", Icon: History },
  { key: "settings", label: "Configurações", short: "Ajustes", Icon: SlidersHorizontal },
];

const THEME_ICON = { light: Sun, dark: Moon, system: Monitor } as const;
const THEME_LABEL = { light: "Tema claro", dark: "Tema escuro", system: "Tema do sistema" } as const;

interface SidebarProps {
  active: TabKey;
  onNavigate: (tab: TabKey) => void;
  newCount: number;
  geminiOn: boolean;
  summary: string;
  themeChoice: ThemeChoice;
  onToggleTheme: () => void;
  onManual: () => void;
}

export function Sidebar({ active, onNavigate, newCount, geminiOn, summary, themeChoice, onToggleTheme, onManual }: SidebarProps) {
  const ThemeIcon = THEME_ICON[themeChoice];
  return (
    <aside className="k-sidebar" aria-label="Menu lateral">
      <div className="k-brand">
        <img src={BRAND.logo} alt="" />
        <span>KARREIRA</span>
      </div>
      <nav className="k-nav" aria-label="Navegação principal">
        {ITEMS.map(({ key, label, Icon }) => (
          <button
            key={key}
            type="button"
            className="k-nav-item"
            aria-current={active === key ? "page" : undefined}
            onClick={() => onNavigate(key)}
          >
            <Icon size={18} aria-hidden="true" />
            {label}
            {key === "jobs" && newCount > 0 && <span className="k-nav-badge">{newCount}</span>}
          </button>
        ))}
      </nav>
      <div className="k-side-foot">
        <button type="button" className="k-btn small" onClick={onManual}>
          <Plus size={16} aria-hidden="true" /> Adicionar vaga
        </button>
        <button type="button" className="k-btn small" onClick={onToggleTheme} aria-label="Alternar tema" title={THEME_LABEL[themeChoice]}>
          <ThemeIcon size={16} aria-hidden="true" /> {THEME_LABEL[themeChoice]}
        </button>
        <div className="k-status">
          <strong>
            <span className={`k-dot${geminiOn ? "" : " off"}`} />
            {geminiOn ? "Gemini conectado" : "Sem Gemini (modo local)"}
          </strong>
          <span>{summary}</span>
        </div>
      </div>
    </aside>
  );
}

export function BottomNav({ active, onNavigate }: { active: TabKey; onNavigate: (tab: TabKey) => void }) {
  return (
    <nav className="k-bottomnav" aria-label="Navegação no celular">
      {ITEMS.map(({ key, short, Icon }) => (
        <button key={key} type="button" aria-current={active === key ? "page" : undefined} onClick={() => onNavigate(key)}>
          <Icon size={18} aria-hidden="true" />
          {short}
        </button>
      ))}
    </nav>
  );
}

