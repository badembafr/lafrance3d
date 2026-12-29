/**
 * npm run restyle -- --zone <id>
 * Applies the hand surveys (`facades.json`, `structures.json`) to a district that is already built, in one second and without downloading anything:
 * colors, materials, balconies, compositions, fences, walls, signs, car parks, flower beds, and the chambers of a lock.
 * What the laser measured, terrain, trees and light, needs `npm run district:build`.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { layGround } from "../../src/world/street/relief.ts";
import { closeSlits } from "./closures.ts";
import { FOLDERS } from "./config.ts";
import { enclose, sensible, withoutMistakes } from "./enclosures.ts";
import { evidence } from "./evidence.ts";
import { inRing, type P } from "./geo.ts";
import { withRecipes } from "./recipes.ts";
import { regionOf } from "./regions.ts";
import type { Panel } from "./roofs.ts";
import { type Annex, reaches } from "./structures.ts";
import { balconies, fronts, type Style, type Survey, styleOf } from "./style.ts";
import { shrubsOf } from "./trees.ts";
import { waterOf } from "./water.ts";
import { findZone } from "./zone-index.ts";

/** Color of the asphalt of a bus lane, in `aplats`. */
const BUS_LANE = 9;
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
for (const k of ["lowWalls", "lowHedges"] as const) city[k] = withoutMistakes(city[k] ?? [], structures?.notWalls);
const segments = (l: { pts: P[] }[] = []) => l.flatMap(({ pts }) => pts.slice(1).map((b, i) => [...pts[i], ...b]));
/** What `npm run plots` found: a missing file only means that nobody asked yet. */
const enclosures = enclose(
  sensible((await read(FOLDERS.surveys, id, "enclosures.json")) ?? [], city.panels, [
    ...segments(structures?.walls),
    ...segments(structures?.grilles),
    ...((structures?.gates ?? []) as { de: P; a: P }[]).map((g) => [...g.de, ...g.a]),
    ...city.lowWalls.map((w: number[]) => w.slice(0, 4)),
  ]),
);
const surveys: Record<string, Survey> = withRecipes(facades ?? {});
const { buildings: mapped, osm } = zone as {
  buildings: Parameters<typeof styleOf>[0][];
  osm: Parameters<typeof evidence>[1];
};
/** Those of the map, then the parts that it leaves out, in the order of `build.ts`. */
const buildings = [...mapped, ...((structures?.annexes ?? []) as Annex[]).flatMap((a) => mapped.filter((b) => b.id === a.like))];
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
  for (const p of fronts(panels as (Panel & { shared: number })[]))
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
// Nobody parks in a bus lane: what the laser saw there was driving.
const busLanes = ((structures?.aplats ?? []) as { c: number; poly: P[] }[]).filter((a) => a.c === BUS_LANE);
city.cars = ((city.cars ?? []) as number[][]).filter(([x, z]) => !busLanes.some((a) => inRing([x, z], a.poly)));
/** Every line that people follow; the tram and its lawn are crossed nowhere else. */
const ways = (osm as { tags: Record<string, string>; pts: P[] }[]).filter((o) => o.tags.highway && o.pts.length > 1).map((o) => o.pts);
const slits = city.structures
  ? closeSlits({
      structures: city.structures,
      lowWalls: city.lowWalls,
      buildings: (mapped as unknown as { polys: P[][][] }[]).flatMap((b) =>
        b.polys.map((rings) => rings[0].map(([x, y]): P => [x - zone.origin.x, zone.origin.y - y])),
      ),
      ways,
    })
  : 0;
await writeFile(file, JSON.stringify(city));
// Flower beds and clipped hedges are planted again; what a photo no longer shows goes away.
const green = (await read(FOLDERS.output, id, "trees.json")) as { trees: number[][]; bushes: number[][] } | null;
if (green && structures) {
  const { l, h, cm } = city.terrain as { l: number; h: number; cm: number[] };
  const alt = new Float32Array(cm.length);
  let level = 0;
  cm.forEach((d, k) => {
    level += d;
    alt[k] = level / 100;
  });
  const [X0, Z0] = [city.bounds.xmin - city.origin.x, city.origin.y - city.bounds.ymax];
  layGround({ X0, Z0, L: l, H: h, l, h, alt }, structures.slopes ?? []);
  const shrubs = shrubsOf(structures, (x, z) => alt[Math.round(z - Z0) * l + Math.round(x - X0)] ?? Number.NaN).map((b) =>
    b.map((v) => +v.toFixed(2)),
  );
  const gone = ((structures.missing ?? []) as { p: P }[]).map((m) => m.p);
  const near = (x: number, z: number, list: P[], d: number) => list.some((p) => Math.hypot(p[0] - x, p[1] - z) < d);
  const planted = shrubs.map((b): P => [b[0], b[2]]);
  // A tree seen on a photo may stand where the laser saw another one.
  const seen = ((structures.trees ?? []) as { p: P }[]).map((t) => t.p);
  green.trees = green.trees.filter(([x, , z]) => near(x, z, seen, 0.1) || !near(x, z, gone, 1.5));
  for (const { p, h, r, base, species } of (structures.trees ?? []) as { p: P; h: number; r: number; base: number; species?: number }[]) {
    if (
      near(
        ...p,
        green.trees.map((t): P => [t[0], t[2]]),
        0.1,
      )
    )
      continue;
    green.trees = green.trees.filter(([x, , z]) => !near(x, z, [p], Math.max(1.5, r * 0.6)));
    const foot = alt[Math.round(p[1] - Z0) * l + Math.round(p[0] - X0)];
    green.trees.push([p[0], +foot.toFixed(2), p[1], h, r, base, species ?? -1, -1]);
  }
  green.bushes = [...green.bushes.filter((b) => b.length === 4 && !near(b[0], b[2], gone, 1.1) && !near(b[0], b[2], planted, 1)), ...shrubs];
  await writeFile(path.join(FOLDERS.output, id, "trees.json"), JSON.stringify(green));
}
console.log(
  `${id}: ${changed.length} facades changed (${changed.join(", ") || "none"}), ${before} -> ${balcony.length} balconies, ${slits} slits closed between walls.`,
);
