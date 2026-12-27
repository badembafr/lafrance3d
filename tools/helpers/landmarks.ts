/**
 * Which buildings make a place recognizable? Measured from the streets of the map, before anyone has an opinion.
 * It only prepares the decision: whoever details the district looks at the pictures and may choose otherwise.
 */
import { dist, inPolygon, type P } from "../zone/geo.ts";

export interface Place {
  bounds: { xmin: number; ymin: number; xmax: number; ymax: number };
  origin: { x: number; y: number };
  buildings: { id: string; polys: P[][][]; usage?: string | null; height: number | null; lidar: { median: number } | null }[];
  roads: { name: string | null; nature?: string; level?: number; pts: P[] }[];
  osm: { pts: P[]; tags: Record<string, string> }[];
}
/** What catches the eye, each between 0 and 1. */
const CLUES = ["seen", "corner", "ending", "tall", "odd", "named"] as const;
type Clue = (typeof CLUES)[number];
/** Chosen by common sense before the first trial. Learning them from the taste of one person was tried and dropped: see docs/helpers.md. */
const WEIGHTS: Record<Clue, number> = { seen: 3, corner: 1.5, ending: 1, tall: 1, odd: 0.7, named: 2 };

export interface Landmark {
  id: string;
  clues: Record<Clue, number>;
  /** Meters of street from which it is seen well. */
  meters: number;
  /** Best spot to look at it, on the map. */
  from: P;
  center: P;
}

const STRIDE = 6;
const EYE = 1.6;
const SIGHT = 160;
const RAYS = 120;
const CELL = 20;
const ON_FOOT = /Sentier|Escalier|Chemin|empierr/;
const middle = (ring: P[]): P => [ring.reduce((t, p) => t + p[0], 0) / ring.length, ring.reduce((t, p) => t + p[1], 0) / ring.length];
const ranked = (values: number[]) => {
  const top = Math.max(...values, 1e-9);
  return values.map((v) => v / top);
};

/** Walls sorted into squares: a look down the street only tests the walls it goes past. */
class Fronts {
  private cells = new Map<string, number[]>();
  private walls: { a: P; b: P; building: number }[] = [];
  constructor(buildings: Place["buildings"]) {
    buildings.forEach((b, building) => {
      for (const poly of b.polys) for (const ring of poly) for (let i = 1; i < ring.length; i++) this.add(ring[i - 1], ring[i], building);
    });
  }
  private add(a: P, b: P, building: number) {
    const index = this.walls.push({ a, b, building }) - 1;
    const steps = Math.ceil(dist(a, b) / (CELL / 4)) || 1;
    const seen = new Set<string>();
    for (let i = 0; i <= steps; i++) seen.add(cell(a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps));
    for (const k of seen) this.cells.set(k, [...(this.cells.get(k) ?? []), index]);
  }
  /** Buildings met by a ray, the closest first, with their distance. */
  along([x, y]: P, [ux, uy]: P): { building: number; d: number }[] {
    const tested = new Set<number>();
    const hits: { building: number; d: number }[] = [];
    for (let d = 0; d <= SIGHT; d += CELL / 4)
      for (const i of this.cells.get(cell(x + ux * d, y + uy * d)) ?? []) {
        if (tested.has(i)) continue;
        tested.add(i);
        const { a, b, building } = this.walls[i];
        const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
        const across = ux * ey - uy * ex;
        if (Math.abs(across) < 1e-9) continue;
        const t = ((a[0] - x) * ey - (a[1] - y) * ex) / across;
        const s = ((a[0] - x) * uy - (a[1] - y) * ux) / across;
        if (t > 0.5 && t < SIGHT && s >= 0 && s <= 1) hits.push({ building, d: t });
      }
    return hits.sort((p, q) => p.d - q.d);
  }
}
const cell = (x: number, y: number) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;

/** Points every few meters along the streets where one drives, with the direction of the street. */
export function viewpoints(place: Place, stride = STRIDE) {
  const { xmin, ymin, xmax, ymax } = place.bounds;
  const points: { p: P; along: P; name: string | null }[] = [];
  for (const { pts, nature, level = 0, name } of place.roads) {
    if (level !== 0 || ON_FOOT.test(nature ?? "")) continue;
    for (let i = 1; i < pts.length; i++) {
      const length = dist(pts[i - 1], pts[i]);
      const along: P = [(pts[i][0] - pts[i - 1][0]) / (length || 1), (pts[i][1] - pts[i - 1][1]) / (length || 1)];
      for (let d = 0; d < length; d += stride) {
        const p: P = [pts[i - 1][0] + along[0] * d, pts[i - 1][1] + along[1] * d];
        if (p[0] > xmin && p[0] < xmax && p[1] > ymin && p[1] < ymax) points.push({ p, along, name });
      }
    }
  }
  return points;
}

