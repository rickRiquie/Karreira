import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { JobDetail } from "../JobDetail";
import { JobRow } from "../JobsScreen";
import { ProfileScreen } from "../ProfileScreen";
import { SearchScreen } from "../SearchScreen";
import { BottomNav, Sidebar } from "../Shell";
import { job, profile, tracks } from "./fixtures";

describe("menu", () => {
  it("tem nomes simples, marca a página atual e navega", () => {
    const onNavigate = vi.fn();
    render(<Sidebar active="jobs" onNavigate={onNavigate} newCount={3} geminiOn summary="" themeChoice="system" onToggleTheme={vi.fn()} onManual={vi.fn()} />);
    const nav = screen.getByRole("navigation", { name: "Navegação principal" });
    expect(within(nav).getByRole("button", { name: /Vagas/ })).toHaveAttribute("aria-current", "page");
    fireEvent.click(within(nav).getByRole("button", { name: "Perfil" }));
    expect(onNavigate).toHaveBeenCalledWith("profile");
  });

  it("barra inferior do celular navega", () => {
    const onNavigate = vi.fn();
    render(<BottomNav active="jobs" onNavigate={onNavigate} />);
    fireEvent.click(screen.getByRole("button", { name: /Histórico/ }));
    expect(onNavigate).toHaveBeenCalledWith("runs");
  });
});

describe("card de vaga", () => {
  it("nota acessível, selo nova e sem etiquetas vazias", () => {
    render(<JobRow job={{ ...job, salary: "  " }} selected={false} index={0} onSelect={vi.fn()} />);
    expect(screen.getByRole("img", { name: "Nota 86 de 100" })).toBeInTheDocument();
    expect(screen.getByText("nova")).toBeInTheDocument();
    expect(screen.queryByText("Não informado")).toBeNull();
    expect(screen.queryByText(/R\$/)).toBeNull();
  });
});

describe("detalhe da vaga", () => {
  function renderDetail(extra = {}) {
    const props = { job, analyzing: false, feedback: null, open: true, onChangeStatus: vi.fn(), onSaveNotes: vi.fn(), onAnalyze: vi.fn(), onDelete: vi.fn(), onClose: vi.fn(), ...extra };
    render(<JobDetail {...props} />);
    return props;
  }

  it("muda a etapa com um clique", () => {
    const p = renderDetail();
    fireEvent.click(within(screen.getByRole("list", { name: "Etapa da candidatura" })).getByRole("button", { name: "Aplicada" }));
    expect(p.onChangeStatus).toHaveBeenCalledWith(7, "aplicada");
  });

  it("linguagem simples e seção vazia escondida", () => {
    renderDetail();
    expect(screen.getByText("Você já tem")).toBeInTheDocument();
    expect(screen.queryByText("Vale estudar")).toBeNull();
    expect(screen.getByText("Combina muito com você")).toBeInTheDocument();
  });

  it("copia a mensagem pronta", () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderDetail();
    fireEvent.click(screen.getByRole("button", { name: "Copiar" }));
    expect(writeText).toHaveBeenCalledWith("Olá, recrutador!");
  });

  it("fecha no celular", () => {
    const p = renderDetail();
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(p.onClose).toHaveBeenCalled();
  });
});

describe("busca", () => {
  it("mostra a capivara correndo e as fontes durante a busca", () => {
    render(<SearchScreen running sources={["linkedin"]} runs={[]} onBack={vi.fn()} onRefresh={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "A capivara saiu para buscar vagas" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Capivara correndo/ })).toBeInTheDocument();
    expect(screen.getByText("LinkedIn")).toBeInTheDocument();
  });

  it("sem buscas mostra aviso, não quadro vazio", () => {
    render(<SearchScreen running={false} sources={[]} runs={[]} onBack={vi.fn()} onRefresh={vi.fn()} />);
    expect(screen.getByText("Nenhuma busca feita ainda.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Última busca")).toBeNull();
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
    expect(screen.getByRole("button", { name: /Front-end/ })).toHaveAttribute("aria-pressed", "false");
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
    expect(onSave.mock.calls[0][0].preferences.tracks).toEqual(["backend-node", "frontend"]);
  });
});
