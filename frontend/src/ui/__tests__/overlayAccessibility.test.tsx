import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ModalDialog, SlideDrawer } from "../Overlay";

describe("Overlay acessível (ModalDialog e SlideDrawer)", () => {
  it("prende o foco com Tab / Shift+Tab, marca #app-shell como inert e fecha no Escape", async () => {
    const onClose = vi.fn();
    render(
      <div>
        <div id="app-shell">
          <button type="button">Fora do modal</button>
        </div>
        <ModalDialog open onClose={onClose} ariaLabel="Modal de teste">
          <button type="button">Primeiro</button>
          <button type="button">Segundo</button>
        </ModalDialog>
      </div>
    );

    const shell = document.getElementById("app-shell")!;
    expect(shell.hasAttribute("inert")).toBe(true);

    const first = screen.getByRole("button", { name: "Primeiro" });
    const second = screen.getByRole("button", { name: "Segundo" });

    await waitFor(() => expect(first).toHaveFocus());

    second.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(first).toHaveFocus();

    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(second).toHaveFocus();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("restaura o foco ao elemento acionador ao desmontar e remove inert", async () => {
    const { rerender } = render(
      <div>
        <div id="app-shell">
          <button type="button">Gatilho</button>
        </div>
      </div>
    );
    const trigger = screen.getByRole("button", { name: "Gatilho" });
    trigger.focus();
    expect(trigger).toHaveFocus();

    rerender(
      <div>
        <div id="app-shell">
          <button type="button">Gatilho</button>
        </div>
        <SlideDrawer open onClose={vi.fn()} ariaLabel="Detalhe da vaga">
          <button type="button">Fechar interno</button>
        </SlideDrawer>
      </div>
    );

    await waitFor(() => expect(screen.getByRole("button", { name: "Fechar interno" })).toHaveFocus());

    rerender(
      <div>
        <div id="app-shell">
          <button type="button">Gatilho</button>
        </div>
        <SlideDrawer open={false} onClose={vi.fn()} ariaLabel="Detalhe da vaga">
          <button type="button">Fechar interno</button>
        </SlideDrawer>
      </div>
    );

    expect(document.getElementById("app-shell")!.hasAttribute("inert")).toBe(false);
    expect(trigger).toHaveFocus();
  });

  it("marca data-instant em atalhos de teclado (CommandPalette 0ms)", () => {
    render(
      <ModalDialog open onClose={vi.fn()} instant ariaLabel="Busca rápida">
        <input aria-label="Campo" />
      </ModalDialog>
    );
    expect(screen.getByRole("dialog", { name: "Busca rápida" })).toHaveAttribute(
      "data-instant",
      "true"
    );
  });

  it("continua clicável quando é aberto de dentro do #app-shell (Kanban)", () => {
    const onClose = vi.fn();
    render(
      <div id="app-shell">
        <main>
          <SlideDrawer open onClose={onClose} ariaLabel="Detalhe da vaga">
            <button type="button" onClick={onClose}>
              Fechar
            </button>
          </SlideDrawer>
          <ModalDialog open onClose={vi.fn()} ariaLabel="Modal interno">
            <button type="button">Ok</button>
          </ModalDialog>
        </main>
      </div>
    );

    const shell = document.getElementById("app-shell")!;
    expect(shell.hasAttribute("inert")).toBe(true);
    for (const name of ["Detalhe da vaga", "Modal interno"]) {
      const panel = screen.getByRole("dialog", { name });
      expect(panel.closest("[inert]")).toBeNull();
      expect(shell.contains(panel)).toBe(false);
    }
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
