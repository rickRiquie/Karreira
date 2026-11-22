import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Profile, TrackInfo } from "../../types";
import { ProfileView } from "../ProfileView";

const profile: Profile = {
  name: "Candidato Teste",
  location: "Santos - SP",
  target_role: "Dev Back-end",
  summary: "",
  core_skills: ["Node.js"],
  differentials: [],
  preferences: { tracks: ["backend-node"], target_levels: ["junior"], max_required_years: 2 },
};
const tracks: TrackInfo[] = [
  { id: "backend-node", name: "Back-end Node.js / TypeScript", description: "APIs em Node" },
  { id: "frontend", name: "Front-end", description: "React" },
];

function renderProfile() {
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<ProfileView profile={profile} tracks={tracks} onSave={onSave} />);
  return { onSave };
}

describe("perfil", () => {
  it("ao marcar Sênior o limite de anos vai para 0 (sem limite)", () => {
    renderProfile();
    fireEvent.click(screen.getAllByRole("button", { name: "Sênior" })[0]);
    expect(screen.getByLabelText(/Máximo de anos/)).toHaveValue(0);
  });

  it("a barra de alterações só aparece depois de mudar algo e Desfazer volta ao carregado", () => {
    renderProfile();
    expect(screen.queryByRole("button", { name: "Desfazer" })).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: /Front-end/ })[0]);
    expect(screen.getByRole("button", { name: "Desfazer" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Desfazer" }));
    expect(screen.queryByRole("button", { name: "Desfazer" })).toBeNull();
    expect(screen.getAllByRole("button", { name: /Front-end/ })[0]).toHaveAttribute("aria-pressed", "false");
  });

  it("não deixa desmarcar a última trilha", () => {
    renderProfile();
    const node = screen.getAllByRole("button", { name: /Back-end Node/ })[0];
    fireEvent.click(node);
    expect(node).toHaveAttribute("aria-pressed", "true");
  });
});
