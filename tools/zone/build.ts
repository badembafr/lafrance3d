import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import sharp from "sharp";
import { ShapeUtils, Vector2 } from "three";
import { inScene } from "../../src/data/zone.ts";
import { HOURS } from "../../src/rendering/times-of-day.ts";
import { besideLine } from "../../src/shared/geometry.ts";
import type { Flight } from "../../src/world/street/flights.ts";
import type { RampSurvey } from "../../src/world/street/relief.ts";
import type { ShopSurvey } from "../../src/world/street/trades.ts";
import type { Shapes } from "../../src/world/surroundings/square.ts";
import { FOLDERS } from "./config.ts";
import { crossingsOf } from "./crossings.ts";
import { withoutMistakes } from "./enclosures.ts";
import { evidence, proofShares } from "./evidence.ts";
import { distSegment, inPolygon, type P } from "./geo.ts";
import { plantsOf } from "./greenery.ts";
import { bareGround } from "./ground-photo.ts";
import { ledges } from "./ledges.ts";
import { AROUND, type Around, lighting } from "./lighting.ts";
import { lowObjects } from "./low-objects.ts";
import { markings } from "./markings.ts";
import { drawnBy } from "./ownership.ts";
import { PointCloud, readPointCloud } from "./point-cloud.ts";
import { judge } from "./proof.ts";
import { withRecipes } from "./recipes.ts";
import { regionOf } from "./regions.ts";
import { type Building3D, hollowOut, modelRoof, type Panel } from "./roofs.ts";
import { download, throughProxy } from "./sources/cache.ts";
import { altitudes, read } from "./sources/ign.ts";
import { staircases } from "./stairs.ts";
import { erase, type Reach, type RetainingWall, reaches, type Structures, supports, toMap } from "./structures.ts";
import { balconies, fronts, near, type Style, sharedWall, styleOf } from "./style.ts";
import { canopies, detectBushes, detectTrees, shrubsOf, type Tree } from "./trees.ts";
import { centimeters, waterOf } from "./water.ts";
import { boundsOfAll, findZone } from "./zone-index.ts";

