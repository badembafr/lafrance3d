import type { Motor } from "../../../game/settings.ts";

/** A car the player can drive. Its shape, its seat and its lamps are in public/models/cars/<id>.json, written by tools/models/car.ts. */
export interface Model {
  id: string;
  name: string;
  /** What it drives like, unless the player asks for another motor. */
  motor: Exclude<Motor, "own">;
  /** The model is empty inside: it shows the cabin of the coupe, moved to its seat, and only from there. */
  borrowsCabin: boolean;
  /** Front and rear edges of the driver's door, ahead of the middle, and its bottom, in meters. */
  door: [number, number, number];
  /** File of a car that the player brought: neither sent nor written anywhere, it lives as long as the page. */
  bytes?: ArrayBuffer;
}

/** In the order they are offered; the first one is the default. */
export const GARAGE: Model[] = [
  { id: "sedan", name: "Berline", motor: "inline6", borrowsCabin: true, door: [0.82, -0.3, 0.3] },
  { id: "coupe", name: "Électrique", motor: "electric", borrowsCabin: false, door: [1.02, -0.16, 0.26] },
];
/** The cars that the player brought, and how many can wait there: each one keeps its whole file in memory. */
const brought: Model[] = [];
export const PLACES = { computer: 5, phone: 2 };
let numbered = 0;

/** Every car this player can drive. */
export const garage = () => [...GARAGE, ...brought];
export const broughtCars = (): readonly Model[] => brought;
export const modelOf = (id: string | null) => garage().find((m) => m.id === id) ?? GARAGE[0];

/** Parks a car that the player brought, under the name of its file. */
export function park(file: string, bytes: ArrayBuffer): Model {
  const words = file
    .replace(/\.glb$/i, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  const name = words.slice(0, 28) || "Ma voiture";
  const model: Model = { id: `own-${++numbered}`, name, motor: "v8", borrowsCabin: true, door: [0.82, -0.3, 0.3], bytes };
  brought.push(model);
  return model;
}
export function unpark(id: string) {
  const k = brought.findIndex((m) => m.id === id);
  if (k >= 0) brought.splice(k, 1);
}
