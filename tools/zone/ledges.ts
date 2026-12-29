import type { V2 } from "../../src/shared/coordinates.ts";
import { type Bounds, distSegment, type P } from "./geo.ts";

/**
 * Finds the walls that hold the ground: quays, ramps, terraces, railway cuttings. The terrain model only knows heights, and draws such a wall as a dune of sand.
 * A wall is a step: steep on less than two meters, almost flat above and below it, and as long as a car at least.
 */
const CELL = 0.5;
/** Rise over run from which a line starts, then goes on: no bank of earth is as steep. */
const [STEEP, STILL] = [0.85, 0.5];
/** What stands above and below it is ground, not a hill. */
const FLAT = 0.3;
const LOWEST = 0.7;
const SHORTEST = 4;
/** Above this, in radians per meter, the line is a heap of earth or a building site. */
const UNSURE = 0.3;
/** Between a line and what is already known, in meters. */
const APART = 2;
/** An end this close to something else reaches it. */
const JOINT = 3.5;
/** Around an outline. */
const MARGIN = 1.2;

export interface Ledge {
  pts: V2[];
  /** Difference of level, in meters. */
  h: number;
}
export interface Known {
  /** Outlines of what already holds the ground around it: buildings, basins, ramps of the car parks. */
  taken: P[][];
  /** Walls surveyed by hand. */
  lines: P[][];
  /** Streets and paths of the map: nothing is built across them. */
  ways: { pts: P[]; half: number }[];
}