throughProxy();
/** How far a building astride the side of the district may go on, in meters. */
const ASTRIDE = 80;
/** `--walls`: only reads the walls again, in half a minute, and leaves the rest of the district as it is. */
const { values: a } = parseArgs({ options: { zone: { type: "string" }, walls: { type: "boolean", default: false } } });
const id = findZone(FOLDERS.output, a.zone);
const folder = path.join(FOLDERS.output, id);
const z = JSON.parse(await readFile(path.join(folder, "zone.json"), "utf8"));
const e = z.bounds;
const ORIGIN: { x: number; y: number } = z.origin;
const t0 = Date.now();
const dit = (s: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)} s] ${s}`);

const dtm = await altitudes("dtm", e);
const ground = (x: number, y: number) => read(dtm, Math.min(e.xmax - 0.01, Math.max(e.xmin, x)), Math.min(e.ymax, Math.max(e.ymin + 0.01, y)));
if (!z.lidar.length) throw new Error("no LiDAR HD over this district");
const slabs = [];
for (const d of z.lidar) slabs.push((await download(d.pointCloud, { source: "pointClouds", ext: "copc.laz", delay: 1_800_000 })).bytes);
const pointCloud = await readPointCloud(slabs, e, new Set([4, 5, 6]));
dit(`${pointCloud.x.length} building and vegetation points`);
/** Those of whole roofs, past the sides of the district. */
const roofPoints = await readPointCloud(
  slabs,
  { xmin: e.xmin - ASTRIDE, ymin: e.ymin - ASTRIDE, xmax: e.xmax + ASTRIDE, ymax: e.ymax + ASTRIDE },
  new Set([6]),
);
const districts = boundsOfAll(FOLDERS.output, ORIGIN);

const output: Record<string, unknown> = { origin: ORIGIN, bounds: e };

// Hand-surveyed structures: lock, footbridge, retaining walls, surfaces.
const structures: Structures | null = JSON.parse(await readFile(path.join(FOLDERS.surveys, id, "structures.json"), "utf8").catch(() => "null"));
for (const { name, like, height, from, poly } of structures?.annexes ?? []) {
  const main = z.buildings.find((b: any) => b.id === like);
  if (!main) throw new Error(`annexes: no building ${like} for "${name}"`);
  z.buildings.push({ ...main, id: like, height, from, lidar: null, polys: [[[...poly, poly[0]].map(([x, y]) => [z.origin.x + x, z.origin.y - y])]] });
}

// Terrain at a 1 m step; hollowed out under water.
const basins: Reach[] = structures?.lock
  ? reaches((z.water ?? []).flat(), structures, ORIGIN)
  : (z.water ?? [])
      .flat()
      .map((poly: P[][]) => {
        const h: number[] = [];
        const xs = poly[0].map((p) => p[0]);
        const ys = poly[0].map((p) => p[1]);
        for (let x = Math.max(e.xmin, Math.min(...xs)); x < Math.min(e.xmax, Math.max(...xs)); x += 2)
          for (let y = Math.max(e.ymin, Math.min(...ys)); y < Math.min(e.ymax, Math.max(...ys)); y += 2)
            if (inPolygon([x, y], poly)) {
              const s = ground(x, y);
              if (!Number.isNaN(s)) h.push(s);
            }
        h.sort((p, q) => p - q);
        return { poly, z: h[Math.floor(h.length * 0.3)] ?? NaN };
      })
      .filter((b: any) => !Number.isNaN(b.z));
{
  const l = e.xmax - e.xmin + 1;
  const h = e.ymax - e.ymin + 1;
  const raw = (x: number, y: number) => {
    const v = [
      [-0.25, -0.25],
      [0.25, -0.25],
      [-0.25, 0.25],
      [0.25, 0.25],
    ]
      .map(([i, j]) => ground(x + i, y + j))
      .filter((s) => !Number.isNaN(s));
    return v.length ? v.reduce((p, q) => p + q) / v.length : NaN;
  };
  const alt = structures ? erase(raw, structures, ORIGIN, [0.45, 0.893]) : raw;
  const surface = await altitudes("dsm", e).catch(() => null);
  const surveyed = (structures?.flights ?? []) as Flight[];
  const flights = [
    ...surveyed,
    ...staircases(
      z.osm
        .filter((o: any) => o.tags.highway === "steps" && o.pts.length > 1)
        .map((o: any) => ({ pts: o.pts.map(([x, y]: P): P => [x - ORIGIN.x, ORIGIN.y - y]), tags: o.tags })),
      (x, z2) => raw(x + ORIGIN.x, ORIGIN.y - z2),
      surface && ((x, z2) => read(surface, x + ORIGIN.x, ORIGIN.y - z2)),
      surveyed,
      // Steps that end inside a building need a door that we do not have: without it, they are a slab across its windows.
    ).filter(({ quad }) => {
      const head: P = [(quad[2][0] + quad[3][0]) / 2 + ORIGIN.x, ORIGIN.y - (quad[2][1] + quad[3][1]) / 2];
      return !z.buildings.some((b: any) => b.polys.some((p: P[][]) => inPolygon(head, p)));
    }),
  ];
  output.flights = flights;
  dit(`${flights.length} flights of steps and footbridges, ${surveyed.length} of them surveyed by hand`);
  const support = supports(
    alt,
    { ...structures, retainingWalls: [...(structures?.retainingWalls ?? []), ...held(alt, flights)] } as Structures,
    ORIGIN,
  );
  /** Points of the terrain less than `m` meters from a wall. */
  const beside = (wall: (typeof support)[number], m: number) => {
    const [xs, ys] = [wall.p.map((p) => p[0] + ORIGIN.x), wall.p.map((p) => ORIGIN.y - p[1])];
    const [i0, i1] = [Math.max(0, Math.floor(Math.min(...xs) - m - e.xmin)), Math.min(l - 1, Math.ceil(Math.max(...xs) + m - e.xmin))];
    const [j0, j1] = [Math.max(0, Math.floor(e.ymax - Math.max(...ys) - m)), Math.min(h - 1, Math.ceil(e.ymax - Math.min(...ys) + m))];
    const list: [number, number][] = [];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) list.push([i, j]);
    return list;
  };
  const A = new Float32Array(l * h);
  const roofEdges = basins
    .flatMap((b) => b.poly.flatMap((an) => an.slice(1).map((q, i) => [an[i], q] as const)))
    .filter(
      ([p, q]) =>
        Math.max(p[0], q[0]) > e.xmin - 10 &&
        Math.min(p[0], q[0]) < e.xmax + 10 &&
        Math.max(p[1], q[1]) > e.ymin - 10 &&
        Math.min(p[1], q[1]) < e.ymax + 10,
    );
  let last = 33;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < l; i++) {
      const x = e.xmin + i;
      const y = e.ymax - j;
      let s = alt(x, y);
      if (Number.isNaN(s)) s = last;
      last = s;
      const b = basins.find((q) => inPolygon([x, y], q.poly));
      const roofEdge = basins.length ? roofEdges.reduce((m, [p, q]) => Math.min(m, distSegment([x, y], p, q)), 99) : 99;
      if (roofEdge < 3) {
        // at the water's edge the quay keeps the level of the terrain slightly behind it; on the water side it extends 2 m and the renderer cuts it at the exact edge of the basin
        const quay: number[] = [];
        for (const r of [3, 4.5, 6])
          for (let k = 0; k < 12; k++) {
            const p: P = [x + Math.cos(k * 0.5236) * r, y + Math.sin(k * 0.5236) * r];
            if (basins.some((q) => inPolygon(p, q.poly)) || roofEdges.some(([u, v]) => distSegment(p, u, v) < 2.2)) continue;
            const v = alt(p[0], p[1]);
            if (!Number.isNaN(v)) quay.push(v);
          }
        quay.sort((p, q) => p - q);
        if (quay.length) s = Math.max(basins[0].z + 0.4, quay[Math.floor(quay.length * 0.5)]);
        else if (b) s = b.z + 0.4;
      } else if (b) s = b.z - 1.5;
      A[j * l + i] = s;
    }
  // Under a building the terrain model invents a slope from one side to the other, down to its cellars: smoothed, it tilted the sidewalk toward the wall.
  // The ground of the street goes on under it instead.
  const under = new Uint8Array(l * h);
  const around = (q: number, r: number) => {
    const [i, j] = [q % l, Math.floor(q / l)];
    const list: number[] = [];
    for (let v = Math.max(0, j - r); v <= Math.min(h - 1, j + r); v++)
      for (let u = Math.max(0, i - r); u <= Math.min(l - 1, i + r); u++) list.push(v * l + u);
    return list;
  };
  const prints = (z.buildings as { from?: number; polys: P[][][] }[]).flatMap((b) =>
    (b.from ? [] : b.polys).map((poly) => {
      const [xs, ys] = [0, 1].map((k) => poly[0].map((p) => p[k]));
      const cells: number[] = [];
      for (let j = Math.max(0, Math.floor(e.ymax - Math.max(...ys))); j <= Math.min(h - 1, Math.ceil(e.ymax - Math.min(...ys))); j++)
        for (let i = Math.max(0, Math.floor(Math.min(...xs) - e.xmin)); i <= Math.min(l - 1, Math.ceil(Math.max(...xs) - e.xmin)); i++)
          if (inPolygon([e.xmin + i, e.ymax - j], poly)) cells.push(j * l + i);
      return cells;
    }),
  );
  for (const cells of prints) for (const q of cells) under[q] = 1;
  // The last two meters in front of a wall already lean toward what is behind it: they are kept only when they agree with the street.
  const front = new Set(prints.flat().flatMap((q) => around(q, 2).filter((n) => !under[n])));
  const wrong = [...front].filter((q) => {
    const street = around(q, 4)
      .filter((n) => !front.has(n) && !under[n])
      .map((n) => A[n])
      .sort((m, n) => m - n);
    const at = (share: number) => street[Math.floor(street.length * share)];
    // Between two levels, nothing tells which one is right.
    return street.length > 5 && at(0.9) - at(0.1) < 0.5 && Math.abs(A[q] - at(0.5)) > 0.35;
  });
  for (const q of wrong) under[q] = 1;
  let edge = [...under.keys()].filter((q) => !under[q]);
  while (edge.length) {
    const next = new Map<number, number[]>();
    for (const q of edge)
      for (const n of [q % l ? q - 1 : -1, q % l < l - 1 ? q + 1 : -1, q - l, q + l])
        if (n >= 0 && n < l * h && under[n]) next.set(n, [...(next.get(n) ?? []), A[q]]);
    for (const [q, heights] of next) {
      A[q] = heights.reduce((s, v) => s + v, 0) / heights.length;
      under[q] = 0;
    }
    edge = [...next.keys()];
  }
  // The terrain model keeps bumps where it is interpolated near walls: smoothed over 5 m, away from the banks.
  for (let n = 0; n < 3; n++) {
    const B = A.slice();
    for (let j = 2; j < h - 2; j++)
      for (let i = 2; i < l - 2; i++) {
        let s = 0;
        let ok = true;
        for (let q = -2; q <= 2; q++)
          for (let k = -2; k <= 2; k++) {
            const v = B[(j + q) * l + i + k];
            s += v;
            if (Math.abs(v - B[j * l + i]) > 1.2) ok = false;
          }
        if (ok) A[j * l + i] = s / 25;
      }
  }
  // Flat areas surveyed on photos: the terrain is brought to their level, with a 2 m fade.
  for (const n of (structures?.nivelle ?? []) as { poly: P[]; z: number }[]) {
    const q = [toMap(n.poly, ORIGIN)] as P[][];
    const edge = q[0].map((c, i) => [c, q[0][(i + 1) % q[0].length]] as const);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < l; i++) {
        const p: P = [e.xmin + i, e.ymax - j];
        const d = inPolygon(p, q) ? 0 : edge.reduce((m, [a, b]) => Math.min(m, distSegment(p, a, b)), 99);
        const k = Math.max(0, 1 - d / 2);
        if (k > 0) A[j * l + i] += (n.z - A[j * l + i]) * k * k * (3 - 2 * k);
      }
  }
  // At the foot of a retaining wall, nothing rises back toward the upper level.
  for (const m of support)
    for (const [i, j] of beside(m, 7)) {
      const k = besideLine([e.xmin + i - ORIGIN.x, ORIGIN.y - e.ymax + j], m.p);
      if (k.d > 7 || k.side !== m.side || k.past > 0.02) continue;
      const p = m.p[k.i - 1];
      const q = m.p[k.i];
      const bottom = p[3] + (q[3] - p[3]) * k.f;
      A[j * l + i] = Math.min(A[j * l + i], bottom + 0.12 + k.d * 0.05);
    }
  // On each side of a retaining wall, the soil is flat at its own level.
  for (const m of support)
    for (const [i, j] of beside(m, 2)) {
      const k = besideLine([e.xmin + i - ORIGIN.x, ORIGIN.y - e.ymax + j], m.p);
      if (k.d > 1.75 || k.past > 0.02) continue;
      const p = m.p[k.i - 1];
      const q = m.p[k.i];
      const c = k.side === m.side ? 3 : 2;
      A[j * l + i] = p[c] + (q[c] - p[c]) * k.f;
    }
  if (support.length) {
    output.supports = support;
    dit(`${support.length} retaining walls, ${support.map((m) => `${m.name} ${Math.max(...m.p.map((p) => p[2] - p[3])).toFixed(1)} m`).join(", ")}`);
  }
  output.terrain = { l, h, cm: centimeters([...A], 1) };
}
Object.assign(output, waterOf(basins, structures, ORIGIN, e));
if (structures) {
  const { _note, earthworks, retainingWalls, annexes, flights, ...rest } = structures;
  void _note;
  void earthworks;
  void retainingWalls;
  void flights;
  output.structures = rest;
  // A path surveyed as slabs or cobbles is not a carriageway: it loses its tarmac and curbs.
  const S = (structures.surfaces ?? []).map((s) => [toMap(s.poly, ORIGIN)]);
  const within = (p: P) => S.some((q) => inPolygon(p, q) || q[0].some((c, i) => distSegment(p, c, q[0][(i + 1) % q[0].length]) < 1.6));
  // Nobody drives through a building: a road that the map draws under one, behind the door of a car park, is closed.
  const closed = (annexes ?? []).filter((a) => !a.from).map((a) => toMap(a.poly, ORIGIN));
  const under = ([a, b]: P[]) => Array.from({ length: 41 }, (_, k): P => [a[0] + ((b[0] - a[0]) * k) / 40, a[1] + ((b[1] - a[1]) * k) / 40]);
  output.pedestrianAreas = z.roads.flatMap((r: any, i: number) => {
    if (closed.some((c) => r.pts.some((p: P, k: number) => k && under([r.pts[k - 1], p]).some((q) => inPolygon(q, [c]))))) return [i];
    const e2 = r.pts.filter((p: P) => p[0] > e.xmin && p[0] < e.xmax && p[1] > e.ymin && p[1] < e.ymax);
    return r.level === 0 && e2.length > 1 && e2.filter(within).length > e2.length * 0.6 ? [i] : [];
  });
}

const roofBatches: { b: number; n: number; foot?: number }[] = [];
const roofings: number[][] = [];
const slates: number[][] = [];
const region = regionOf(id);
const roofs: number[] = [];
const setbacks: number[] = [];
const batches: number[][] = [];
const panels: number[][] = [];
const balcony: number[][] = [];
// Photo surveys, then a style derived from the IGN attributes. Shops: real OpenStreetMap points.
const surveys = withRecipes(JSON.parse(await readFile(path.join(FOLDERS.surveys, id, "facades.json"), "utf8").catch(() => "{}")));
const found = evidence(z.buildings, z.osm, surveys);
dit(
  `walls: ${proofShares(z.facades, found)
    .map((s) => `${s.percent}% ${s.proof}`)
    .join(", ")}`,
);
const stores: P[] = z.osm
  .filter((o: any) => o.pts.length === 1 && (o.tags.shop || /restaurant|cafe|bar|fast_food|pharmacy|bank/.test(o.tags.amenity ?? "")))
  .map((o: any) => o.pts[0]);
const styles: (Style | null)[] = [];
const progress = { lidar: 0, bdtopo: 0, none: 0 };
const offsets: { id: string; bdtopo: number | null; lidar: number }[] = [];
/** Hand-surveyed roof terrace: LiDAR height, no detected faces. */
const withoutPoints = new PointCloud(e, { x: [], y: [], z: [], c: [] });
const replaced = new Set([structures?.lock?.cabin.building]);
const models: Building3D[][] = z.buildings.map((b: any) =>
  (replaced.has(b.id) ? [] : b.polys)
    .filter((p: P[][]) => drawnBy(p[0], e, districts))
    .map((p: P[][]) => {
      const flat = surveys[b.id]?.roof;
      const m = modelRoof(p, flat ? withoutPoints : roofPoints, ground, flat ?? b.height ?? b.lidar?.median ?? null, ORIGIN);
      if (flat) m.source = "lidar";
      return m;
    }),
);
const neighbors: { i: number; polys: P[][][]; h: number; box: number[] }[] = z.buildings.map((b: any, i: number) => {
  const c = b.polys.flatMap((p: P[][]) => p[0]);
  const xs = c.map((p: P) => p[0]);
  const ys = c.map((p: P) => p[1]);
  return {
    i,
    polys: b.polys,
    // Floors above a passage hide nothing of the walls that line it.
    h: b.from ? 0 : Math.max(0, ...models[i].map((m) => (m.source === "none" ? 0 : m.ridge - 1))),
    box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
  };
});
z.buildings.forEach((b: any, i: number) => {
  let style: Style | null = null;
  for (const r of models[i]) {
    progress[r.source as keyof typeof progress]++;
    if (r.source === "none") continue;
    offsets.push({ id: b.id, bdtopo: b.height, lidar: +r.ridge.toFixed(1) });
    const hs = r.panels.map((panel: Panel) => Math.min(panel.hA, panel.hB)).sort((p: number, q: number) => p - q);
    const eaves = hs[hs.length >> 1] ?? 3;
    style ??= styleOf({ ...b, walls: found.get(b.id)!.walls }, eaves, r.ridge - eaves < 1.6, found.get(b.id)!.survey, region);
    // Set-back top floor: the roof stops at the wall, behind the terrace
    const holes: P[][] = (surveys[b.id]?.compositions ?? [])
      .filter((c) => c.insets)
      .flatMap((c) => {
        const q = (r.panels as Panel[])
          .filter(
            (panel) =>
              Math.abs(panel.L - (c.length ?? panel.L)) < 1 &&
              Math.cos(Math.atan2(panel.b[1] - panel.a[1], panel.a[0] - panel.b[0]) - (c.heading * Math.PI) / 180) > 0.94,
          )
          .sort((panel, panel2) => panel.s - panel2.s);
        if (!q.length) return [];
        const A = q[0].a;
        const B = q[q.length - 1].b;
        const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
        const dx = (B[0] - A[0]) / L;
        const dz = (A[1] - B[1]) / L;
        const P0 = (u: number, d: number): P => [A[0] - ORIGIN.x + dx * u - dz * d, ORIGIN.y - A[1] + dz * u + dx * d];
        return c.insets!.map(([u0, u1, d]) => [P0(u0, 1), P0(u1, 1), P0(u1, -d), P0(u0, -d)]);
      });
    if (holes.length) r.roof.pos = hollowOut(r.roof.pos, holes);
    if (b.roof ? b.roof[0] === "2" : region.slate) slates.push([roofs.length / 3, (roofs.length + r.roof.pos.length) / 3]);
    if (surveys[b.id]?.roofing)
      roofings.push([roofs.length / 3, (roofs.length + r.roof.pos.length) / 3, parseInt(surveys[b.id].roofing!.slice(1), 16)]);
    {
      const c = surveys[b.id]?.lowRoofing;
      const q = r.roof.pos as number[];
      if (c)
        for (let k = 0; k < q.length; k += 9)
          if (Math.max(q[k + 1], q[k + 4], q[k + 7]) < c.under)
            roofings.push([(roofs.length + k) / 3, (roofs.length + k + 9) / 3, parseInt(c.tint.slice(1), 16)]);
    }
    const foot = b.from && Math.min(...(r.panels as Panel[]).map((panel) => panel.ground)) + b.from;
    if (foot) r.wall.pos.push(...ceiling(b.polys[0][0], foot, ORIGIN));
    roofBatches.push({ b: i, n: r.roof.pos.length / 9, ...(foot && { foot }) });
    for (const v of r.roof.pos) roofs.push(v);
    for (const v of r.wall.pos) setbacks.push(v);
    batches.push([i, r.wall.pos.length / 3]);
    for (const panel of r.panels as Panel[]) {
      const shop = (style.style === 1 || style.style === 2 || style.style === 4) && (near(panel, stores, 7) || (style.shop && panel.L > 5));
      panels.push(
        [
          i,
          panel.a[0] - ORIGIN.x,
          ORIGIN.y - panel.a[1],
          panel.b[0] - ORIGIN.x,
          ORIGIN.y - panel.b[1],
          panel.ground,
          panel.hA,
          panel.hB,
          panel.s,
          panel.L,
          sharedWall(panel, i, neighbors),
        ]
          .map((v, k) => (k ? Math.round(v * 100) : v))
          .concat(shop && !b.from ? 1 : 0)
          .concat(b.from ? Math.round(b.from * 100) : []),
      );
    }
    for (const front of fronts(r.panels as Panel[])) {
      if (sharedWall(front, i, neighbors) < 1)
        for (const q of balconies(front, style, surveys[b.id], ORIGIN, i)) balcony.push(q.map((v, k) => (k < 6 ? +v.toFixed(2) : v)));
    }
  }
  styles.push(style);
});
output.roofings = roofings;
if (slates.length) output.slates = slates;
output.compositions = Object.fromEntries(
  z.buildings.flatMap((b: any, i: number) =>
    surveys[b.id]?.compositions ? [[i, surveys[b.id].compositions!.map(({ assumed: _, ...c }) => c)]] : [],
  ),
);
output.photoFacades = z.buildings.flatMap((b: any) =>
  (surveys[b.id]?.photos ?? []).map((p) => ({
    ...p,
    y: Math.round(Math.min(ground(p.a[0] + ORIGIN.x, ORIGIN.y - p.a[1]), ground(p.b[0] + ORIGIN.x, ORIGIN.y - p.b[1])) * 100) / 100,
  })),
);
Object.assign(output, {
  roofs: centimeters(roofs),
  setbacks: centimeters(setbacks),
  batches,
  panels,
  balconies: balcony,
  styles: styles.map(
    (style) => style && [style.style, style.storey, style.baySpan, style.seed, style.wall, style.accent, ...(style.material ? [style.material] : [])],
  ),
});
dit(
  `buildings: ${progress.lidar} LiDAR roofs, ${progress.bdtopo} at BD TOPO height, ${progress.none} without a height (not built); ${(roofs.length + setbacks.length) / 9 + panels.length * 2} triangles, ${balcony.length} balconies`,
);

// LiDAR trees that are gone from recent photos
const missing = ((structures as any)?.missing ?? []) as { p: P; note: string }[];
/** The top of a tall clipped hedge looks like a row of small trees to the laser. */
const ofHedge = (x: number, z: number, h: number) =>
  h < 4.5 && (structures?.hedges ?? []).some((q) => q.type !== "shrubs" && besideLine([x, z], q.pts).d < q.l / 2 + 0.8);
const trees = detectTrees(pointCloud, ground).filter(
  (tree) =>
    !ofHedge(tree.x - ORIGIN.x, ORIGIN.y - tree.y, tree.h) &&
    !missing.some((q) => Math.hypot(tree.x - ORIGIN.x - q.p[0], ORIGIN.y - tree.y - q.p[1]) < 1.5) &&
    !Number.isNaN(tree.ground) &&
    !z.buildings.some((b: any) => b.polys.some((p: P[][]) => inPolygon([tree.x, tree.y], p))),
);
const built = (x: number, y: number) =>
  neighbors.some((v) => x >= v.box[0] && x <= v.box[2] && y >= v.box[1] && y <= v.box[3] && v.polys.some((p) => inPolygon([x, y], p)));
const saplings = shrubsOf((structures ?? {}) as Parameters<typeof shrubsOf>[0], (x, z) => ground(x + ORIGIN.x, ORIGIN.y - z));
const bushes = detectBushes(pointCloud, ground, trees, built).filter(
  ([x, y]) =>
    !missing.some((q) => Math.hypot(x - ORIGIN.x - q.p[0], ORIGIN.y - y - q.p[1]) < 1.1) &&
    !saplings.some((p) => Math.hypot(p[0] - x + ORIGIN.x, p[2] - ORIGIN.y + y) < 1),
);
const rounded = (v: number) => +v.toFixed(2);
// Trees seen on recent photos and smaller, or missing, when the LiDAR flew over
const surveys2 = ((structures as any)?.trees ?? []) as { p: P; h: number; r: number; base: number; species?: number }[];
const speciesList = ((structures as any)?.speciesList ?? []) as { p: P; species: number }[];
const nearest = (tree: Tree, p: P, d: number) => Math.hypot(tree.x - ORIGIN.x - p[0], ORIGIN.y - tree.y - p[1]) < d;
for (const q of surveys2) {
  for (let k = trees.length - 1; k >= 0; k--) if (nearest(trees[k], q.p, Math.max(1.5, q.r * 0.6))) trees.splice(k, 1);
  trees.push({
    x: q.p[0] + ORIGIN.x,
    y: ORIGIN.y - q.p[1],
    ground: +ground(q.p[0] + ORIGIN.x, ORIGIN.y - q.p[1]).toFixed(2),
    h: q.h,
    r: q.r,
    base: q.base,
  });
}
const nRel = trees.length - surveys2.length;
const crowns = canopies(pointCloud, ground, trees.slice(0, nRel));
for (const _ of surveys2) {
  crowns.n.push(0);
  crowns.v.push(0);
}
const species = (tree: Tree, k: number) => (k >= nRel ? surveys2[k - nRel].species : speciesList.find((q) => nearest(tree, q.p, 2.5))?.species) ?? -1;
const green = {
  trees: trees.map((tree, k) =>
    [tree.x - ORIGIN.x, tree.ground, ORIGIN.y - tree.y, tree.h, tree.r, tree.base, species(tree, k), crowns.n[k] ? k : -1].map(rounded),
  ),
  canopies: crowns,
  bushes: [...bushes.map(([x, y, s, h]) => [x - ORIGIN.x, s, ORIGIN.y - y, h]), ...saplings].map((b) => b.map(rounded)),
};
await writeFile(path.join(folder, "trees.json"), JSON.stringify(green));
await writeFile(path.join(folder, "volumes.json"), JSON.stringify({ progress, offsets }));
dit(
  `canopies: ${crowns.n.reduce((a, b) => a + b, 0)} LiDAR cells for ${crowns.n.filter((x) => x).length} trees, ${crowns.n.filter((x) => !x).length} assumed silhouettes`,
);
dit(
  `${trees.length} trees (${missing.length} gone ones dropped, ${surveys2.length} surveyed on photos), ${bushes.length} m2 of hedges and bushes, ${saplings.length} shrubs in ${(structures as any)?.flowerBeds?.length ?? 0} surveyed flower beds`,
);
// Pits of the trees planted in the parking strip of a hand-drawn carriageway.
{
  const f = structures?.pits as { side: number; x: number[]; z: number[] } | undefined;
  const C = ((structures?.carriageways ?? []) as { poly: [number, number][] }[]).map((c) => [toMap(c.poly, ORIGIN)]);
  const I = ((structures?.islands ?? []) as { poly: [number, number][] }[]).map((c) => [toMap(c.poly, ORIGIN)]);
  if (f)
    output.pits = green.trees
      .filter(
        ([x, , z2]) =>
          x > f.x[0] &&
          x < f.x[1] &&
          z2 > f.z[0] &&
          z2 < f.z[1] &&
          C.some((c) => inPolygon([x + ORIGIN.x, ORIGIN.y - z2], c)) &&
          !I.some((c) => inPolygon([x + ORIGIN.x, ORIGIN.y - z2], c)),
      )
      .map(([x, , z2]) => [x, z2, 1.65, f.side]);
}

// Parked cars and walls, seen by the LiDAR less than 3 m above the ground.
{
  const bottom = await readPointCloud(slabs, e, new Set([1]));
  const l1 = (a: P[]) => a.slice(1).map((q, i) => [a[i], q] as const);
  const inBuilding = (x: number, y: number) => built(x, y) || built(x + 0.45, y) || built(x - 0.45, y) || built(x, y + 0.45) || built(x, y - 0.45);
  const lanes = [
    ...z.roads.filter((r: any) => !/sentier|escalier|cyclable|pi[ée]ton/i.test(r.nature ?? "")).map((r: any) => r.pts),
    ...z.osm
      .filter((o: any) => /^(service|residential|tertiary|secondary|primary|living_street|unclassified)$/.test(o.tags.highway ?? ""))
      .map((o: any) => o.pts),
  ].flatMap(l1);
  const parkingLots: P[][] = z.osm.filter((o: any) => o.tags.amenity === "parking" && o.pts.length > 3).map((o: any) => o.pts);
  const drivable = (p: P) =>
    lanes.some(([s, t]) => distSegment(p, s, t) < 8) ||
    parkingLots.some((q) => inPolygon(p, [q]) || l1(q).some(([s, t]) => distSegment(p, s, t) < 4));
  const im = await sharp(path.join(folder, "ortho.webp"))
    .raw()
    .toBuffer({ resolveWithObject: true })
    .catch(() => null);
  const green = (x: number, y: number) => {
    if (!im) return false;
    const i = Math.floor(((x - e.xmin) / (e.xmax - e.xmin)) * im.info.width);
    const j = Math.floor(((e.ymax - y) / (e.ymax - e.ymin)) * im.info.height);
    const k = (j * im.info.width + i) * im.info.channels;
    const [R, V, B] = [im.data[k], im.data[k + 1], im.data[k + 2]];
    return V > R * 1.06 && V > B * 1.02;
  };
  const shelters: P[] = z.osm
    .filter((o: any) => o.tags.highway === "bus_stop" || o.tags.public_transport === "platform" || o.tags.shelter)
    .flatMap((o: any) => o.pts);
  const water = (p: P) => basins.some((b) => inPolygon(p, b.poly));
  const r = lowObjects(bottom, ground, inBuilding, z.roads, shelters, drivable, green);
  const c = (v: number) => Math.round(v * 100) / 100;
  output.cars = r.parked.filter((v) => !water([v.x, v.y])).map((v) => [c(v.x - ORIGIN.x), c(ORIGIN.y - v.y), c(-v.heading), c(v.h)]); // A wall never blocks a street or a path: 2 to 4 m opening at each crossing.
  const pass = [
    ...z.roads.flatMap((r: any) => l1(r.pts).map(([s, t]) => ({ s, t, w: Math.max(3, (r.width ?? 4) / 2 + 0.8) }))),
    ...z.osm
      .filter((o: any) => o.tags.highway && o.pts.length > 1)
      .flatMap((o: any) => l1(o.pts).map(([s, t]) => ({ s, t, w: /footway|path|cycleway|steps|pedestrian/.test(o.tags.highway) ? 1.4 : 2.4 }))),
    ...z.osm.filter((o: any) => o.tags.railway === "tram" && o.pts.length > 1).flatMap((o: any) => l1(o.pts).map(([s, t]) => ({ s, t, w: 2.4 }))),
  ] as { s: P; t: P; w: number }[];
  output.lowWalls = r.lowWalls
    .filter((m) => !water(m.a) && !water(m.b))
    .flatMap((m) => {
      const dx = m.b[0] - m.a[0];
      const dy = m.b[1] - m.a[1];
      const L = Math.hypot(dx, dy);
      const n = Math.ceil(L / 0.4);
      const good = Array.from({ length: n + 1 }, (_, i) => {
        const p: P = [m.a[0] + (dx * i) / n, m.a[1] + (dy * i) / n];
        return !pass.some((q) => distSegment(p, q.s, q.t) < q.w);
      });
      const l: number[][] = [];
      for (let i = 0; i <= n; i++) {
        if (!good[i]) continue;
        let j = i;
        while (j < n && good[j + 1]) j++;
        if (((j - i) * L) / n > 1.4)
          l.push(
            [
              m.a[0] + (dx * i) / n - ORIGIN.x,
              ORIGIN.y - m.a[1] - (dy * i) / n,
              m.a[0] + (dx * j) / n - ORIGIN.x,
              ORIGIN.y - m.a[1] - (dy * j) / n,
              m.h,
            ].map(c),
          );
        i = j;
      }
      return l;
    });
  // Each of them must prove itself: a wall that stands there for no reason spoils a street more than one that is missing.
  {
    const found = (output.lowWalls as number[][]).filter(
      (m) => !shelters.some((q) => Math.hypot(q[0] - ORIGIN.x - (m[0] + m[2]) / 2, ORIGIN.y - q[1] - (m[1] + m[3]) / 2) < 8),
    );
    const plants = await plantsOf(
      e,
      z.roads.map((r: any) => r.pts),
    );
    const verdicts = await judge(found, {
      zone: inScene(z),
      bounds: e,
      panels,
      shops: ((structures as any)?.shops ?? []) as ShopSurvey[],
      ground: (x, z2) => ground(x + ORIGIN.x, ORIGIN.y - z2),
      plants: plants && ((x, z2) => plants(x + ORIGIN.x, ORIGIN.y - z2)),
    });
    const kept = (hedge: boolean) =>
      withoutMistakes(
        found.filter((_, k) => !verdicts[k].no && !!verdicts[k].hedge === hedge),
        (structures as any)?.notWalls,
      );
    output.lowWalls = kept(false);
    output.lowHedges = kept(true);
    dit(`${found.length} lines seen by the laser: ${kept(false).length} walls and ${kept(true).length} hedges proved themselves`);
  }
  if (a.walls) {
    const file = path.join(folder, "city.json");
    const { lowWalls, lowHedges } = output;
    await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, "utf8")), lowWalls, lowHedges }));
    process.exit(0);
  }
  dit(`${(output.cars as any[]).length} parked cars and ${r.moving.length} moving ones that are not kept`);
}

// Photo of the bare ground and real road markings, taken from the aerial photo.
{
  const dsm = await altitudes("dsm", e).catch(() => null);
  const lanes = z.roads
    .filter((r: any) => r.level === 0 && !/sentier|escalier|cyclable|empierr/i.test(r.nature ?? ""))
    .map((r: any) => ({ pts: r.pts, width: Math.max(3.4, Math.min(18, (r.width ?? 4) + (r.direction === "Double sens" ? 1.6 : 1))) }));
  const m = await markings(path.join(folder, "ortho.webp"), e, lanes).catch(() => []);
  const X = e.xmin - ORIGIN.x;
  const Z = ORIGIN.y - e.ymax;
  const c = (v: number) => Math.round(v * 100) / 100;
  output.marks = m.map(([a, b, d, f, w, n]) => [c(a + X), c(b + Z), c(d + X), c(f + Z), w, n]);
  dit(
    `${m.filter((t) => t[5] === 2).length} pedestrian crossing stripes and ${m.filter((t) => t[5] !== 2).length} paint lines read from the aerial photo`,
  );
  const crossings = await crossingsOf(inScene(z)).catch(() => []);
  output.crossings = crossings;
  dit(`${crossings.length} pedestrian crossings read band by band on the sharpest photo`);
  if (dsm) {
    const s = await bareGround(
      path.join(folder, "ortho.webp"),
      e,
      (x, y) => read(dsm, x, y),
      (x, y) => read(dtm, x, y),
      lanes,
      (p) => basins.some((b) => inPolygon(p, b.poly)),
      await plantsOf(
        e,
        lanes.map((l: { pts: P[] }) => l.pts),
      ),
      path.join(folder, "ground.webp"),
    );
    dit(`ground photo without shadows or cars: sun found at ${s.azimuth}°, ${s.height}° above the horizon (${(s.bytes / 1024).toFixed(0)} KB)`);
  }
}
// Sky light and bounces, computed once and for all for each time of day.
{
  const l = e.xmax - e.xmin + 1;
  const h = e.ymax - e.ymin + 1;
  const cu = (output.terrain as { cm: number[] }).cm;
  const S = new Float32Array(l * h);
  let s = 0;
  cu.forEach((v, k) => {
    s += v;
    S[k] = s / 100;
  });
  const im = await sharp(path.join(folder, "ground.webp"))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
    .catch(() => null);
  // Square pits at the foot of trees planted in hard ground: no source describes them, they are assumed (see FIDELITY.md).
  {
    const bare = await sharp(path.join(folder, "ground.webp"))
      .raw()
      .toBuffer({ resolveWithObject: true })
      .catch(() => null);
    if (bare) {
      const already = (output.pits ?? []) as number[][];
      const polys = [
        ...((structures?.surfaces ?? []) as { poly: P[] }[]),
        ...((structures?.islands ?? []) as { poly: P[] }[]),
        ...((structures?.carriageways ?? []) as { poly: P[] }[]),
      ].map((s) => [toMap(s.poly, ORIGIN)]);
      const axes = z.roads
        .filter((r: any) => !/sentier|escalier/i.test(r.nature ?? ""))
        .flatMap((r: any) => r.pts.slice(1).map((q: P, i: number) => ({ a: r.pts[i] as P, b: q, l: (r.width ?? 4) / 2 })));
      const grass = (x: number, y: number) => {
        let s = 0;
        for (let k = 0; k < 9; k++) {
          const i = Math.max(
            0,
            Math.min(bare.info.width - 1, Math.floor(((x + ((k % 3) - 1) * 0.6 - e.xmin) / (e.xmax - e.xmin)) * bare.info.width)),
          );
          const j = Math.max(
            0,
            Math.min(bare.info.height - 1, Math.floor(((e.ymax - y + (Math.floor(k / 3) - 1) * 0.6) / (e.ymax - e.ymin)) * bare.info.height)),
          );
          const o = (j * bare.info.width + i) * bare.info.channels;
          const [r, v, b] = [0, 1, 2].map((q) => (bare.data[o + q] / 255) ** 2.2);
          s += v - Math.max(r, b * 1.02) > 0.012 ? 1 : 0;
        }
        return s / 9;
      };
      const f = trees.flatMap((tree) => {
        const p: P = [tree.x, tree.y];
        const near = axes.map((s: any) => ({ s, d: distSegment(p, s.a, s.b) })).sort((q: any, w: any) => q.d - w.d)[0];
        if (
          tree.h < 3.2 ||
          !near ||
          near.d > 26 ||
          near.d < near.s.l + 0.6 ||
          grass(...p) > 0.3 ||
          polys.some((q) => inPolygon(p, q)) ||
          [
            [1.1, 0],
            [-1.1, 0],
            [0, 1.1],
            [0, -1.1],
          ].some(([a2, b2]) => built(tree.x + a2, tree.y + b2))
        )
          return [];
        const x = rounded(tree.x - ORIGIN.x);
        const z2 = rounded(ORIGIN.y - tree.y);
        return already.some((g) => Math.hypot(g[0] - x, g[1] - z2) < 2)
          ? []
          : [[x, z2, rounded(Math.atan2(near.s.a[1] - near.s.b[1], near.s.b[0] - near.s.a[0])), 1.5]];
      });
      output.pits = [...already, ...f];
      dit(`${f.length} tree pits assumed on hard ground, ${already.length} surveyed on the carriageway`);
    }
  }
  const brightness = (i: number, j: number): [number, number, number] => {
    if (!im) return [110, 106, 100];
    const a = Math.min(im.info.width - 1, Math.floor((i / (l - 1)) * im.info.width));
    const b = Math.min(im.info.height - 1, Math.floor((j / (h - 1)) * im.info.height));
    const k = (b * im.info.width + a) * 3;
    return [im.data[k], im.data[k + 1], im.data[k + 2]];
  };
  const around = await surroundings();
  dit(
    around
      ? `light: ${around.volumes.length} volumes and ${around.trees.length} trees of the surroundings hide the sky too`
      : "light: no surroundings yet, the edges are too bright (npm run surroundings, then build again)",
  );
  output.lighting = await lighting(
    {
      around,
      X0: e.xmin - ORIGIN.x,
      Z0: ORIGIN.y - e.ymax,
      l,
      h,
      ground: S,
      roofs,
      batches: roofBatches,
      colors: styles.map((style) => (style ? ([1, 3, 5].map((k) => parseInt(style.wall.slice(k, k + 2), 16)) as [number, number, number]) : null)),
      trees: green.trees,
      bushes: green.bushes,
      brightness,
    },
    HOURS,
    "public/materials",
    folder,
    dit,
  );
}

/** What one sees overhead in a passage under a building, as triangles that look down. */
function ceiling(ring: P[], y: number, origin: { x: number; y: number }): number[] {
  const flat = ring.slice(0, -1).map(([a, b]) => new Vector2(a - origin.x, origin.y - b));
  return ShapeUtils.triangulateShape(flat, []).flatMap((three) => {
    const [a, b, c] = three.map((k) => flat[k]);
    const up = (b.y - a.y) * (c.x - a.x) - (b.x - a.x) * (c.y - a.y) > 0;
    return (up ? [a, c, b] : [a, b, c]).flatMap((p) => [p.x, y, p.y]);
  });
}

/** Walls that hold the ground, where nobody surveyed one: without them, the terrain draws a dune of sand. */
function held(ground: (x: number, y: number) => number, flights: Flight[]): RetainingWall[] {
  const game = ([x, y]: P): P => [x - ORIGIN.x, ORIGIN.y - y];
  const s = structures as (Structures & { carParks?: RampSurvey[]; walls?: { pts: P[] }[] }) | null;
  const ramps = (s?.carParks ?? []).map(({ from, to, width }): P[] => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const [u, v] = [((to[0] - from[0]) / length) * (width / 2), ((to[1] - from[1]) / length) * (width / 2)];
    return [
      [from[0] - v, from[1] + u],
      [from[0] + v, from[1] - u],
      [to[0] + v, to[1] - u],
      [to[0] - v, to[1] + u],
    ];
  });
  const found = ledges(
    (x, z2) => ground(x + ORIGIN.x, ORIGIN.y - z2),
    { xmin: e.xmin - ORIGIN.x, xmax: e.xmax - ORIGIN.x, ymin: ORIGIN.y - e.ymax, ymax: ORIGIN.y - e.ymin },
    {
      taken: [
        ...z.buildings.flatMap((b: any) => b.polys.map((p: P[][]) => p[0].map(game))),
        ...(z.water ?? []).flat().map((p: P[][]) => p[0].map(game)),
        ...(s?.lock ? [s.lock.pier as P[]] : []),
        ...ramps,
        ...flights.filter((f) => !f.open).map((f) => f.quad as P[]),
      ],
      lines: [...(s?.retainingWalls ?? []), ...(s?.walls ?? [])].map((w) => w.pts as P[]),
      ways: [
        ...z.roads.filter((r: any) => r.level === 0).map((r: any) => ({ pts: r.pts.map(game), half: 1.5 })),
        ...z.osm
          .filter(
            (o: any) =>
              o.pts.length > 1 && /^(footway|path|steps|cycleway|pedestrian|service)$/.test(o.tags.highway ?? "") && !o.tags.bridge && !o.tags.tunnel,
          )
          .map((o: any) => ({ pts: o.pts.map(game), half: o.tags.highway === "steps" ? 1.6 : 1.1 })),
      ],
    },
  );
  const kept = found.filter(({ pts }) => withoutMistakes([[...pts[0], ...pts[pts.length - 1]]], (structures as any)?.notWalls).length);
  dit(`${kept.length} walls hold the ground, found on the terrain, up to ${Math.max(0, ...kept.map((k) => k.h))} m`);
  return kept.map(({ pts, h }) => ({ name: "found on the terrain", pts, mat: "concrete", tint: "#b1aca1", keep: h > 0.9 ? "rails" : undefined }));
}

/** The simple shapes around the district, once `npm run surroundings` has made its squares. */
async function surroundings(): Promise<Around | undefined> {
  const SIDE = 1000;
  const all = path.resolve(FOLDERS.output, "../surroundings");
  const names = JSON.parse(await readFile(path.join(all, "index.json"), "utf8").catch(() => "[]")) as string[];
  const squares: { x0: number; z0: number; low: Around["ground"]; volumes: Around["volumes"]; trees: number[][] }[] = [];
  for (const name of names) {
    const [west, north] = name.split("-").map((v) => Number(v) * SIDE);
    if (west > e.xmax + AROUND || west + SIDE < e.xmin - AROUND || north < e.ymin - AROUND || north - SIDE > e.ymax + AROUND) continue;
    const f = JSON.parse(await readFile(path.join(all, name, "shapes.json"), "utf8")) as Pick<
      Shapes,
      "side" | "stride" | "terrain" | "volumes" | "trees"
    >;
    const n = f.side / f.stride + 1;
    const heights = new Float32Array(n * n);
    let sum = 0;
    f.terrain.forEach((v, k) => {
      sum += v;
      heights[k] = sum / 20;
    });
    const [x0, z0] = [west - ORIGIN.x, ORIGIN.y - north];
    const cell = (v: number) => Math.max(0, Math.min(n - 1, Math.round(v / f.stride)));
    const low = (x: number, z: number) => heights[cell(z - z0) * n + cell(x - x0)];
    const volumes = f.volumes.flatMap((v) => {
      const [, bottom, slopeX, slopeZ, top, px, pz, least, most] = v as number[];
      let [x, z] = [0, 0];
      const outer: P[] = [];
      // The first outline is the outer one; the next ones, courtyards, continue its deltas and are too small to matter here.
      const ring = v[10] as number[];
      for (let k = 0; k < ring.length; k += 3) {
        x += ring[k];
        z += ring[k + 1];
        outer.push([x0 + x / 10, z0 + z / 10]);
      }
      if (bottom / 10 > low(...outer[0]) + 1.6) return []; // an arch or a canopy
      const height = (a: number, b: number) =>
        Math.max(least / 10, Math.min(most / 10, top / 10 + (slopeX / 1000) * (a - x0 - px / 10) + (slopeZ / 1000) * (b - z0 - pz / 10)));
      return [{ ring: outer, top: height }];
    });
    squares.push({ x0, z0, low, volumes, trees: f.trees.map(([x, y, z, ...rest]) => [x0 + x, y, z0 + z, ...rest]) });
  }
  if (!squares.length) return undefined;
  const beyond = (v: number, from: number) => Math.max(from - v, v - from - SIDE, 0);
  return {
    volumes: squares.flatMap((s) => s.volumes),
    trees: squares.flatMap((s) => s.trees),
    ground: (x, z) => squares.reduce((a, b) => (beyond(x, b.x0) + beyond(z, b.z0) < beyond(x, a.x0) + beyond(z, a.z0) ? b : a)).low(x, z),
  };
}

const text = JSON.stringify(output);
await writeFile(path.join(folder, "city.json"), text);
dit(`city.json: ${(text.length / 1e6).toFixed(2)} MB, ${(gzipSync(text).length / 1e6).toFixed(2)} MB once compressed by the server`);
