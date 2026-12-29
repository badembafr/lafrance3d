import type { Zone } from "../../data/zone.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { besideLine, clamp, inPolygon, projected } from "../../shared/geometry.ts";
import type { Work } from "../../shared/pacing.ts";
import type { Terrain } from "./ground.ts";

/** Way down to an underground car park: `q` in the middle of the door, on the facade, `out` away from the building. */
export interface Ramp {
  q: V2;
  out: V2;
  width: number;
  length: number;
  /** Height of the street at the top, and of the floor in front of the door. */
  top: number;
  floor: number;
  /** A gate in the open closes the way: this many meters from the door, or its two posts; without it, the door does. */
  gate?: number | [V2, V2];
  /** Height of the side walls above the sidewalk. */
  parapet?: number;
  /** Highest vehicle that fits, in meters, when it is known. */
  clear?: number;
  /** Concrete slab that covers the door and the end of the ramp: its outline, and the height of its top. */
  lid?: { poly: V2[]; top: number };
}
/** A way down seen on an aerial photo: the middle of the ramp, from the street to the door, then what `Ramp` says. `top`: what is above the door. */
export interface RampSurvey extends Omit<Ramp, "q" | "out" | "length"> {
  name: string;
  from: V2;
  to: V2;
}
export const rampFrom = ({ name: _, from, to, ...known }: RampSurvey): Ramp => {
  const length = Math.hypot(from[0] - to[0], from[1] - to[1]);
  return { ...known, q: to, out: [(from[0] - to[0]) / length, (from[1] - to[1]) / length], length };
};

/** Lays the ground on convex polygons whose corners are known, `[x, z, height]`, where the laser saw a bush, a car or a bridge instead. Changes `alt`. */
export function layGround({ X0, Z0, l, h, alt }: Terrain, slopes: [number, number, number][][]) {
  for (const corners of slopes)
    for (let k = 2; k < corners.length; k++) {
      const [[ax, az, ay], [bx, bz, by], [cx, cz, cy]] = [corners[0], corners[k - 1], corners[k]];
      const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
      if (Math.abs(area) < 0.01) continue;
      const [x0, x1] = [Math.min(ax, bx, cx), Math.max(ax, bx, cx)];
      const [z0, z1] = [Math.min(az, bz, cz), Math.max(az, bz, cz)];
      for (let j = Math.max(0, Math.ceil(z0 - Z0)); j <= Math.min(h - 1, z1 - Z0); j++)
        for (let i = Math.max(0, Math.ceil(x0 - X0)); i <= Math.min(l - 1, x1 - X0); i++) {
          const [x, z] = [X0 + i, Z0 + j];
          const b = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area;
          const c = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
          if (b > -1e-6 && c > -1e-6 && b + c < 1 + 1e-6) alt[j * l + i] = ay + (by - ay) * b + (cy - ay) * c;
        }
    }
}

/** The ground is flat this far on each side of a retaining wall, in meters. */
const FLAT_BESIDE = 1.75;
/** What was laid by hand stops at the foot and at the top of the retaining walls: each point takes the level of its own side of the closest one. Changes `alt`. */
export function levelBeside({ X0, Z0, l, h, alt }: Terrain, supports: { p: number[][]; side: number }[]) {
  const closest = new Map<number, number>();
  for (const { p, side } of supports) {
    const [xs, zs] = [p.map((q) => q[0]), p.map((q) => q[1])];
    for (let j = Math.max(0, Math.ceil(Math.min(...zs) - FLAT_BESIDE - Z0)); j <= Math.min(h - 1, Math.max(...zs) + FLAT_BESIDE - Z0); j++)
      for (let i = Math.max(0, Math.ceil(Math.min(...xs) - FLAT_BESIDE - X0)); i <= Math.min(l - 1, Math.max(...xs) + FLAT_BESIDE - X0); i++) {
        const b = besideLine([X0 + i, Z0 + j], p);
        const k = j * l + i;
        if (b.d > FLAT_BESIDE || b.past > 0.02 || b.d >= (closest.get(k) ?? Number.POSITIVE_INFINITY)) continue;
        closest.set(k, b.d);
        const level = b.side === side ? 3 : 2;
        alt[k] = p[b.i - 1][level] + (p[b.i][level] - p[b.i - 1][level]) * b.f;
      }
  }
}

/** Beside a wall, the ground keeps its level this far, then joins the terrain at the second distance, in meters. */
const EVEN = [0.95, 1.72];
/**
 * Exact height of the ground on each side of the retaining walls. The grid of the terrain has a point every meter:
 * between two of them, it would climb from the foot of a wall to its top. `terrain`: that grid, for everywhere else.
 */
