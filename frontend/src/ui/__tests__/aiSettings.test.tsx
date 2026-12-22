import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApplicationKitPanel } from "../ApplicationKitPanel";
import { JobDetail } from "../JobDetail";
import { aiImportNotice } from "../ResumeImport";
import { SalaryBadge } from "../SalaryBadge";
import { AnalysisOriginBadge, analysisProviderLabel } from "../ScoreRing";
import { SearchScreen } from "../SearchScreen";
import { SettingsScreen } from "../SettingsScreen";
import {
  aiUnavailableReason,
  DIRECT_SEARCH_SOURCES,
  geminiGroundingAvailable,
  ofProvider,
  searchDefaultsFromHealth,
} from "../../utils";
import { renderHook } from "@testing-library/react";
import { afterEach } from "vitest";
import { api } from "../../api";
import { useKarreira } from "../../useKarreira";
import type { ApplicationKitState } from "../../useApplicationKit";
import { ManualJobDialog } from "../ManualJobDialog";
import { makeKit, profile, tracks } from "./fixtures";
import { AppSidebar, TopNav } from "../Shell";
import type { AiProviderStatus, AiProvidersResponse, PublicSettings } from "../../types";
import {
  agyReady,
  aiSalaryInfo,
  claudeReady,
  codexReady,
  job,
  legacySettings,
  multiSettings,
  providersWith,
} from "./fixtures";

function renderSettings(
  opts: {
    settings?: PublicSettings;
    aiProviders?: AiProvidersResponse | null;
    onTestProvider?: (id: string) => Promise<AiProviderStatus>;
  } = {}
) {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const onTestProvider = opts.onTestProvider ?? vi.fn().mockResolvedValue(claudeReady);
  render(
    <SettingsScreen
      settings={opts.settings ?? multiSettings}
      onSave={onSave}
      onTest={vi.fn().mockResolvedValue([])}
      onClearKey={vi.fn().mockResolvedValue(undefined)}
      aiProviders={opts.aiProviders === undefined ? providersWith({}) : opts.aiProviders}
      onTestProvider={onTestProvider}
    />
  );
  return { onSave, onTestProvider };
}

const card = (id: string) => document.querySelector(`[data-provider="${id}"]`) as HTMLElement;

