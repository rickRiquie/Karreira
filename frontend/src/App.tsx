import { api } from "./api";
import { nextThemeChoice, useTheme } from "./theme";
import { CommandPalette } from "./ui/CommandPalette";
import { JobsScreen } from "./ui/JobsScreen";
import { ManualJobDialog } from "./ui/ManualJobDialog";
import { ProfileScreen } from "./ui/ProfileScreen";
import { SearchScreen } from "./ui/SearchScreen";
import { SettingsScreen } from "./ui/SettingsScreen";
import { BottomNav, TopNav } from "./ui/Shell";
import { Toasts } from "./ui/Toasts";
import { useKarreira } from "./useKarreira";
import { LEVEL_OPTIONS } from "./utils";

export function App() {
  const { choice: themeChoice, setChoice: setThemeChoice } = useTheme();
  const k = useKarreira();

  const prefs = k.profile?.preferences;
  const levels = (prefs?.target_levels || [])
    .map((v) => LEVEL_OPTIONS.find((l) => l.value === v)?.label)
    .filter(Boolean)
    .join(" e ");
  const summary = [
    k.trackOptions.map((t) => t.name.split(" / ")[0]).join(", "),
    levels,
  ]
    .filter(Boolean)
    .join(" · ");

  const newCount = k.stats?.by_status?.nova ?? 0;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--k-bg)] text-[var(--k-ink)]">
      <TopNav
        active={k.activeTab}
        onNavigate={k.setActiveTab}
        newCount={newCount}
        geminiOn={Boolean(k.health?.gemini_configured)}
        searchRunning={k.searchRunning}
        query={k.query}
        themeChoice={themeChoice}
        onToggleTheme={() => setThemeChoice(nextThemeChoice(themeChoice))}
        onOpenCommand={() => k.setCmdOpen(true)}
        onStartSearch={k.handleStartSearch}
        onManual={() => k.setManualModalOpen(true)}
      />

      <main className="flex-1 w-full max-w-[1480px] mx-auto px-3 sm:px-6 pt-4 sm:pt-5 pb-24 md:pb-8">
        {k.activeTab === "jobs" && (
          <JobsScreen k={k} profile={k.profile} tracks={k.tracks} />
        )}

        {k.activeTab === "runs" && (
          <SearchScreen
            running={k.searchRunning}
            startedAt={k.searchStartedAt}
            sources={k.enabledSources}
            runs={k.runs}
            onBack={() => k.setActiveTab("jobs")}
            onRefresh={() => void k.loadRuns()}
            summary={summary}
            geminiConfigured={Boolean(k.health?.gemini_configured)}
            useAi={k.useAiOnSearch}
            onToggleAi={k.setUseAiOnSearch}
            onToggleSource={k.toggleSource}
            onStartSearch={k.handleStartSearch}
            recentJobs={k.jobs}
            onOpenJob={(jobId) => {
              k.setActiveTab("jobs");
              void k.handleSelectJob(jobId);
            }}
          />
        )}

        {k.activeTab === "profile" && (
          <ProfileScreen
            profile={k.profile}
            tracks={k.tracks}
            onSave={k.handleSaveProfile}
            onSaveAndSearch={k.handleSaveProfileAndSearch}
            geminiConfigured={Boolean(k.health?.gemini_configured)}
            autoOpenImportSeq={k.importResumeSeq}
            onAutoOpenImportHandled={k.clearResumeImport}
          />
        )}

        {k.activeTab === "settings" && (
          <SettingsScreen
            settings={k.settings}
            onSave={k.handleSaveSettings}
            onTest={async (key, model) =>
              (await api.testGemini({ gemini_api_key: key, gemini_model: model })).models
            }
            onClearKey={k.handleClearGemini}
          />
        )}
      </main>

      <BottomNav
        active={k.activeTab}
        onNavigate={k.setActiveTab}
        newCount={newCount}
        searchRunning={k.searchRunning}
      />

      <CommandPalette
        open={k.cmdOpen}
        onClose={() => k.setCmdOpen(false)}
        jobs={k.jobs}
        query={k.query}
        viewMode={k.viewMode}
        onApplyQuery={k.setQuery}
        onSelectJob={(jobId) => void k.handleSelectJob(jobId)}
        onNavigate={k.setActiveTab}
        onChangeViewMode={k.setViewMode}
        onToggleTheme={() => setThemeChoice(nextThemeChoice(themeChoice))}
        onOpenManual={() => k.setManualModalOpen(true)}
        onStartSearch={k.handleStartSearch}
        onImportResume={k.openResumeImport}
      />

      {k.manualModalOpen && (
        <ManualJobDialog
          onClose={() => k.setManualModalOpen(false)}
          onSubmit={k.handleManualSubmit}
        />
      )}

      <Toasts toasts={k.toasts} />
    </div>
  );
}
