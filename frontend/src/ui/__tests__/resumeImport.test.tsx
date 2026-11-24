import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ResumeImportResponse, ResumeProposal } from "../../types";
import { ProfileScreen } from "../ProfileScreen";
import { LOCAL_PDF_NOTICE } from "../ResumeImport";
import { profile, tracks } from "./fixtures";

const GEMINI_NOTICE = "O arquivo será enviado ao Google Gemini para ser lido. Ele não fica guardado no Karreira.";
const LOCAL_NOTICE =
  "Leitura local: vou reconhecer as tecnologias e sugerir trilhas. Nome, resumo e experiências você confere depois.";

function proposal(over: Partial<ResumeProposal> = {}): ResumeProposal {
  return {
    name: "",
    target_role: "",
    location: "",
    summary: "",
    core_skills: [],
    differentials: [],
    languages: {},
    experience: [],
    tracks: [],
    target_levels: [],
    ...over,
  };
}

function setup(
  opts: {
    gemini?: boolean;
    result?: Partial<ResumeProposal>;
    error?: Error;
    withSaveAndSearch?: boolean;
  } = {}
) {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const onSaveAndSearch = opts.withSaveAndSearch ? vi.fn().mockResolvedValue(undefined) : undefined;
  const onImport = opts.error
    ? vi.fn().mockRejectedValue(opts.error)
    : vi.fn().mockResolvedValue({
        proposal: proposal(opts.result),
        source: opts.gemini ? "gemini" : "local",
        warnings: [],
      } satisfies ResumeImportResponse);
  render(
    <ProfileScreen
      profile={profile}
      tracks={tracks}
      onSave={onSave}
      onSaveAndSearch={onSaveAndSearch}
      geminiConfigured={Boolean(opts.gemini)}
      onImport={onImport}
    />
  );
  return { onSave, onSaveAndSearch, onImport };
}

function pick(name: string, size = 20) {
  const file = new File([new Uint8Array(size)], name);
  fireEvent.change(screen.getByLabelText("Arquivo do currículo"), { target: { files: [file] } });
}

