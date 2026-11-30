import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FilterSelect } from "../FilterSelect";
import { JobDetail } from "../JobDetail";
import { JobsScreen } from "../JobsScreen";
import { RedFlagsSection } from "../RedFlagsSection";
import { ScoreRing } from "../ScoreRing";
import { job, makeKarreiraState } from "./fixtures";

afterEach(cleanup);

const OPTIONS = [
  { value: "", label: "Qualquer modalidade" },
  { value: "remoto_br", label: "Remoto (Brasil)" },
  { value: "hibrido", label: "Híbrido" },
  { value: "presencial", label: "Presencial" },
];

describe("FilterSelect (picklist acessível)", () => {
  it("expõe aria-haspopup=listbox, abre ao clicar, marca opção atual e seleciona outra", () => {
    const onChange = vi.fn();
    render(
      <FilterSelect
        ariaLabel="Filtrar por modalidade"
        value="remoto_br"
        options={OPTIONS}
        onChange={onChange}
        highlightActive
      />
    );

    const btn = screen.getByRole("button", { name: "Filtrar por modalidade" });
    expect(btn).toHaveAttribute("aria-haspopup", "listbox");
    expect(btn).toHaveAttribute("aria-expanded", "false");
    expect(btn).toHaveTextContent("Remoto (Brasil)");

    fireEvent.click(btn);
    expect(btn).toHaveAttribute("aria-expanded", "true");
    const listbox = screen.getByRole("listbox", { name: "Filtrar por modalidade" });
    const opts = within(listbox).getAllByRole("option");
    expect(opts).toHaveLength(4);
    expect(opts[1]).toHaveAttribute("aria-selected", "true");
    expect(opts[2]).toHaveAttribute("aria-selected", "false");

    fireEvent.click(opts[2]);
    expect(onChange).toHaveBeenCalledWith("hibrido");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(btn).toHaveAttribute("aria-expanded", "false");
    expect(document.activeElement).toBe(btn);
  });

  it("navega por teclado (ArrowDown, ArrowUp, Home, End) e seleciona com Enter/Espaço", () => {
    const onChange = vi.fn();
    render(
      <FilterSelect
        ariaLabel="Filtrar por modalidade"
        value=""
        options={OPTIONS}
        onChange={onChange}
      />
    );

    const btn = screen.getByRole("button", { name: "Filtrar por modalidade" });
    btn.focus();
    fireEvent.keyDown(btn, { key: "ArrowDown" });

    const listbox = screen.getByRole("listbox", { name: "Filtrar por modalidade" });
    expect(document.activeElement).toBe(listbox);

    fireEvent.keyDown(listbox, { key: "ArrowDown" });
    fireEvent.keyDown(listbox, { key: "ArrowDown" });
    fireEvent.keyDown(listbox, { key: "Enter" });

    expect(onChange).toHaveBeenCalledWith("hibrido");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(btn);

    fireEvent.keyDown(btn, { key: " " });
    const listbox2 = screen.getByRole("listbox", { name: "Filtrar por modalidade" });
    fireEvent.keyDown(listbox2, { key: "End" });
    fireEvent.keyDown(listbox2, { key: " " });
    expect(onChange).toHaveBeenCalledWith("presencial");
  });

  it("fecha com Esc sem alterar seleção, devolve foco ao botão e não propaga Esc para a página", () => {
    const onChange = vi.fn();
    const docEsc = vi.fn();
    const onDocKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") docEsc();
    };
    document.addEventListener("keydown", onDocKeyDown);

    try {
      render(
        <FilterSelect
          ariaLabel="Ordenar vagas"
          value="score"
          options={[
            { value: "score", label: "Maior match" },
            { value: "recent", label: "Mais recentes" },
          ]}
          onChange={onChange}
        />
      );

      const btn = screen.getByRole("button", { name: "Ordenar vagas" });
      fireEvent.click(btn);
      const listbox = screen.getByRole("listbox", { name: "Ordenar vagas" });

      fireEvent.keyDown(listbox, { key: "ArrowDown" });
      fireEvent.keyDown(listbox, { key: "Escape" });

      expect(onChange).not.toHaveBeenCalled();
      expect(screen.queryByRole("listbox")).toBeNull();
      expect(btn).toHaveAttribute("aria-expanded", "false");
      expect(document.activeElement).toBe(btn);
      expect(docEsc).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("keydown", onDocKeyDown);
    }
  });

  it("fecha ao clicar fora do componente", () => {
    render(
      <div>
        <FilterSelect
          ariaLabel="Filtrar por fonte"
          value=""
          options={[
            { value: "", label: "Todas fontes" },
            { value: "gupy", label: "Gupy" },
          ]}
          onChange={vi.fn()}
        />
        <button type="button">Fora</button>
      </div>
    );

    const btn = screen.getByRole("button", { name: "Filtrar por fonte" });
    fireEvent.click(btn);
    expect(screen.getByRole("listbox", { name: "Filtrar por fonte" })).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("button", { name: "Fora" }));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(btn).toHaveAttribute("aria-expanded", "false");
  });
});

