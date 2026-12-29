import type { V2 } from "../../shared/coordinates.ts";
import { clamp } from "../../shared/geometry.ts";

/**
 * A straight flight of steps, the landing between two of them, or the deck of a footbridge.
 * Measured on the laser survey when a district is built, or surveyed by hand in its `structures.json`.
 */
export interface Flight {
  name?: string;
  /** Left and right of its foot, then right and left of its head, as seen by whoever climbs. */
  quad: [V2, V2, V2, V2];
  /** Heights of its foot and of its head. */
  foot: number;
  head: number;
  /** Number of steps; none for a landing or a deck. */
  steps: number;
  mat: string;
  tint: string;
  /** Color of the strip that shows the edge of each step. */
  nosing?: string;
  /** People can walk under it. */
  open?: boolean;
  /** Color of its guard rails, and whether there is one on the left, then on the right. */
  rail?: string;
  rails?: [boolean, boolean];
}
/** What carries people above the ground: its height, or not a number beside it. Whoever is lower than its `bar` walks under it. */
export interface Deck {
  quad: V2[];
  height: (x: number, z: number) => number;
  bar: number;
  /** What nobody walks through. */
  sides: [V2, V2][];
}
type Height = (x: number, z: number) => number;

/** Share of a step on which a foot or a wheel climbs: the rest is flat. */
const CLIMB = 0.35;
/** Beside this difference of level, in meters, nobody steps over the side of a flight. */
const DROP = 0.35;
/** Headroom kept under an open flight, in meters: someone that much lower than it walks below. */
const HEAD = 1.2;
/** Neighboring flights overlap by this much, in meters, so that nobody falls between them. */
const SEAM = 0.06;
/** Walls and fences stop this far from both ends, in meters: nothing ever closes a staircase. */
const CLEAR = 0.8;
/** Where the ground beside a flight is read, in meters from its side. */
const BESIDE = 0.9;

/** Point of a flight: `t` from its foot to its head, `s` from its left to its right. */
export const point = ({ quad: [a, b, c, d] }: Pick<Flight, "quad">, t: number, s: number): V2 => {
  const [lx, lz] = [a[0] + (d[0] - a[0]) * t, a[1] + (d[1] - a[1]) * t];
  const [rx, rz] = [b[0] + (c[0] - b[0]) * t, b[1] + (c[1] - b[1]) * t];
  return [lx + (rx - lx) * s, lz + (rz - lz) * s];
};
/** Share of the way up at a point, from 0 at the foot to 1 at the head; not a number beside the flight. */
export function wayUp({ quad }: Pick<Flight, "quad">, x: number, z: number) {
  const beside = quad.map((p, i) => {
    const q = quad[(i + 1) % 4];
    return ((q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0])) / (Math.hypot(q[0] - p[0], q[1] - p[1]) || 1);
  });
  const way = Math.sign((quad[2][0] - quad[0][0]) * (quad[3][1] - quad[1][1]) - (quad[2][1] - quad[0][1]) * (quad[3][0] - quad[1][0]));
  if (beside.some((d) => d * way < -SEAM)) return Number.NaN;
  const [foot, head] = [Math.max(0, beside[0] * way), Math.max(0, beside[2] * way)];
  return foot / (foot + head || 1);
}
/** Height under a foot, `t` being the share of the way up. */
export function climbed({ foot, head, steps }: Pick<Flight, "foot" | "head" | "steps">, t: number) {
  if (!steps) return foot + (head - foot) * t;
  const k = Math.min(steps - 1, Math.floor(t * steps));
  return foot + ((head - foot) / steps) * (k + Math.min(1, (t * steps - k) / CLIMB));
}
export const lengthOf = ({ quad: [a, b, c, d] }: Pick<Flight, "quad">) =>
  Math.hypot((c[0] + d[0] - a[0] - b[0]) / 2, (c[1] + d[1] - a[1] - b[1]) / 2);

