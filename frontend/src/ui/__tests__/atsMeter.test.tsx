import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../api";
import type { ApplicationKit, AtsReport } from "../../types";
import type { ApplicationKitState } from "../../useApplicationKit";
import { ApplicationKitPanel } from "../ApplicationKitPanel";
import { AtsMeterPanel } from "../AtsMeterPanel";
import { job, profile } from "./fixtures";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function makeReport(overrides: Partial<AtsReport> = {}): AtsReport {
  return {
    schema_version: 1,
    cv_source: "kit",
    score: 78,
    score_basis: "full",
    breakdown: {
      keyword_points: 52,
      keyword_max: 70,
      structure_points: 26,
      structure_max: 30,
    },
    stats: {
      word_count: 412,
      estimated_pages: 1,
      total_keywords: 4,
      present_count: 2,
      missing_in_profile_count: 1,
      gap_count: 1,
    },
    keywords: {
      present: [
        { label: "Python", weight: 15, in_title: true, job_occurrences: 4, cv_count: 3, density: "ideal" },
        { label: "SQL", weight: 10, in_title: false, job_occurrences: 2, cv_count: 7, density: "excessive" },
      ],
      missing_from_cv_in_profile: [
        {
          label: "Docker",
          weight: 10,
          in_title: false,
          job_occurrences: 2,
          profile_evidence: "Competência: Docker",
          add_value: "Docker",
        },
      ],
      profile_gaps: [
        { label: "Kubernetes", weight: 10, in_title: false, job_occurrences: 2 },
      ],
    },
    checklist: [
      { id: "headline_aligned", label: "Título alinhado à vaga", status: "pass", detail: "Conversa com o cargo." },
      { id: "contact_complete", label: "Contato completo", status: "fail", detail: "Nenhum contato preenchido." },
      { id: "no_keyword_stuffing", label: "Sem excesso de repetição", status: "warn", detail: "SQL repetido 7x." },
    ],
    recommended_metadata_keywords: ["Python", "SQL"],
    ...overrides,
  };
}

function makeKit(): ApplicationKit {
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
      summary: { text: "Experiência com Python e SQL.", origin: "profile", edited: false, flags: [] },
      skills: ["Python", "SQL"],
      experience: [],
      education: [],
      certifications: [],
      languages: {},
    },
    recruiter_message: { text: "Olá!", origin: "local", edited: false, flags: [] },
    answers: [],
    salary_suggestion: null,
    checklist: [],
    warnings: [],
  };
}

describe("AtsMeterPanel", () => {
  it("exibe nota, breakdown, os 3 grupos (com alerta de excesso e sem botão em lacunas) e checklist estrutural", () => {
    const onInclude = vi.fn();
    render(
      <AtsMeterPanel
        report={makeReport()}
        currentSkills={["Python", "SQL"]}
        onIncludeSkill={onInclude}
      />
    );

    const meter = document.querySelector("[data-ats-meter]") as HTMLElement;
    expect(meter).toBeTruthy();
    expect(within(meter).getByRole("img", { name: "Nota 78 de 100" })).toBeInTheDocument();
    expect(meter).toHaveTextContent("Palavras-chave: 52/70 · Estrutura: 26/30");
    expect(meter).toHaveTextContent("412 palavras · ~1 página A4");

    // Grupo 1: presentes + alerta de excesso
    const presentGroup = meter.querySelector('[data-ats-group="present"]') as HTMLElement;
    expect(presentGroup).toHaveTextContent("Python");
    expect(presentGroup).toHaveTextContent("×3");
    const excessiveItem = presentGroup.querySelector('[data-ats-density="excessive"]') as HTMLElement;
    expect(excessiveItem).toHaveTextContent("SQL");
    expect(excessiveItem).toHaveTextContent("· excesso");

    // Grupo 2: faltou citar + evidência + botão 1-clique
    const missingGroup = meter.querySelector('[data-ats-group="missing_in_profile"]') as HTMLElement;
    expect(missingGroup).toHaveTextContent("Docker");
    expect(missingGroup).toHaveTextContent("Competência: Docker");
    fireEvent.click(within(missingGroup).getByRole("button", { name: "Incluir Docker em Competências" }));
    expect(onInclude).toHaveBeenCalledWith("Docker");

    // Grupo 3: lacunas reais da vaga — apenas informativo, SEM botão
    const gapsGroup = meter.querySelector('[data-ats-group="profile_gaps"]') as HTMLElement;
    expect(gapsGroup).toHaveTextContent("Kubernetes");
    expect(within(gapsGroup).queryAllByRole("button")).toHaveLength(0);

    // Checklist estrutural com rótulos textuais (não só cor)
    const checklist = meter.querySelector("[data-ats-checklist]") as HTMLElement;
    expect(checklist.querySelector('[data-ats-check="headline_aligned"]')).toHaveTextContent("OK");
    expect(checklist.querySelector('[data-ats-check="contact_complete"]')).toHaveTextContent("Falta");
    expect(checklist.querySelector('[data-ats-check="no_keyword_stuffing"]')).toHaveTextContent("Atenção");
  });

  it("exibe aviso explícito quando score_basis === 'structure_only'", () => {
    render(
      <AtsMeterPanel
        report={makeReport({
          score: 87,
          score_basis: "structure_only",
          breakdown: { keyword_points: null, keyword_max: 70, structure_points: 26, structure_max: 30 },
          stats: {
            word_count: 350,
            estimated_pages: 1,
            total_keywords: 0,
            present_count: 0,
            missing_in_profile_count: 0,
            gap_count: 0,
          },
          keywords: { present: [], missing_from_cv_in_profile: [], profile_gaps: [] },
        })}
      />
    );

    expect(screen.getByText(/não trouxe palavras-chave técnicas catalogadas/i)).toBeInTheDocument();
    expect(document.querySelector('[data-ats-group="present"]')).toBeNull();
  });

  it("não injeta HTML quando termos ou evidências da vaga contêm tags maliciosas", () => {
    const xss = '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>';
    const { container } = render(
      <AtsMeterPanel
        report={makeReport({
          keywords: {
            present: [{ label: xss, weight: 10, in_title: false, job_occurrences: 1, cv_count: 1, density: "ideal" }],
            missing_from_cv_in_profile: [
              { label: "Node", weight: 10, in_title: false, job_occurrences: 1, profile_evidence: xss, add_value: "Node" },
            ],
            profile_gaps: [{ label: xss, weight: 5, in_title: false, job_occurrences: 1 }],
          },
          checklist: [{ id: "c1", label: xss, status: "warn", detail: xss }],
        })}
      />
    );

    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain(xss);
  });
});