export function besideWalls({ X0, Z0, l, h }: Terrain, supports: { p: number[][]; side: number }[], terrain: (x: number, z: number) => number) {
  const near = new Map<number, { line: number[][]; side: number }[]>();
  for (const { p, side } of supports)
    for (let i = 1; i < p.length; i++) {
      // With its neighbors: at a corner, one stretch alone does not know on which side a point is.
      const stretch = { line: p.slice(Math.max(0, i - 2), i + 2), side };
      const [[ax, az], [bx, bz]] = [p[i - 1], p[i]];
      for (let j = Math.max(0, Math.floor(Math.min(az, bz) - EVEN[1] - Z0)); j <= Math.min(h - 1, Math.max(az, bz) + EVEN[1] - Z0); j++)
        for (let k = Math.max(0, Math.floor(Math.min(ax, bx) - EVEN[1] - X0)); k <= Math.min(l - 1, Math.max(ax, bx) + EVEN[1] - X0); k++)
          (near.get(j * l + k) ?? near.set(j * l + k, []).get(j * l + k)!).push(stretch);
    }
  return (x: number, z: number) => {
    const around = near.get(Math.floor(z - Z0) * l + Math.floor(x - X0));
    if (!around) return terrain(x, z);
    let found = { d: EVEN[1], y: Number.NaN };
    for (const { line, side } of around) {
      const b = besideLine([x, z], line);
      if (b.d >= found.d || b.past > 0.02) continue;
      const level = b.side === side ? 3 : 2;
      found = { d: b.d, y: line[b.i - 1][level] + (line[b.i][level] - line[b.i - 1][level]) * b.f };
    }
    if (Number.isNaN(found.y)) return terrain(x, z);
    const share = clamp((found.d - EVEN[0]) / (EVEN[1] - EVEN[0]), 0, 1);
    return share ? found.y + (terrain(x, z) - found.y) * share : found.y;
  };
}

/** A hollow is looked for in a window of this many meters around each point. */
const WINDOW = 5;
/** In meters: what is already a hollow, and how deep its lowest point must be. */
const EDGE = 0.35;
const DEEP = 0.5;
/** A larger hollow is a sunken garden or a quay, not a ramp. In square meters. */
const LARGE = 120;
/** A door for cars, between a lone garage and a car park. */
const RAMP = { minDepth: 1.1, maxDepth: 2.5, minArea: 8, widths: [3, 5.4], lengths: [5, 13] };

/** Points handled before the work may be interrupted. */
const ROW = 4096;
/** Widest or lowest value within `r` cells, in one direction then the other. */
function* spread(a: Float32Array, l: number, h: number, r: number, pick: (x: number, y: number) => number): Work<Float32Array> {
  const pass = function* (from: Float32Array, step: number, size: number, index: (k: number) => number): Work<Float32Array> {
    const to = new Float32Array(from.length);
    for (let k = 0; k < from.length; k++) {
      if (k % ROW === 0) yield;
      const i = index(k);
      let v = from[k];
      for (let d = -Math.min(r, i); d <= Math.min(r, size - 1 - i); d++) v = pick(v, from[k + d * step]);
      to[k] = v;
    }
    return to;
  };
  const wide = yield* pass(a, 1, l, (k) => k % l);
  return yield* pass(wide, l, h, (k) => Math.floor(k / l));
}

/** Behind the wall of a pit, the ground is held at the top of it: how far, and what is too low to be true, in meters. */
const HELD = { reach: 7, drop: 1.2, same: 0.3 };

/**
 * The measured ground of an underpass spills over its walls and digs pits in the streets around it.
 * Behind each wall of such a pit, and past its ends, what is far below the top of the wall is raised to it. Changes `alt`.
 */
export function* holdGround({ X0, Z0, l, h, alt }: Terrain, supports: { p: number[][]; side: number; pit?: boolean }[]): Work<void> {
  const walls = supports
    .filter((s) => s.pit)
    .map(({ p, side }) => {
      const [xs, zs] = [p.map((q) => q[0]), p.map((q) => q[1])];
      return {
        p,
        side,
        x0: Math.min(...xs) - HELD.reach,
        x1: Math.max(...xs) + HELD.reach,
        z0: Math.min(...zs) - HELD.reach,
        z1: Math.max(...zs) + HELD.reach,
      };
    });
  if (!walls.length) return;
  for (let j = 0; j < h; j++) {
    const z = Z0 + j;
    const row = walls.filter((w) => z > w.z0 && z < w.z1);
    if (!row.length) continue;
    yield;
    for (let i = 0; i < l; i++) {
      const x = X0 + i;
      let near = HELD.reach;
      const around: { d: number; top: number }[] = [];
      for (const { p, side, x0, x1 } of row) {
        if (x < x0 || x > x1) continue;
        const b = besideLine([x, z], p);
        near = Math.min(near, b.d);
        if (b.side !== side) around.push({ d: b.d, top: p[b.i - 1][2] + (p[b.i][2] - p[b.i - 1][2]) * b.f });
      }
      const top = Math.max(-Infinity, ...around.filter((w) => w.d < near + HELD.same).map((w) => w.top));
      if (alt[j * l + i] < top - HELD.drop) alt[j * l + i] = top;
    }
  }
}

