import { describe, expect, it } from "vitest";
import type { ResumeProposal } from "../../types";
import { applyRows, buildPreviewRows, MAX_TRACKS, parseBrazilianLocation, type MergeForm } from "../resumeMerge";

const TRACK_NAMES: Record<string, string> = {
  "backend-python": "Back-end Python",
  frontend: "Front-end",
  dados: "Dados",
  qa: "QA",
  mobile: "Mobile",
  ux: "UX/UI",
  devops: "DevOps",
  seguranca: "Segurança",
};

function form(over: Partial<MergeForm> = {}): MergeForm {
  return {
    name: "Ana Fictícia",
    targetRole: "Dev",
    location: "",
    summary: "",
    skills: "Python, Docker",
    tracks: ["backend-python"],
    levels: ["junior"],
    differentials: [],
    languages: {},
    experience: [],
    ...over,
  };
}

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

const row = (rows: ReturnType<typeof buildPreviewRows>, key: string) => rows.find((r) => r.key === key);

describe("prévia do currículo", () => {
  it("omite campos iguais ou vazios na proposta", () => {
    const rows = buildPreviewRows(form(), proposal({ name: "Ana Fictícia", summary: "" }), TRACK_NAMES);
    expect(row(rows, "name")).toBeUndefined();
    expect(row(rows, "summary")).toBeUndefined();
    expect(rows).toHaveLength(0);
  });

  it("texto só vem marcado se o atual estiver vazio", () => {
    const rows = buildPreviewRows(form(), proposal({ location: "Recife - PE", target_role: "Engenheira" }), TRACK_NAMES);
    expect(row(rows, "location")?.defaultChecked).toBe(true);
    expect(row(rows, "targetRole")?.defaultChecked).toBe(false);
    expect(row(rows, "targetRole")?.current).toBe("Dev");
    expect(row(rows, "targetRole")?.proposed).toBe("Engenheira");
  });

  it("tecnologias mostram só as novas e vêm marcadas", () => {
    const rows = buildPreviewRows(form(), proposal({ core_skills: ["python", "FastAPI"] }), TRACK_NAMES);
    expect(row(rows, "skills")?.proposed).toBe("FastAPI");
    expect(row(rows, "skills")?.defaultChecked).toBe(true);
  });

  it("ignora tecnologia já existente em outra caixa", () => {
    const rows = buildPreviewRows(form({ skills: "node.js" }), proposal({ core_skills: ["Node.js"] }), TRACK_NAMES);
    expect(row(rows, "skills")).toBeUndefined();
  });

  it("trilhas aparecem pelo nome", () => {
    const rows = buildPreviewRows(form(), proposal({ tracks: ["backend-python", "frontend"] }), TRACK_NAMES);
    expect(row(rows, "tracks")?.proposed).toBe("Front-end");
  });

  it("experiências só acrescentam as novas e vêm marcadas (nunca substituem)", () => {
    const exp = (role: string) => ({ role, company: "Empresa X", period: "2024", highlights: [] });
    const rows = buildPreviewRows(
      form({ experience: [exp("Estagiária")] }),
      proposal({ experience: [exp("estagiaria"), exp("Dev Júnior"), exp("Dev Pleno")] }),
      TRACK_NAMES
    );
    const r = row(rows, "experience");
    expect(r?.defaultChecked).toBe(true);
    expect(r?.proposed).toBe("2 · Dev Júnior — Empresa X · Dev Pleno — Empresa X");
  });

  it("aplicar junta tecnologias e substitui só o marcado", () => {
    const p = proposal({ core_skills: ["python", "FastAPI"], location: "Recife - PE", target_role: "Engenheira" });
    const next = applyRows(form(), p, ["skills", "location"]);
    expect(next.skills).toBe("Python, Docker, FastAPI");
    expect(next.location).toBe("Recife - PE");
    expect(next.targetRole).toBe("Dev");
  });

  it("trilhas mescladas param em 6", () => {
    const current = ["backend-python", "frontend", "dados", "qa", "mobile"];
    const next = applyRows(form({ tracks: current }), proposal({ tracks: ["ux", "devops", "seguranca"] }), ["tracks"]);
    expect(MAX_TRACKS).toBe(6);
    expect(next.tracks).toHaveLength(6);
    expect(next.tracks.slice(0, 5)).toEqual(current);
  });

  it("prévia de trilhas só lista as que cabem no limite", () => {
    const current = ["backend-python", "frontend", "dados", "qa", "mobile"];
    const rows = buildPreviewRows(form({ tracks: current }), proposal({ tracks: ["ux", "devops", "seguranca"] }), TRACK_NAMES);
    expect(row(rows, "tracks")?.proposed).toBe("UX/UI");
    const full = buildPreviewRows(form({ tracks: [...current, "ux"] }), proposal({ tracks: ["devops"] }), TRACK_NAMES);
    expect(row(full, "tracks")).toBeUndefined();
  });

  it("idiomas: o do currículo vence no mesmo idioma", () => {
    const next = applyRows(
      form({ languages: { Inglês: "básico" } }),
      proposal({ languages: { Inglês: "intermediário", Espanhol: "básico" } }),
      ["languages"]
    );
    expect(next.languages).toEqual({ Inglês: "intermediário", Espanhol: "básico" });
  });

  it("idioma que mudaria de nível não vem marcado e mostra a troca", () => {
    const rows = buildPreviewRows(
      form({ languages: { Inglês: "fluente" } }),
      proposal({ languages: { Inglês: "intermediário" } }),
      TRACK_NAMES
    );
    const r = row(rows, "languages");
    expect(r?.defaultChecked).toBe(false);
    expect(r?.proposed).toContain("fluente → intermediário");
  });

  it("idioma novo vem marcado", () => {
    const rows = buildPreviewRows(form(), proposal({ languages: { Espanhol: "básico" } }), TRACK_NAMES);
    expect(row(rows, "languages")?.defaultChecked).toBe(true);
  });

  it("níveis substituem quando marcados", () => {
    const rows = buildPreviewRows(form({ levels: [] }), proposal({ target_levels: ["pleno"] }), TRACK_NAMES);
    expect(row(rows, "levels")?.defaultChecked).toBe(true);
    expect(applyRows(form(), proposal({ target_levels: ["pleno"] }), ["levels"]).levels).toEqual(["pleno"]);
  });

  it("parseBrazilianLocation reconhece cidade e UF/estado e ignora termos genéricos", () => {
    expect(parseBrazilianLocation("Curitiba - PR, Brasil")).toEqual({ city: "Curitiba", state: "PR" });
    expect(parseBrazilianLocation("Santos, São Paulo")).toEqual({ city: "Santos", state: "SP" });
    expect(parseBrazilianLocation("Florianópolis/SC")).toEqual({ city: "Florianópolis", state: "SC" });
    expect(parseBrazilianLocation("Porto Alegre (RS)")).toEqual({ city: "Porto Alegre", state: "RS" });
    expect(parseBrazilianLocation("Remoto - Brasil")).toBeNull();
  });

  it("localRegion sugere cidades/estados quando vazios e aplica", () => {
    const f = form({ cities: "", states: "" });
    const p = proposal({ location: "Curitiba - PR, Brasil" });
    const rows = buildPreviewRows(f, p, TRACK_NAMES);
    const r = row(rows, "localRegion");
    expect(r).toMatchObject({ current: "", proposed: "Curitiba (PR)", defaultChecked: true });
    const applied = applyRows(f, p, ["localRegion"]);
    expect(applied.cities).toBe("Curitiba");
    expect(applied.states).toBe("PR");

    const filled = form({ cities: "Campinas", states: "SP" });
    const rFilled = row(buildPreviewRows(filled, p, TRACK_NAMES), "localRegion");
    expect(rFilled).toMatchObject({ current: "Campinas (SP)", proposed: "Curitiba (PR)", defaultChecked: false });

    const already = form({ cities: "Curitiba", states: "PR" });
    expect(row(buildPreviewRows(already, p, TRACK_NAMES), "localRegion")).toBeUndefined();
  });

  it("replaceTracks substitui as trilhas atuais pelas do currículo", () => {
    const f = form({ tracks: ["backend-python"] });
    const p = proposal({ tracks: ["dados", "qa"] });
    const rows = buildPreviewRows(f, p, TRACK_NAMES, { replaceTracks: true });
    expect(row(rows, "tracks")?.proposed).toBe("Dados, QA");
    const next = applyRows(f, p, ["tracks"], { replaceTracks: true });
    expect(next.tracks).toEqual(["dados", "qa"]);
  });
});
