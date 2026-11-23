import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { KarreiraState, ViewMode } from "../../useKarreira";
import { CommandPalette } from "../CommandPalette";
import { JobDetail } from "../JobDetail";
import { JobRow, JobsScreen } from "../JobsScreen";
import { ProfileScreen } from "../ProfileScreen";
import { SearchScreen } from "../SearchScreen";
import { BottomNav, TopNav } from "../Shell";
import { safeHttpUrl } from "../../utils";
import { job, profile, tracks } from "./fixtures";

function makeKarreiraState(overrides: Partial<KarreiraState> = {}): KarreiraState {
  return {
    activeTab: "jobs",
    setActiveTab: vi.fn(),
    viewMode: "split",
    setViewMode: vi.fn(),
    cmdOpen: false,
    setCmdOpen: vi.fn(),
    health: { ok: true, gemini_configured: true, gemini_model: "gemini-2.5-flash" },
    jobs: [job],
    stats: {
      total: 1,
      high_match: 1,
      gemini_analyzed: 1,
      heuristic_only: 0,
      by_status: { nova: 1, salva: 0, aplicada: 0, entrevista: 0, ignorada: 0 },
    },
    runs: [],
    profile,
    settings: null,
    selectedJobId: job.id,
    selectedJob: job,
    detailOpen: false,
    setDetailOpen: vi.fn(),
    activeStatus: "",
    setActiveStatus: vi.fn(),
    query: "",
    setQuery: vi.fn(),
    modality: "",
    setModality: vi.fn(),
    source: "",
    setSource: vi.fn(),
    track: "",
    setTrack: vi.fn(),
    tracks,
    minScore: 0,
    setMinScore: vi.fn(),
    sort: "score",
    setSort: vi.fn(),
    enabledSources: ["linkedin", "gupy"],
    toggleSource: vi.fn(),
    useAiOnSearch: true,
    setUseAiOnSearch: vi.fn(),
    searchRunning: false,
    searchStartedAt: null,
    analyzingJobId: null,
    detailFeedback: null,
    manualModalOpen: false,
    setManualModalOpen: vi.fn(),
    toasts: [],
    searchInputRef: { current: null },
    trackNames: { "ia-aplicada": "IA Aplicada", "backend-node": "Back-end Node.js / TypeScript" },
    trackOptions: tracks,
    loadRuns: vi.fn().mockResolvedValue(undefined),
    handleSelectJob: vi.fn().mockResolvedValue(undefined),
    handleStartSearch: vi.fn().mockResolvedValue(undefined),
    handleChangeJobStatus: vi.fn().mockResolvedValue(undefined),
    handleSaveNotes: vi.fn().mockResolvedValue(undefined),
    handleAnalyzeAi: vi.fn().mockResolvedValue(undefined),
    handleDeleteJob: vi.fn().mockResolvedValue(undefined),
    handlePruneJobs: vi.fn().mockResolvedValue(undefined),
    handleManualSubmit: vi.fn().mockResolvedValue(undefined),
    handleSaveProfile: vi.fn().mockResolvedValue(undefined),
    handleSaveSettings: vi.fn().mockResolvedValue(undefined),
    handleClearGemini: vi.fn().mockResolvedValue(undefined),
    pushToast: vi.fn(),
    ...overrides,
  };
}

describe("navegação", () => {
  it("marca a página atual, navega e mantém logo sem hover animado", () => {
    const onNavigate = vi.fn();
    render(
      <TopNav
        active="jobs"
        onNavigate={onNavigate}
        newCount={3}
        geminiOn
        searchRunning={false}
        query=""
        themeChoice="dark"
        onToggleTheme={vi.fn()}
        onOpenCommand={vi.fn()}
        onStartSearch={vi.fn()}
        onManual={vi.fn()}
      />
    );
    const nav = screen.getByRole("navigation", { name: "Navegação principal" });
    expect(within(nav).getByRole("button", { name: /Vagas/ })).toHaveAttribute("aria-current", "page");
    fireEvent.click(within(nav).getByRole("button", { name: "Perfil" }));
    expect(onNavigate).toHaveBeenCalledWith("profile");

    const logoMark = screen.getByRole("img", { name: "Logo Karreira" });
    expect(logoMark.getAttribute("class") || "").not.toMatch(/hover:scale|hover:rotate/);
  });

  it("barra inferior do celular navega", () => {
    const onNavigate = vi.fn();
    render(<BottomNav active="jobs" onNavigate={onNavigate} />);
    fireEvent.click(screen.getByRole("button", { name: /Radar/ }));
    expect(onNavigate).toHaveBeenCalledWith("runs");
  });
});