/**
 * Reads the measured ground like a person would. The laser sees the bottom of a car park ramp and joins it to the street with soft slopes:
 * it looks like a hole in the sidewalk. A small hollow against a building is filled, and comes back as a real ramp when a car could use it.
 * `known`: places drawn by hand, where nothing is guessed. `drivable`: a car can get there, from a street or a car park. Changes `alt`.
 */
export function* readRelief(
  zone: Pick<Zone, "buildings">,
  { X0, Z0, l, h, alt }: Terrain,
  known: (p: V2) => boolean,
  drivable: (p: V2) => boolean,
): Work<Ramp[]> {
  const at = (k: number): V2 => [X0 + (k % l), Z0 + Math.floor(k / l)];
  const built = new Uint8Array(l * h);
  for (const { polys } of zone.buildings) {
    yield;
    for (const poly of polys) {
      const xs = poly[0].map((p) => p[0]);
      const zs = poly[0].map((p) => p[1]);
      for (let j = Math.max(0, Math.floor(Math.min(...zs) - Z0)); j <= Math.min(h - 1, Math.max(...zs) - Z0); j++)
        for (let i = Math.max(0, Math.floor(Math.min(...xs) - X0)); i <= Math.min(l - 1, Math.max(...xs) - X0); i++)
          if (inPolygon([X0 + i, Z0 + j], poly)) built[j * l + i] = 1;
    }
  }
  const highest = yield* spread(alt, l, h, WINDOW, Math.max);
  const full = yield* spread(highest, l, h, WINDOW, Math.min);
  const depth = full.map((v, k) => v - alt[k]);
  const neighbors = (k: number) => [k - 1, k + 1, k - l, k + l].filter((q) => q >= 0 && q < l * h && Math.abs((q % l) - (k % l)) < 2);

  const seen = new Uint8Array(l * h);
  const ramps: Ramp[] = [];
  for (let start = 0; start < l * h; start++) {
    if (start % ROW === 0) yield;
    if (seen[start] || depth[start] < EDGE) continue;
    const cells = [start];
    seen[start] = 1;
    for (let n = 0; n < cells.length; n++)
      for (const q of neighbors(cells[n]))
        if (!seen[q] && depth[q] >= EDGE) {
          seen[q] = 1;
          cells.push(q);
        }
    const lowest = Math.max(...cells.map((k) => depth[k]));
    if (cells.length > LARGE || lowest < DEEP || cells.some((k) => known(at(k)))) continue;
    const cell = (p: V2) => clamp(Math.round(p[1] - Z0), 0, h - 1) * l + clamp(Math.round(p[0] - X0), 0, l - 1);
    const open = cells.filter((k) => !built[k]).map((k) => ({ p: at(k), depth: depth[k], top: full[k] }));
    const ramp = rampIn(
      zone,
      open,
      (p) => built[cell(p)] === 1,
      (p) => alt[cell(p)],
    );
    // The soft slopes around go away with the hollow.
    let rim = cells;
    for (let ring = 0; ring < 4; ring++) {
      for (const k of rim) alt[k] = full[k];
      rim = rim.flatMap(neighbors).filter((q) => alt[q] < full[q] - 0.03);
    }
    if (
      ramp &&
      drivable([ramp.q[0] + ramp.out[0] * ramp.length, ramp.q[1] + ramp.out[1] * ramp.length]) &&
      !ramps.some((o) => Math.hypot(o.q[0] - ramp.q[0], o.q[1] - ramp.q[1]) < 9)
    )
      ramps.push(ramp);
  }
  return ramps;
}

/** Rise behind the door that proves something is built above it, in meters. */
const CLIFF = 1;
/** Where a car goes under a raised car park or a garden: a cliff on one side, a gentle slope on the other. */
function underDeck(low: V2, height: (p: V2) => number): { q: V2; out: V2 } | null {
  const base = height(low);
  let best = { score: CLIFF, out: [0, 0] as V2 };
  for (let k = 0; k < 24; k++) {
    const a = (k * Math.PI) / 12;
    const out: V2 = [Math.cos(a), Math.sin(a)];
    const rise = (d: number) => height([low[0] + out[0] * d, low[1] + out[1] * d]) - base;
    const score = Math.min(rise(-2), rise(-3)) - Math.max(0, rise(2) - 0.5); // a ramp climbs half a meter in two
    if (score > best.score && rise(8) > 0.5) best = { score, out };
  }
  const { out } = best;
  return best.score > CLIFF ? { q: [low[0] - out[0] * 1.3, low[1] - out[1] * 1.3], out } : null;
}

