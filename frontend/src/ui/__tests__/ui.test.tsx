import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ViewMode } from "../../useKarreira";
import { safeHttpUrl } from "../../utils";
import { CommandPalette } from "../CommandPalette";
import { JobDetail } from "../JobDetail";
import { JobRow, JobsScreen } from "../JobsScreen";
import { ProfileScreen } from "../ProfileScreen";
import { SearchScreen } from "../SearchScreen";
import { AppSidebar, BottomNav } from "../Shell";
import { job, makeKarreiraState, profile, tracks } from "./fixtures";

describe("navegação", () => {
  it("Sidebar marca a página atual, navega, anuncia o tema ativo e mantém logo sem hover scale", () => {
    const onNavigate = vi.fn();
    render(
      <AppSidebar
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

    expect(screen.getByRole("button", { name: /Alternar tema \(atual: Escuro\)/ })).toBeInTheDocument();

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

describe("card de vaga, filtros ortogonais e modos de visualização", () => {
  it("exibe nota única acessível, selo de origem IA/Local e omite etiquetas vazias", () => {
    const { rerender } = render(
      <JobRow job={{ ...job, salary: "  ", analysis_source: "gemini" }} selected={false} onSelect={vi.fn()} />
    );
    expect(screen.getByRole("img", { name: "Nota 86 de 100" })).toBeInTheDocument();
    expect(screen.getByText("IA")).toBeInTheDocument();
    expect(screen.getByText("nova")).toBeInTheDocument();
    expect(screen.queryByText("Não informado")).toBeNull();
    expect(screen.queryByText(/R\$/)).toBeNull();

    rerender(
      <JobRow job={{ ...job, analysis_source: "heuristic" }} selected={false} onSelect={vi.fn()} />
    );
    expect(screen.getByText("Local")).toBeInTheDocument();
  });

  it("combina etapa e filtro de alto match sem resetar o status ativo", () => {
    const setActiveStatus = vi.fn();
    const setMinScore = vi.fn();
    const k = makeKarreiraState({
      activeStatus: "nova",
      setActiveStatus,
      minScore: 0,
      setMinScore,
    });
    render(<JobsScreen k={k} profile={profile} tracks={tracks} />);

    fireEvent.click(screen.getByRole("button", { name: /Alto match 75%\+/ }));
    expect(setMinScore).toHaveBeenCalledWith(75);
    expect(setActiveStatus).not.toHaveBeenCalled();
  });

  it("diferencia estado vazio por filtros ativos de primeiro acesso sem vagas", () => {
    const clearFilters = vi.fn();
    const kFiltered = makeKarreiraState({
      jobs: [],
      activeStatus: "entrevista",
      clearFilters,
    });
    render(<JobsScreen k={kFiltered} profile={profile} tracks={tracks} />);
    expect(screen.getByText("Nenhuma vaga combina com estes filtros")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros ativos" }));
    expect(clearFilters).toHaveBeenCalled();
  });

  it("alterna entre Lista e Kanban e permite mover etapa pelo menu acessível (incluindo Ignorada)", () => {
    const setViewMode = vi.fn();
    const handleChangeJobStatus = vi.fn();
    const kSplit = makeKarreiraState({ viewMode: "split", setViewMode });
    const { rerender } = render(<JobsScreen k={kSplit} profile={profile} tracks={tracks} />);

    fireEvent.click(screen.getByRole("button", { name: "Kanban" }));
    expect(setViewMode).toHaveBeenCalledWith("kanban" satisfies ViewMode);

    rerender(
      <JobsScreen
        k={makeKarreiraState({ viewMode: "kanban", setViewMode, handleChangeJobStatus })}
        profile={profile}
        tracks={tracks}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Mover etapa/ }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Ignorada" }));
    expect(handleChangeJobStatus).toHaveBeenCalledWith(job.id, "ignorada");
  });
});

describe("detalhe da vaga", () => {
  function renderDetail(extra = {}) {
    const props = {
      job: { ...job, tags: ["Python", "RAG"] },
      candidateSkills: ["Python"],
      geminiConfigured: true,
      analyzing: false,
      feedback: null,
      open: true,
      onChangeStatus: vi.fn(),
      onSaveNotes: vi.fn().mockResolvedValue(undefined),
      onAnalyze: vi.fn(),
      onDelete: vi.fn(),
      onOpenSettings: vi.fn(),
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

  it("exibe abas ARIA completas, navega com setas ←/→ e destaca skill do perfil", () => {
    renderDetail();
    expect(screen.getByText("Python")).toBeInTheDocument();
    expect(screen.getByText("RAG")).toBeInTheDocument();

    const summaryTab = screen.getByRole("tab", { name: "Resumo" });
    fireEvent.keyDown(summaryTab, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Pontos & Lacunas" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    expect(screen.getByRole("tabpanel")).toBeInTheDocument();
    expect(screen.getByText("Você já tem")).toBeInTheDocument();
    expect(screen.queryByText("Vale estudar")).toBeNull();
  });

  it("recolhe abas vazias em vaga local e direciona para Ajustes quando sem chave Gemini", () => {
    const p = renderDetail({
      job: {
        ...job,
        analysis_source: "heuristic",
        ai_summary: "",
        ai_strengths: [],
        ai_gaps: [],
        ai_cv_tips: [],
        ai_pitch: "",
      },
      geminiConfigured: false,
    });
    expect(screen.queryByRole("tablist")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Configurar Gemini" }));
    expect(p.onOpenSettings).toHaveBeenCalled();
  });

  it("salva anotações automaticamente com debounce e exige confirmação antes de excluir", async () => {
    vi.useFakeTimers();
    try {
      const p = renderDetail();
      fireEvent.change(screen.getByLabelText("Suas anotações"), {
        target: { value: "Entrevista marcada para sexta" },
      });
      await act(async () => {
        vi.advanceTimersByTime(750);
      });
      expect(p.onSaveNotes).toHaveBeenCalledWith(7, "Entrevista marcada para sexta", {
        silent: true,
      });

      fireEvent.click(screen.getByRole("button", { name: /Excluir vaga/ }));
      expect(p.onDelete).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Confirmar exclusão" }));
      expect(p.onDelete).toHaveBeenCalledWith(7);
    } finally {
      vi.useRealTimers();
    }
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

describe("busca (Radar honesto)", () => {
  it("mostra a capivara correndo, cronômetro real e fontes em coleta sem fingir conclusão por fonte", () => {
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
    expect(
      screen.getByRole("heading", { name: "A capivara saiu para buscar vagas" })
    ).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Capivara correndo/ })).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Coleta em andamento" })).toBeInTheDocument();
    expect(screen.getByLabelText(/Tempo decorrido: 00:08/)).toBeInTheDocument();
    expect(screen.getByText("LinkedIn")).toBeInTheDocument();
    expect(screen.queryByText("concluída")).toBeNull();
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

  it("salva com as áreas e níveis novos e remove search_queries legado", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const legacyProfile = {
      ...profile,
      search_queries: ["Node legado"],
      preferences: { ...profile.preferences, search_queries: ["Node legado"] },
    };
    render(<ProfileScreen profile={legacyProfile} tracks={tracks} onSave={onSave} />);
    fireEvent.click(screen.getByRole("button", { name: /Front-end/ }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar perfil" }));
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "Salvar perfil" })).not.toBeDisabled());
    expect(onSave.mock.calls[0][0].preferences.tracks).toEqual(["backend-node", "frontend"]);
    expect(onSave.mock.calls[0][0].preferences.search_queries).toBeUndefined();
    expect(onSave.mock.calls[0][0].search_queries).toBeUndefined();
  });

  it("barra de alterações permite salvar e buscar vagas", async () => {
    const onSaveAndSearch = vi.fn().mockResolvedValue(undefined);
    render(<ProfileScreen profile={profile} tracks={tracks} onSave={vi.fn()} onSaveAndSearch={onSaveAndSearch} />);
    fireEvent.click(screen.getByRole("button", { name: /Front-end/ }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar e buscar vagas" }));
    await vi.waitFor(() => expect(onSaveAndSearch).toHaveBeenCalled());
  });

  it("estado vazio inicial da lista de vagas oferece botão Importar currículo", () => {
    const openResumeImport = vi.fn();
    const kEmpty = makeKarreiraState({
      jobs: [],
      stats: { total: 0, high_match: 0, gemini_analyzed: 0, heuristic_only: 0, by_status: { nova: 0, salva: 0, aplicada: 0, entrevista: 0, ignorada: 0 } },
      openResumeImport,
    });
    render(<JobsScreen k={kEmpty} profile={profile} tracks={tracks} />);
    fireEvent.click(screen.getByRole("button", { name: "Importar currículo" }));
    expect(openResumeImport).toHaveBeenCalled();
  });
});

describe("command palette", () => {
  it("navega opções com ArrowDown e executa o comando no Enter", () => {
    const onChangeViewMode = vi.fn();
    const onSelectJob = vi.fn();
    const onClose = vi.fn();
    render(
      <CommandPalette
        open
        onClose={onClose}
        jobs={[job]}
        query=""
        viewMode="split"
        onApplyQuery={vi.fn()}
        onSelectJob={onSelectJob}
        onNavigate={vi.fn()}
        onChangeViewMode={onChangeViewMode}
        onToggleTheme={vi.fn()}
        onOpenManual={vi.fn()}
        onStartSearch={vi.fn()}
      />
    );
    const input = screen.getByRole("combobox");
    // idx 0 = job, idx 1 = Modo Lista, idx 2 = Modo Kanban
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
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
