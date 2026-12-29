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
}

/** In the order they are offered; the first one is the default. */
export const GARAGE: Model[] = [
  { id: "sedan", name: "Berline", motor: "inline6", borrowsCabin: true, door: [0.82, -0.3, 0.3] },
  { id: "coupe", name: "Électrique", motor: "electric", borrowsCabin: false, door: [1.02, -0.16, 0.26] },
];
export const modelOf = (id: string | null) => GARAGE.find((m) => m.id === id) ?? GARAGE[0];
