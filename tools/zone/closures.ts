import type { V2 } from "../../src/shared/coordinates.ts";
import { distSegment, type P } from "./geo.ts";

/** One line of what closes a place: its points, and how to draw the same thing a little further. */
interface Strip {
  pts: P[];
  go?: (a: P, b: P) => void;
}
interface Closing {
  // biome-ignore lint/suspicious/noExplicitAny: surveys, as `structures.json` gives them
  structures: Record<string, any>;
  /** Walls read by the laser: x, z, x, z, height. */
  lowWalls: number[][];
  /** Outlines of the buildings. */
  buildings: P[][];
  /** Streets and paths of the map: nothing is ever closed across them. */
  ways: P[][];
}

/** An end this close to something else is held by it. */
const HELD = 0.45;
/** Wider than this, an opening was left on purpose: a car goes through. */
const WIDEST = 3.4;
/** Cosine of the sharpest turn that a fence takes to reach what it closes with. */
const TURN = 0.3;

const closest = (p: P, a: P, b: P): P => {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const k = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return [a[0] + dx * k, a[1] + dz * k];
};
const cross = (a: P, b: P, c: P, d: P) => {
  const side = (p: P, q: P, r: P) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
};
const round = (p: P): V2 => [+p[0].toFixed(2), +p[1].toFixed(2)];

/**
 * Walls, fences and gates are surveyed one by one, and leave slits between them: a player walks around a locked gate through a hole of two meters.
 * Each loose end goes on, in the same material, up to the wall, the fence or the facade right ahead of it. Returns how many slits it closed.
 */
export function closeSlits({ structures, lowWalls, buildings, ways }: Closing) {
  const added: Record<"walls" | "grilles" | "gates", unknown[]> = { walls: [], grilles: [], gates: [] };
  const strips: Strip[] = [
    ...(structures.walls ?? []).map((w: { pts: P[]; name?: string }) => ({
      pts: w.pts,
      go: (a: P, b: P) => added.walls.push({ ...w, name: undefined, pts: [round(a), round(b)] }),
    })),
    ...(structures.grilles ?? []).map((g: { pts: P[]; name?: string }) => ({
      pts: g.pts,
      go: (a: P, b: P) => added.grilles.push({ ...g, name: undefined, pts: [round(a), round(b)] }),
    })),
    ...(structures.gates ?? []).map((g: { de: P; a: P; solids: [number, number, string, string][]; name?: string }) => ({
      pts: [g.de, g.a],
      go: (a: P, b: P) => {
        const [, , matter, tint] = g.solids[0] ?? [0, 0, "plaster", "#cfc6b2"];
        const l = +Math.hypot(b[0] - a[0], b[1] - a[1]).toFixed(2);
        added.gates.push({ ...g, name: undefined, piers: undefined, de: round(a), a: round(b), solids: [[0, l, matter, tint]], doors: [] });
      },
    })),
    ...(structures.doors ?? []).map((d: { a: P; b: P }) => ({ pts: [d.a, d.b] })),
    ...lowWalls.map((w) => ({ pts: [[w[0], w[1]] as P, [w[2], w[3]] as P] })),
  ];
  const pieces = strips.flatMap(({ pts }, owner) => pts.slice(1).map((b, i) => ({ owner, a: pts[i], b })));
  const facades = buildings.flatMap((ring) => ring.map((b, i) => ({ owner: -1, a: ring[(i || ring.length) - 1], b })));
  const near = (p: P, reach: number, owner: number) =>
    [...pieces, ...facades]
      .filter((q) => q.owner !== owner && Math.min(q.a[0], q.b[0]) - reach < p[0] && Math.max(q.a[0], q.b[0]) + reach > p[0])
      .map((q) => ({ at: closest(p, q.a, q.b), d: distSegment(p, q.a, q.b) }))
      .filter((q) => q.d < reach)
      .sort((x, y) => x.d - y.d);
  let closed = 0;
  strips.forEach(({ pts, go }, owner) => {
    if (!go || pts.length < 2) return;
    for (const [end, before] of [
      [pts[0], pts[1]],
      [pts[pts.length - 1], pts[pts.length - 2]],
    ]) {
      const around = near(end, WIDEST, owner);
      if (!around.length || around[0].d < HELD) continue;
      const l = Math.hypot(end[0] - before[0], end[1] - before[1]) || 1;
      const ahead: P = [(end[0] - before[0]) / l, (end[1] - before[1]) / l];
      const target = around.find(({ at, d }) => ((at[0] - end[0]) * ahead[0] + (at[1] - end[1]) * ahead[1]) / d > TURN);
      if (!target || ways.some((w) => w.some((b, i) => i > 0 && cross(end, target.at, w[i - 1], b)))) continue;
      go(end, target.at);
      pieces.push({ owner: strips.length + closed, a: end, b: target.at });
      closed++;
    }
  });
  for (const k of ["walls", "grilles", "gates"] as const) if (added[k].length) structures[k] = [...(structures[k] ?? []), ...added[k]];
  return closed;
}
