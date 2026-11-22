import { api } from "./api";
import { nextThemeChoice, useTheme } from "./theme";
import { useKarreira } from "./useKarreira";
import { JobsScreen } from "./ui/JobsScreen";
import { ManualJobDialog } from "./ui/ManualJobDialog";
import { ProfileScreen } from "./ui/ProfileScreen";
import { SearchScreen } from "./ui/SearchScreen";
import { SettingsScreen } from "./ui/SettingsScreen";
import { BottomNav, Sidebar } from "./ui/Shell";
import { Toasts } from "./ui/Toasts";
import { LEVEL_OPTIONS } from "./utils";

export function App() {
  const { choice: themeChoice, setChoice: setThemeChoice } = useTheme();
  const k = useKarreira();

  const prefs = k.profile?.preferences;
  const levels = (prefs?.target_levels || [])
    .map((v) => LEVEL_OPTIONS.find((l) => l.value === v)?.label)
    .filter(Boolean)
    .join(" e ");
  const summary = [k.trackOptions.map((t) => t.name.split(" / ")[0]).join(", "), levels].filter(Boolean).join(" · ");

  return (
    <div className="k-app">
      <Sidebar
        active={k.activeTab}
        onNavigate={k.setActiveTab}
        newCount={k.stats?.by_status?.nova ?? 0}
        geminiOn={Boolean(k.health?.gemini_configured)}
        summary={summary}
        themeChoice={themeChoice}
        onToggleTheme={() => setThemeChoice(nextThemeChoice(themeChoice))}
        onManual={() => k.setManualModalOpen(true)}
      />
      <main className="k-main">
        {k.activeTab === "jobs" && <JobsScreen k={k} profile={k.profile} tracks={k.tracks} searchRef={k.searchInputRef} />}
        {k.activeTab === "runs" && (
          <SearchScreen
            running={k.searchRunning}
            sources={k.enabledSources}
            runs={k.runs}
            onBack={() => k.setActiveTab("jobs")}
            onRefresh={() => void k.loadRuns()}
          />
        )}
        {k.activeTab === "profile" && <ProfileScreen profile={k.profile} tracks={k.tracks} onSave={k.handleSaveProfile} />}
        {k.activeTab === "settings" && (
          <SettingsScreen
            settings={k.settings}
            onSave={k.handleSaveSettings}
            onTest={async (key, model) => (await api.testGemini({ gemini_api_key: key, gemini_model: model })).models}
            onClearKey={k.handleClearGemini}
          />
        )}
      </main>
      <BottomNav active={k.activeTab} onNavigate={k.setActiveTab} />
      {k.manualModalOpen && <ManualJobDialog onClose={() => k.setManualModalOpen(false)} onSubmit={k.handleManualSubmit} />}
      <Toasts toasts={k.toasts} />
    </div>
  );
}
