/** Poses da capivara: cada uma é uma ilustração 2D em `public/brand/capy-<pose>.webp`. */
export type CapyPose =
  | "idle"
  | "searching"
  | "excited"
  | "empty"
  | "error"
  | "waving"
  | "approving"
  | "reading"
  | "sleeping"
  | "portrait";

type CapyArt = "waving" | "searching" | "excited" | "reading" | "approving" | "sleeping" | "calm" | "portrait";

const ART_FOR_POSE: Record<CapyPose, CapyArt> = {
  idle: "waving",
  waving: "waving",
  empty: "waving",
  searching: "searching",
  excited: "excited",
  reading: "reading",
  approving: "approving",
  sleeping: "sleeping",
  error: "calm",
  portrait: "portrait",
};

export function capyImage(pose: CapyPose): string {
  return `${import.meta.env.BASE_URL}brand/capy-${ART_FOR_POSE[pose]}.webp`;
}
