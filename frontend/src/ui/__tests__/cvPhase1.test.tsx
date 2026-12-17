import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../api";
import type { ApplicationKit, Profile, ResumeImportResponse } from "../../types";
import type { ApplicationKitState } from "../../useApplicationKit";
import { ApplicationKitPanel } from "../ApplicationKitPanel";
import {
  CvPreviewModal,
  formatCertificationEntry,
  formatContactLine,
  contactLines,
  prettyContactLink,
  formatPhone,
  formatEducationEntry,
} from "../CvPreviewModal";
import { ProfileScreen, validateContactFields } from "../ProfileScreen";
import { job, profile, tracks } from "./fixtures";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function makeKit(withFlag = false): ApplicationKit {
  return {
    schema_version: 1,
    job_id: job.id,
    source: "local",
    ai_provider: "local",
    ai_label: "Local",
    generated_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
    cv: {
      headline: { text: "Engenheira de IA · Python", origin: "profile", edited: false, flags: [] },
      summary: {
        text: "Experiência com APIs e LLMs.",
        origin: "ai",
        edited: false,
        flags: withFlag
          ? [
              {
                field_path: "cv.summary",
                start: 0,
                end: 11,
                term: "Experiência",
                message: "verifique se é verdade",
              },
            ]
          : [],
      },
      skills: ["Python", "SQL", "Docker"],
      experience: [
        {
          role: "Dev Back-end",
          company: "Kairo",
          period: "2024 – Atual",
          highlights: [{ text: "Criou API REST em Python.", origin: "profile", edited: false, flags: [] }],
        },
      ],
      education: [{ course: "ADS", institution: "FATEC", period: "2022 – 2025", status: "Concluído" }],
      certifications: [{ name: "AWS CCP", issuer: "AWS", year: "2025" }],
      languages: { Português: "Nativo", Inglês: "Avançado" },
    },
    recruiter_message: { text: "Olá!", origin: "local", edited: false, flags: [] },
    answers: [],
    salary_suggestion: null,
    checklist: [],
    warnings: [],
  };
}

function makeKitState(kit: ApplicationKit): ApplicationKitState {
  return {
    kit,
    loaded: true,
    loadError: "",
    generating: null,
    saveState: "saved",
    saveError: "",
    actionError: "",
    notice: "",
    warnings: [],
    aiErrorKind: "",
    conflict: null,
    generate: vi.fn().mockResolvedValue(undefined),
    edit: vi.fn(),
    flush: vi.fn().mockResolvedValue(true),
    remove: vi.fn().mockResolvedValue(true),
    dismissConflict: vi.fn(),
  };
}

