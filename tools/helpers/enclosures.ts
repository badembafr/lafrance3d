import { distSegment, inRing, type P } from "../zone/geo.ts";

/** Everything here is in game coordinates: x to the east, z to the south, in meters. */
export interface Plot {
  id: string;
  ring: P[];
}
export interface Built {
  ring: P[];
  usage: string;
  height: number | null;
}
export interface Way {
  pts: P[];
  /** A public street goes through; anything else that enters a plot goes through a gate. */
  street: boolean;
  foot: boolean;
}
/** What already closes a plot: surveyed walls, fences and gates, walls read by the laser. */
export type Closed = [number, number, number, number];
export type Kind = "house" | "residence" | "works" | "empty";
export interface Gate {
  at: P;
  w: number;
  foot: boolean;
  /** Seen on the map, or only the most likely place. */
  mapped: boolean;
}
/** A straight stretch of property line, open to the street in the game although somebody owns what lies behind it. */
export interface Frontage {
  plot: string;
  kind: Kind;
  a: P;
  b: P;
  gates: Gate[];
  /** The building stands right behind the line: its facade closes the plot, and the strip in front of it is often a sidewalk. */
  strip: boolean;
}

const STEP = 0.5;
/** A facade, a wall or the bank of a canal this close to the line already closes it. */
const FACADE = 1.1;
const SAME = 1.4;
/** Depth of the strip that a facade leaves in front of it without anybody fencing it, in meters. */
const STRIP = 3.2;
/** Under this length, a gap between two walls is a survey error, not a missing fence. */
const SHORTEST = 1.5;
const LARGEST_HOUSE = 260;
const area = (r: P[]) => Math.abs(r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0)) / 2;
const centroid = (r: P[]): P => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
const near = (p: P, ring: P[], d: number) => ring.some((q, i) => distSegment(p, ring[(i || ring.length) - 1], q) < d);
const box = (r: P[]) => [
  Math.min(...r.map((p) => p[0])),
  Math.min(...r.map((p) => p[1])),
  Math.max(...r.map((p) => p[0])),
  Math.max(...r.map((p) => p[1])),
];
const inBox = ([x, z]: P, [x0, z0, x1, z1]: number[], m = 0) => x > x0 - m && x < x1 + m && z > z0 - m && z < z1 + m;

/** What stands on a plot decides how such plots are usually closed. */
export function kindOf(plot: Plot, buildings: Built[]): Kind {
  const own = buildings.filter((b) => inRing(centroid(b.ring), plot.ring)).sort((a, b) => area(b.ring) - area(a.ring))[0];
  if (!own || area(own.ring) < 12) return "empty";
  if (/commercial|industriel/i.test(own.usage)) return "works";
  return (own.height ?? 8) <= 10 && area(own.ring) < LARGEST_HOUSE ? "house" : "residence";
}

/** Crossing of a way and a property line. */
function meets([a, b]: [P, P], [c, d]: [P, P]): P | null {
  const [rx, rz, sx, sz] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]];
  const k = rx * sz - rz * sx;
  if (Math.abs(k) < 1e-9) return null;
  const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / k;
  const u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / k;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + rx * t, a[1] + rz * t] : null;
}

/**
 * Where a private plot touches public land without any facade, wall or fence: in a real city, something closes it.
 * `shared`: land open to everybody, such as a square, a park or a quay; `inside`: limits of the district.
 */