describe("Ajustes · IA multi-provedor", () => {
  it("back-end antigo (sem ai_provider): mantém o bloco Gemini atual e não mostra o seletor", () => {
    renderSettings({ settings: legacySettings, aiProviders: null });
    expect(
      screen.getByRole("heading", { name: "Inteligência artificial (Google Gemini)" })
    ).toBeInTheDocument();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getByLabelText("Chave da API")).toBeInTheDocument();
    expect(screen.getByText("Modo local")).toBeInTheDocument();
  });

  it("seletor lista os 5 modos (local + 4 provedores ativos), todos habilitados e sem Em breve", () => {
    renderSettings();
    const group = screen.getByRole("group", { name: "Qual IA o Karreira usa" });
    const radios = within(group).getAllByRole("radio");
    expect(radios).toHaveLength(5);
    expect(radios.map((r) => r.getAttribute("value"))).toEqual([
      "local",
      "gemini_api",
      "agy_cli",
      "claude_cli",
      "codex_cli",
    ]);
    expect(screen.getByRole("radio", { name: /Modo local/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /^Gemini \(chave API\)/ })).toBeEnabled();
    expect(screen.getByRole("radio", { name: /^Claude/ })).toBeEnabled();
    expect(screen.getByRole("radio", { name: /^Gemini \(assinatura\)/ })).toBeEnabled();
    expect(screen.getByRole("radio", { name: /^Codex/ })).toBeEnabled();
    expect(screen.queryByText("Em breve")).toBeNull();
    expect(screen.getByText(/A IA é opcional: sem ela, tudo funciona no modo local/)).toBeInTheDocument();
    expect(screen.getByText(/Claude, Gemini ou Codex por assinatura/)).toBeInTheDocument();
    expect(screen.getByText(/A cota é a mesma da sua assinatura/)).toBeInTheDocument();
  });

  it("trocar para Gemini (assinatura) e Codex mostra select de modelo, limites, privacidade e salva no payload", async () => {
    const { onSave } = renderSettings();
    fireEvent.click(screen.getByRole("radio", { name: /^Gemini \(assinatura\)/ }));

    const agySelect = screen.getByLabelText("Modelo do Gemini");
    expect(agySelect).toHaveValue("gemini-4-hydrogen-low");
    expect(Array.from(agySelect.querySelectorAll("option")).map((o) => o.getAttribute("value"))).toEqual([
      "gemini-4-hydrogen-low",
      "gemini-4-hydrogen-medium",
      "gemini-4-neon-medium",
      "gemini-4-carbon-medium",
    ]);
    expect(document.querySelector("[data-ai-privacy]")?.textContent).toContain(
      "o currículo e o texto das vagas vão para o Google pela sua conta"
    );

    fireEvent.change(agySelect, { target: { value: "gemini-4-neon-medium" } });
    fireEvent.click(screen.getByRole("button", { name: /Salvar configurações/ }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({
      ai_provider: "agy_cli",
      agy_model: "gemini-4-neon-medium",
      codex_model: "gpt-5.4-mini",
    });

    fireEvent.click(screen.getByRole("radio", { name: /^Codex/ }));
    const codexSelect = screen.getByLabelText("Modelo do Codex");
    expect(codexSelect).toHaveValue("gpt-5.4-mini");
    expect(Array.from(codexSelect.querySelectorAll("option")).map((o) => o.getAttribute("value"))).toEqual([
      "gpt-5.4-mini",
      "gpt-5-codex",
      "gpt-5.4",
    ]);
    expect(document.querySelector("[data-ai-privacy]")?.textContent).toContain(
      "o currículo e o texto das vagas vão para a OpenAI pela sua conta"
    );

    fireEvent.change(codexSelect, { target: { value: "gpt-5.4" } });
    fireEvent.click(screen.getByRole("button", { name: /Salvar configurações/ }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    expect(onSave.mock.calls[1][0]).toMatchObject({
      ai_provider: "codex_cli",
      agy_model: "gemini-4-neon-medium",
      codex_model: "gpt-5.4",
    });
  });

  it("Gemini (assinatura) e Codex exibem estados not_installed, not_logged_in, ready, quota_exhausted e comandos copiáveis", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const { rerender } = render(
      <SettingsScreen
        settings={multiSettings}
        onSave={vi.fn()}
        onTest={vi.fn()}
        onClearKey={vi.fn()}
        aiProviders={providersWith(
          {},
          {},
          { state: "not_logged_in", logged_in: false },
          { state: "not_installed", installed: false, logged_in: false, plan: "" }
        )}
        onTestProvider={vi.fn().mockResolvedValue(agyReady)}
      />
    );

    const agyCard = card("agy_cli");
    expect(agyCard.querySelector("[data-provider-state]")?.textContent).toBe("Precisa entrar na conta");
    expect(agyCard.textContent).toContain("versão 1.5.20");
    expect(within(agyCard).getByText("agy").tagName).toBe("CODE");

    const codexCard = card("codex_cli");
    expect(codexCard.querySelector("[data-provider-state]")?.textContent).toBe("Não instalado");
    expect(within(codexCard).getByText("npm install -g @openai/codex").tagName).toBe("CODE");

    await act(async () => {
      fireEvent.click(within(codexCard).getByRole("button", { name: "Copiar comando: npm install -g @openai/codex" }));
    });
    expect(writeText).toHaveBeenCalledWith("npm install -g @openai/codex");

    rerender(
      <SettingsScreen
        settings={multiSettings}
        onSave={vi.fn()}
        onTest={vi.fn()}
        onClearKey={vi.fn()}
        aiProviders={providersWith(
          {},
          {},
          { state: "quota_exhausted", quota_blocked_until: "2026-11-29T18:00:00Z" },
          { ...codexReady, notice: "Autenticado via chave de API; o uso pode ser cobrado fora da assinatura." }
        )}
        onTestProvider={vi.fn().mockResolvedValue(codexReady)}
      />
    );

    expect(card("agy_cli").querySelector("[data-provider-state]")?.textContent).toMatch(/^Cota esgotada · tenta de novo às /);
    expect(card("codex_cli").querySelector("[data-provider-state]")?.textContent).toBe("Conectado · Plus");
    expect(card("codex_cli").textContent).toContain("Autenticado via chave de API");
  });

  it("trocar para Claude mostra modelo, limites e aviso de privacidade, e salva o provedor", async () => {
    const { onSave } = renderSettings();
    fireEvent.click(screen.getByRole("radio", { name: /^Claude/ }));

    expect(screen.getByLabelText("Modelo do Claude")).toHaveValue("haiku");
    expect(screen.getByLabelText("Máx. de vagas analisadas por busca")).toHaveValue(5);
    expect(screen.getByLabelText("Nota local mínima para analisar")).toHaveValue(50);
    expect(document.querySelector("[data-ai-privacy]")?.textContent).toContain(
      "o currículo e o texto das vagas vão para a Anthropic pela sua conta"
    );
    expect(screen.queryByLabelText("Chave da API")).toBeNull();

    fireEvent.change(screen.getByLabelText("Modelo do Claude"), { target: { value: "sonnet" } });
    fireEvent.change(screen.getByLabelText("Máx. de vagas analisadas por busca"), { target: { value: "99" } });
    fireEvent.click(screen.getByRole("button", { name: /Salvar configurações/ }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({
      ai_provider: "claude_cli",
      claude_model: "sonnet",
      ai_cli_max_analyses_per_run: 20,
      ai_cli_min_local_score: 50,
    });
  });

  it("escolher Gemini mostra o bloco da chave (só nesse provedor)", () => {
    renderSettings();
    expect(screen.queryByLabelText("Chave da API")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /^Gemini \(chave API\)/ }));
    expect(screen.getByLabelText("Chave da API")).toBeInTheDocument();
    expect(document.querySelector("[data-ai-privacy]")?.textContent).toContain("o Google pela sua chave");
  });

  it("estado pronto mostra plano em texto (Conectado · Pro) e versão", () => {
    renderSettings();
    const claude = card("claude_cli");
    expect(claude.querySelector("[data-provider-state]")?.textContent).toBe("Conectado · Pro");
    expect(claude.textContent).toContain("versão 2.1.329");
  });

  it("não instalado mostra texto e o comando de instalação copiável", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    renderSettings({ aiProviders: providersWith({ state: "not_installed", installed: false, plan: "" }) });
    const claude = card("claude_cli");
    expect(claude.querySelector("[data-provider-state]")?.textContent).toBe("Não instalado");
    expect(within(claude).getByText("npm install -g @anthropic-ai/claude-code").tagName).toBe("CODE");
    expect(within(claude).queryByText("claude auth login")).toBeNull();

    await act(async () => {
      fireEvent.click(
        within(claude).getByRole("button", { name: "Copiar comando: npm install -g @anthropic-ai/claude-code" })
      );
    });
    expect(writeText).toHaveBeenCalledWith("npm install -g @anthropic-ai/claude-code");
    expect(within(claude).getByText("Comando copiado")).toBeInTheDocument();
  });

  it("precisa entrar mostra o comando de login; cota esgotada e erro mostram texto, não só cor", () => {
    const { unmount } = render(
      <SettingsScreen
        settings={multiSettings}
        onSave={vi.fn()}
        onTest={vi.fn()}
        onClearKey={vi.fn()}
        aiProviders={providersWith({ state: "not_logged_in", logged_in: false, plan: "" })}
      />
    );
    let claude = card("claude_cli");
    expect(claude.querySelector("[data-provider-state]")?.textContent).toBe("Precisa entrar na conta");
    expect(within(claude).getByText("claude auth login").tagName).toBe("CODE");
    unmount();

    render(
      <SettingsScreen
        settings={multiSettings}
        onSave={vi.fn()}
        onTest={vi.fn()}
        onClearKey={vi.fn()}
        aiProviders={providersWith({
          state: "unavailable",
          plan: "",
          last_error: "Atualize o Claude Code para uma versão com --json-schema.",
        })}
      />
    );
    claude = card("claude_cli");
    expect(claude.querySelector("[data-provider-state]")?.textContent).toBe("Indisponível");
    expect(claude.textContent).toContain("Atualize o Claude Code");
  });

  it("Gemini sem chave e sem /api/ai/providers mostra Precisa da chave da Gemini API", () => {
    renderSettings({ aiProviders: null });
    expect(card("gemini_api").querySelector("[data-provider-state]")?.textContent).toBe(
      "Precisa da chave da Gemini API"
    );
    expect(card("claude_cli").querySelector("[data-provider-state]")?.textContent).toBe(
      "Estado ainda não verificado"
    );
  });

  it("Testar agora anuncia sucesso em aria-live e avisa que consome cota", async () => {
    const onTestProvider = vi.fn().mockResolvedValue(claudeReady);
    renderSettings({ onTestProvider });
    const claude = card("claude_cli");
    expect(within(claude).getByText(/consome um pouco da cota da sua assinatura/)).toBeInTheDocument();

    fireEvent.click(within(claude).getByRole("button", { name: "Testar agora Claude" }));
    const live = claude.querySelector('[data-provider-test="claude_cli"]') as HTMLElement;
    expect(live).toHaveAttribute("aria-live", "polite");
    await waitFor(() => expect(live.textContent).toBe("Claude respondeu: Conectado · Pro."));
    expect(onTestProvider).toHaveBeenCalledWith("claude_cli");
  });

  it("Testar agora anuncia erro de rede e estado não pronto em aria-live", async () => {
    const onTestProvider = vi
      .fn()
      .mockRejectedValueOnce(new Error("Erro HTTP 502"))
      .mockResolvedValueOnce({
        ...claudeReady,
        state: "quota_exhausted",
        quota_blocked_until: "2026-11-27T03:00:00Z",
        last_error: "Limite de uso atingido.",
      });
    renderSettings({ onTestProvider });
    const claude = card("claude_cli");
    const btn = within(claude).getByRole("button", { name: "Testar agora Claude" });
    const live = claude.querySelector('[data-provider-test="claude_cli"]') as HTMLElement;

    fireEvent.click(btn);
    await waitFor(() => expect(live.textContent).toBe("Falha ao testar Claude: Erro HTTP 502"));

    fireEvent.click(btn);
    await waitFor(() => expect(live.textContent).toMatch(/^Claude: Cota esgotada · tenta de novo às .+\. Limite de uso atingido\.$/));
  });
});

describe("Selo de IA no Shell", () => {
  const base = {
    active: "jobs" as const,
    onNavigate: vi.fn(),
    newCount: 0,
    searchRunning: false,
    query: "",
    themeChoice: "dark" as const,
    onToggleTheme: vi.fn(),
    onOpenCommand: vi.fn(),
    onStartSearch: vi.fn(),
    onManual: vi.fn(),
  };

  it("Gemini pela assinatura aparece como Gemini (assinatura) nos selos", () => {
    render(<AppSidebar {...base} geminiOn aiLabel="Gemini (assinatura)" />);
    expect(screen.getByText("IA: Gemini (assinatura)")).toBeInTheDocument();
    expect(aiUnavailableReason({ ai_provider: "agy_cli" }, providersWith({}, {}, { state: "not_installed" }))).toContain(
      "Gemini (assinatura) não está instalado"
    );
  });

  it("usa o rótulo do provedor ativo (IA: Claude)", () => {
    render(<AppSidebar {...base} geminiOn aiLabel="Claude" />);
    expect(screen.getByText("IA: Claude")).toBeInTheDocument();
    render(<TopNav {...base} geminiOn aiLabel="Claude" />);
    expect(screen.getByRole("button", { name: "Status da IA: Claude" })).toBeInTheDocument();
  });

  it("sem aiLabel (back-end antigo) mantém Gemini/Modo local pela chave", () => {
    const { unmount } = render(<AppSidebar {...base} geminiOn />);
    expect(screen.getByText("IA: Gemini")).toBeInTheDocument();
    unmount();
    render(<AppSidebar {...base} geminiOn={false} />);
    expect(screen.getByText("Modo local")).toBeInTheDocument();
  });
});

describe("Origem da análise e salário por IA", () => {
  it("analysis_source dos CLIs vira IA com o provedor no texto acessível", () => {
    expect(analysisProviderLabel("heuristic", "Heurística")).toBe("");
    expect(analysisProviderLabel("gemini")).toBe("Gemini");
    expect(analysisProviderLabel("claude_cli")).toBe("Claude");
    expect(analysisProviderLabel("agy_cli")).toBe("Gemini (assinatura)");
    expect(analysisProviderLabel("agy_cli", "Gemini")).toBe("Gemini (assinatura)");
    expect(analysisProviderLabel("codex_cli", "Codex")).toBe("Codex");

    expect(aiUnavailableReason({ ai_provider: "agy_cli" }, providersWith({}, {}, { state: "not_logged_in" }))).toContain(
      "Gemini (assinatura) precisa entrar na conta"
    );
    expect(aiUnavailableReason({ ai_provider: "codex_cli" }, providersWith({}, {}, {}, { state: "not_installed" }))).toContain(
      "Codex não está instalado"
    );

    render(<AnalysisOriginBadge source="agy_cli" label="Gemini" />);
    const badge = document.querySelector('[data-analysis-provider="Gemini (assinatura)"]');
    expect(badge?.textContent).toContain("IA");
    expect(badge).toHaveAttribute("title", expect.stringContaining("Análise Gemini"));
  });

  it("ficha mostra a análise do provedor, usa Analisar com <provedor> e cai para IA sem aiLabel", () => {
    const baseProps = {
      analyzing: false,
      feedback: null,
      onChangeStatus: vi.fn(),
      onSaveNotes: vi.fn(),
      onAnalyze: vi.fn(),
      onDelete: vi.fn(),
      open: true,
      onClose: vi.fn(),
    };
    const { rerender } = render(
      <JobDetail
        {...baseProps}
        job={{ ...job, analysis_source: "agy_cli", analysis_label: "Gemini" }}
        aiLabel="Gemini (assinatura)"
      />
    );
    expect(screen.getByRole("tablist", { name: "Análise do Gemini (assinatura)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reanalisar com Gemini (assinatura)" })).toBeInTheDocument();

    const localOnlyJob = {
      ...job,
      analysis_source: "heuristic",
      analysis_label: "Heurística",
      ai_summary: "",
      ai_strengths: [],
      ai_gaps: [],
      ai_cv_tips: [],
      ai_pitch: "",
    };
    rerender(<JobDetail {...baseProps} job={localOnlyJob} geminiConfigured aiLabel="Codex" />);
    expect(screen.getByRole("button", { name: "Analisar com Codex" })).toBeInTheDocument();

    rerender(<JobDetail {...baseProps} job={localOnlyJob} geminiConfigured />);
    expect(screen.getByRole("button", { name: "Analisar com IA" })).toBeInTheDocument();
    expect(screen.getByText(/Analise com a IA para gerar resumo/)).toBeInTheDocument();
  });

  it("ApplicationKitPanel exibe os rótulos do Gemini e do Codex sem hardcode", () => {
    const baseState: ApplicationKitState = {
      kit: null,
      remove: vi.fn().mockResolvedValue(true),
      loaded: true,
      loadError: "",
      generating: null,
      warnings: [],
      aiErrorKind: "",
      actionError: "",
      conflict: null,
      notice: "",
      dismissConflict: vi.fn(),
      saveState: "idle",
      saveError: "",
      edit: vi.fn(),
      flush: vi.fn().mockResolvedValue(true),
      generate: vi.fn().mockResolvedValue(undefined),
    };
    const { rerender } = render(
      <ApplicationKitPanel
        open
        onClose={vi.fn()}
        job={job}
        state={baseState}
        aiLabel="Gemini"
        aiReady
        onMarkSent={vi.fn()}
      />
    );
    expect(screen.getByRole("button", { name: "Preparar com Gemini" })).toBeInTheDocument();

    rerender(
      <ApplicationKitPanel
        open
        onClose={vi.fn()}
        job={job}
        state={{ ...baseState, kit: makeKit({ ai_provider: "codex_cli", ai_label: "Codex" }) }}
        aiLabel="Codex"
        aiReady
        onMarkSent={vi.fn()}
      />
    );
    expect(screen.getByRole("button", { name: "Gerar de novo com Codex" })).toBeInTheDocument();
    expect(screen.getAllByText("Sugerido pelo Codex").length).toBeGreaterThan(0);
  });

  it("SalaryBadge com source ai é estimativa de IA (tracejado, ~, rótulo do provedor)", () => {
    const { rerender } = render(<SalaryBadge salaryInfo={aiSalaryInfo} variant="compact" />);
    const compact = document.querySelector('[data-salary-badge="compact"]');
    expect(compact).toHaveAttribute("data-salary-source", "ai");
    expect(compact).toHaveAttribute("data-salary-estimate", "true");
    expect(compact?.className).toContain("border-dashed");
    expect(compact?.textContent).toContain("~R$");
    expect(compact?.querySelector("[data-salary-spoken]")?.textContent).toContain("Estimativa Claude");
    expect(compact?.querySelector("svg.lucide-sparkles")).not.toBeNull();

    rerender(<SalaryBadge salaryInfo={aiSalaryInfo} variant="detailed" />);
    const detailed = document.querySelector('[data-salary-badge="detailed"]');
    expect(detailed?.textContent).toContain("Est. Claude");
    expect(detailed?.textContent).toContain("Faixa estimada pelo Claude");

    rerender(
      <SalaryBadge
        salaryInfo={{ ...aiSalaryInfo, ai_provider: "gemini_api", source_label: "Estimativa Gemini" }}
        variant="detailed"
      />
    );
    expect(document.querySelector('[data-salary-badge="detailed"]')?.textContent).toContain("Est. Gemini");
  });

  it("aviso de importação de currículo cita o provedor ativo", () => {
    expect(aiImportNotice("Gemini")).toContain("Google Gemini");
    expect(aiImportNotice("Claude")).toContain("Claude (Anthropic) pela sua conta");
    expect(aiImportNotice("Codex")).toContain("Codex (OpenAI) pela sua conta");
  });
});

describe("Usar IA na busca (health.ai_active)", () => {
  it("liga a análise com qualquer provedor pronto e mantém o grounding só com chave Gemini", () => {
    const claudeOnly = searchDefaultsFromHealth({ gemini_configured: false, ai_active: true });
    expect(claudeOnly.useAi).toBe(true);
    expect(claudeOnly.sources).not.toContain("gemini_search");

    const localNew = searchDefaultsFromHealth({ gemini_configured: true, ai_active: false });
    expect(localNew.useAi).toBe(false);
    expect(localNew.sources).toContain("gemini_search");
  });

  it("back-end antigo sem ai_active cai para gemini_configured", () => {
    expect(searchDefaultsFromHealth({ gemini_configured: true }).useAi).toBe(true);
    expect(searchDefaultsFromHealth({ gemini_configured: true }).sources).toContain("gemini_search");
    expect(searchDefaultsFromHealth({ gemini_configured: false }).useAi).toBe(false);
  });

  it("deixa o LinkedIn desligado por padrão, mas disponível para ligar na busca", () => {
    expect(DIRECT_SEARCH_SOURCES).toContain("linkedin");
    expect(searchDefaultsFromHealth({ gemini_configured: false }).sources).not.toContain("linkedin");
    expect(searchDefaultsFromHealth({ gemini_configured: true }).sources).not.toContain("linkedin");
    expect(searchDefaultsFromHealth({ gemini_configured: false }).sources).toContain("gupy");
  });

  it("SearchScreen com Claude ativo e sem chave Gemini: switch de IA liberado, Glassdoor & Indeed bloqueado", () => {
    const onToggleAi = vi.fn();
    render(
      <SearchScreen
        running={false}
        sources={["linkedin"]}
        runs={[]}
        geminiConfigured={false}
        aiActive
        aiLabel="Claude"
        useAi
        onToggleAi={onToggleAi}
        onToggleSource={vi.fn()}
        onBack={vi.fn()}
        onRefresh={vi.fn()}
      />
    );
    const toggle = screen.getByRole("switch", { name: /Leitura Claude ativa/ });
    expect(toggle).toBeEnabled();
    fireEvent.click(toggle);
    expect(onToggleAi).toHaveBeenCalledWith(false);
    expect(screen.getByRole("button", { name: /Glassdoor & Indeed/ })).toBeDisabled();
    expect(document.querySelector("[data-grounding-hint]")?.textContent).toContain("requer chave da Gemini API");
  });
});

describe("Validação Fase 1 (Claude)", () => {
  afterEach(() => vi.restoreAllMocks());

  function mockBoot(health: Record<string, unknown>) {
    const healthSpy = vi.spyOn(api, "health").mockResolvedValue({
      ok: true, gemini_configured: false, gemini_model: "gemini-2.5-flash", ...health,
    });
    vi.spyOn(api, "listRuns").mockResolvedValue({ runs: [] });
    vi.spyOn(api, "getProfile").mockResolvedValue({ profile });
    vi.spyOn(api, "getSettings").mockResolvedValue({ settings: { ...multiSettings, ai_provider: "claude_cli" } });
    vi.spyOn(api, "listTracks").mockResolvedValue({ tracks });
    vi.spyOn(api, "getAiProviders").mockResolvedValue(providersWith({}));
    vi.spyOn(api, "searchStatus").mockResolvedValue({
      search: { running: false, started_at: "", last_result: null, last_error: "" },
      last_run: null,
      stats: { total: 1, high_match: 0, gemini_analyzed: 0, heuristic_only: 1,
        by_status: { nova: 1, salva: 0, aplicada: 0, entrevista: 0, ignorada: 0 } },
    });
    vi.spyOn(api, "listJobs").mockResolvedValue({
      jobs: [job],
      stats: { total: 1, high_match: 0, gemini_analyzed: 0, heuristic_only: 1,
        by_status: { nova: 1, salva: 0, aplicada: 0, entrevista: 0, ignorada: 0 } },
    });
    return healthSpy;
  }

  it("B1: análise com Claude anuncia 'Análise do Claude concluída' (não Gemini)", async () => {
    mockBoot({ ai_provider: "claude_cli", ai_active: true, ai_label: "Claude" });
    const analyzed = { ...job, analysis_source: "claude_cli", analysis_label: "Claude" };
    vi.spyOn(api, "analyzeJob").mockResolvedValue({
      job: analyzed,
      stats: { total: 1, high_match: 1, gemini_analyzed: 0, heuristic_only: 0,
        by_status: { nova: 1, salva: 0, aplicada: 0, entrevista: 0, ignorada: 0 } },
    });
    const { result } = renderHook(() => useKarreira());
    await waitFor(() => expect(result.current.aiLabel).toBe("Claude"));
    await act(async () => {
      await result.current.handleAnalyzeAi(job.id);
    });
    expect(result.current.detailFeedback?.text).toBe("Análise do Claude concluída com sucesso.");
    expect(result.current.toasts.some((t) => t.text === "Análise do Claude concluída.")).toBe(true);
    expect(JSON.stringify(result.current.toasts)).not.toContain("Gemini");
  });

  it("B1: erro de análise cita o provedor ativo; textos genéricos usam o rótulo", async () => {
    mockBoot({ ai_provider: "claude_cli", ai_active: true, ai_label: "Claude" });
    vi.spyOn(api, "analyzeJob").mockRejectedValue(new Error("Cota esgotada"));
    const { result } = renderHook(() => useKarreira());
    await waitFor(() => expect(result.current.aiLabel).toBe("Claude"));
    await act(async () => {
      await result.current.handleAnalyzeAi(job.id);
    });
    expect(result.current.detailFeedback?.text).toBe(
      "Não foi possível concluir a análise do Claude: Cota esgotada"
    );
    expect(ofProvider("IA")).toBe("da IA");

    render(<ManualJobDialog geminiConfigured aiLabel="Claude" onClose={vi.fn()} onSubmit={vi.fn()} />);
    expect(screen.getByText("Analisar compatibilidade profunda com Claude agora")).toBeInTheDocument();
  });

  it("L2: depois do Testar agora, health e provedores são recarregados (selo do Shell atualiza)", async () => {
    const healthSpy = mockBoot({ ai_provider: "claude_cli", ai_active: true, ai_label: "Claude" });
    const { result } = renderHook(() => useKarreira());
    await waitFor(() => expect(result.current.aiLabel).toBe("Claude"));

    healthSpy.mockResolvedValue({
      ok: true, gemini_configured: false, gemini_model: "gemini-2.5-flash",
      ai_provider: "claude_cli", ai_active: false, ai_label: "",
    });
    const providersSpy = vi.spyOn(api, "getAiProviders");
    const loggedOut = { ...claudeReady, state: "not_logged_in" as const, logged_in: false, plan: "" };
    vi.spyOn(api, "testAiProvider").mockResolvedValue(loggedOut);
    const callsBefore = providersSpy.mock.calls.length;

    await act(async () => {
      await result.current.handleTestAiProvider("claude_cli");
    });
    expect(result.current.aiActive).toBe(false);
    expect(result.current.aiLabel).toBe("Local");
    expect(providersSpy.mock.calls.length).toBeGreaterThan(callsBefore);
    expect(result.current.aiProviders?.providers.find((p) => p.id === "claude_cli")?.state).toBe("not_logged_in");
  });

  it("L1: needs_key do Gemini mostra texto próprio, sem bloco de terminal, e leva ao campo da chave", () => {
    renderSettings({
      aiProviders: providersWith({}, { state: "needs_key", login_hint: "Cole sua chave…" }),
    });
    const gemini = card("gemini_api");
    expect(gemini.querySelector("[data-provider-state]")?.textContent).toBe("Precisa da chave da Gemini API");
    expect(gemini.querySelector("code")).toBeNull();
    expect(within(gemini).queryByText(/rode no terminal/)).toBeNull();

    fireEvent.click(within(gemini).getByRole("button", { name: "Ir para o campo da chave" }));
    expect(screen.getByRole("radio", { name: /^Gemini \(chave API\)/ })).toBeChecked();
    expect(screen.getByLabelText("Chave da API")).toHaveFocus();
  });

  it("L5: opções do modelo do Claude são curtas e a explicação fica no texto de ajuda", () => {
    renderSettings();
    fireEvent.click(screen.getByRole("radio", { name: /^Claude/ }));
    const select = screen.getByLabelText("Modelo do Claude");
    const labels = Array.from(select.querySelectorAll("option")).map((o) => o.textContent);
    expect(labels).toEqual([
      "Claude Haiku 5.5 · econômico",
      "Claude Sonnet 5.5 · equilibrado",
      "Claude Opus 5.5 · mais forte",
    ]);
    expect(select).toHaveAccessibleDescription("Haiku gasta menos cota; Opus, mais");
  });

  it("L7: grounding só com chave Gemini E Gemini como IA ativa; no Radar a fonte aparece como pulada", () => {
    expect(geminiGroundingAvailable({ gemini_configured: true, ai_provider: "claude_cli" })).toBe(false);
    expect(geminiGroundingAvailable({ gemini_configured: true, ai_provider: "gemini_api" })).toBe(true);
    expect(geminiGroundingAvailable({ gemini_configured: true })).toBe(true);
    expect(geminiGroundingAvailable({ gemini_configured: false })).toBe(false);
    expect(searchDefaultsFromHealth({ gemini_configured: true, ai_provider: "claude_cli", ai_active: true }).sources)
      .not.toContain("gemini_search");

    const { rerender } = render(
      <SearchScreen
        running={false}
        sources={["linkedin"]}
        runs={[]}
        geminiConfigured={false}
        groundingHint="requer a Gemini API como IA ativa em Ajustes"
        aiActive
        aiLabel="Claude"
        onToggleSource={vi.fn()}
        onBack={vi.fn()}
        onRefresh={vi.fn()}
      />
    );
    expect(
      screen.getByRole("button", {
        name: "Glassdoor & Indeed (IA) · requer a Gemini API como IA ativa em Ajustes",
      })
    ).toBeDisabled();

    rerender(
      <SearchScreen
        running
        startedAt={Date.now()}
        sources={["linkedin", "gemini_search"]}
        runs={[]}
        geminiConfigured={false}
        aiActive
        aiLabel="Claude"
        onBack={vi.fn()}
        onRefresh={vi.fn()}
      />
    );
    const skipped = document.querySelector('[data-source-skipped="true"]');
    expect(skipped?.textContent).toContain("Glassdoor & Indeed (IA)");
    expect(skipped?.textContent).toContain("pulada: requer chave da Gemini API");
  });
});

describe("Provedor escolhido mas indisponível", () => {
  afterEach(() => vi.restoreAllMocks());

  const detailProps = {
    analyzing: false,
    feedback: null,
    onChangeStatus: vi.fn(),
    onSaveNotes: vi.fn(),
    onDelete: vi.fn(),
    open: true,
    onClose: vi.fn(),
  };
  const localOnlyJob = {
    ...job,
    analysis_source: "heuristic",
    analysis_label: "Heurística",
    ai_summary: "",
    ai_strengths: [],
    ai_gaps: [],
    ai_cv_tips: [],
    ai_pitch: "",
  };
  const reason = (state: string, codexState = "ready") =>
    aiUnavailableReason(
      { ai_provider: state === "agy" ? "agy_cli" : "codex_cli" },
      providersWith({}, {}, { state: "not_logged_in" }, { state: codexState as AiProviderStatus["state"] }),
      " A leitura local continua disponível."
    );

  it("ficha: Analisar com Codex desabilitado, motivo específico via aria-describedby e Configurar IA", () => {
    const onAnalyze = vi.fn();
    const onOpenSettings = vi.fn();
    render(
      <JobDetail
        {...detailProps}
        job={localOnlyJob}
        onAnalyze={onAnalyze}
        onOpenSettings={onOpenSettings}
        geminiConfigured={false}
        aiLabel="Local"
        aiChosenName="Codex"
        aiAnalyzeReason={reason("codex", "not_installed")}
      />
    );
    const btn = screen.getByRole("button", { name: "Analisar com Codex" });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAccessibleDescription(
      "Codex não está instalado neste computador. A leitura local continua disponível."
    );
    fireEvent.click(btn);
    expect(onAnalyze).not.toHaveBeenCalled();
    expect(screen.queryByText(/Escolha uma IA em Ajustes/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Configurar IA" }));
    expect(onOpenSettings).toHaveBeenCalled();
    // A leitura local continua: a nota local segue visível
    expect(screen.getByText(/Nota calculada localmente/)).toBeInTheDocument();
  });

  it("ficha com análise anterior: Reanalisar com Gemini desabilitado com motivo de login", () => {
    render(
      <JobDetail
        {...detailProps}
        job={{ ...job, analysis_source: "agy_cli", analysis_label: "Gemini" }}
        onAnalyze={vi.fn()}
        onOpenSettings={vi.fn()}
        geminiConfigured={false}
        aiLabel="Local"
        aiChosenName="Gemini (assinatura)"
        aiAnalyzeReason={reason("agy")}
      />
    );
    const btn = screen.getByRole("button", { name: "Reanalisar com Gemini (assinatura)" });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAccessibleDescription(/Gemini \(assinatura\) precisa entrar na conta/);
    expect(screen.getByRole("button", { name: "Configurar IA" })).toBeInTheDocument();
  });

  it("ficha no modo local mantém Escolha uma IA em Ajustes, sem botão de análise", () => {
    render(
      <JobDetail
        {...detailProps}
        job={localOnlyJob}
        onAnalyze={vi.fn()}
        onOpenSettings={vi.fn()}
        geminiConfigured={false}
        aiLabel="Local"
      />
    );
    expect(screen.getByText(/Escolha uma IA em Ajustes/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Analisar com/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Configurar IA" })).toBeInTheDocument();
  });

  it("barra lateral e topo mostram IA: Codex · indisponível, não Modo local", () => {
    const base = {
      active: "jobs" as const,
      onNavigate: vi.fn(),
      newCount: 0,
      searchRunning: false,
      query: "",
      themeChoice: "dark" as const,
      onToggleTheme: vi.fn(),
      onOpenCommand: vi.fn(),
      onStartSearch: vi.fn(),
      onManual: vi.fn(),
    };
    render(<AppSidebar {...base} geminiOn={false} aiLabel="Local" aiUnavailableName="Codex" />);
    expect(screen.getByText("IA: Codex · indisponível")).toBeInTheDocument();
    expect(screen.queryByText("Modo local")).toBeNull();
    render(<TopNav {...base} geminiOn={false} aiLabel="Local" aiUnavailableName="Codex" />);
    const chip = screen.getByRole("button", { name: "Status da IA: Codex · indisponível" });
    // Visível no celular (sem hidden), com alvo de 44 px e nome curto que não estoura a barra
    expect(chip.className).not.toMatch(/(^|\s)hidden(\s|$)/);
    expect(chip.className).toContain("min-h-11");
    expect(chip.className).toContain("min-w-0");
    expect(chip.querySelector(".sm\\:hidden")?.textContent).toBe("Codex");
    expect(chip).toHaveAttribute("data-topnav-ai", "unavailable");
  });

  it("useKarreira expõe o nome do provedor escolhido e indisponível", async () => {
    vi.spyOn(api, "health").mockResolvedValue({
      ok: true, gemini_configured: false, gemini_model: "gemini-2.5-flash",
      ai_provider: "codex_cli", ai_active: false, ai_label: "Codex",
    });
    vi.spyOn(api, "listRuns").mockResolvedValue({ runs: [] });
    vi.spyOn(api, "getProfile").mockResolvedValue({ profile });
    vi.spyOn(api, "getSettings").mockResolvedValue({ settings: { ...multiSettings, ai_provider: "codex_cli" } });
    vi.spyOn(api, "listTracks").mockResolvedValue({ tracks });
    vi.spyOn(api, "getAiProviders").mockResolvedValue(providersWith({}, {}, {}, { state: "not_installed" }));
    vi.spyOn(api, "listJobs").mockResolvedValue({
      jobs: [],
      stats: { total: 0, high_match: 0, gemini_analyzed: 0, heuristic_only: 0,
        by_status: { nova: 0, salva: 0, aplicada: 0, entrevista: 0, ignorada: 0 } },
    });
    const { result } = renderHook(() => useKarreira());
    await waitFor(() => expect(result.current.aiUnavailableName).toBe("Codex"));
    expect(result.current.aiLabel).toBe("Local");
  });

  it("Ajustes: Testar agora desabilitado com motivo quando não instalado, sem aviso de cota", () => {
    const onTestProvider = vi.fn();
    renderSettings({
      settings: { ...multiSettings, ai_provider: "codex_cli" },
      aiProviders: providersWith({}, {}, {}, { state: "not_installed", installed: false }),
      onTestProvider,
    });
    const codex = card("codex_cli");
    const btn = within(codex).getByRole("button", { name: "Testar agora Codex" });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAccessibleDescription(/Codex não está instalado neste computador/);
    expect(within(codex).queryByText(/consome um pouco da cota/)).toBeNull();
    fireEvent.click(btn);
    expect(onTestProvider).not.toHaveBeenCalled();
    // Provedor pronto segue testável e com o aviso de cota
    const claude = card("claude_cli");
    expect(within(claude).getByRole("button", { name: "Testar agora Claude" })).toBeEnabled();
    expect(within(claude).getByText(/consome um pouco da cota/)).toBeInTheDocument();
    // Cabeçalho consistente com a barra lateral
    expect(screen.getByText("IA: Codex · indisponível")).toBeInTheDocument();
  });

  it("caixa de comando quebra linha (sem rolagem horizontal) e mantém Copiar com 44 px", () => {
    renderSettings({ aiProviders: providersWith({}, {}, {}, { state: "not_installed", installed: false }) });
    const codex = card("codex_cli");
    const code = codex.querySelector("code") as HTMLElement;
    expect(code.className).toContain("break-all");
    expect(code.className).toContain("whitespace-pre-wrap");
    expect(code.className).not.toContain("overflow-x-auto");
    const copy = within(codex).getByRole("button", { name: /Copiar comando/ });
    expect(copy.className).toContain("min-h-11");
    expect(copy.className).toContain("min-w-11");
  });
});