const near = (p: P, line: P[], d: number) => line.some((b, i) => i > 0 && distSegment(p, line[i - 1], b) < d);
/** Ranks of the points where a line really turns: a straight line passes within `off` meters of all the others. */
function corners(l: P[], off: number, first = 0): number[] {
  const last = l.length - 1;
  let [worst, at] = [0, 0];
  for (let i = 1; i < last; i++) {
    const d = distSegment(l[i], l[0], l[last]);
    if (d > worst) [worst, at] = [d, i];
  }
  return worst < off ? [first, first + last] : [...corners(l.slice(0, at + 1), off, first).slice(0, -1), ...corners(l.slice(at), off, first + at)];
}
/** Masons build straight walls: each stretch follows the middle of its points, and two stretches meet where they cross. */
function straight(l: P[]): P[] {
  const turns = corners(l, 0.7);
  const stretches = turns.slice(1).map((to, k) => {
    const part = l.slice(turns[k], to + 1);
    const m: P = [part.reduce((t, p) => t + p[0], 0) / part.length, part.reduce((t, p) => t + p[1], 0) / part.length];
    const [xx, zz, xz] = part.reduce(
      ([a, b, c], p) => [a + (p[0] - m[0]) ** 2, b + (p[1] - m[1]) ** 2, c + (p[0] - m[0]) * (p[1] - m[1])],
      [0, 0, 0],
    );
    const angle = Math.atan2(2 * xz, xx - zz) / 2;
    return { m, u: [Math.cos(angle), Math.sin(angle)] as P };
  });
  const onto = (p: P, { m, u }: (typeof stretches)[number]): P => {
    const s = (p[0] - m[0]) * u[0] + (p[1] - m[1]) * u[1];
    return [m[0] + u[0] * s, m[1] + u[1] * s];
  };
  return turns.map((t, k) => {
    const [before, after] = [stretches[k - 1], stretches[k]];
    if (!before || !after) return onto(l[t], before ?? after);
    const cross = before.u[0] * after.u[1] - before.u[1] * after.u[0];
    const s = ((after.m[0] - before.m[0]) * after.u[1] - (after.m[1] - before.m[1]) * after.u[0]) / cross;
    const meet: P = [before.m[0] + before.u[0] * s, before.m[1] + before.u[1] * s];
    if (Math.abs(cross) > 0.17 && Math.hypot(meet[0] - l[t][0], meet[1] - l[t][1]) < 1.5) return meet;
    const [p, q] = [onto(l[t], before), onto(l[t], after)];
    return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  });
}
/** How much a line hesitates, in radians per meter: it turns one way, then the other. A curved wall does not. */
function hesitation(l: P[]) {
  const headings = l.slice(1).map((b, i) => Math.atan2(b[1] - l[i][1], b[0] - l[i][0]));
  const turns = headings.slice(1).map((h, i) => ((((h - headings[i] + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI);
  const length = l.slice(1).reduce((t, b, i) => t + Math.hypot(b[0] - l[i][0], b[1] - l[i][1]), 0);
  return (turns.reduce((t, v) => t + Math.abs(v), 0) - Math.abs(turns.reduce((t, v) => t + v, 0))) / length;
}

/** `ground`: height of the bare ground, by the national grid. Everything else is in game coordinates. */
export function ledges(ground: (x: number, z: number) => number, box: Bounds, { taken, lines, ways }: Known): Ledge[] {
  const [W, H] = [Math.floor((box.xmax - box.xmin) / CELL), Math.floor((box.ymax - box.ymin) / CELL)];
  const height = new Float32Array(W * H);
  const at = (i: number, j: number): P => [box.xmin + (i + 0.5) * CELL, box.ymin + (j + 0.5) * CELL];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) height[j * W + i] = ground(...at(i, j));
  /** Slope at a point: rise over run, and the way up. */
  const slope = ([x, z]: P): [number, number, number] => {
    const [i, j] = [Math.floor((x - box.xmin) / CELL), Math.floor((z - box.ymin) / CELL)];
    if (i < 1 || j < 1 || i >= W - 1 || j >= H - 1) return [0, 0, 0];
    const k = j * W + i;
    const [u, v] = [(height[k + 1] - height[k - 1]) / (2 * CELL), (height[k + W] - height[k - W]) / (2 * CELL)];
    const s = Math.hypot(u, v);
    return s > 0 ? [s, u / s, v / s] : [0, 0, 0];
  };
  const level = (x: number, z: number) => {
    const [i, j] = [Math.floor((x - box.xmin) / CELL), Math.floor((z - box.ymin) / CELL)];
    return i < 0 || j < 0 || i >= W || j >= H ? Number.NaN : height[j * W + i];
  };
  const used = new Uint8Array(W * H);
  const busy = (p: P) => {
    const [i, j] = [Math.floor((p[0] - box.xmin) / CELL), Math.floor((p[1] - box.ymin) / CELL)];
    return i < 0 || j < 0 || i >= W || j >= H || used[j * W + i] === 1;
  };
  const take = ([x, z]: P) => {
    const [i, j] = [Math.floor((x - box.xmin) / CELL), Math.floor((z - box.ymin) / CELL)];
    for (let q = -3; q <= 3; q++) for (let r = -3; r <= 3; r++) if (i + r >= 0 && i + r < W && j + q >= 0 && j + q < H) used[(j + q) * W + i + r] = 1;
  };
  /** Height of the step at a point, zero for a hill. */
  const step = (p: P, [, u, v]: [number, number, number]) => {
    const far = (d: number) => level(p[0] + u * d, p[1] + v * d);
    const [top, foot, above, below] = [far(1.25), far(-1.25), far(2.75), far(-2.75)];
    if ([top, foot].some(Number.isNaN)) return 0;
    const flat = (a: number, b: number) => Number.isNaN(b) || Math.abs(a - b) / 1.5 < FLAT;
    return flat(top, above) && flat(foot, below) ? top - foot : 0;
  };
  const outline = taken.map((r) => ({
    r: [...r, r[0]],
    x0: Math.min(...r.map((p) => p[0])) - 2,
    x1: Math.max(...r.map((p) => p[0])) + 2,
    z0: Math.min(...r.map((p) => p[1])) - 2,
    z1: Math.max(...r.map((p) => p[1])) + 2,
  }));
  const inside = ([x, z]: P, r: P[]) => {
    let odd = false;
    for (let i = 1; i < r.length; i++) {
      const [a, b] = [r[i - 1], r[i]];
      if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) odd = !odd;
    }
    return odd;
  };
  const free = (p: P) =>
    !outline.some((o) => p[0] > o.x0 && p[0] < o.x1 && p[1] > o.z0 && p[1] < o.z1 && (inside(p, o.r) || near(p, o.r, MARGIN))) &&
    !lines.some((l) => near(p, l, APART)) &&
    !ways.some((w) => near(p, w.pts, w.half));

  const seeds: { p: P; s: number }[] = [];
  for (let j = 2; j < H - 2; j++)
    for (let i = 2; i < W - 2; i++) {
      const p = at(i, j);
      const [s] = slope(p);
      if (s > STEEP) seeds.push({ p, s });
    }
  seeds.sort((a, b) => b.s - a.s);
  const found: Ledge[] = [];
  for (const { p } of seeds) {
    if (busy(p) || !free(p)) continue;
    /** Follows the step to one side: `way` is 1 or -1. */
    const follow = (way: number) => {
      const line: P[] = [];
      let here = p;
      let up = slope(p);
      for (let missed = 0; line.length < 400; ) {
        const ahead: P = [here[0] - up[2] * way * CELL, here[1] + up[1] * way * CELL];
        let best: { q: P; s: [number, number, number] } | null = null;
        for (const e of [-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75]) {
          const q: P = [ahead[0] + up[1] * e, ahead[1] + up[2] * e];
          const s = slope(q);
          if (s[1] * up[1] + s[2] * up[2] > 0.8 && (!best || s[0] > best.s[0] + 0.02)) best = { q, s };
        }
        if (!best || best.s[0] < STILL || busy(best.q) || !free(best.q)) {
          if (++missed > 1) break;
          here = ahead;
          continue;
        }
        missed = 0;
        here = best.q;
        const m = Math.hypot(up[1] * 2 + best.s[1], up[2] * 2 + best.s[2]);
        up = [best.s[0], (up[1] * 2 + best.s[1]) / m, (up[2] * 2 + best.s[2]) / m];
        line.push(here);
      }
      return line;
    };
    const line = [...follow(-1).reverse(), p, ...follow(1)];
    for (const q of line) take(q);
    const heights = line.map((q) => step(q, slope(q))).sort((a, b) => a - b);
    const h = heights[heights.length >> 1];
    const length = line.reduce((t, q, i) => t + (i ? Math.hypot(q[0] - line[i - 1][0], q[1] - line[i - 1][1]) : 0), 0);
    if (h < LOWEST || length < SHORTEST) continue;
    const wall = straight(line);
    if (hesitation(wall) > UNSURE) continue;
    found.push({ pts: wall.map(([x, z]): V2 => [Math.round(x * 100) / 100, Math.round(z * 100) / 100]), h: Math.round(h * 100) / 100 });
  }
  return joined(
    found,
    outline.map((o) => o.r),
    lines,
    (p, q) => ways.some((w) => crosses(p, q, w.pts)),
  );
}

const crosses = (p: P, q: P, line: P[]) =>
  line.some((b, i) => {
    if (!i) return false;
    const a = line[i - 1];
    const side = (o: P, r: P, t: P) => (r[0] - o[0]) * (t[1] - o[1]) - (r[1] - o[1]) * (t[0] - o[0]);
    return side(p, q, a) * side(p, q, b) < 0 && side(a, b, p) * side(a, b, q) < 0;
  });
/** A wall that holds the ground ends against something: another wall, or a building. A gap there would leave a spike of earth. `passage`: does a way pass between two points? */
function joined(found: Ledge[], outlines: P[][], lines: P[][], passage: (p: P, q: P) => boolean): Ledge[] {
  const closest = (p: P, line: P[]) =>
    line.slice(1).reduce<{ q: P; d: number }>(
      (best, b, i) => {
        const a = line[i];
        const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
        const q: P = [a[0] + dx * t, a[1] + dz * t];
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        return d < best.d ? { q, d } : best;
      },
      { q: p, d: Number.POSITIVE_INFINITY },
    );
  const round = (p: P): V2 => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];
  for (const ledge of found)
    for (const last of [false, true]) {
      const { pts } = ledge;
      const [end, before] = last ? [pts[pts.length - 1], pts[pts.length - 2]] : [pts[0], pts[1]];
      const l = Math.hypot(end[0] - before[0], end[1] - before[1]);
      const around = [...found.filter((o) => o !== ledge).map((o) => o.pts as P[]), ...outlines, ...lines];
      const best = around
        .map((line) => closest(end, line))
        // Ahead of it, never back along itself.
        .filter(
          ({ q, d }) => d < JOINT && (d < 0.3 || ((q[0] - end[0]) * (end[0] - before[0]) + (q[1] - end[1]) * (end[1] - before[1])) / (d * l) > -0.3),
        )
        .sort((a, b) => a.d - b.d)[0];
      if (!best || best.d < 0.05) continue;
      if (last) pts.push(round(best.q));
      else pts.unshift(round(best.q));
    }
  return found;
}
