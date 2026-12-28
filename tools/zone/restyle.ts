/**
 * npm run restyle -- --zone <id>
 * Applies the hand surveys (`facades.json`, `structures.json`) to a district that is already built, in one second and without downloading anything:
 * colors, materials, balconies, compositions, fences, walls, signs, and the chambers of a lock. Terrain, trees and light need `npm run district:build`.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { FOLDERS } from "./config.ts";
import { enclose } from "./enclosures.ts";
import { evidence } from "./evidence.ts";
import { withRecipes } from "./recipes.ts";
import { regionOf } from "./regions.ts";
import type { Panel } from "./roofs.ts";
import { reaches } from "./structures.ts";
import { balconies, type Style, type Survey, styleOf } from "./style.ts";
import { waterOf } from "./water.ts";
import { findZone } from "./zone-index.ts";

const { values } = parseArgs({ options: { zone: { type: "string" } } });
const id = findZone(FOLDERS.output, values.zone);
const file = path.join(FOLDERS.output, id, "city.json");
const read = async (...parts: string[]) => JSON.parse(await readFile(path.join(...parts), "utf8").catch(() => "null"));
const [city, zone, facades, structures] = [
  await read(file),
  await read(FOLDERS.output, id, "zone.json"),
  await read(FOLDERS.surveys, id, "facades.json"),
  await read(FOLDERS.surveys, id, "structures.json"),
];
/** What `npm run plots` found: a missing file only means that nobody asked yet. */
const enclosures = enclose((await read(FOLDERS.surveys, id, "enclosures.json")) ?? []);
const surveys: Record<string, Survey> = withRecipes(facades ?? {});
const { buildings, osm } = zone as {
  buildings: Parameters<typeof styleOf>[0][];
  osm: Parameters<typeof evidence>[1];
};
const found = evidence(buildings, osm, surveys);
/** Panel of the browser file, back to the shape used by the tools; z grows to the south, y to the north. */
const panelsOf = new Map<number, Panel[]>();
for (const [b, x0, z0, x1, z1, ground, hA, hB, s, L, shared] of city.panels as number[][]) {
  const [ax, az, bx, bz] = [x0, z0, x1, z1].map((v) => v / 100);
  const panel = { a: [ax, -az], b: [bx, -bz], ground: ground / 100, hA: hA / 100, hB: hB / 100, s: s / 100, L: L / 100, shared: shared / 100 };
  panelsOf.set(b, [...(panelsOf.get(b) ?? []), panel as unknown as Panel]);
}

const changed: string[] = [];
const balcony: number[][] = [];
buildings.forEach((b, i) => {
  const old = city.styles[i];
  const panels = panelsOf.get(i) ?? [];
  if (!old || !panels.length) return;
  const { survey, walls } = found.get(b.id)!;
  let [style, storey, baySpan, seed, wall, accent, map] = old as [number, number, number, number, string, string, string?];
  if (survey) {
    const heights = panels.map((p) => Math.min(p.hA, p.hB)).sort((p, q) => p - q);
    const s: Style = styleOf({ ...b, walls }, heights[heights.length >> 1], false, { style, wall, accent, baySpan, ...survey }, regionOf(id));
    if (s.style !== style) storey = s.storey;
    ({ style, baySpan, wall, accent } = s);
    map = s.material;
    city.styles[i] = [style, storey, baySpan, seed, wall, accent, ...(map ? [map] : [])];
    if (JSON.stringify(old) !== JSON.stringify(city.styles[i])) changed.push(b.id);
    if (survey.compositions) city.compositions[i] = survey.compositions.map(({ assumed: _, ...c }) => c);
    else delete city.compositions[i];
  }
  for (const p of panels as (Panel & { shared: number })[])
    if (p.shared < 1)
      for (const q of balconies(p, { style, storey, baySpan, seed, wall, accent, shop: false }, survey, { x: 0, y: 0 }, i))
        balcony.push(q.map((v, k) => (k < 6 ? +v.toFixed(2) : v)));
});
// The lock: its chambers are cut out of the canal again, from the gates of the survey.
if (structures?.lock) Object.assign(city, waterOf(reaches(zone.water.flat(), structures, zone.origin), structures, zone.origin, zone.bounds));
const before = city.balconies.length;
city.balconies = balcony;
if (structures || enclosures.doors.length || enclosures.walls.length) {
  const { _note, earthworks: _e, retainingWalls: _r, ...rest } = structures ?? {};
  for (const k of ["walls", "grilles", "gates", "doors"] as const) if (enclosures[k].length) rest[k] = [...(rest[k] ?? []), ...enclosures[k]];
  city.structures = rest;
}
await writeFile(file, JSON.stringify(city));
console.log(`${id}: ${changed.length} facades changed (${changed.join(", ") || "none"}), ${before} -> ${balcony.length} balconies.`);
