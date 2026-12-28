import type { P } from "../zone/geo.ts";
import { distSegment } from "../zone/geo.ts";

/** A straight piece of a boundary, or a wall: [x, z, x, z, ...], in game coordinates. */
export type Piece = number[];

/** Every piece of boundary between two plots of land, from the features of the land registry. */
// biome-ignore lint/suspicious/noExplicitAny: GeoJSON as the service gives it
export function boundaries(plots: any[], toGame: (p: P) => P): Piece[] {
  const rings = plots.flatMap(({ geometry: g }) => (g.type === "MultiPolygon" ? g.coordinates.flat() : g.coordinates) as P[][]);
  return rings.flatMap((ring) => {
    const points = ring.map((p) => toGame([p[0], p[1]]));
    return points.slice(1).map((b, i) => [...points[i], ...b]);
  });
}

const NEAR = 1;
/** Sine of the widest angle between a fence and the boundary it follows: 15 degrees. */
const PARALLEL = 0.26;
/** Share of a wall that runs along a boundary, from 0 to 1. A real fence nearly always does; a row of cars, a hedge or a bus read by the laser does not. */
export function followed([ax, az, bx, bz]: Piece, lines: Piece[]) {
  const length = Math.hypot(bx - ax, bz - az);
  const angle = Math.atan2(bz - az, bx - ax);
  const steps = Math.max(4, Math.ceil(length / 0.5));
  const along = lines.filter(([a, b, c, d]) => Math.abs(Math.sin(Math.atan2(d - b, c - a) - angle)) < PARALLEL);
  let hits = 0;
  for (let k = 0; k <= steps; k++) {
    const p: P = [ax + ((bx - ax) * k) / steps, az + ((bz - az) * k) / steps];
    if (along.some(([a, b, c, d]) => distSegment(p, [a, b], [c, d]) < NEAR)) hits++;
  }
  return hits / (steps + 1);
}
/** Below this share, the wall is probably not there. */
export const UNLIKELY = 0.3;
