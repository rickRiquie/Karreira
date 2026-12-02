import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Profile, ResumeImportResponse, ResumeProposal } from "../../types";
import { ProfileScreen } from "../ProfileScreen";
import { AGY_MODEL_GONE, SettingsScreen } from "../SettingsScreen";
import {
  applyRows,
  buildPreviewRows,
  importSectionSummary,
  type MergeForm,
} from "../resumeMerge";
import { multiSettings, profile, providersWith, tracks } from "./fixtures";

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
    education: [],
    certifications: [],
    tracks: [],
    target_levels: [],
    ...over,
  };
}

function form(over: Partial<MergeForm> = {}): MergeForm {
  return {
    name: "Ana",
    targetRole: "Dev",
    location: "",
    summary: "",
    skills: "",
    tracks: [],
    levels: [],
    differentials: [],
    languages: {},
    experience: [],
    education: [],
    certifications: [],
    ...over,
  };
}

const exp = (role: string, company: string) => ({ role, company, period: "2024", highlights: ["Fez X"] });

const fullProposal = proposal({
  experience: [exp("Dev Júnior", "Empresa X"), exp("Estagiário", "Empresa Y")],
  education: [
    { course: "Análise e Desenvolvimento de Sistemas", institution: "FATEC", period: "2020–2022", status: "Concluído" },
    { course: "Técnico em Informática", institution: "ETEC", period: "2018", status: "Concluído" },
  ],
  certifications: [
    { name: "AWS Cloud Practitioner", issuer: "AWS", year: "2024" },
    { name: "Scrum Foundation", issuer: "CertiProf", year: "2023" },
    { name: "CKA", issuer: "CNCF", year: "2024" },
    { name: "Inglês Técnico", issuer: "Alura", year: "2022" },
  ],
});

describe("import · mesclagem de experiências, formação e certificações", () => {
  it("resumo conta os itens de cada seção", () => {
    expect(importSectionSummary(fullProposal)).toBe("2 experiências · 2 formações · 4 certificações");
    expect(
      importSectionSummary(proposal({ experience: [exp("A", "B")], education: [], certifications: [fullProposal.certifications![0]] }))
    ).toBe("1 experiência · 0 formações · 1 certificação");
    // back-end antigo sem education/certifications
    const legacy = proposal();
    delete legacy.education;
    delete legacy.certifications;
    expect(importSectionSummary(legacy)).toBe("0 experiências · 0 formações · 0 certificações");
  });

  it("seção vazia recebe tudo, marcada por padrão", () => {
    const f = form();
    const rows = buildPreviewRows(f, fullProposal, {});
    for (const key of ["experience", "education", "certifications"]) {
      expect(rows.find((r) => r.key === key)?.defaultChecked).toBe(true);
    }
    const next = applyRows(f, fullProposal, ["experience", "education", "certifications"]);
    expect(next.experience).toHaveLength(2);
    expect(next.education).toHaveLength(2);
    expect(next.certifications).toHaveLength(4);
  });

  it("seção preenchida só ganha itens novos (sem acento e sem caixa) e nunca perde os da pessoa", () => {
    const f = form({
      experience: [{ role: "dev junior", company: "EMPRESA X", period: "2023–hoje", highlights: ["Meu texto"] }],
      education: [{ course: "analise e desenvolvimento de sistemas", institution: "Fatec", period: "", status: "" }],
      certifications: [{ name: "aws cloud practitioner", issuer: "", year: "" }, { name: "Minha cert", issuer: "", year: "" }],
    });
    const next = applyRows(f, fullProposal, ["experience", "education", "certifications"]);
    expect(next.experience).toEqual([
      f.experience[0],
      exp("Estagiário", "Empresa Y"),
    ]);
    expect(next.education).toEqual([f.education![0], fullProposal.education![1]]);
    expect(next.certifications!.map((c) => c.name)).toEqual([
      "aws cloud practitioner",
      "Minha cert",
      "Scrum Foundation",
      "CKA",
      "Inglês Técnico",
    ]);
  });

  it("nada novo: não mostra linha da seção", () => {
    const f = form({ experience: [exp("Dev Júnior", "Empresa X")] });
    const rows = buildPreviewRows(f, proposal({ experience: [exp("DEV JUNIOR", "empresa x")] }), {});
    expect(rows.find((r) => r.key === "experience")).toBeUndefined();
  });
});

