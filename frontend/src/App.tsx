import { MotionConfig } from "framer-motion";
import { api } from "./api";
import { nextThemeChoice, useTheme } from "./theme";
import { CommandPalette } from "./ui/CommandPalette";
import { JobsScreen } from "./ui/JobsScreen";
import { ManualJobDialog } from "./ui/ManualJobDialog";
import { ProfileScreen } from "./ui/ProfileScreen";
import { SearchScreen } from "./ui/SearchScreen";
import { SettingsScreen } from "./ui/SettingsScreen";
import { AppSidebar, BottomNav, TopNav } from "./ui/Shell";
import { Toasts } from "./ui/Toasts";
import { useKarreira } from "./useKarreira";
import { geminiGroundingAvailable, LEVEL_OPTIONS } from "./utils";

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
  const geminiOn = k.aiActive;

  const navProps = {
    active: k.activeTab,
    onNavigate: k.setActiveTab,
    newCount,
    geminiOn,
    aiLabel: k.aiLabel,
    aiUnavailableName: k.aiUnavailableName,
    searchRunning: k.searchRunning,
    query: k.query,
    themeChoice,
    onToggleTheme: () => setThemeChoice(nextThemeChoice(themeChoice)),
    onOpenCommand: () => k.setCmdOpen(true),
    onStartSearch: k.handleStartSearch,
    onManual: () => k.setManualModalOpen(true),
    profile: k.profile,
    stats: k.stats,
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-dvh bg-[var(--k-bg)] text-[var(--k-ink)]">
        <div id="app-shell" className="min-h-dvh flex flex-col lg:flex-row">
          <AppSidebar {...navProps} />

          <div className="flex-1 min-w-0 flex flex-col">
            <TopNav {...navProps} />

            <main className="flex-1 w-full max-w-[1440px] 2xl:max-w-[1680px] min-[2400px]:max-w-[1960px] mx-auto px-3 sm:px-5 lg:px-6 pt-3 sm:pt-4 lg:pt-5 pb-22 md:pb-8">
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
                  geminiConfigured={geminiGroundingAvailable(k.health)}
                  groundingHint={
                    k.health?.gemini_configured
                      ? "requer a Gemini API como IA ativa em Ajustes"
                      : "requer chave da Gemini API"
                  }
                  aiActive={k.aiActive}
                  aiLabel={k.aiLabel}
                  useAi={k.useAiOnSearch}
                  onToggleAi={k.setUseAiOnSearch}
                  onToggleSource={k.toggleSource}
                  onStartSearch={k.handleStartSearch}
                  onCancelSearch={() => void k.handleCancelSearch()}
                  cancelling={k.searchCancelling}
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
                  geminiConfigured={geminiOn}
                  aiLabel={k.aiLabel}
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
                  aiProviders={k.aiProviders}
                  onTestProvider={k.handleTestAiProvider}
                  onResetAllData={k.handleResetAllData}
                  searchRunning={k.searchRunning}
                />
              )}
            </main>

            <BottomNav
              active={k.activeTab}
              onNavigate={k.setActiveTab}
              newCount={newCount}
              searchRunning={k.searchRunning}
            />
          </div>
        </div>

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
          searchRunning={k.searchRunning}
          searchCancelling={k.searchCancelling}
          onCancelSearch={() => void k.handleCancelSearch()}
          onImportResume={k.openResumeImport}
          totalJobs={k.stats?.total ?? k.jobs.length}
          onOpenPrune={k.openPruneDialog}
          hideStrongFlags={k.hideStrongFlags}
          onToggleHideStrongFlags={() => k.setHideStrongFlags(!k.hideStrongFlags)}
        />

        {k.manualModalOpen && (
          <ManualJobDialog
            geminiConfigured={geminiOn}
            aiLabel={k.aiLabel}
            onClose={() => k.setManualModalOpen(false)}
            onSubmit={k.handleManualSubmit}
          />
        )}

        <Toasts toasts={k.toasts} onDismiss={k.dismissToast} />
      </div>
    </MotionConfig>
  );
}
