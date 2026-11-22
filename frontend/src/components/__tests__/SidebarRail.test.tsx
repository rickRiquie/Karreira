import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SidebarRail } from "../SidebarRail";

function renderRail(onSelectTab = vi.fn(), onToggleTheme = vi.fn()) {
  render(
    <SidebarRail
      activeTab="jobs"
      onSelectTab={onSelectTab}
      newJobsCount={3}
      highMatchRatio={0.5}
      profile={null}
      health={null}
      theme="light"
      themeChoice="light"
      onToggleTheme={onToggleTheme}
      searchRunning={false}
      onStartSearch={vi.fn()}
      onOpenManual={vi.fn()}
      onGoToSettings={vi.fn()}
    />
  );
  return { onSelectTab, onToggleTheme };
}

describe("menu", () => {
  it("usa nomes simples e marca a página atual", () => {
    renderRail();
    const nav = screen.getByRole("navigation", { name: "Navegação principal" });
    for (const label of ["Vagas", "Perfil", "Histórico", "Configurações"]) {
      expect(within(nav).getByRole("button", { name: new RegExp(label) })).toBeInTheDocument();
    }
    expect(within(nav).getByRole("button", { name: /Vagas/ })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByText(/Telemetria|Estúdio|Central de IA/)).toBeNull();
  });

  it("navega para o perfil", () => {
    const { onSelectTab } = renderRail();
    const nav = screen.getByRole("navigation", { name: "Navegação principal" });
    fireEvent.click(within(nav).getByRole("button", { name: /Perfil/ }));
    expect(onSelectTab).toHaveBeenCalledWith("profile");
  });

  it("botão de tema chama a troca", () => {
    const { onToggleTheme } = renderRail();
    fireEvent.click(screen.getAllByRole("button", { name: "Alternar tema" })[0]);
    expect(onToggleTheme).toHaveBeenCalled();
  });
});