describe("Polimento visual: JobsScreen, ScoreRing, Pitch e RedFlagsSection", () => {
  it("JobsScreen substitui os selects nativos por FilterSelect e preserva espaçamento do aviso de alertas", () => {
    const k = makeKarreiraState({
      hideStrongFlags: true,
      hiddenByFlags: 2,
      trackOptions: [
        { id: "backend_node", name: "Back-end Node", description: "APIs Node.js" },
        { id: "fullstack", name: "Full-stack", description: "Front e Back" },
      ],
    });
    const { container } = render(<JobsScreen k={k} profile={null} tracks={[]} />);

    expect(container.querySelectorAll("select")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Filtrar por modalidade" })).toHaveAttribute(
      "aria-haspopup",
      "listbox"
    );
    expect(screen.getByRole("button", { name: "Filtrar por trilha" })).toHaveAttribute(
      "aria-haspopup",
      "listbox"
    );
    expect(screen.getByRole("button", { name: "Filtrar por fonte" })).toHaveAttribute(
      "aria-haspopup",
      "listbox"
    );
    expect(screen.getByRole("button", { name: "Ordenar vagas" })).toHaveAttribute(
      "aria-haspopup",
      "listbox"
    );

    fireEvent.click(screen.getByRole("button", { name: "Filtrar por modalidade" }));
    fireEvent.click(screen.getByRole("option", { name: "Remoto (Brasil)" }));
    expect(k.setModality).toHaveBeenCalledWith("remoto");

    const notice = screen.getByText("2 vagas ocultas por alerta forte.");
    expect(notice).toHaveAttribute("data-hidden-by-flags");
    expect(notice.parentElement?.className).toContain("flex-col");
    expect(notice.parentElement?.className).toContain("gap-3");
  });

  it("ScoreRing centraliza o valor numericamente no centro do anel SVG", () => {
    const { container } = render(<ScoreRing score={90} size={70} />);
    const text = container.querySelector("svg text");
    expect(text).not.toBeNull();
    expect(text?.textContent).toBe("90");
    expect(text).toHaveAttribute("x", "28");
    expect(text).toHaveAttribute("y", "28");
    expect(text).toHaveAttribute("text-anchor", "middle");
    expect(text).toHaveAttribute("dominant-baseline", "central");
  });

  it("aba Pitch usa flex gap-4 entre o texto e o botão Copiar", () => {
    const pitchJob = {
      ...job,
      ai_pitch: "Olá! Tenho experiência com Node.js e TypeScript.",
      ai_summary: "Boa aderência.",
    };
    render(
      <JobDetail
        job={pitchJob}
        candidateSkills={["Node.js"]}
        geminiConfigured
        analyzing={false}
        feedback={null}
        onChangeStatus={vi.fn()}
        onSaveNotes={vi.fn().mockResolvedValue(true)}
        onAnalyze={vi.fn()}
        onDelete={vi.fn()}
        onClose={vi.fn()}
        open
      />
    );

    fireEvent.click(screen.getByRole("tab", { name: "Pitch" }));
    const copyBtn = screen.getByRole("button", { name: "Copiar" });
    expect(copyBtn.parentElement?.className).toContain("flex-col");
    expect(copyBtn.parentElement?.className).toContain("gap-4");
  });

  it("RedFlagsSection usa flex-col com gap entre cabeçalho, itens, blocos internos e rodapé", () => {
    const { container } = render(
      <RedFlagsSection
        flags={{
          version: 1,
          count: 1,
          strong_count: 0,
          level: "attention",
          items: [
            {
              id: "stale",
              severity: "attention",
              label: "Vaga antiga",
              message: "Publicada há cerca de 40 dias, segundo a fonte.",
              evidence: {
                field: "published_at",
                text: "Publicada em 20/10/2026.",
                match_start: 13,
                match_end: 23,
              },
              origin: "local",
            },
          ],
        }}
      />
    );

    const section = container.querySelector("[data-red-flags-section]");
    const item = container.querySelector("[data-red-flag='stale']");
    expect(section?.className).toContain("flex-col");
    expect(section?.className).toContain("gap-4");
    expect(item?.className).toContain("flex-col");
    expect(item?.className).toContain("gap-2.5");
  });
});
