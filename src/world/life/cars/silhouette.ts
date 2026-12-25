import { curve, type Points, type Section } from "./skin.ts";

/** The curves of a car, from back to front, as [x, value] points in meters. */
export interface Silhouette {
  /** Lower body: underside, half width, height of the shoulder, height in the middle. */
  bottom: Points;
  halfWidth: Points;
  flank: Points;
  upper: Points;
  /** Cabin: height of the roof and half width. */
  roof: Points;
  canopy: Points;
}

/** Cross-sections of an everyday car. `upright`: from 0, a cabin that narrows toward the roof, to 1, the straight sides of a van. */
export function sections(silhouette: Silhouette, upright = 0): { body: Section; cabin: Section } {
  const [bottom, halfWidth, flank, upper, roof, canopy] = [
    silhouette.bottom,
    silhouette.halfWidth,
    silhouette.flank,
    silhouette.upper,
    silhouette.roof,
    silhouette.canopy,
  ].map(curve);
  const mix = (a: number, b: number) => a + (b - a) * upright;
  return {
    body: (x) => {
      const [b, l, f, d] = [bottom(x), halfWidth(x), flank(x), upper(x)];
      return [
        [0, b],
        [l * 0.8, b],
        [l * 0.955, b + 0.03],
        [l * 0.985, b + 0.12],
        [l * 0.995, b + (f - b) * 0.5],
        [l, f - 0.16],
        [l * 0.985, f - 0.06],
        [l * 0.93, f],
        [l * 0.6, d - 0.012],
        [0, d],
      ];
    },
    cabin: (x) => {
      const [t, l, foot] = [roof(x), canopy(x), upper(x) - 0.08];
      const h = t - foot;
      return [
        [l * 1.03, foot],
        [l, foot + h * 0.32],
        [l * mix(0.92, 0.985), foot + h * mix(0.68, 0.74)],
        [l * mix(0.8, 0.93), foot + h * mix(0.93, 0.95)],
        [l * 0.45, t - 0.006],
        [0, t],
      ];
    },
  };
}