function rampIn(
  zone: Pick<Zone, "buildings">,
  open: { p: V2; depth: number; top: number }[],
  inBuilding: (p: V2) => boolean,
  height: (p: V2) => number,
): Ramp | null {
  if (open.length < RAMP.minArea) return null;
  const low = open.reduce((m, c) => (c.depth > m.depth ? c : m));
  if (low.depth < RAMP.minDepth) return null;
  // The door is on the facade closest to the lowest point.
  let facade = { d: 4, q: low.p, heading: 0 };
  for (const { polys } of zone.buildings)
    for (const [ring] of polys)
      for (let i = 1; i < ring.length; i++) {
        const k = projected(low.p, ring[i - 1], ring[i]);
        if (k.d < facade.d && Math.hypot(ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1]) > 2.6) facade = k;
      }
  let along: V2 = [Math.cos(facade.heading), Math.sin(facade.heading)];
  let out: V2 = [-along[1], along[0]];
  if (inBuilding([facade.q[0] + out[0] * 1.5, facade.q[1] + out[1] * 1.5])) out = [-out[0], -out[1]];
  if (facade.d >= 4) {
    const deck = underDeck(low.p, height);
    if (!deck) return null;
    out = deck.out;
    along = [out[1], -out[0]];
    facade.q = deck.q;
  }
  const side = ({ p }: { p: V2 }) => (p[0] - facade.q[0]) * along[0] + (p[1] - facade.q[1]) * along[1];
  const away = ({ p }: { p: V2 }) => (p[0] - facade.q[0]) * out[0] + (p[1] - facade.q[1]) * out[1];
  const bottom = open.filter((c) => c.depth > low.depth * 0.55 && away(c) > -0.5);
  const sides = bottom.map(side);
  const width = clamp(Math.max(...sides) - Math.min(...sides) + 1, RAMP.widths[0], RAMP.widths[1]);
  const middle = (Math.max(...sides) + Math.min(...sides)) / 2;
  const deep = Math.min(low.depth, RAMP.maxDepth);
  const length = clamp(Math.max(...open.map(away)) + 1, Math.max(RAMP.lengths[0], deep * 2.4), RAMP.lengths[1]);
  const q: V2 = [facade.q[0] + along[0] * middle, facade.q[1] + along[1] * middle];
  // The whole ramp must be outside: another building in the way means the hollow was something else.
  for (let s = 1; s <= length; s++)
    for (const w of [-0.5, 0, 0.5]) if (inBuilding([q[0] + out[0] * s + along[0] * w * width, q[1] + out[1] * s + along[1] * w * width])) return null;
  return { q, out, width, length, top: low.top, floor: low.top - deep };
}

/** Height of the door and of the car park behind it, in meters: a van does not fit, as in most of them. */
export const headroom = ({ top, floor, clear }: Ramp) => clear ?? Math.max(2, Math.min(2.25, top - floor - 0.4));
/** Position on a ramp: `s` meters from the door and `w` from its middle. */
export const onRamp = ({ q, out }: Ramp, x: number, z: number) => {
  const [a, b] = [x - q[0], z - q[1]];
  return { s: a * out[0] + b * out[1], w: -a * out[1] + b * out[0] };
};
/** Meters of flat floor in front of the door. */
const FLAT = 1.2;
/** Share of a ramp that bends at each end: a car would scrape on a sharp edge. */
const BEND = 0.2;
/** From 0 to 1 and back to flat, as concrete is poured. */
function bent(t: number) {
  const slope = 1 / (1 - BEND);
  if (t < BEND) return (slope * t * t) / (2 * BEND);
  if (t > 1 - BEND) return 1 - (slope * (1 - t) ** 2) / (2 * BEND);
  return slope * (t - BEND / 2);
}
/** Height of the ramp `s` meters from its door, once the street at its top is known. */
export const rampHeight = ({ floor, length }: Ramp, s: number, street: number) =>
  floor + (street - floor) * bent(clamp((s - FLAT) / (length - FLAT), 0, 1));
export const inRamp = (r: Ramp, x: number, z: number, margin = 0) => {
  const { s, w } = onRamp(r, x, z);
  return s > -margin && s < r.length + margin && Math.abs(w) < r.width / 2 + margin;
};