describe("api ATS endpoints", () => {
  it("getJobAts chama GET /api/jobs/{id}/ats e evaluateJobAts chama POST com X-Karreira-Request: 1", async () => {
    const report = makeReport();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(JSON.stringify({ ats: report }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const g = await api.getJobAts(7);
    expect(g.ats.score).toBe(78);
    expect(fetchSpy.mock.calls[0][0]).toBe("/api/jobs/7/ats");

    const kit = makeKit();
    const p = await api.evaluateJobAts(7, kit.cv);
    expect(p.ats.score).toBe(78);
    expect(fetchSpy.mock.calls[1][0]).toBe("/api/jobs/7/ats");
    expect(fetchSpy.mock.calls[1][1]?.method).toBe("POST");
    const headers = new Headers(fetchSpy.mock.calls[1][1]?.headers);
    expect(headers.get("X-Karreira-Request")).toBe("1");
  });
});

describe("ApplicationKitPanel + AtsMeterPanel integração", () => {
  function Harness() {
    const [kit, setKit] = useState<ApplicationKit>(makeKit());
    const state: ApplicationKitState = {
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
      edit: (updater) => setKit((prev) => updater(prev)),
      flush: vi.fn().mockResolvedValue(true),
      remove: vi.fn().mockResolvedValue(true),
      dismissConflict: vi.fn(),
    };
    return (
      <ApplicationKitPanel
        open
        onClose={vi.fn()}
        job={job}
        profile={profile}
        state={state}
        aiLabel="Local"
        aiReady={false}
        onMarkSent={vi.fn()}
      />
    );
  }

  it("carrega ATS ao abrir, inclui skill do Grupo 2 em 1 clique em kit.cv.skills e recalcula imediatamente", async () => {
    const initial = makeReport({ score: 78 });
    const updated = makeReport({
      score: 90,
      keywords: {
        present: [
          ...initial.keywords.present,
          { label: "Docker", weight: 10, in_title: false, job_occurrences: 2, cv_count: 1, density: "ideal" },
        ],
        missing_from_cv_in_profile: [],
        profile_gaps: initial.keywords.profile_gaps,
      },
    });

    const getSpy = vi.spyOn(api, "getJobAts").mockResolvedValue({ ats: initial });
    const evalSpy = vi.spyOn(api, "evaluateJobAts").mockResolvedValue({ ats: updated });

    render(<Harness />);

    await waitFor(() => expect(getSpy).toHaveBeenCalledWith(job.id));
    expect(await screen.findByRole("img", { name: "Nota 78 de 100" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Incluir Docker em Competências" }));

    await waitFor(() => expect(evalSpy).toHaveBeenCalledTimes(1));
    const sentCv = evalSpy.mock.calls[0][1];
    expect(sentCv?.skills).toEqual(["Python", "SQL", "Docker"]);
    expect(await screen.findByRole("img", { name: "Nota 90 de 100" })).toBeInTheDocument();
    expect(screen.getByText("Python · SQL · Docker")).toBeInTheDocument();
  });

  it("recalcula ATS com debounce via POST /api/jobs/{id}/ats ao editar campo do CV", async () => {
    const initial = makeReport({ score: 78 });
    const afterEdit = makeReport({ score: 84 });

    vi.spyOn(api, "getJobAts").mockResolvedValue({ ats: initial });
    const evalSpy = vi.spyOn(api, "evaluateJobAts").mockResolvedValue({ ats: afterEdit });

    render(<Harness />);
    expect(await screen.findByRole("img", { name: "Nota 78 de 100" })).toBeInTheDocument();

    vi.useFakeTimers();
    fireEvent.change(screen.getByLabelText("Resumo"), {
      target: { value: "Experiência prática com Python, SQL e Docker em produção." },
    });

    // Antes do debounce, não chamou ainda
    expect(evalSpy).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(500);
    });

    expect(evalSpy).toHaveBeenCalledTimes(1);
    expect(evalSpy.mock.calls[0][1]?.summary.text).toContain("Docker em produção");
    expect(screen.getByRole("img", { name: "Nota 84 de 100" })).toBeInTheDocument();
  });
});