describe("card de vaga e modos de visualização", () => {
  it("nota acessível, selo nova e sem etiquetas vazias", () => {
    render(<JobRow job={{ ...job, salary: "  " }} selected={false} index={0} onSelect={vi.fn()} />);
    expect(screen.getByRole("img", { name: "Nota 86 de 100" })).toBeInTheDocument();
    expect(screen.getByText("nova")).toBeInTheDocument();
    expect(screen.queryByText("Não informado")).toBeNull();
    expect(screen.queryByText(/R\$/)).toBeNull();
  });

  it("alterna entre Split-view, Grid e Kanban", () => {
    const setViewMode = vi.fn();
    const kSplit = makeKarreiraState({ viewMode: "split", setViewMode });
    const { rerender } = render(<JobsScreen k={kSplit} profile={profile} tracks={tracks} />);

    fireEvent.click(screen.getByRole("button", { name: "Grid" }));
    expect(setViewMode).toHaveBeenCalledWith("grid" satisfies ViewMode);

    rerender(<JobsScreen k={makeKarreiraState({ viewMode: "grid", setViewMode })} profile={profile} tracks={tracks} />);
    expect(screen.getByRole("region", { name: "Grade de vagas" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Kanban" }));
    expect(setViewMode).toHaveBeenCalledWith("kanban" satisfies ViewMode);

    rerender(<JobsScreen k={makeKarreiraState({ viewMode: "kanban", setViewMode })} profile={profile} tracks={tracks} />);
    expect(screen.getByText(/Arraste qualquer card entre as colunas/)).toBeInTheDocument();
  });
});

describe("detalhe da vaga", () => {
  function renderDetail(extra = {}) {
    const props = {
      job: { ...job, tags: ["Python", "RAG"] },
      candidateSkills: ["Python"],
      analyzing: false,
      feedback: null,
      open: true,
      onChangeStatus: vi.fn(),
      onSaveNotes: vi.fn(),
      onAnalyze: vi.fn(),
      onDelete: vi.fn(),
      onClose: vi.fn(),
      ...extra,
    };
    render(<JobDetail {...props} />);
    return props;
  }

  it("muda a etapa com um clique no stepper", () => {
    const p = renderDetail();
    fireEvent.click(
      within(screen.getByRole("list", { name: "Etapa da candidatura" })).getByRole("button", {
        name: /Aplicada/,
      })
    );
    expect(p.onChangeStatus).toHaveBeenCalledWith(7, "aplicada");
  });

  it("exibe abas do AI Copilot, omite seção vazia e destaca skill do perfil", () => {
    renderDetail();
    expect(screen.getByText("✓ Python")).toBeInTheDocument();
    expect(screen.getByText("+ RAG")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Pontos & Lacunas" }));
    expect(screen.getByText("Você já tem")).toBeInTheDocument();
    expect(screen.queryByText("Vale estudar")).toBeNull();
    expect(screen.getByText("Combina muito com você")).toBeInTheDocument();
  });

  it("copia a mensagem pronta na aba Pitch", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderDetail();
    fireEvent.click(screen.getByRole("tab", { name: "Pitch" }));
    fireEvent.click(screen.getByRole("button", { name: "Copiar" }));
    expect(writeText).toHaveBeenCalledWith("Olá, recrutador!");
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "Copiado!" })).toBeInTheDocument());
  });

  it("fecha no botão Fechar", () => {
    const p = renderDetail();
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(p.onClose).toHaveBeenCalled();
  });
});

