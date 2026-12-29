import type { V2 } from "../../src/shared/coordinates.ts";
import { distSegment, type P } from "./geo.ts";

/** One line of what closes a place: its points, and how to draw the same thing a little further. */
interface Strip {
  pts: P[];
  go?: (a: P, b: P) => void;
  /** Read by the laser, which misses the short side that comes back to the house. */
  laser?: boolean;
}
interface Closing {
  // biome-ignore lint/suspicious/noExplicitAny: surveys, as `structures.json` gives them
  structures: Record<string, any>;
  /** Walls read by the laser: x, z, x, z, height, then how each end looks (see `finishEnds`) and the wall it goes on. They are changed in place. */
  lowWalls: number[][];
  /** Outlines of the buildings, in the same coordinates as the walls. */
  buildings: P[][];
  /** Streets and paths of the map: nothing is ever closed across them. */
  ways: P[][];
}

/** An end this close to something else is held by it. */
const HELD = 0.45;
/** Wider than this, an opening was left on purpose: a car goes through. */
const WIDEST = 3.4;
/** The same beside a building, whose side gate is narrower. */
const WIDEST_BESIDE = 2.6;
/** Narrower than a door: whatever its angle, nobody was meant to go through. */
const SLIT = 1;
const BUILDING = -1;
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
    ...lowWalls.map((w, k) => ({
      pts: [[w[0], w[1]] as P, [w[2], w[3]] as P],
      laser: true,
      go: (a: P, b: P) => void lowWalls.push([...round(a), ...round(b), w[4], 0, 0, w[7] ?? k]),
    })),
  ];
  const pieces = strips.flatMap(({ pts }, owner) => pts.slice(1).map((b, i) => ({ owner, a: pts[i], b })));
  const facades = buildings.flatMap((ring) => ring.map((b, i) => ({ owner: BUILDING, a: ring[(i || ring.length) - 1], b })));
  const near = (p: P, reach: number, owner: number) =>
    [...pieces, ...facades]
      .filter((q) => q.owner !== owner && Math.min(q.a[0], q.b[0]) - reach < p[0] && Math.max(q.a[0], q.b[0]) + reach > p[0])
      .map((q) => ({ owner: q.owner, at: closest(p, q.a, q.b), d: distSegment(p, q.a, q.b) }))
      .filter((q) => q.d < (q.owner === BUILDING ? Math.min(reach, WIDEST_BESIDE) : reach))
      .sort((x, y) => x.d - y.d);
  let closed = 0;
  strips.forEach(({ pts, go, laser }, owner) => {
    if (!go || pts.length < 2) return;
    for (const [end, before] of [
      [pts[0], pts[1]],
      [pts[pts.length - 1], pts[pts.length - 2]],
    ]) {
      const around = near(end, WIDEST, owner);
      if (!around.length || around[0].d < HELD) continue;
      const l = Math.hypot(end[0] - before[0], end[1] - before[1]) || 1;
      const ahead: P = [(end[0] - before[0]) / l, (end[1] - before[1]) / l];
      const target =
        around.find(({ at, d }) => ((at[0] - end[0]) * ahead[0] + (at[1] - end[1]) * ahead[1]) / d > TURN) ??
        (laser && besideHouse(end, before, around));
      if (!target || ways.some((w) => w.some((b, i) => i > 0 && cross(end, target.at, w[i - 1], b)))) continue;
      go(end, target.at);
      pieces.push({ owner: strips.length + closed, a: end, b: target.at });
      closed++;
    }
  });
  for (const k of ["walls", "grilles", "gates"] as const) if (added[k].length) structures[k] = [...(structures[k] ?? []), ...added[k]];
  finishEnds({ structures, lowWalls, buildings, ways }, facades);
  return closed;
}

/** A wall that runs along a house, closer than a gate is wide, comes back to it at its end: nobody needs the strip in between. */
function besideHouse(end: P, before: P, around: { owner: number; at: P; d: number }[]) {
  const house = around.find((q) => q.owner === BUILDING);
  if (!house) return undefined;
  const l = Math.hypot(end[0] - before[0], end[1] - before[1]) || 1;
  const along = Math.abs((house.at[0] - end[0]) * (end[0] - before[0]) + (house.at[1] - end[1]) * (end[1] - before[1])) / l;
  return house.d < SLIT || (along < TURN * house.d && l > house.d) ? house : undefined;
}

/** How a wall stops: held by something, on a pier, or fallen down. */
export const END = { held: 0, pier: 1, fallen: 2 } as const;
/** Lower than this, a wall that has fallen would only look like a mistake. */
const TALL = 1.5;
/** One loose end out of so many has fallen down: a street of ruins is not a street. */
const RUIN = 4;
/**
 * What stays open after that is open on purpose, and shows it: the wall stops on a pier, as a mason builds it, or it fell down long ago,
 * and the way through is a shortcut for whoever finds it. Never beside a building or in the middle of a path, where rubble would stop people.
 */
function finishEnds({ structures, lowWalls, ways }: Closing, facades: { a: P; b: P }[]) {
  const others: { a: P; b: P }[] = [
    ...facades,
    ...["walls", "grilles", "retainingWalls"].flatMap((k) =>
      ((structures[k] ?? []) as { pts: P[] }[]).flatMap(({ pts }) => pts.slice(1).map((b, i) => ({ a: pts[i], b }))),
    ),
    ...((structures.gates ?? []) as { de: P; a: P }[]).map((g) => ({ a: g.de, b: g.a })),
    ...((structures.doors ?? []) as { a: P; b: P }[]),
  ];
  const own = lowWalls.map((w) => ({ a: [w[0], w[1]] as P, b: [w[2], w[3]] as P }));
  lowWalls.forEach((w, k) => {
    const ends = (
      [
        [w[0], w[1]],
        [w[2], w[3]],
      ] as P[]
    ).map((end, side) => {
      const held = [...others, ...own.filter((_, i) => i !== k)].some(({ a, b }) => distSegment(end, a, b) < HELD);
      if (held) return END.held;
      const long = Math.hypot(w[2] - w[0], w[3] - w[1]) > 3;
      const clear =
        !facades.some(({ a, b }) => distSegment(end, a, b) < 3) && !ways.some((l) => l.some((b, i) => i > 0 && distSegment(end, l[i - 1], b) < 1.6));
      const luck = Math.abs(Math.round(end[0] * 7.3) * 31 + Math.round(end[1] * 5.9) * 17 + side) % RUIN;
      return w[4] >= TALL && long && clear && !luck ? END.fallen : END.pier;
    });
    lowWalls[k] = [w[0], w[1], w[2], w[3], w[4], ends[0], ends[1], w[7] ?? k];
  });
}