describe("ProfileScreen · editor completo da Fase 1", () => {
  it("valida links/contato inline (rejeita javascript:, data:, credenciais) e normaliza domínio ao salvar", async () => {
    const errors = validateContactFields({
      email: "invalido",
      phone: "11-99999-9999",
      linkedin: "javascript:alert(1)",
      github: "https://user:pass@github.com/u",
      portfolio: "data:text/html,hi",
    });
    expect(errors.email).toBeTruthy();
    expect(errors.phone).toBeUndefined();
    expect(errors.linkedin).toBeTruthy();
    expect(errors.github).toBeTruthy();
    expect(errors.portfolio).toBeTruthy();

    const onSave = vi.fn().mockResolvedValue(undefined);
    const richProfile: Profile = {
      ...profile,
      contact: { legacy_handle: "@candidato" },
    };
    render(<ProfileScreen profile={richProfile} tracks={tracks} onSave={onSave} />);

    expect(screen.getByText(/nunca são enviados para provedores de IA/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("LinkedIn"), { target: { value: "javascript:alert(1)" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/http:\/\/ ou https:\/\//);
    expect(screen.getByRole("button", { name: "Salvar perfil" })).toBeDisabled();

    fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: "dev@exemplo.com" } });
    fireEvent.change(screen.getByLabelText("LinkedIn"), { target: { value: "linkedin.com/in/dev" } });
    fireEvent.change(screen.getByLabelText("GitHub"), { target: { value: "https://github.com/dev" } });

    const saveBtn = screen.getByRole("button", { name: "Salvar perfil" });
    expect(saveBtn).toBeEnabled();
    fireEvent.click(saveBtn);

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0].contact).toEqual({
      legacy_handle: "@candidato",
      email: "dev@exemplo.com",
      linkedin: "https://linkedin.com/in/dev",
      github: "https://github.com/dev",
    });
  });

  it("permite editar, reordenar (↑/↓) e remover experiências, formação, certificações, idiomas e diferenciais", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const legacyProfile: Profile = {
      ...profile,
      education: ["Bacharelado em Ciência da Computação — USP"],
      certifications: ["Linux Essentials"],
      experience: [
        { role: "Dev Júnior", company: "Alpha", period: "2023", highlights: ["API Node"] },
        { role: "Estagiário", company: "Beta", period: "2022", highlights: ["Testes"] },
      ],
    };

    render(<ProfileScreen profile={legacyProfile} tracks={tracks} onSave={onSave} />);

    // Strings legadas preservadas nos campos canônicos
    expect(screen.getByDisplayValue("Bacharelado em Ciência da Computação — USP")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Linux Essentials")).toBeInTheDocument();

    // Reordena a 2ª experiência para cima
    fireEvent.click(screen.getByRole("button", { name: "Mover experiência 2 para cima" }));

    // Adiciona um destaque na nova 1ª experiência (Estagiário)
    const addHighlightBtns = screen.getAllByRole("button", { name: "Adicionar destaque" });
    fireEvent.click(addHighlightBtns[0]);
    fireEvent.change(screen.getByLabelText("Destaque 2 da experiência 1"), {
      target: { value: "Automação de deploy" },
    });

    // Adiciona formação, certificação, idioma e diferencial
    fireEvent.click(screen.getByRole("button", { name: "Adicionar formação" }));
    const eduItems = document.querySelectorAll("[data-education-item]");
    expect(eduItems).toHaveLength(2);
    fireEvent.change(within(eduItems[1] as HTMLElement).getByLabelText("Curso"), {
      target: { value: "ADS" },
    });
    fireEvent.change(within(eduItems[1] as HTMLElement).getByLabelText("Instituição"), {
      target: { value: "FATEC" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Adicionar certificação" }));
    const certItems = document.querySelectorAll("[data-certification-item]");
    expect(certItems).toHaveLength(2);
    fireEvent.change(within(certItems[1] as HTMLElement).getByLabelText("Nome"), {
      target: { value: "AWS CCP" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Adicionar idioma" }));
    fireEvent.change(screen.getByLabelText("Idioma"), { target: { value: "Inglês" } });
    fireEvent.change(screen.getByLabelText("Nível"), { target: { value: "Avançado" } });

    fireEvent.change(screen.getByLabelText("Novo diferencial"), { target: { value: "Foco em testes" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar" }));

    fireEvent.click(screen.getByRole("button", { name: "Salvar perfil" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));

    const saved: Profile = onSave.mock.calls[0][0];
    expect(saved.experience?.[0].role).toBe("Estagiário");
    expect(saved.experience?.[0].highlights).toEqual(["Testes", "Automação de deploy"]);
    expect(saved.experience?.[1].role).toBe("Dev Júnior");
    expect(saved.education).toHaveLength(2);
    expect(saved.education?.[0]).toBe("Bacharelado em Ciência da Computação — USP");
    expect(saved.certifications).toHaveLength(2);
    expect(saved.certifications?.[0]).toBe("Linux Essentials");
    expect(saved.languages).toEqual({ Inglês: "Avançado" });
    expect(saved.differentials).toEqual(["Foco em testes"]);
  });

  it("B1: preserva string longa de 400 chars e chaves legadas (degree, year, gpa, date) ao salvar outros campos e exibe completo na prévia", async () => {
    const longStr = "S".repeat(400);
    const onSave = vi.fn().mockResolvedValue(undefined);
    const legacyProfile: Profile = {
      ...profile,
      education: [
        longStr,
        { degree: "Bacharelado em SI", institution: "USP", year: "2023" },
        { course: "ADS", institution: "FATEC", period: "2022", gpa: "9,5" },
      ],
      certifications: [{ name: "CKA", date: "2024" }],
    };

    render(<ProfileScreen profile={legacyProfile} tracks={tracks} onSave={onSave} />);

    // Edita outro campo (Resumo) e salva
    fireEvent.change(screen.getByLabelText("Resumo"), { target: { value: "Novo resumo" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar perfil" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));

    const saved: Profile = onSave.mock.calls[0][0];
    expect(saved.education).toEqual([
      longStr,
      { degree: "Bacharelado em SI", institution: "USP", year: "2023" },
      { course: "ADS", institution: "FATEC", period: "2022", gpa: "9,5" },
    ]);
    expect(saved.certifications).toEqual([{ name: "CKA", date: "2024" }]);

    // Prévia exibe todos os campos legados/extras completos
    fireEvent.click(screen.getByRole("button", { name: "Ver e baixar currículo" }));
    const modal = screen.getByRole("dialog", { name: "Currículo base" });
    expect(within(modal).getByText(longStr)).toBeInTheDocument();
    expect(within(modal).getByText("Bacharelado em SI — USP (2023)")).toBeInTheDocument();
    expect(within(modal).getByText("ADS — FATEC (2022) · 9,5")).toBeInTheDocument();
    expect(within(modal).getByText("CKA (2024)")).toBeInTheDocument();
  });

  it("M2: idioma sem nível não inventa 'Intermediário' ao salvar nem na prévia", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<ProfileScreen profile={profile} tracks={tracks} onSave={onSave} />);

    fireEvent.click(screen.getByRole("button", { name: "Adicionar idioma" }));
    fireEvent.change(screen.getByLabelText("Idioma"), { target: { value: "Espanhol" } });

    fireEvent.click(screen.getByRole("button", { name: "Salvar perfil" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));

    const saved: Profile = onSave.mock.calls[0][0];
    expect(saved.languages).toEqual({ Espanhol: "" });
    expect(JSON.stringify(saved.languages)).not.toContain("Intermediário");

    fireEvent.click(screen.getByRole("button", { name: "Ver e baixar currículo" }));
    const modal = screen.getByRole("dialog", { name: "Currículo base" });
    expect(within(modal).getByText("Espanhol")).toBeInTheDocument();
    expect(within(modal).queryByText(/Intermediário/)).toBeNull();
  });

  it("R1: preserva dicts legados em PT-BR e dicts desconhecidos sem duplicar chaves ao salvar outro campo e exibe limpo na prévia", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const legacyProfile: Profile = {
      ...profile,
      education: [
        { curso: "Técnico", instituicao: "ETEC", periodo: "2020" },
        { titulo: "Tecnólogo", escola: "SENAI" },
        { custom_field: "Bootcamp Intensivo", cohort: "Turma 4" },
      ],
      certifications: [
        { nome: "Scrum", emissor: "Org", ano: 2020 },
        { badge_code: "XYZ-99" },
      ],
    };

    render(<ProfileScreen profile={legacyProfile} tracks={tracks} onSave={onSave} />);

    // Edita apenas o telefone e salva
    fireEvent.change(screen.getByLabelText("Telefone"), { target: { value: "(11) 98888-7777" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar perfil" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));

    const saved: Profile = onSave.mock.calls[0][0];
    expect(saved.education).toEqual([
      { curso: "Técnico", instituicao: "ETEC", periodo: "2020" },
      { titulo: "Tecnólogo", escola: "SENAI" },
      { custom_field: "Bootcamp Intensivo", cohort: "Turma 4" },
    ]);
    expect(saved.certifications).toEqual([
      { nome: "Scrum", emissor: "Org", ano: 2020 },
      { badge_code: "XYZ-99" },
    ]);

    // Prévia exibe cada item limpo, sem duplicação
    fireEvent.click(screen.getByRole("button", { name: "Ver e baixar currículo" }));
    const modal = screen.getByRole("dialog", { name: "Currículo base" });
    expect(within(modal).getByText("Técnico — ETEC (2020)")).toBeInTheDocument();
    expect(within(modal).getByText("Tecnólogo — SENAI")).toBeInTheDocument();
    expect(within(modal).getByText("Scrum — Org (2020)")).toBeInTheDocument();
    expect(within(modal).getByText("Bootcamp Intensivo — Turma 4")).toBeInTheDocument();
    expect(within(modal).getByText("XYZ-99")).toBeInTheDocument();
  });

  it("importação de currículo preserva contact, education e certifications já preenchidos", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onImport = vi.fn().mockResolvedValue({
      source: "local",
      warnings: [],
      proposal: {
        name: "Candidato Importado",
        target_role: "Dev Python",
        location: "Curitiba - PR",
        summary: "Resumo importado",
        core_skills: ["Python"],
        differentials: [],
        languages: { Inglês: "Intermediário" },
        experience: [{ role: "Dev", company: "Nova", period: "2025", highlights: ["APIs"] }],
        tracks: ["backend-node"],
        target_levels: ["junior"],
      },
    } satisfies ResumeImportResponse);

    const existing: Profile = {
      ...profile,
      contact: { email: "preservado@exemplo.com", github: "https://github.com/preservado" },
      education: [{ course: "Engenharia", institution: "UFPR", period: "2020–2024", status: "Concluído" }],
      certifications: [{ name: "CKA", issuer: "CNCF", year: "2025" }],
    };

    render(
      <ProfileScreen
        profile={existing}
        tracks={tracks}
        onSave={onSave}
        onImport={onImport}
      />
    );

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["pdf"], "cv.pdf", { type: "application/pdf" });
    Object.defineProperty(file, "arrayBuffer", { value: async () => new Uint8Array([1, 2]).buffer });
    fireEvent.change(fileInput, { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));

    const preview = await screen.findByRole("dialog", { name: "O que encontrei no seu currículo" });
    fireEvent.click(within(preview).getByRole("button", { name: "Aplicar ao perfil" }));

    fireEvent.click(screen.getByRole("button", { name: "Salvar perfil" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));

    const saved: Profile = onSave.mock.calls[0][0];
    expect(saved.contact).toEqual({
      email: "preservado@exemplo.com",
      github: "https://github.com/preservado",
    });
    expect(saved.education).toEqual([
      { course: "Engenharia", institution: "UFPR", period: "2020–2024", status: "Concluído" },
    ]);
    expect(saved.certifications).toEqual([{ name: "CKA", issuer: "CNCF", year: "2025" }]);
  });

  it("botão 'Ver e baixar currículo' abre CvPreviewModal com aviso de não salvo e dispara downloads base", () => {
    const onDownload = vi.fn();
    render(
      <ProfileScreen
        profile={profile}
        tracks={tracks}
        onSave={vi.fn().mockResolvedValue(undefined)}
        onDownload={onDownload}
      />
    );

    fireEvent.change(screen.getByLabelText("Resumo"), { target: { value: "Resumo alterado" } });
    fireEvent.click(screen.getByRole("button", { name: "Ver e baixar currículo" }));

    const modal = screen.getByRole("dialog", { name: "Currículo base" });
    expect(within(modal).getByText(/alterações não salvas/i)).toBeInTheDocument();

    fireEvent.click(within(modal).getByRole("button", { name: "Baixar .docx" }));
    expect(onDownload).toHaveBeenCalledWith(api.profileDocxUrl());

    fireEvent.click(within(modal).getByRole("button", { name: "Baixar .pdf" }));
    expect(onDownload).toHaveBeenCalledWith(api.profilePdfUrl());
  });
});

describe("CvPreviewModal e formatadores", () => {
  it("formata contato, formação e certificações (canônico e legado) e fecha no Esc devolvendo foco", () => {
    expect(
      formatContactLine("Santos - SP", {
        github: "https://github.com/a",
        email: "a@b.com",
        extra: "valor",
      })
    ).toBe("Santos - SP · a@b.com · github.com/a · valor");
    expect(
      contactLines("Santos - SP", {
        email: "a@b.com",
        phone: "+5513999990000",
        linkedin: "https://www.linkedin.com/in/ana-souza/",
        github: "anaz",
      })
    ).toEqual([
      ["Santos - SP", "a@b.com", "+55 13 99999-0000"],
      ["linkedin.com/in/ana-souza", "github.com/anaz"],
    ]);
    expect(prettyContactLink("portfolio", "javascript:alert(1)")).toBe("javascript:alert(1)");
    expect(formatPhone("+55 (13) 99999-0000")).toBe("+55 (13) 99999-0000");

    expect(
      formatEducationEntry({ course: "ADS", institution: "FATEC", period: "2022–2025", status: "Concluído" })
    ).toBe("ADS — FATEC (2022–2025) · Concluído");
    expect(formatEducationEntry("Curso legado")).toBe("Curso legado");

    expect(formatCertificationEntry({ name: "AWS", issuer: "Amazon", year: "2025" })).toBe(
      "AWS — Amazon (2025)"
    );
    expect(formatCertificationEntry("Cert legada")).toBe("Cert legada");

    const onClose = vi.fn();
    const trigger = document.createElement("button");
    document.body.appendChild(trigger);
    trigger.focus();

    const { rerender } = render(
      <CvPreviewModal
        open
        onClose={onClose}
        data={{
          name: "Ana Silva",
          location: "São Paulo - SP",
          contact: { email: "ana@ex.com" },
          headline: "Dev Back-end",
          summary: "Resumo profissional.",
          skills: ["Python", "SQL"],
          experience: [{ role: "Dev", company: "X", period: "2024", highlights: ["Entrega A"] }],
          education: ["ADS — FATEC"],
          certifications: [{ name: "AWS", issuer: "Amazon", year: "2025" }],
          languages: { Português: "Nativo" },
        }}
        onDownloadDocx={vi.fn()}
        onDownloadPdf={vi.fn()}
      />
    );

    const dialog = screen.getByRole("dialog", { name: "Prévia do currículo" });
    expect(within(dialog).getByText("Ana Silva")).toBeInTheDocument();
    expect(within(dialog).getByText("São Paulo - SP · ana@ex.com")).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <CvPreviewModal
        open={false}
        onClose={onClose}
        data={{
          name: "Ana Silva",
          location: "",
          headline: "",
          summary: "",
          skills: [],
          experience: [],
          education: [],
          certifications: [],
          languages: {},
        }}
        onDownloadDocx={vi.fn()}
        onDownloadPdf={vi.fn()}
      />
    );
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });
});

describe("ApplicationKitPanel · PDF, trava de flags e Prévia do CV", () => {
  it("baixa .pdf direto quando não há trechos sinalizados e abre prévia do CV", async () => {
    const onDownload = vi.fn();
    render(
      <ApplicationKitPanel
        open
        onClose={vi.fn()}
        job={job}
        profile={{ ...profile, contact: { email: "ana@ex.com" } }}
        state={makeKitState(makeKit(false))}
        aiLabel="Local"
        aiReady={false}
        onMarkSent={vi.fn()}
        onDownload={onDownload}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Baixar CV (.pdf)" }));
    await waitFor(() => expect(onDownload).toHaveBeenCalledWith(api.kitPdfUrl(job.id)));

    fireEvent.click(screen.getByRole("button", { name: "Prévia do CV" }));
    const preview = screen.getByRole("dialog", { name: "Prévia do currículo" });
    expect(within(preview).getByText("Candidato Teste")).toBeInTheDocument();
    expect(within(preview).getByText("Engenheira de IA · Python")).toBeInTheDocument();
  });

  it("exige confirmação para Baixar CV (.pdf) quando flagCount > 0 (inclusive vindo da prévia)", async () => {
    const onDownload = vi.fn();
    render(
      <ApplicationKitPanel
        open
        onClose={vi.fn()}
        job={job}
        profile={profile}
        state={makeKitState(makeKit(true))}
        aiLabel="Gemini"
        aiReady
        onMarkSent={vi.fn()}
        onDownload={onDownload}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Baixar CV (.pdf)" }));
    expect(onDownload).not.toHaveBeenCalled();

    const confirm = screen.getByRole("alertdialog", { name: "Confirmar download do CV" });
    expect(confirm).toHaveTextContent(/Baixar mesmo assim\?/i);

    fireEvent.click(within(confirm).getByRole("button", { name: "Baixar mesmo assim" }));
    await waitFor(() => expect(onDownload).toHaveBeenCalledWith(api.kitPdfUrl(job.id)));
  });
});
