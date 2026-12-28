/** Point on the map, in Lambert-93 (EPSG:2154), in meters: [east, north]. */
export type MapPoint = [number, number];
/** Ground point in the scene, in meters: [x to the east, z to the south]. */
export type V2 = [number, number];
/** Rectangle on the map, in Lambert-93. */
export interface Bounds {
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
}
/** Ground rectangle in the scene. */
export interface Frame {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Districts that touch: their rectangles. The four sides are then those of the smallest rectangle around them. */
  parts?: Frame[];
}
/** Map point placed at the center of the scene. Each zone has its own: coordinates stay short, therefore precise, everywhere in France. */
export interface Origin {
  x: number;
  y: number;
}

export const toScene = (origin: Origin, [east, north]: MapPoint): V2 => [east - origin.x, origin.y - north];
export const toMap = (origin: Origin, [x, z]: V2): MapPoint => [x + origin.x, origin.y - z];

export const frameOf = (origin: Origin, e: Bounds): Frame => ({
  x0: e.xmin - origin.x,
  z0: origin.y - e.ymax,
  x1: e.xmax - origin.x,
  z1: origin.y - e.ymin,
});

const within = (x: number, z: number, c: Frame, margin: number) => x >= c.x0 + margin && x < c.x1 - margin && z >= c.z0 + margin && z < c.z1 - margin;
/** Positive `margin`: the point must be that far inside the edges. Where two districts touch, there is no edge. */
export function inFrame([x, z]: V2, c: Frame, margin = 0): boolean {
  if (!c.parts) return within(x, z, c, margin);
  if (c.parts.some((part) => within(x, z, part, margin))) return true;
  if (margin <= 0) return false;
  const covered = (a: number, b: number) => c.parts!.some((part) => within(a, b, part, 0));
  return covered(x, z) && covered(x - margin, z) && covered(x + margin, z) && covered(x, z - margin) && covered(x, z + margin);
}

/** The smallest rectangle around several ones, which remembers them. */
export const together = (parts: Frame[]): Frame =>
  parts.length === 1
    ? parts[0]
    : {
        x0: Math.min(...parts.map((c) => c.x0)),
        z0: Math.min(...parts.map((c) => c.z0)),
        x1: Math.max(...parts.map((c) => c.x1)),
        z1: Math.max(...parts.map((c) => c.z1)),
        parts,
      };

/** How far a passage between two districts reaches into each of them, beyond the margin: room for the longest boat. */
const PASSAGE = 14;

/** The ground open to the player: a rectangle, or several that touch, less a margin along the edges that lead nowhere. */
export class Area {
  /** Inside one of these, one is free to move. */
  private open: Frame[] = [];

  constructor(
    parts: Frame[],
    private margin: number,
  ) {
    this.reset(parts);
  }

  reset(parts: Frame[], margin = this.margin) {
    const m = margin;
    this.margin = margin;
    this.open = parts.map(({ x0, z0, x1, z1 }) => ({ x0: x0 + m, z0: z0 + m, x1: x1 - m, z1: z1 - m }));
    for (const [i, a] of parts.entries())
      for (const b of parts.slice(i + 1)) {
        // The side they share, a line between two corners.
        const [x0, z0, x1, z1] = [Math.max(a.x0, b.x0), Math.max(a.z0, b.z0), Math.min(a.x1, b.x1), Math.min(a.z1, b.z1)];
        const deep = m + PASSAGE;
        if (Math.abs(x1 - x0) < 0.01 && z1 - z0 > 2 * m) this.open.push({ x0: x0 - deep, z0: z0 + m, x1: x0 + deep, z1: z1 - m });
        if (Math.abs(z1 - z0) < 0.01 && x1 - x0 > 2 * m) this.open.push({ x0: x0 + m, z0: z0 - deep, x1: x1 - m, z1: z0 + deep });
      }
  }

  /** The closest open point. `radius`: room needed around it. */
  hold(x: number, z: number, radius = 0): V2 {
    let best: V2 = [x, z];
    let distance = Infinity;
    for (const { x0, z0, x1, z1 } of this.open) {
      if (Math.min(x1 - x0, z1 - z0) < 2 * radius) continue;
      const p: V2 = [Math.max(x0 + radius, Math.min(x1 - radius, x)), Math.max(z0 + radius, Math.min(z1 - radius, z))];
      const d = Math.hypot(p[0] - x, p[1] - z);
      if (d === 0) return p;
      if (d < distance) [best, distance] = [p, d];
    }
    return best;
  }

  has(x: number, z: number, radius = 0) {
    return this.open.some((c) => within(x, z, c, radius));
  }
}