/** One side of a flight, meter by meter from its foot: where it is, the line of its steps, and the ground beside it. */
export function sideOf(f: Flight, s: 0 | 1, ground: Height) {
  const [p, q] = s ? [f.quad[1], f.quad[2]] : [f.quad[0], f.quad[3]];
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
  const out: V2 = [((q[1] - p[1]) / l) * (s ? -1 : 1), (-(q[0] - p[0]) / l) * (s ? -1 : 1)];
  const count = Math.max(1, Math.ceil(lengthOf(f)));
  const points = Array.from({ length: count + 1 }, (_, k) => {
    const [x, z] = point(f, k / count, s);
    return { x, z, line: f.foot + ((f.head - f.foot) * k) / count, beside: ground(x + out[0] * BESIDE, z + out[1] * BESIDE) };
  });
  return { out, points };
}

export function deckOf(f: Flight, ground: Height): Deck {
  const { quad, foot, head } = f;
  const sides = ([0, 1] as const).flatMap((s) => {
    const { points } = sideOf(f, s, ground);
    const closed = points.map(({ line, beside }) => f.open || f.rails?.[s] || Math.abs(beside - line) > DROP);
    return points.slice(1).flatMap((b, k): [V2, V2][] => {
      const a = points[k];
      return closed[k] && closed[k + 1]
        ? [
            [
              [a.x, a.z],
              [b.x, b.z],
            ],
          ]
        : [];
    });
  });
  const [x0, x1, z0, z1] = [0, 1].flatMap((k) => [Math.min(...quad.map((p) => p[k])) - SEAM, Math.max(...quad.map((p) => p[k])) + SEAM]);
  const more = CLEAR / lengthOf(f);
  return {
    quad: [point(f, -more, 0), point(f, -more, 1), point(f, 1 + more, 1), point(f, 1 + more, 0)],
    height: (x, z) => (x < x0 || x > x1 || z < z0 || z > z1 ? Number.NaN : climbed(f, wayUp(f, x, z))),
    bar: f.open ? Math.min(foot, head) - HEAD : -99,
    sides,
  };
}

/**
 * Under a flight that rests on the ground, the terrain goes on from each side: the laser saw a slope there, and it would show through the steps.
 * Changes `alt`, in meters, one point per meter from `X0`, `Z0`.
 */
export function clearUnder(flights: Flight[], { X0, Z0, l, h, alt }: { X0: number; Z0: number; l: number; h: number; alt: Float32Array }) {
  const read = alt.slice();
  const level = ([x, z]: V2) => read[clamp(Math.round(z - Z0), 0, h - 1) * l + clamp(Math.round(x - X0), 0, l - 1)];
  for (const f of flights) {
    if (f.open) continue;
    const xs = f.quad.map((p) => p[0]);
    const zs = f.quad.map((p) => p[1]);
    const [a, b] = f.quad;
    const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const length = lengthOf(f);
    for (let j = Math.max(0, Math.ceil(Math.min(...zs) - Z0)); j <= Math.min(h - 1, Math.max(...zs) - Z0); j++)
      for (let i = Math.max(0, Math.ceil(Math.min(...xs) - X0)); i <= Math.min(l - 1, Math.max(...xs) - X0); i++) {
        const [x, z] = [X0 + i, Z0 + j];
        const t = wayUp(f, x, z);
        if (Number.isNaN(t)) continue;
        const [left, right] = [point(f, t, 0), point(f, t, 1)];
        const s = Math.hypot(x - left[0], z - left[1]) / (Math.hypot(right[0] - left[0], right[1] - left[1]) || 1);
        const ends = Math.min(t, 1 - t) * length;
        alt[j * l + i] =
          ends < Math.min(s, 1 - s) * width ? (t < 0.5 ? f.foot : f.head) : level(point(f, t, s < 0.5 ? -1.6 / width : 1 + 1.6 / width));
      }
  }
}
