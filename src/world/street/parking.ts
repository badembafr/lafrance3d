import type { Obstacles } from "../../game/obstacles.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { inRing } from "../../shared/geometry.ts";
import { Line, type Street } from "./network.ts";

/** Cars parked along a street between islands planted with trees, `parking` in a survey. */
export interface ParkingSurvey {
  name: string;
  /** Edge of the carriageway, walked with the strip on the right hand. */
  edge: V2[];
  /** From there to the curb of the sidewalk, in meters. */
  depth: number;
  cobbles?: boolean;
}
/** A strip of parked cars: the sidewalk starts behind it, and each tree stands on an island between two cars. */
export interface Strip {
  edge: Line;
  depth: number;
  cobbles: boolean;
  /** Along the edge, in meters: where each island starts and ends. */
  islands: [number, number][];
}

const CAR = { half: 2.25, wide: 0.92, gap: 0.45 };
/** An island reaches this far on each side of its tree when no car is in the way, and at least that far when one is. */
const ISLAND = { reach: 3, least: 1.15 };
/** Between two islands, a gap too short for a car is planted too. */
const SHORT = 5;
/** A row: at least three cars, or three trunks that the map would leave on the carriageway, at the same distance from the axis of the street. In meters. */
const ROW = { least: 3, apart: 28, aligned: 0.9, inside: 1.7, outside: 3.4 };
/** How far toward the carriageway a crown may lean from its trunk. */
const LEANS = 1.1;
/** Room left to people between a row of cars and a building. */
const SIDEWALK = 1.1;

const median = (l: number[]) => l.slice().sort((a, b) => a - b)[l.length >> 1];
const parallel = (a: number, b: number) => Math.abs(Math.sin(a - b)) < 0.35;

/** A point along an edge: how far it is along it, and on its right. */
function along(edge: Line, p: V2) {
  const { s } = edge.chainage(p);
  const q = edge.en(s);
  return { s: s + (p[0] - q.x) * Math.cos(q.heading) + (p[1] - q.z) * Math.sin(q.heading), e: aside(q, p), heading: q.heading };
}
const aside = (q: { x: number; z: number; heading: number }, p: V2) => -(p[0] - q.x) * Math.sin(q.heading) + (p[1] - q.z) * Math.cos(q.heading);
function place(edge: Line, s: number, e: number): V2 {
  const q = edge.en(s);
  return [q.x - Math.sin(q.heading) * e, q.z + Math.cos(q.heading) * e];
}

/**
 * Where cars park along the streets. A survey says it; elsewhere, the cars and the trees that the laser saw do:
 * a curb never runs under a row of parked cars, it runs behind them, and nobody plants a row of trees in the middle of a lane.
 * `cars`: [x, z, heading, height]. `trees`: [x, y, z], moved into line. `buildings`: their outlines. `drawn`: where a survey already draws the carriageway.
 */
export function parkingStrips(
  surveys: ParkingSurvey[],
  streets: Street[],
  cars: number[][],
  trees: number[][],
  buildings: V2[][],
  drawn: (p: V2) => boolean,
): Strip[] {
  const strips: Strip[] = surveys.map(({ edge, depth, cobbles }) => ({ edge: new Line(edge), depth, cobbles: cobbles ?? false, islands: [] }));
  const taken = (p: V2) => drawn(p) || strips.some((s) => within(s, p, 1));
  for (const street of streets) {
    if (!street.road || street.pts.length < 2) continue;
    const axis = new Line(street.pts);
    for (const side of [1, -1])
      for (const row of rowsAlong(axis, street.l / 2, side, cars, trees)) {
        const middle = (row.from + row.to) / 2;
        // Where a survey draws the street, trees beside it stand on its sidewalk: nothing is left to guess.
        if (taken(place(axis, middle, side * row.e)) || drawn(place(axis, middle, 0))) continue;
        const strip = stripBehind(axis, street.l / 2, side, row, buildings);
        if (strip) strips.push(strip);
      }
  }
  for (const strip of strips) {
    lineUp(strip, trees);
    strip.islands = islandsOf(strip, cars, trees);
  }
  return strips;
}
/** The laser sees crowns and puts a trunk under the middle of each: in a strip, trees stand in one line. */
function lineUp(strip: Strip, trees: number[][]) {
  for (const t of trees) {
    const { s, e } = along(strip.edge, [t[0], t[2]]);
    if (s < 0 || s > strip.edge.L || e < -LEANS || e > strip.depth + 0.35) continue;
    [t[0], t[2]] = place(strip.edge, s, strip.depth / 2);
  }
}

