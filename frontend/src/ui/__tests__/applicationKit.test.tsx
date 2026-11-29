import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { KIT_SENT_TOAST, useKarreira } from "../../useKarreira";
import { profile, tracks } from "./fixtures";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError } from "../../api";
import type { ApplicationKit, Job } from "../../types";
import { BUSY_NOTICE, useApplicationKit, KIT_SAVE_DEBOUNCE_MS } from "../../useApplicationKit";
import { ApplicationKitPanel, kitToPlainText, REVIEW_NOTICE } from "../ApplicationKitPanel";
import { JobDetail } from "../JobDetail";
import { ModalDialog, SlideDrawer } from "../Overlay";
import { job, makeKit } from "./fixtures";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function Harness({
  jobOverride,
  aiReady = true,
  onMarkSent = vi.fn(),
  onDownload = vi.fn(),
}: {
  jobOverride?: Partial<Job>;
  aiReady?: boolean;
  onMarkSent?: (id: number) => void;
  onDownload?: (url: string) => void;
}) {
  const state = useApplicationKit(job.id);
  return (
    <ApplicationKitPanel
      open
      onClose={vi.fn()}
      job={{ ...job, ...jobOverride }}
      state={state}
      aiLabel="Claude"
      aiReady={aiReady}
      aiUnavailableReason="Cota do Claude esgotada; tente mais tarde. O pacote local funciona sem IA."
      onMarkSent={onMarkSent}
      onDownload={onDownload}
    />
  );
}

async function renderWithKit(kit: ApplicationKit | null, props: Parameters<typeof Harness>[0] = {}) {
  vi.spyOn(api, "getKit").mockResolvedValue({ kit });
  render(<Harness {...props} />);
  await waitFor(() => expect(screen.queryByText("Carregando pacote…")).toBeNull());
}

const field = (label: string) => document.querySelector(`[data-kit-field="${label}"]`) as HTMLElement;