describe("import · tela de revisão aplica as 3 seções no Perfil", () => {
  it("mostra contagem, aplica com mesclagem e preserva entradas legadas intactas", async () => {
    const legacyEdu = { curso: "tecnico em informatica", instituicao: "Etec", periodo: "2018" };
    const start: Profile = {
      ...profile,
      experience: [{ role: "Dev Júnior", company: "Empresa X", period: "2023–hoje", highlights: ["Meu texto"] }],
      education: [legacyEdu],
      certifications: ["CKA"],
    };
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onImport = vi.fn().mockResolvedValue({
      proposal: fullProposal,
      source: "gemini",
      warnings: [],
    } satisfies ResumeImportResponse);
    render(<ProfileScreen profile={start} tracks={tracks} onSave={onSave} geminiConfigured onImport={onImport} />);

    fireEvent.change(screen.getByLabelText("Arquivo do currículo"), {
      target: { files: [new File([new Uint8Array(20)], "cv.pdf")] },
    });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    const preview = await screen.findByRole("dialog", { name: "O que encontrei no seu currículo" });
    expect(within(preview).getByText(/2 experiências · 2 formações · 4 certificações/)).toBeInTheDocument();
    expect(within(preview).getByText("Formação")).toBeInTheDocument();
    expect(within(preview).getByText("Certificações")).toBeInTheDocument();
    fireEvent.click(within(preview).getByRole("button", { name: "Aplicar ao perfil" }));

    fireEvent.click(screen.getByRole("button", { name: /Salvar perfil/ }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const saved = onSave.mock.calls[0][0] as Profile;

    expect(saved.experience).toEqual([
      start.experience![0],
      exp("Estagiário", "Empresa Y"),
    ]);
    // legado intacto + ADS novo (Técnico/ETEC já existia, sem duplicar)
    expect(saved.education).toEqual([
      legacyEdu,
      { course: "Análise e Desenvolvimento de Sistemas", institution: "FATEC", period: "2020–2022", status: "Concluído" },
    ]);
    // string legada intacta + 3 novas (CKA já existia)
    expect(saved.certifications).toEqual([
      "CKA",
      { name: "AWS Cloud Practitioner", issuer: "AWS", year: "2024" },
      { name: "Scrum Foundation", issuer: "CertiProf", year: "2023" },
      { name: "Inglês Técnico", issuer: "Alura", year: "2022" },
    ]);
  });
});

describe("Ajustes · modelos do Gemini (assinatura)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function renderAgy(agyModel = "") {
    render(
      <SettingsScreen
        settings={{ ...multiSettings, ai_provider: "agy_cli", agy_model: agyModel }}
        onSave={vi.fn().mockResolvedValue(undefined)}
        onTest={vi.fn().mockResolvedValue([])}
        onClearKey={vi.fn().mockResolvedValue(undefined)}
        aiProviders={providersWith({})}
        onTestProvider={vi.fn()}
      />
    );
    return screen.getByLabelText("Modelo do Gemini");
  }

  const values = (select: HTMLElement) =>
    Array.from(select.querySelectorAll("option")).map((o) => o.getAttribute("value"));

  it("carrega da rota com o header do Karreira, sem 'Padrão da conta'", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          models: [
            { id: "gemini-5-pro", label: "Gemini 5 Pro" },
            { id: "gemini-4-neon-medium", label: "Gemini 4 Neon" },
          ],
          source: "cli",
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal("fetch", fetchMock);
    const select = renderAgy("gemini-5-pro");
    await waitFor(() => expect(values(select)).toEqual(["gemini-4-neon-medium", "gemini-5-pro"]));
    expect(select.textContent).not.toContain("Padrão da conta");
    expect(select).toHaveValue("gemini-5-pro");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/ai/providers/agy_cli/models");
    expect((init.headers as Record<string, string>)["X-Karreira-Request"]).toBe("1");
    expect(screen.queryByText(AGY_MODEL_GONE)).toBeNull();
  });

  it("lista da conta: Hydrogen (econômico) primeiro, depois Neon e Carbon, do esforço menor ao maior", async () => {
    const models = [
      ["gemini-4-neon-high", "Gemini 4 Neon (High)"],
      ["gemini-4-carbon-medium", "Gemini 4 Carbon (Medium)"],
      ["gemini-4-hydrogen-medium", "Gemini 4 Hydrogen (Medium)"],
      ["gemini-4-neon-low", "Gemini 4 Neon (Low)"],
      ["gemini-4-hydrogen-low", "Gemini 4 Hydrogen (Low)"],
    ].map(([id, label]) => ({ id, label }));
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ models, source: "cli" }), { status: 200 }))
    );
    const select = renderAgy();
    await waitFor(() =>
      expect(values(select)).toEqual([
        "gemini-4-hydrogen-low",
        "gemini-4-hydrogen-medium",
        "gemini-4-neon-low",
        "gemini-4-neon-high",
        "gemini-4-carbon-medium",
      ])
    );
    expect(select).toHaveValue("gemini-4-hydrogen-low");
    expect(screen.getByRole("option", { name: "Gemini 4 Hydrogen (Low) · econômico" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Gemini 4 Neon (Low) · equilibrado" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Gemini 4 Carbon (Medium) · mais forte" })).toBeInTheDocument();
  });

  it("falha na rota cai na lista fixa sem o 3.8 Flash", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const select = renderAgy();
    expect(values(select)).toEqual([
      "gemini-4-hydrogen-low",
      "gemini-4-hydrogen-medium",
      "gemini-4-neon-medium",
      "gemini-4-carbon-medium",
    ]);
    await waitFor(() => expect(select).not.toHaveAttribute("aria-busy"));
    expect(values(select)).not.toContain("gemini-3.8-flash-medium");
    expect(screen.getByRole("option", { name: "Gemini 4 Hydrogen (Medium) · econômico" })).toBeInTheDocument();
  });

  it("modelo salvo que saiu da conta: troca pelo mais econômico, sem opção 'indisponível', com aviso", async () => {
    const models = [
      { id: "gemini-4-neon-medium", label: "Gemini 4 Neon (Medium)" },
      { id: "gemini-4-hydrogen-low", label: "Gemini 4 Hydrogen (Low)" },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ models, source: "cli" }), { status: 200 }))
    );
    const select = renderAgy("gemini-3.8-flash-medium");
    expect(await screen.findByText(AGY_MODEL_GONE)).toBeInTheDocument();
    expect(select).toHaveValue("gemini-4-hydrogen-low");
    expect(values(select)).not.toContain("gemini-3.8-flash-medium");
    expect(select.textContent).not.toContain("indisponível");
    expect(select.getAttribute("aria-describedby")).toContain("k-agy-model-gone");
    fireEvent.change(select, { target: { value: "gemini-4-neon-medium" } });
    expect(select).toHaveValue("gemini-4-neon-medium");
    expect(screen.queryByText(AGY_MODEL_GONE)).toBeNull();
  });
});