const within = (strip: Strip, p: V2, more = 0) => {
  const { s, e } = along(strip.edge, p);
  return s > -more && s < strip.edge.L + more && e > -more && e < strip.depth + more;
};

interface Row {
  from: number;
  to: number;
  /** Distance of the cars from the axis of the street. */
  e: number;
}
function rowsAlong(axis: Line, half: number, side: number, cars: number[][], trees: number[][]): Row[] {
  const beside = [
    ...cars.map(([x, z, heading]) => ({ ...along(axis, [x, z]), car: heading, tree: false })),
    ...trees.map(([x, , z]) => ({ ...along(axis, [x, z]), car: null, tree: true })),
  ]
    .map(({ s, e, car, heading, tree }) => ({ s, e: e * side, tree, fits: (car === null || parallel(car, heading)) && s > 0 && s < axis.L }))
    .filter((c) => c.fits && c.e > half - ROW.inside && c.e < half + (c.tree ? 0.4 : ROW.outside))
    .sort((a, b) => a.s - b.s);
  const rows: (typeof beside)[] = [];
  for (const c of beside) {
    const row = rows.find((r) => c.s - r[r.length - 1].s < ROW.apart && Math.abs(c.e - median(r.map((o) => o.e))) < ROW.aligned);
    row ? row.push(c) : rows.push([c]);
  }
  return rows
    .filter((r) => [true, false].some((tree) => r.filter((c) => c.tree === tree).length >= ROW.least))
    .map((r) => ({ from: Math.max(0, r[0].s - 3), to: Math.min(axis.L, r[r.length - 1].s + 3), e: median(r.map((c) => c.e)) }));
}

/** Moves the curb behind a row of cars, if they stand on it, and if people can still pass in front of the buildings. */
function stripBehind(axis: Line, half: number, side: number, { from, to, e }: Row, buildings: V2[][]): Strip | null {
  let outer = Math.max(e + CAR.wide, half) + 0.15;
  const built = (at: number) => {
    for (let s = from; s <= to; s += 2) if (buildings.some((b) => inRing(place(axis, s, side * at), b))) return true;
    return false;
  };
  while (outer > e + CAR.wide - 0.1 && built(outer + SIDEWALK)) outer -= 0.1;
  if (built(outer + SIDEWALK)) return null;
  const inner = Math.min(half - 0.2, e - CAR.wide);
  const pts: V2[] = [];
  for (let s = from; s <= to; s++) pts.push(place(axis, s, side * inner));
  return { edge: new Line(side > 0 ? pts : pts.reverse()), depth: outer - inner, cobbles: false, islands: [] };
}

/** Each tree of a strip gets an island, as long as the cars around it allow. */
function islandsOf(strip: Strip, cars: number[][], trees: number[][]) {
  const parked = cars.filter(([x, z]) => within(strip, [x, z], 0.8)).map(([x, z]) => along(strip.edge, [x, z]).s);
  const islands = trees
    .map(([x, , z]): V2 => [x, z])
    .filter((p) => within(strip, p, 0.35))
    .map((p): [number, number] => {
      const { s } = along(strip.edge, p);
      const before = Math.max(...parked.filter((c) => c <= s).map((c) => c + CAR.half + CAR.gap), -Infinity);
      const after = Math.min(...parked.filter((c) => c > s).map((c) => c - CAR.half - CAR.gap), Infinity);
      return [Math.min(s - ISLAND.least, Math.max(s - ISLAND.reach, before)), Math.max(s + ISLAND.least, Math.min(s + ISLAND.reach, after))];
    })
    .sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const island of islands) {
    const last = merged[merged.length - 1];
    if (last && island[0] - last[1] < SHORT) last[1] = Math.max(last[1], island[1]);
    else merged.push(island);
  }
  return merged.map(([a, b]): [number, number] => [Math.max(0, a), Math.min(strip.edge.L, b)]).filter(([a, b]) => b - a > 1);
}

/** Outline of a strip between two distances along it, and between two depths. */
export function outline({ edge }: Strip, from: number, to: number, near: number, far: number): V2[] {
  const steps = Math.max(1, Math.ceil(to - from));
  const at = (e: number) => Array.from({ length: steps + 1 }, (_, k) => place(edge, from + ((to - from) * k) / steps, e));
  return [...at(near), ...at(far).reverse()];
}
/** An island has its two corners cut on the side of the carriageway. */
export function islandOutline({ edge, depth }: Strip, [a, b]: [number, number]): V2[] {
  const cut = Math.min(0.9, (b - a) / 3);
  const front = Array.from({ length: Math.ceil(b - a - 2 * cut) + 1 }, (_, k, l = Math.ceil(b - a - 2 * cut)) =>
    place(edge, a + cut + ((b - a - 2 * cut) * k) / Math.max(1, l), 0.12),
  );
  return [place(edge, a, depth + 0.4), place(edge, a, cut + 0.1), ...front, place(edge, b, cut + 0.1), place(edge, b, depth + 0.4)];
}

