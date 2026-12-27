import { readFileSync } from "node:fs";
import { inGame } from "./district.ts";
import type { Place } from "./landmarks.ts";

type P = [number, number];
interface Row {
  de: P;
  a: P;
  stride: number;
  dim?: number[];
}
export interface Placed {
  blocs?: Row[];
  moorings?: P[];
  walls?: { pts: P[] }[];
  people?: { x: number; z: number; a: string; seat?: number }[];
  lock?: { pier: P[] };
}
export interface Misplaced {
  what: "over the water" | "sitting on nothing";
  x: number;
  z: number;
}

const inside = ([x, z]: P, ring: P[]) => {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[ax, az], [bx, bz]] = [ring[i], ring[j]];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) odd = !odd;
  }
  return odd;
};
const away = ([x, z]: P, [ax, az]: P, [bx, bz]: P) => {
  const [dx, dz] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(ax + dx * t - x, az + dz * t - z);
};
/** The same places as `structures.ts` gives the blocks of a row. */
export function blocksOf({ de, a, stride }: Row): P[] {
  const n = Math.max(1, Math.round(Math.hypot(a[0] - de[0], a[1] - de[1]) / stride));
  return Array.from({ length: n + 1 }, (_, i) => [de[0] + ((a[0] - de[0]) * i) / n, de[1] + ((a[1] - de[1]) * i) / n]);
}

/** What was placed by hand (first ring of water: its bank, the others: islands) must stand on firm ground, and whoever sits needs a seat within reach. */
export function misplaced(placed: Placed, water: P[][][], benches: P[] = []): Misplaced[] {
  const REACH = 0.8;
  const found: Misplaced[] = [];
  const note = (what: Misplaced["what"], [x, z]: P) => found.push({ what, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 });
  const wet = (p: P) =>
    water.some((rings) => rings.filter((ring) => inside(p, ring)).length % 2 === 1) && !(placed.lock && inside(p, placed.lock.pier));
  const rows = placed.blocs ?? [];
  const blocks = rows.flatMap(blocksOf);
  for (const p of [...blocks, ...(placed.moorings ?? [])]) if (wet(p)) note("over the water", p);
  for (const { x, z, a, seat } of placed.people ?? []) {
    if (!a.startsWith("seated") || seat === undefined) continue;
    const near = (l: P[]) => l.some((q) => Math.hypot(q[0] - x, q[1] - z) < REACH);
    const wall = (placed.walls ?? []).some((w) => w.pts.some((q, i) => i > 0 && away([x, z], w.pts[i - 1], q) < REACH));
    if (!near(blocks) && !near(benches) && !wall) note("sitting on nothing", [x, z]);
  }
  return found;
}

type Waters = { water?: P[][][][] };
/** Every stretch of water of a district, in game coordinates. */
export const waters = (zone: Pick<Place, "origin"> & Waters) =>
  (zone.water ?? []).flat().map((rings) => rings.map((ring) => ring.map((p) => inGame(zone, p))));

/** The same check on a whole district, from its files. */
export function misplacedIn(id: string, zone: Pick<Place, "origin"> & Waters & { osm?: { tags: Record<string, string>; pts: P[] }[] }) {
  const placed = JSON.parse(readFileSync(`zones/${id}/structures.json`, "utf8")) as Placed;
  const benches = (zone.osm ?? []).filter((o) => o.tags.amenity === "bench").map((o) => inGame(zone, o.pts[0]));
  return misplaced(placed, waters(zone), benches);
}