describe("Padrão de nomes dos modelos", () => {
  it("Claude, Gemini e Codex usam '<Modelo> · econômico/equilibrado/mais forte'", async () => {
    const { CLAUDE_MODELS, CODEX_MODELS, AGY_MODELS } = await import("../SettingsScreen");
    const re = / · (econômico|equilibrado|mais forte)( \(recomendado\))?$/;
    for (const m of [...CLAUDE_MODELS, ...CODEX_MODELS, ...AGY_MODELS].filter((x) => x.id)) {
      expect(m.label).toMatch(re);
    }
  });
});

describe("M3 · dedupe considera itens legados em texto e dicts com aliases", () => {
  const p = proposal({
    education: [
      { course: "Técnico em Informática", institution: "ETEC", period: "2018", status: "" },
      { course: "Bacharelado em SI", institution: "USP", period: "2023", status: "" },
      { course: "ADS", institution: "FATEC", period: "2022", status: "" },
    ],
    certifications: [
      { name: "Scrum Foundation", issuer: "CertiProf", year: "2023" },
      { name: "CKA", issuer: "CNCF", year: "2024" },
      { name: "AWS Cloud Practitioner", issuer: "AWS", year: "2024" },
      { name: "Docker Essentials", issuer: "IBM", year: "2021" },
    ],
  });

  it.each([
    ["Técnico em Informática — ETEC"],
    ["Técnico em Informática – ETEC"],
    ["Técnico em Informática - ETEC"],
    ["Técnico em Informática | ETEC"],
    ["Técnico em Informática · ETEC"],
    ["Técnico em Informática (ETEC, 2018)"],
    ["  TECNICO   em informatica  "],
  ])("formação legada %j não duplica", (legacy) => {
    const f = form({ education: [{ course: legacy, institution: "", period: "", status: "" }] });
    const added = applyRows(f, p, ["education"]).education!.slice(1).map((e) => e.course);
    expect(added).toEqual(["Bacharelado em SI", "ADS"]);
  });

  it("texto inteiro normalizado também casa (curso + instituição sem separador)", () => {
    const f = form({ education: [{ course: "ads fatec", institution: "", period: "", status: "" }] });
    const added = applyRows(f, p, ["education"]).education!.slice(1).map((e) => e.course);
    expect(added).toEqual(["Técnico em Informática", "Bacharelado em SI"]);
  });

  it("certificação legada em texto não duplica e itens diferentes continuam entrando", () => {
    const f = form({
      certifications: [
        { name: "Scrum Foundation — CertiProf", issuer: "", year: "" },
        { name: "cka (2024)", issuer: "", year: "" },
        { name: "Docker", issuer: "", year: "" },
      ],
    });
    const next = applyRows(f, p, ["certifications"]);
    expect(next.certifications!.slice(0, 3)).toEqual(f.certifications);
    expect(next.certifications!.slice(3).map((c) => c.name)).toEqual(["AWS Cloud Practitioner", "Docker Essentials"]);
  });

  it("no Perfil: strings e dicts legados (curso/instituicao, nome/emissor) entram no dedupe e ficam intactos", async () => {
    const start: Profile = {
      ...profile,
      education: [
        "Técnico em Informática — ETEC",
        { curso: "Bacharelado em SI", instituicao: "usp", ano: 2023 },
      ],
      certifications: ["Scrum Foundation — CertiProf", { nome: "CKA", emissor: "cncf", ano: 2024 }],
    };
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onImport = vi.fn().mockResolvedValue({ proposal: p, source: "local", warnings: [] } satisfies ResumeImportResponse);
    render(<ProfileScreen profile={start} tracks={tracks} onSave={onSave} onImport={onImport} />);
    fireEvent.change(screen.getByLabelText("Arquivo do currículo"), {
      target: { files: [new File([new Uint8Array(20)], "cv.docx")] },
    });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    const preview = await screen.findByRole("dialog", { name: "O que encontrei no seu currículo" });
    fireEvent.click(within(preview).getByRole("button", { name: "Aplicar ao perfil" }));
    fireEvent.click(screen.getByRole("button", { name: /Salvar perfil/ }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const saved = onSave.mock.calls[0][0] as Profile;
    expect(saved.education).toEqual([
      ...start.education!,
      { course: "ADS", institution: "FATEC", period: "2022", status: "" },
    ]);
    expect(saved.certifications).toEqual([
      ...start.certifications!,
      { name: "AWS Cloud Practitioner", issuer: "AWS", year: "2024" },
      { name: "Docker Essentials", issuer: "IBM", year: "2021" },
    ]);
  });
});