describe("importar currículo", () => {
  it("aviso de envio ao Gemini para PDF", () => {
    setup({ gemini: true });
    pick("cv.pdf");
    const dialog = screen.getByRole("dialog", { name: "Importar currículo" });
    expect(within(dialog).getByText(GEMINI_NOTICE)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Enviar" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Cancelar" })).toBeInTheDocument();
  });

  it("PDF sem chave usa leitura local", async () => {
    const { onImport } = setup({ gemini: false });
    pick("cv.pdf");
    const dialog = screen.getByRole("dialog", { name: "Importar currículo" });
    expect(within(dialog).getByText(LOCAL_PDF_NOTICE)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(onImport).toHaveBeenCalled());
    expect(onImport.mock.calls[0][0]).toMatchObject({ filename: "cv.pdf", use_ai: false });
  });

  it("PDF com chave pode escolher só leitura local", async () => {
    const { onImport } = setup({ gemini: true });
    pick("cv.pdf");
    expect(screen.getByText(GEMINI_NOTICE)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Só leitura local" }));
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(onImport).toHaveBeenCalled());
    expect(onImport.mock.calls[0][0].use_ai).toBe(false);
  });

  it("Word sem chave usa leitura local", async () => {
    const { onImport } = setup({ gemini: false });
    pick("cv.docx");
    expect(screen.getByText(LOCAL_NOTICE)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(onImport).toHaveBeenCalled());
    expect(onImport.mock.calls[0][0]).toMatchObject({ filename: "cv.docx", use_ai: false });
    expect(typeof onImport.mock.calls[0][0].content_base64).toBe("string");
  });

  it("Word com chave pode escolher só leitura local", async () => {
    const { onImport } = setup({ gemini: true });
    pick("cv.docx");
    expect(screen.getByText(GEMINI_NOTICE)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Só leitura local" }));
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(onImport).toHaveBeenCalled());
    expect(onImport.mock.calls[0][0].use_ai).toBe(false);
  });

  it("recusa arquivo acima de 5 MB sem enviar", () => {
    const { onImport } = setup({ gemini: true });
    pick("cv.pdf", 5 * 1024 * 1024 + 1);
    expect(screen.getByRole("alert")).toHaveTextContent("5 MB");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onImport).not.toHaveBeenCalled();
  });

  it("prévia aplica ao formulário e a barra aparece", async () => {
    const { onSave } = setup({
      gemini: true,
      result: { summary: "Sou dev back-end com APIs.", core_skills: ["FastAPI"] },
    });
    pick("cv.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    const preview = await screen.findByRole("dialog", { name: "O que encontrei no seu currículo" });
    expect(within(preview).getByRole("checkbox", { name: /Resumo/ })).toBeChecked();
    expect(within(preview).getByRole("checkbox", { name: /Tecnologias/ })).toBeChecked();
    fireEvent.click(within(preview).getByRole("button", { name: "Aplicar ao perfil" }));

    expect(screen.getByDisplayValue("Sou dev back-end com APIs.")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Node.js, FastAPI")).toBeInTheDocument();
    expect(screen.getByText(/Você mudou o perfil/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Desfazer/ }));
    expect(screen.getByDisplayValue("Node.js")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("aplicar níveis recalcula o limite de anos", async () => {
    setup({ gemini: true, result: { target_levels: ["senior"] } });
    pick("cv.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    const preview = await screen.findByRole("dialog", { name: "O que encontrei no seu currículo" });
    const levels = within(preview).getByRole("checkbox", { name: /Níveis/ });
    if (!(levels as HTMLInputElement).checked) fireEvent.click(levels);
    fireEvent.click(within(preview).getByRole("button", { name: "Aplicar ao perfil" }));
    expect(screen.getByLabelText(/Máximo de anos/)).toHaveValue(0);
  });

  it("prévia usa o perfil como está quando a leitura termina", async () => {
    let resolve!: (r: ResumeImportResponse) => void;
    const onImport = vi.fn(() => new Promise<ResumeImportResponse>((r) => (resolve = r)));
    render(
      <ProfileScreen profile={profile} tracks={tracks} onSave={vi.fn()} geminiConfigured onImport={onImport} />
    );
    pick("cv.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(onImport).toHaveBeenCalled());
    fireEvent.change(screen.getByDisplayValue("Santos - SP"), { target: { value: "Recife - PE" } });
    resolve({ proposal: proposal({ location: "Olinda - PE" }), source: "gemini", warnings: [] });
    const preview = await screen.findByRole("dialog", { name: "O que encontrei no seu currículo" });
    expect(within(preview).getByText("Recife - PE")).toBeInTheDocument();
    expect(within(preview).queryByText("Santos - SP")).toBeNull();
  });

  it("mostra erro do servidor", async () => {
    setup({ gemini: true, error: new Error("Gemini fora do ar") });
    pick("cv.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Gemini fora do ar");
    expect(screen.getByRole("button", { name: "Importar currículo" })).toBeEnabled();
  });

  it("salvar envia experiências importadas", async () => {
    const exp = [{ role: "Dev Júnior", company: "Empresa X", period: "2024", highlights: [] }];
    const { onSave } = setup({ gemini: true, result: { experience: exp } });
    pick("cv.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    const preview = await screen.findByRole("dialog", { name: "O que encontrei no seu currículo" });
    fireEvent.click(within(preview).getByRole("button", { name: "Aplicar ao perfil" }));
    expect(screen.getByText(/1 experiência/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Salvar perfil/ }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0].experience).toEqual(exp);
  });

  it("substitui trilha padrão sem interseção e aplica e busca direto", async () => {
    const { onSaveAndSearch } = setup({
      gemini: true,
      withSaveAndSearch: true,
      result: {
        location: "Curitiba - PR, Brasil",
        core_skills: ["React", "TypeScript"],
        tracks: ["frontend"],
      },
    });
    pick("cv.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    const preview = await screen.findByRole("dialog", { name: "O que encontrei no seu currículo" });
    expect(within(preview).getByRole("checkbox", { name: /Substituir áreas atuais/ })).toBeChecked();
    expect(within(preview).getByRole("checkbox", { name: /Filtro híbrido\/presencial/ })).toBeChecked();
    fireEvent.click(within(preview).getByRole("button", { name: "Aplicar e buscar vagas" }));
    await waitFor(() => expect(onSaveAndSearch).toHaveBeenCalled());
    const saved = onSaveAndSearch!.mock.calls[0][0];
    expect(saved.preferences.tracks).toEqual(["frontend"]);
    expect(saved.preferences.allowed_local_cities).toEqual(["Curitiba"]);
    expect(saved.preferences.allowed_local_states).toEqual(["PR"]);
  });
});