describe("Pacote de candidatura · geração", () => {
  it("na ficha, 'Preparar candidatura' abre o painel e gera no modo local só no clique", async () => {
    const getKit = vi.spyOn(api, "getKit").mockResolvedValue({ kit: null });
    const createKit = vi.spyOn(api, "createKit").mockResolvedValue({ kit: makeKit({ source: "local", ai_label: "" }) });
    render(
      <JobDetail
        job={job}
        aiLabel="Claude"
        aiReady={false}
        aiUnavailableReason="Claude precisa entrar na conta (veja Ajustes). O pacote local funciona sem IA."
        analyzing={false}
        feedback={null}
        onChangeStatus={vi.fn()}
        onSaveNotes={vi.fn()}
        onAnalyze={vi.fn()}
        onDelete={vi.fn()}
        open
        onClose={vi.fn()}
      />
    );
    expect(getKit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Preparar candidatura" }));
    const dialog = await screen.findByRole("dialog", { name: "Pacote de candidatura" });
    await waitFor(() => expect(getKit).toHaveBeenCalledWith(job.id));
    expect(within(dialog).getByText(new RegExp(REVIEW_NOTICE.replace(/[.:]/g, ".")))).toBeInTheDocument();

    const aiBtn = within(dialog).getByRole("button", { name: "Preparar com IA" });
    expect(aiBtn).toBeDisabled();
    expect(aiBtn).toHaveAccessibleDescription(/Claude precisa entrar na conta/);
    expect(createKit).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Preparar no modo local" }));
    await waitFor(() => expect(createKit).toHaveBeenCalledWith(job.id, { mode: "local", overwrite_edits: false }));
    expect(await within(dialog).findByRole("heading", { name: "CV ajustado" })).toBeInTheDocument();
  });

  it("com IA mostra o tempo esperado e, se a IA falhar, avisa que usou o pacote local", async () => {
    let resolve: (v: { kit: ApplicationKit; warnings: string[]; ai_error_kind: string }) => void = () => undefined;
    vi.spyOn(api, "createKit").mockReturnValue(new Promise((r) => (resolve = r)));
    await renderWithKit(null);
    fireEvent.click(screen.getByRole("button", { name: "Preparar com Claude" }));
    expect(await screen.findByText("Preparando com o Claude… pode levar até 1 min.")).toBeInTheDocument();
    await act(async () => {
      resolve({ kit: makeKit({ source: "local" }), warnings: ["Cota do Claude esgotada."], ai_error_kind: "quota" });
    });
    const box = document.querySelector("[data-kit-warnings]") as HTMLElement;
    expect(box.textContent).toContain("Não deu para usar a IA agora; mostrei o pacote local.");
    expect(box.textContent).toContain("Cota do Claude esgotada.");
  });

  it("gerar de novo com edições pede confirmação (409) antes de substituir", async () => {
    const edited = makeKit();
    edited.recruiter_message = { ...edited.recruiter_message, text: "Meu texto", origin: "user", edited: true };
    vi.spyOn(api, "updateKit").mockResolvedValue({ kit: edited });
    const createKit = vi
      .spyOn(api, "createKit")
      .mockRejectedValueOnce(new ApiError("Pacote tem edições", 409, { has_edits: true }))
      .mockResolvedValueOnce({ kit: makeKit() });
    await renderWithKit(edited);

    fireEvent.click(screen.getByRole("button", { name: "Gerar de novo (local)" }));
    const conflict = await screen.findByRole("alertdialog", { name: "Substituir edições" });
    expect(createKit).toHaveBeenCalledTimes(1);
    fireEvent.click(within(conflict).getByRole("button", { name: "Substituir edições" }));
    await waitFor(() => expect(createKit).toHaveBeenLastCalledWith(job.id, { mode: "local", overwrite_edits: true }));
  });
});

describe("Pacote de candidatura · respostas do servidor", () => {
  it("409 busy avisa que a IA está ocupada, sem pedir para substituir edições", async () => {
    vi.spyOn(api, "createKit").mockRejectedValue(new ApiError("ocupado", 409, { ai_error_kind: "busy" }));
    await renderWithKit(makeKit());
    fireEvent.click(screen.getByRole("button", { name: "Gerar de novo com Claude" }));
    expect((await screen.findByText(BUSY_NOTICE)).closest("[data-kit-notice]")).toHaveAttribute("role", "status");
    expect(screen.queryByRole("alertdialog", { name: "Substituir edições" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("429 por frequência mostra a mensagem do servidor como aviso leve", async () => {
    vi.spyOn(api, "createKit").mockRejectedValue(
      new ApiError("Aguarde 12 s para gerar de novo com IA nesta vaga.", 429, {})
    );
    await renderWithKit(makeKit());
    fireEvent.click(screen.getByRole("button", { name: "Gerar de novo com Claude" }));
    expect(await screen.findByText("Aguarde 12 s para gerar de novo com IA nesta vaga.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("409 sem has_edits (outro motivo) vira erro, não confirmação", async () => {
    vi.spyOn(api, "createKit").mockRejectedValue(new ApiError("Conflito", 409, {}));
    await renderWithKit(makeKit());
    fireEvent.click(screen.getByRole("button", { name: "Gerar de novo (local)" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Conflito");
    expect(screen.queryByRole("alertdialog", { name: "Substituir edições" })).toBeNull();
  });

  it("usa o review_notice do back-end no aviso fixo e mantém 'Nada é enviado pelo Karreira'", async () => {
    await renderWithKit(makeKit({ review_notice: "Revise tudo antes de enviar (aviso do servidor)." }));
    const notice = document.querySelector("[data-kit-review-notice]") as HTMLElement;
    expect(notice.textContent).toContain("Revise tudo antes de enviar (aviso do servidor).");
    expect(notice.textContent).toContain("Nada é enviado pelo Karreira");
  });

  it("formação e certificações em texto ou objeto aparecem como texto", async () => {
    await renderWithKit(
      makeKit({
        cv: {
          ...makeKit().cv,
          education: ["Bacharel em SI — UFX (2019)", { course: "MBA", institution: "USP" }],
          certifications: [{ name: "AWS Cloud Practitioner", year: 2024 }],
        },
      })
    );
    const app = document.querySelector("[data-application-kit]") as HTMLElement;
    expect(app.textContent).toContain("Bacharel em SI — UFX (2019)");
    expect(app.textContent).toContain("MBA · USP");
    expect(app.textContent).toContain("AWS Cloud Practitioner · 2024");
  });
});

describe("Pacote de candidatura · conteúdo honesto", () => {
  it("mostra origem, Alterado/Igual ao perfil e alterna Ver original", async () => {
    await renderWithKit(makeKit());
    const summary = field("Resumo");
    expect(within(summary).getByText("Sugerido pelo Claude")).toBeInTheDocument();
    expect(summary.querySelector('[data-kit-compare="changed"]')?.textContent).toBe("Alterado");
    expect(field("Título do CV").querySelector('[data-kit-compare="same"]')?.textContent).toBe("Igual ao perfil");
    expect(within(field("Título do CV")).getByText("Do seu perfil")).toBeInTheDocument();

    const toggle = within(summary).getByRole("button", { name: "Ver original de Resumo" });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(within(summary).getByText("Desenvolvo APIs em Python.")).toBeInTheDocument();
    expect(within(summary).queryByRole("textbox")).toBeNull();
  });

  it("destaca exageros com <mark> acessível e contador de trechos", async () => {
    await renderWithKit(makeKit());
    expect(document.querySelector("[data-kit-flag-count]")?.textContent).toBe("2 trechos para verificar");
    const mark = field("Resumo").querySelector("mark") as HTMLElement;
    expect(mark.textContent).toBe("Liderei");
    const note = document.getElementById(mark.getAttribute("aria-describedby") || "");
    expect(note?.textContent).toBe("verifique se é verdade");
  });

  it("[preencha], pretensão com origem + 'confirme o valor' e checklist com texto (não só cor)", async () => {
    await renderWithKit(makeKit());
    expect(within(field("Disponibilidade para início")).getByText("Falta sua resposta")).toBeInTheDocument();
    expect(within(field("Disponibilidade para início")).getByRole("textbox")).toHaveAttribute("aria-invalid", "true");
    const salary = document.querySelector("[data-kit-salary]") as HTMLElement;
    expect(salary.textContent).toContain("R$ 6.000 – R$ 8.000 (CLT)");
    expect(salary.textContent).toContain("origem: Estimativa local");
    expect(salary.textContent).toContain("confirme o valor");

    const list = screen.getByRole("list", { name: "Requisitos da vaga" });
    const items = within(list).getAllByRole("listitem");
    expect(items[0].textContent).toContain("Tenho");
    expect(items[0].textContent).toContain("core_skills: Python");
    expect(items[1].textContent).toContain("Lacuna");
    expect(items[2].textContent).toContain("Conferir");
    expect(items[2].textContent).toContain("sugerido pela IA");
    expect(document.querySelectorAll("[data-kit-check=met]").length).toBe(1);
  });

  it("renderiza texto da IA como texto puro (sem HTML nem autolink)", async () => {
    const kit = makeKit();
    kit.recruiter_message = { ...kit.recruiter_message, text: '<img src=x onerror=alert(1)> veja https://evil.example' };
    await renderWithKit(kit);
    expect(document.querySelector("[data-application-kit] img")).toBeNull();
    expect(document.querySelector('[data-application-kit] a[href*="evil"]')).toBeNull();
    expect(within(field("Mensagem")).getByRole("textbox")).toHaveValue(kit.recruiter_message.text);
  });
});

describe("Pacote de candidatura · edição sem perda", () => {
  it("editar vira 'Editado por você', limpa os flags do campo e salva com debounce de 800 ms", async () => {
    await renderWithKit(makeKit());
    vi.useFakeTimers();
    const update = vi.spyOn(api, "updateKit").mockResolvedValue({ kit: makeKit() });
    const box = within(field("Resumo")).getByRole("textbox");
    fireEvent.change(box, { target: { value: "Participei da migração de APIs em Python." } });

    expect(within(field("Resumo")).getByText("Editado por você")).toBeInTheDocument();
    expect(field("Resumo").querySelector("mark")).toBeNull();
    expect(document.querySelector("[data-kit-flag-count]")?.textContent).toBe("1 trecho para verificar");
    expect(screen.getByText("Alterações pendentes…")).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(KIT_SAVE_DEBOUNCE_MS - 1);
    });
    expect(update).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(update).toHaveBeenCalledTimes(1);
    const sent = update.mock.calls[0][1];
    expect(sent.cv.summary).toMatchObject({ text: "Participei da migração de APIs em Python.", origin: "user", edited: true, flags: [] });
    vi.useRealTimers();
    expect(await screen.findByText("Salvo neste computador")).toBeInTheDocument();
  });

  it("erro ao salvar fica visível e 'Tentar salvar de novo' reenvia a edição", async () => {
    await renderWithKit(makeKit());
    const update = vi
      .spyOn(api, "updateKit")
      .mockRejectedValueOnce(new Error("Erro HTTP 500"))
      .mockResolvedValueOnce({ kit: makeKit() });
    fireEvent.change(within(field("Mensagem")).getByRole("textbox"), { target: { value: "Novo texto" } });
    const alert = await screen.findByRole("alert", {}, { timeout: 2000 });
    expect(alert.textContent).toContain("Não salvei suas últimas edições: Erro HTTP 500");
    fireEvent.click(within(alert).getByRole("button", { name: "Tentar salvar de novo" }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update.mock.calls[1][1].recruiter_message.text).toBe("Novo texto");
  });

  it("baixar .md grava a edição pendente antes do download", async () => {
    const onDownload = vi.fn();
    await renderWithKit(makeKit(), { onDownload });
    const order: string[] = [];
    vi.spyOn(api, "updateKit").mockImplementation(async (_id, kit) => {
      order.push("save");
      return { kit };
    });
    onDownload.mockImplementation(() => order.push("download"));
    fireEvent.change(within(field("Mensagem")).getByRole("textbox"), { target: { value: "Editado" } });
    fireEvent.click(screen.getByRole("button", { name: "Baixar .md" }));
    await waitFor(() => expect(onDownload).toHaveBeenCalledWith(`/api/jobs/${job.id}/kit.md`));
    expect(order).toEqual(["save", "download"]);
  });
});

describe("Pacote de candidatura · ações", () => {
  it("Copiar tudo copia texto puro com todos os blocos", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    await renderWithKit(makeKit());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copiar pacote inteiro" }));
    });
    const text = writeText.mock.calls[0][0] as string;
    expect(text).toBe(kitToPlainText(makeKit(), job));
    for (const part of ["CV AJUSTADO", "MENSAGEM AO RECRUTADOR", "RESPOSTAS", "CHECKLIST DE REQUISITOS", REVIEW_NOTICE, "[Lacuna] Kubernetes"]) {
      expect(text).toContain(part);
    }
  });

  it("'Marquei como enviada' só muda o status depois da confirmação", async () => {
    const onMarkSent = vi.fn();
    await renderWithKit(makeKit(), { onMarkSent });
    fireEvent.click(screen.getByRole("button", { name: "Marquei como enviada" }));
    expect(onMarkSent).not.toHaveBeenCalled();
    const group = screen.getByRole("group", { name: "Confirmar envio" });
    expect(group.textContent).toContain("Mover só esta vaga para Aplicada?");
    fireEvent.click(within(group).getByRole("button", { name: "Cancelar" }));
    expect(onMarkSent).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Marquei como enviada" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar: enviei" }));
    await waitFor(() => expect(onMarkSent).toHaveBeenCalledWith(job.id));
    expect(onMarkSent).toHaveBeenCalledTimes(1);
  });

  it("sem IA pronta, o botão de IA é genérico ('com IA'), desabilitado e com motivo", async () => {
    await renderWithKit(makeKit(), { aiReady: false });
    const btn = screen.getByRole("button", { name: "Gerar de novo com IA" });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAccessibleDescription(/Cota do Claude esgotada/);
    expect(screen.queryByRole("button", { name: /com Claude|com Gemini/ })).toBeNull();
  });

  it("vaga já aplicada não oferece 'Marquei como enviada'", async () => {
    await renderWithKit(makeKit(), { jobOverride: { status: "aplicada" } });
    expect(screen.queryByRole("button", { name: "Marquei como enviada" })).toBeNull();
    expect(screen.getByText("Vaga já marcada como aplicada")).toBeInTheDocument();
  });

  it("Baixar CV (.docx) com trechos para verificar pede confirmação", async () => {
    const onDownload = vi.fn();
    await renderWithKit(makeKit(), { onDownload });
    fireEvent.click(screen.getByRole("button", { name: "Baixar CV (.docx)" }));
    const confirm = screen.getByRole("alertdialog", { name: "Confirmar download do CV" });
    expect(confirm.textContent).toContain("Há 2 trechos para verificar. Baixar mesmo assim?");
    fireEvent.click(within(confirm).getByRole("button", { name: "Revisar antes" }));
    expect(onDownload).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Baixar CV (.docx)" }));
    fireEvent.click(screen.getByRole("button", { name: "Baixar mesmo assim" }));
    await waitFor(() => expect(onDownload).toHaveBeenCalledWith(`/api/jobs/${job.id}/kit.docx`));
  });

  it("Baixar CV (.docx) sem trechos pendentes baixa direto", async () => {
    const kit = makeKit();
    kit.cv.summary = { ...kit.cv.summary, flags: [] };
    kit.cv.experience[0].highlights[0] = { ...kit.cv.experience[0].highlights[0], flags: [] };
    const onDownload = vi.fn();
    await renderWithKit(kit, { onDownload });
    expect(document.querySelector("[data-kit-flag-count]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Baixar CV (.docx)" }));
    await waitFor(() => expect(onDownload).toHaveBeenCalledWith(`/api/jobs/${job.id}/kit.docx`));
  });

  it("Abrir vaga usa link externo seguro", async () => {
    await renderWithKit(makeKit());
    const a = screen.getByRole("link", { name: /Abrir vaga/ });
    expect(a).toHaveAttribute("href", job.url);
    expect(a).toHaveAttribute("rel", "noopener noreferrer");
  });
});

describe("Overlays aninhados", () => {
  it("Esc e Tab no pacote ficam no pacote; a gaveta de baixo só volta a reagir quando ele fecha", async () => {
    const closeDrawer = vi.fn();
    const closeModal = vi.fn();
    const { rerender } = render(
      <SlideDrawer open onClose={closeDrawer} ariaLabel="Detalhe da vaga">
        <button type="button">na gaveta</button>
      </SlideDrawer>
    );
    rerender(
      <>
        <SlideDrawer open onClose={closeDrawer} ariaLabel="Detalhe da vaga">
          <button type="button">na gaveta</button>
        </SlideDrawer>
        <ModalDialog open onClose={closeModal} ariaLabel="Pacote">
          <button type="button">no pacote</button>
        </ModalDialog>
      </>
    );
    const inModal = screen.getByRole("button", { name: "no pacote" });
    inModal.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(inModal).toHaveFocus(); // foco preso no pacote, não pula para a gaveta
    fireEvent.keyDown(document, { key: "Escape" });
    expect(closeModal).toHaveBeenCalledTimes(1);
    expect(closeDrawer).not.toHaveBeenCalled();

    rerender(
      <SlideDrawer open onClose={closeDrawer} ariaLabel="Detalhe da vaga">
        <button type="button">na gaveta</button>
      </SlideDrawer>
    );
    fireEvent.keyDown(document, { key: "Escape" });
    expect(closeDrawer).toHaveBeenCalledTimes(1);
  });
});

describe("has_kit e aviso ao marcar como enviada", () => {
  function detail(j: Job, extra: Partial<Parameters<typeof JobDetail>[0]> = {}) {
    return (
      <JobDetail
        job={j}
        aiLabel="Claude"
        aiReady={false}
        analyzing={false}
        feedback={null}
        onChangeStatus={vi.fn()}
        onSaveNotes={vi.fn()}
        onAnalyze={vi.fn()}
        onDelete={vi.fn()}
        open
        onClose={vi.fn()}
        {...extra}
      />
    );
  }

  it("has_kit=true mostra 'Abrir pacote' já ao carregar, sem buscar o pacote antes do clique", () => {
    const getKit = vi.spyOn(api, "getKit").mockResolvedValue({ kit: makeKit() });
    const { rerender } = render(detail({ ...job, has_kit: true }));
    expect(screen.getByRole("button", { name: "Abrir pacote" })).toBeInTheDocument();
    expect(getKit).not.toHaveBeenCalled();
    rerender(detail({ ...job, id: 99, has_kit: undefined }));
    expect(screen.getByRole("button", { name: "Preparar candidatura" })).toBeInTheDocument();
  });

  it("gerar marca has_kit=true localmente: ao trocar de vaga e voltar, continua 'Abrir pacote'", async () => {
    vi.spyOn(api, "getKit").mockResolvedValue({ kit: null });
    vi.spyOn(api, "createKit").mockResolvedValue({ kit: makeKit({ source: "local" }) });
    const other: Job = { ...job, id: 8, title: "Outra vaga", has_kit: false };
    function Parent() {
      const [jobs, setJobs] = useState<Job[]>([{ ...job, has_kit: false }, other]);
      const [sel, setSel] = useState(job.id);
      const current = jobs.find((j) => j.id === sel)!;
      return (
        <>
          <button type="button" onClick={() => setSel(sel === job.id ? other.id : job.id)}>
            trocar vaga
          </button>
          {detail(current, {
            onKitChange: (id, has) => setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, has_kit: has } : j))),
          })}
        </>
      );
    }
    render(<Parent />);
    fireEvent.click(screen.getByRole("button", { name: "Preparar candidatura" }));
    fireEvent.click(await screen.findByRole("button", { name: "Preparar no modo local" }));
    await screen.findByRole("heading", { name: "CV ajustado" });
    fireEvent.click(screen.getByRole("button", { name: "Fechar pacote" }));
    expect(screen.getByRole("button", { name: "Abrir pacote" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "trocar vaga" }));
    expect(screen.getByRole("button", { name: "Preparar candidatura" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "trocar vaga" }));
    expect(screen.getByRole("button", { name: "Abrir pacote" })).toBeInTheDocument();
  });

  it("DELETE do pacote marca has_kit=false", async () => {
    vi.spyOn(api, "getKit").mockResolvedValue({ kit: makeKit() });
    const del = vi.spyOn(api, "deleteKit").mockResolvedValue({});
    const onChange = vi.fn();
    const { result } = renderHook(() => useApplicationKit(job.id, onChange));
    await waitFor(() => expect(result.current.kit).not.toBeNull());
    expect(onChange).toHaveBeenLastCalledWith(job.id, true);
    await act(async () => {
      await result.current.remove();
    });
    expect(del).toHaveBeenCalledWith(job.id);
    expect(result.current.kit).toBeNull();
    expect(onChange).toHaveBeenLastCalledWith(job.id, false);
  });

  it("'Marquei como enviada' na ficha usa onMarkKitSent quando fornecido", async () => {
    vi.spyOn(api, "getKit").mockResolvedValue({ kit: makeKit() });
    const onMarkKitSent = vi.fn();
    const onChangeStatus = vi.fn();
    render(detail({ ...job, has_kit: true }, { onMarkKitSent, onChangeStatus }));
    fireEvent.click(screen.getByRole("button", { name: "Abrir pacote" }));
    fireEvent.click(await screen.findByRole("button", { name: "Marquei como enviada" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar: enviei" }));
    await waitFor(() => expect(onMarkKitSent).toHaveBeenCalledWith(job.id));
    expect(onChangeStatus).not.toHaveBeenCalled();
  });

  it("useKarreira: marcar como enviada move a vaga e avisa que o pacote continua salvo; setJobHasKit atualiza a vaga", async () => {
    const stats = { total: 1, high_match: 0, gemini_analyzed: 0, heuristic_only: 1,
      by_status: { nova: 1, salva: 0, aplicada: 0, entrevista: 0, ignorada: 0 } };
    vi.spyOn(api, "health").mockResolvedValue({ ok: true, gemini_configured: false, gemini_model: "x" });
    vi.spyOn(api, "listRuns").mockResolvedValue({ runs: [] });
    vi.spyOn(api, "getProfile").mockResolvedValue({ profile });
    vi.spyOn(api, "getSettings").mockRejectedValue(new Error("sem settings"));
    vi.spyOn(api, "listTracks").mockResolvedValue({ tracks });
    vi.spyOn(api, "getAiProviders").mockRejectedValue(new Error("antigo"));
    vi.spyOn(api, "searchStatus").mockResolvedValue({
      search: { running: false, started_at: "", last_result: null, last_error: "" }, last_run: null, stats,
    });
    vi.spyOn(api, "listJobs").mockResolvedValue({ jobs: [{ ...job, has_kit: false }], stats });
    const patch = vi.spyOn(api, "patchJob").mockResolvedValue({
      job: { ...job, status: "aplicada", has_kit: true },
      stats: { ...stats, by_status: { ...stats.by_status, nova: 0, aplicada: 1 } },
    });
    const { result } = renderHook(() => useKarreira());
    await waitFor(() => expect(result.current.jobs.length).toBe(1));

    act(() => result.current.setJobHasKit(job.id, true));
    expect(result.current.jobs[0].has_kit).toBe(true);

    await act(async () => {
      await result.current.handleMarkKitSent(job.id);
    });
    expect(patch).toHaveBeenCalledWith(job.id, { status: "aplicada" });
    expect(result.current.toasts.some((t) => t.text === KIT_SENT_TOAST && t.type === "success")).toBe(true);
    expect(KIT_SENT_TOAST).toBe("Vaga movida para Aplicadas · o pacote continua salvo nela");
  });
});
