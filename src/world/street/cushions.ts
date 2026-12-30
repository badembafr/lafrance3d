import type { V2 } from "../../shared/coordinates.ts";
import { clamp, inRing, projected } from "../../shared/geometry.ts";

/** A colored area of a survey; with a height, in meters, it is a cushion that slows cars down. */
export interface Area {
  poly: V2[];
  c: number;
  h?: number;
}
/** Width of the slope that goes around a cushion, in meters, as the French decree draws it. */
const SLOPE = 0.45;

export interface Cushions {
  /** How far the road rises above itself, in meters. */
  rise: (x: number, z: number) => number;
  /** Their middles. */
  middles: V2[];
}

export function cushionsOf(areas: Area[]): Cushions {
  const list = areas.flatMap(({ poly, h }) => {
    if (!h) return [];
    const at = [0, 1].map((k) => poly.reduce((sum, p) => sum + p[k], 0) / poly.length) as V2;
    return [{ poly, h, at, reach: Math.max(...poly.map((p) => Math.hypot(p[0] - at[0], p[1] - at[1]))) }];
  });
  const rise = (x: number, z: number) => {
    for (const { poly, h, at, reach } of list) {
      if (Math.abs(x - at[0]) > reach || Math.abs(z - at[1]) > reach) continue;
      if (!inRing([x, z], poly)) continue;
      const edge = Math.min(...poly.map((p, i) => projected([x, z], p, poly[(i + 1) % poly.length]).d));
      const share = clamp(edge / SLOPE, 0, 1);
      return h * share * share * (3 - 2 * share);
    }
    return 0;
  };
  return { rise, middles: list.map(({ at }) => at) };
}
