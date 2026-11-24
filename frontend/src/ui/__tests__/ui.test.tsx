import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ViewMode } from "../../useKarreira";
import { CommandPalette } from "../CommandPalette";
import { JobDetail } from "../JobDetail";
import { JobRow, JobsScreen } from "../JobsScreen";
import { ProfileScreen } from "../ProfileScreen";
import { SearchScreen } from "../SearchScreen";
import { BottomNav, TopNav } from "../Shell";
import { safeHttpUrl } from "../../utils";
import { job, makeKarreiraState, profile, tracks } from "./fixtures";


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

  it("estado vazio da lista de vagas oferece botão Importar currículo", () => {
    const openResumeImport = vi.fn();
    const kEmpty = makeKarreiraState({ jobs: [], openResumeImport });
    render(<JobsScreen k={kEmpty} profile={profile} tracks={tracks} />);
    fireEvent.click(screen.getByRole("button", { name: "Importar currículo" }));
    expect(openResumeImport).toHaveBeenCalled();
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