describe("busca (Radar)", () => {
  it("mostra a capivara correndo e as fontes durante a busca", () => {
    render(
      <SearchScreen
        running
        sources={["linkedin"]}
        runs={[]}
        onBack={vi.fn()}
        onRefresh={vi.fn()}
      />
    );
    expect(
      screen.getByRole("heading", { name: "A capivara saiu para buscar vagas" })
    ).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Capivara correndo/ })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Linha de chegada" })).toBeInTheDocument();
    expect(screen.queryByText("chegada")).toBeNull();
    expect(screen.getByText("LinkedIn")).toBeInTheDocument();
  });

  it("retoma a posição avançada da capivara ao voltar para a aba Radar", () => {
    render(
      <SearchScreen
        running
        startedAt={Date.now() - 8000}
        sources={["linkedin", "gupy"]}
        runs={[]}
        onBack={vi.fn()}
        onRefresh={vi.fn()}
      />
    );
    const runner = screen.getByRole("img", { name: /Capivara correndo/ }).parentElement!;
    const pct = Number.parseFloat(runner.style.left);
    expect(pct).toBeGreaterThan(55);
  });

  it("sem buscas mostra aviso, não quadro vazio", () => {
    render(
      <SearchScreen
        running={false}
        sources={[]}
        runs={[]}
        onBack={vi.fn()}
        onRefresh={vi.fn()}
      />
    );
    expect(screen.getByText("Nenhuma busca feita ainda.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Última busca")).toBeNull();
  });

  it("exibe novos portais e libera Glassdoor & Indeed apenas com chave Gemini", () => {
    const { rerender } = render(
      <SearchScreen
        running={false}
        sources={["linkedin", "catho"]}
        runs={[]}
        geminiConfigured={false}
        onToggleSource={vi.fn()}
        onBack={vi.fn()}
        onRefresh={vi.fn()}
      />
    );
    for (const label of ["Catho", "GeekHunter", "Remotar", "99jobs"]) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: "Glassdoor & Indeed (IA)" })).toBeDisabled();

    rerender(
      <SearchScreen
        running={false}
        sources={["linkedin", "gemini_search"]}
        runs={[]}
        geminiConfigured
        onToggleSource={vi.fn()}
        onBack={vi.fn()}
        onRefresh={vi.fn()}
      />
    );
    const glassdoorBtn = screen.getByRole("button", { name: "Glassdoor & Indeed (IA)" });
    expect(glassdoorBtn).not.toBeDisabled();
    expect(glassdoorBtn).toHaveAttribute("aria-pressed", "true");
  });
});

describe("perfil", () => {
  function renderProfile() {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<ProfileScreen profile={profile} tracks={tracks} onSave={onSave} />);
    return onSave;
  }

  it("Sênior zera o limite de anos", () => {
    renderProfile();
    fireEvent.click(screen.getByRole("button", { name: "Sênior" }));
    expect(screen.getByLabelText(/Máximo de anos/)).toHaveValue(0);
  });

  it("barra de alterações aparece só depois de mudar e Desfazer volta", () => {
    renderProfile();
    expect(screen.queryByRole("button", { name: "Desfazer" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Front-end/ }));
    fireEvent.click(screen.getByRole("button", { name: "Desfazer" }));
    expect(screen.queryByRole("button", { name: "Desfazer" })).toBeNull();
    expect(screen.getByRole("button", { name: /Front-end/ })).toHaveAttribute(
      "aria-pressed",
      "false"
    );
  });

  it("não deixa desmarcar a última área", () => {
    renderProfile();
    const node = screen.getByRole("button", { name: /Back-end Node/ });
    fireEvent.click(node);
    expect(node).toHaveAttribute("aria-pressed", "true");
  });

  it("salva com as áreas e níveis novos", async () => {
    const onSave = renderProfile();
    fireEvent.click(screen.getByRole("button", { name: /Front-end/ }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar perfil" }));
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "Salvar perfil" })).not.toBeDisabled());
    expect(onSave.mock.calls[0][0].preferences.tracks).toEqual(["backend-node", "frontend"]);
  });
});

describe("command palette", () => {
  it("filtra e aciona troca de modo", () => {
    const onChangeViewMode = vi.fn();
    const onClose = vi.fn();
    render(
      <CommandPalette
        open
        onClose={onClose}
        jobs={[job]}
        query=""
        viewMode="split"
        onApplyQuery={vi.fn()}
        onSelectJob={vi.fn()}
        onNavigate={vi.fn()}
        onChangeViewMode={onChangeViewMode}
        onToggleTheme={vi.fn()}
        onOpenManual={vi.fn()}
        onStartSearch={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Modo Kanban/ }));
    expect(onChangeViewMode).toHaveBeenCalledWith("kanban");
    expect(onClose).toHaveBeenCalled();
  });
});

describe("segurança de URLs", () => {
  it("rejeita esquemas inseguros, credenciais embutidas e hosts locais/privados", () => {
    expect(safeHttpUrl("javascript:alert(1)")).toBe("");
    expect(safeHttpUrl("http://127.0.0.1:8765/api/settings")).toBe("");
    expect(safeHttpUrl("http://localhost:3000/")).toBe("");
    expect(safeHttpUrl("http://169.254.169.254/latest")).toBe("");
    expect(safeHttpUrl("https://user:pass@site.com/vaga")).toBe("");
    expect(safeHttpUrl("https://www.catho.com.br/vagas/node-js/123")).toBe(
      "https://www.catho.com.br/vagas/node-js/123"
    );
  });
});