export function measure(place: Place): Landmark[] {
  const { buildings, roads, osm } = place;
  const heights = buildings.map((b) => b.lidar?.median ?? b.height ?? 6);
  const centers = buildings.map((b) => middle(b.polys[0][0]));
  const fronts = new Fronts(buildings);
  const meters = buildings.map(() => 0);
  const endings = buildings.map(() => 0);
  const best = buildings.map(() => ({ size: 0, from: null as P | null }));

  for (const { p, along } of viewpoints(place)) {
    const size = new Map<number, number>();
    for (let r = 0; r < RAYS; r++) {
      const angle = (2 * Math.PI * r) / RAYS;
      let horizon = 0;
      for (const { building, d } of fronts.along(p, [Math.cos(angle), Math.sin(angle)])) {
        // What rises above everything in front of it.
        const top = Math.atan2(heights[building] - EYE, d);
        if (top > horizon) size.set(building, (size.get(building) ?? 0) + (top - horizon) * ((2 * Math.PI) / RAYS));
        horizon = Math.max(horizon, top);
      }
    }
    for (const [building, s] of size) {
      if (s > 0.02) meters[building] += STRIDE;
      if (s > best[building].size) best[building] = { size: s, from: p };
    }
    // What closes the street, both ways.
    for (const way of [1, -1]) {
      const first = fronts.along(p, [along[0] * way, along[1] * way])[0];
      if (first && first.d > 40) endings[first.building] += STRIDE;
    }
  }

  const junctions = crossings(roads);
  const corner = buildings.map((b) => {
    const ring = b.polys[0][0];
    return Math.max(0, ...junctions.map(({ p, streets }) => (Math.min(...ring.map((q) => dist(p, q))) < 18 ? Math.min(1, (streets - 1) / 2) : 0)));
  });
  const tall = buildings.map((_, i) => {
    const near = heights.filter((_, j) => j !== i && dist(centers[i], centers[j]) < 60).sort((a, b) => a - b);
    const usual = near[Math.floor(near.length / 2)] ?? heights[i];
    return Math.min(1, Math.max(0, heights[i] / Math.max(4, usual) - 1));
  });
  const odd = buildings.map((b, i) => {
    const near = buildings.filter((_, j) => j !== i && dist(centers[i], centers[j]) < 80);
    return near.length && b.usage ? near.filter((n) => n.usage !== b.usage).length / near.length : 0;
  });
  const named = buildings.map((b) =>
    Math.max(0, ...osm.filter(({ pts }) => pts.length && b.polys.some((poly) => inPolygon(middle(pts), poly))).map(({ tags }) => fame(tags))),
  );
  const [seen, ending] = [ranked(meters), ranked(endings)];
  return buildings.map((b, i) => ({
    id: b.id,
    clues: { seen: seen[i], corner: corner[i], ending: ending[i], tall: tall[i], odd: odd[i], named: named[i] },
    meters: meters[i],
    from: best[i].from ?? centers[i],
    center: centers[i],
  }));
}

/** Places where streets of different names meet. */
function crossings(roads: Place["roads"]) {
  const met = new Map<string, { p: P; names: Set<string> }>();
  for (const { pts, name, level = 0 } of roads)
    if (name && level === 0)
      for (const p of pts) {
        const k = `${Math.round(p[0])},${Math.round(p[1])}`;
        const here = met.get(k) ?? { p, names: new Set() };
        here.names.add(name);
        met.set(k, here);
      }
  return [...met.values()].filter((m) => m.names.size > 1).map(({ p, names }) => ({ p, streets: names.size }));
}

/** How well a place is known, from its tags. */
function fame(t: Record<string, string>) {
  if (t.historic || t.wikidata || /museum|attraction/.test(t.tourism ?? "") || /church|cathedral|stadium/.test(t.building ?? "")) return 1;
  if (/townhall|theatre|place_of_worship|library|cinema|school|marketplace/.test(t.amenity ?? "")) return 0.8;
  if (t.railway === "station" || t.building === "train_station") return 0.8;
  return t.name && (t.shop || t.amenity || t.tourism) ? 0.4 : 0;
}

export const score = ({ clues }: Pick<Landmark, "clues">) => CLUES.reduce((t, c) => t + WEIGHTS[c] * clues[c], 0);

export const inOrder = (found: Landmark[]) => [...found].sort((a, b) => score(b) - score(a));

/** The clues that count the most, in words. */
export function why({ clues, meters }: Landmark) {
  const words: Record<Clue, string> = {
    seen: `seen along ${meters} m of street`,
    corner: "at a crossing",
    ending: "closes a street",
    tall: "taller than its neighbors",
    odd: "a different use from its neighbors",
    named: "known by name",
  };
  return CLUES.filter((c) => WEIGHTS[c] * clues[c] > 0.35)
    .sort((a, b) => WEIGHTS[b] * clues[b] - WEIGHTS[a] * clues[a])
    .slice(0, 3)
    .map((c) => words[c])
    .join(", ");
}