/** The same cars, each one in the middle of its strip, between two islands. One that has no room is gone. */
export function parkIn(strips: Strip[], cars: number[][]): number[][] {
  return cars.flatMap((car) => {
    const p: V2 = [car[0], car[1]];
    const strip = strips.find((s) => within(s, p, 0.8) && parallel(car[2], along(s.edge, p).heading));
    if (!strip) return [car];
    let { s } = along(strip.edge, p);
    for (const [a, b] of strip.islands) {
      if (s + CAR.half < a || s - CAR.half > b) continue;
      s = Math.abs(a - CAR.half - 0.2 - s) < Math.abs(b + CAR.half + 0.2 - s) ? a - CAR.half - 0.2 : b + CAR.half + 0.2;
    }
    const free = strip.islands.every(([a, b]) => s + CAR.half < a || s - CAR.half > b) && s > CAR.half - 1 && s < strip.edge.L - CAR.half + 1;
    if (!free || Math.abs(s - along(strip.edge, p).s) > 3.2) return [];
    const [x, z] = place(strip.edge, s, strip.depth - CAR.wide - 0.12);
    const heading = strip.edge.en(s).heading;
    return [[x, z, Math.cos(car[2] - heading) > 0 ? heading : heading + Math.PI, ...car.slice(3)]];
  });
}
/** A strip has islands: no pit is dug there around a trunk. */
export const inStrip = (strips: Strip[], p: V2) => strips.some((s) => within(s, p, 0.35));

/** Wheels of a parked car, along it and across it. */
const WHEELS = [-1.4, 1.4].flatMap((u) => [-0.8, 0.8].map((v) => [u, v]));
/** Farther than this, the laser saw something else than a car beside a curb. */
const SLIDE = 1.5;
/** No car stays with two wheels on the curb: it slides to the side where all four stand on the same ground, or it is not there. */
export function offTheCurb(cars: number[][], road: (x: number, z: number) => number): number[][] {
  const wheels = (x: number, z: number, heading: number) => {
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    return WHEELS.filter(([u, v]) => road(x + c * u - s * v, z + s * u + c * v) > 0.7).length;
  };
  return cars.flatMap((car) => {
    const [x, z, heading] = car;
    if (wheels(x, z, heading) % 4 === 0) return [car];
    // Toward the carriageway first: people need the sidewalk.
    for (const wanted of [4, 0])
      for (let d = 0.1; d <= SLIDE; d += 0.1)
        for (const side of [d, -d]) {
          const [px, pz] = [x - Math.sin(heading) * side, z + Math.cos(heading) * side];
          if (wheels(px, pz, heading) === wanted) return [[px, pz, ...car.slice(2)]];
        }
    return [];
  });
}

/** Three discs that hold the whole body of a parked car, mirrors aside: where they are along it, and their radius, in meters. */
const BODY = { along: [-1.3, 0, 1.3], radius: 0.93 };
/** What a car may move to leave a wall, along itself and across, in meters: the closest first. */
const NUDGES = Array.from({ length: 13 }, (_, i) => (i - 6) * 0.2)
  .flatMap((u) => Array.from({ length: 17 }, (_, j): [number, number] => [u, (j - 8) * 0.2]))
  .sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
/** The laser sees a car half hidden by a wall, or the wall itself: no car stands in one. It moves beside it, all wheels on the same ground, or it is not there. */
export function offTheWalls(cars: number[][], walls: Pick<Obstacles, "pushOut" | "isFree">, road: (x: number, z: number) => number): number[][] {
  return cars.flatMap((car) => {
    const [x, z, heading] = car;
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    const clear = (px: number, pz: number) => !BODY.along.some((u) => walls.pushOut({ x: px + c * u, z: pz + s * u }, BODY.radius).hit);
    if (clear(x, z)) return [car];
    const level = (px: number, pz: number) => WHEELS.filter(([u, v]) => road(px + c * u - s * v, pz + s * u + c * v) > 0.7).length % 4 === 0;
    for (const [u, v] of NUDGES) {
      const [px, pz] = [x + c * u - s * v, z + s * u + c * v];
      if (clear(px, pz) && level(px, pz) && walls.isFree([x, z], [px, pz])) return [[px, pz, ...car.slice(2)]];
    }
    return [];
  });
}