export function frontages(
  plots: Plot[],
  buildings: Built[],
  ways: Way[],
  closed: Closed[],
  shared: (p: P) => boolean,
  inside: (p: P) => boolean,
): Frontage[] {
  const boxes = plots.map((p) => box(p.ring));
  const walls = buildings.map((b) => ({ ...b, box: box(b.ring) }));
  const found: Frontage[] = [];
  plots.forEach((plot, self) => {
    const { ring } = plot;
    const kind = kindOf(plot, buildings);
    const crossing = ways.filter((w) => w.pts.some((p) => inBox(p, boxes[self], 30)));
    const through = crossing.filter((w) => w.street && w.pts.some((p) => inRing(p, ring)));
    // A plot that a public street crosses belongs to the city, and so does a large one with nothing on it.
    if (through.length || shared(centroid(ring)) || (kind === "empty" && area(ring) > 2500)) return;
    const turns = ring.reduce((s, p, i) => s + p[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * p[1], 0) > 0 ? 1 : -1;
    const pieces: [P, P][] = [];
    for (let i = 0; i < ring.length; i++) {
      const [a, b] = [ring[i], ring[(i + 1) % ring.length]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 0.3) continue;
      const u: P = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      const out: P = [u[1] * turns, -u[0] * turns];
      const n = Math.max(1, Math.round(l / STEP));
      let start: P | null = null;
      for (let k = 0; k <= n; k++) {
        const p: P = [a[0] + (u[0] * l * k) / n, a[1] + (u[1] * l * k) / n];
        const beyond: P = [p[0] + out[0] * 0.9, p[1] + out[1] * 0.9];
        const open =
          inside(p) &&
          !shared(beyond) &&
          !plots.some((o, j) => j !== self && inBox(beyond, boxes[j]) && inRing(beyond, o.ring)) &&
          !walls.some((w) => inBox(p, w.box, FACADE) && (inRing(p, w.ring) || near(p, w.ring, FACADE))) &&
          !closed.some(([x0, z0, x1, z1]) => distSegment(p, [x0, z0], [x1, z1]) < SAME);
        if (open && !start) start = p;
        if ((!open || k === n) && start) {
          const end: P = open ? p : [p[0] - u[0] * STEP, p[1] - u[1] * STEP];
          if (Math.hypot(end[0] - start[0], end[1] - start[1]) >= SHORTEST) pieces.push([start, end]);
          start = null;
        }
      }
    }
    if (!pieces.length) return;
    const gates = pieces.map((piece) => {
      const l: Gate[] = [];
      for (const w of crossing)
        for (let i = 1; i < w.pts.length; i++) {
          const at = meets(piece, [w.pts[i - 1], w.pts[i]]);
          if (at && !l.some((g) => Math.hypot(g.at[0] - at[0], g.at[1] - at[1]) < 3))
            l.push({ at, w: w.foot ? 1.4 : 3.6, foot: w.foot, mapped: true });
        }
      return l;
    });
    // Nobody jumps over the fence of their own house: without any gate on the map, one faces the closest wall of the building.
    if (!gates.some((l) => l.length) && kind !== "empty") {
      const own = walls.filter((w) => inRing(centroid(w.ring), ring));
      let best = { d: Infinity, piece: 0, at: pieces[0][0] };
      pieces.forEach(([a, b], piece) => {
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let s = 1.1; s < l - 1; s += 0.5) {
          const at: P = [a[0] + ((b[0] - a[0]) * s) / l, a[1] + ((b[1] - a[1]) * s) / l];
          const d = Math.min(...own.flatMap((w) => w.ring.map((q, i) => distSegment(at, w.ring[(i || w.ring.length) - 1], q))));
          if (d < best.d) best = { d, piece, at };
        }
      });
      if (best.d < Infinity) gates[best.piece].push({ at: best.at, w: 1.2, foot: true, mapped: false });
    }
    pieces.forEach(([a, b], i) => {
      const samples = [0.1, 0.3, 0.5, 0.7, 0.9].map((t): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      const strip = samples.filter((p) => walls.some((w) => inBox(p, w.box, STRIP) && near(p, w.ring, STRIP))).length > 2;
      found.push({ plot: plot.id, kind, a, b, gates: gates[i], strip });
    });
  });
  return found;
}

/**
 * How clearly a thin line, lighter or darker than both its sides, runs along [a, b] on an aerial photo: the top of a wall, or the shadow of a fence.
 * 0 for an even ground, above 1 for a line that anybody would see. `light`: brightness of a point, from 0 to 255.
 */
export function lineSeen(a: P, b: P, light: (x: number, z: number) => number, reach = 1.2) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const [ux, uz] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  const n = Math.max(8, Math.round(l / 0.15));
  const FINE = 0.05;
  const half = Math.round((reach + 0.6) / FINE);
  /** Mean brightness at each distance from the line, and its spread along it. */
  const rows = Array.from({ length: half * 2 + 1 }, (_, k) => {
    const e = (k - half) * FINE;
    const v = Array.from({ length: n }, (_, i) => light(a[0] + (ux * l * (i + 0.5)) / n - uz * e, a[1] + (uz * l * (i + 0.5)) / n + ux * e));
    // The middle value forgets the trees and cars that hide a part of the line.
    return v.sort((p, q) => p - q)[n >> 1];
  });
  const mean = (from: number, to: number) => {
    const s = rows.slice(from, to + 1);
    return s.reduce((p, q) => p + q, 0) / s.length;
  };
  let best = 0;
  for (let k = 12; k < rows.length - 12; k++) {
    const line = mean(k - 2, k + 2);
    const [left, right] = [mean(k - 12, k - 6), mean(k + 6, k + 12)];
    // Both sides must differ from it the same way: the edge of a lawn is not a wall.
    const stands = line > Math.max(left, right) ? line - Math.max(left, right) : line < Math.min(left, right) ? Math.min(left, right) - line : 0;
    best = Math.max(best, stands);
  }
  return best / 9;
}
/** Above this, the photo confirms that something stands on the line. */
export const SEEN = 1;
