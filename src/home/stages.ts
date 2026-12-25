import type { Zone } from "../data/zone.ts";

/** What is really being done at each moment of the loading. */
const STAGES: [number, string][] = [
  [0, "On déplie le plan du quartier"],
  [0.08, "On trace les rues"],
  [0.18, "Les immeubles sortent de terre"],
  [0.34, "On plante les arbres"],
  [0.46, "On pose les bancs, les feux et les vélos"],
  [0.58, "On allume les vitrines"],
  [0.66, "Les voitures démarrent"],
  [0.8, "On règle la lumière du soir"],
  [0.94, "Dernier coup de pinceau"],
];
export const stageAt = (part: number) => STAGES.findLast(([from]) => part >= from)![1];

/** Things worth reading while the city is built: true for this district, then for the game. */
export function curiosities(zone: Zone): string[] {
  const { summary, roads, buildings } = zone;
  const streets = new Set(roads.flatMap((r) => r.name ?? [])).size;
  return [
    `${buildings.length} immeubles et ${streets} rues de ce quartier existent vraiment, au même endroit.`,
    "Chaque toit a été mesuré au laser depuis un avion.",
    ...(summary?.photos ? [`${summary.photos} photos libres ont servi à dessiner les façades.`] : []),
    "Appuie sur une rue vue du ciel : tu t'y poses à vélo.",
    "Un vélo en libre-service se prend et se rend à sa vraie station.",
    "Le frein à main fait partir l'arrière de la voiture.",
    "La nuit, il pleut, et les enseignes se reflètent sur la route.",
    "Tu peux ajouter ton propre quartier : le projet est libre.",
  ];
}
