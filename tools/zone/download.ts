import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { ALLOWED_SIDES, BDTOPO_LAYERS, BIKE_NETWORKS, CREDITS, FOLDERS, OFF_GRID, TILE_SIDE } from "./config.ts";
import { type Bounds, inBounds, inPolygon, lines, originOf, type P, polygons, tileAround, toWGS, truncate } from "./geo.ts";
import { suggestName, zoneId } from "./naming.ts";
import { analyzeFacades, type Facade } from "./photo-coverage.ts";
import { downloadPhotos, references } from "./reference-photos.ts";
import { discreetIn, erased, refusedIn } from "./sensitive.ts";
import { type BikeStation, bikeStations } from "./sources/bikes.ts";
import { download, settings, throughProxy } from "./sources/cache.ts";
import { commons } from "./sources/commons.ts";
import { altitudes, type Grid, geocode, lidarTiles, ortho, read, wfs } from "./sources/ign.ts";
import { nationalPlaces } from "./sources/national-places.ts";
import { osm } from "./sources/openstreetmap.ts";
import { type Photo, panoramax } from "./sources/panoramax.ts";
import { findZone, touching, writeIndex } from "./zone-index.ts";

const HELP = `Adds a district of mainland France: downloads its public data, then builds the city.

  npm run district -- --place "place Bellecour, Lyon"

--place   an address or a public place. It is used to find the cell of the national grid, then forgotten:
          it is not written in any file of the project.
--name    public name of the district, if the one found by itself (a monument, a station, a square, the longest street) does not suit.
          A place everyone knows, never an address. The folder is chosen by itself: department/town/district.
--side    side of the square, in meters: ${ALLOWED_SIDES.join(", ")} (${TILE_SIDE} by default).
--joined  an open district this one touches: the player goes from one to the other without stopping. They share one origin.
--frame   with --joined, its rectangle in the coordinates of the game: west,north,east,south.
--draft   without OpenStreetMap, to prepare the work: no shop, and sensitive places are not checked. A draft is never published.
--no-point-cloud   without the LiDAR point cloud (about a hundred MB): flat roofs, no trees.
--no-photos        without the scouting photos.
--refresh          ignore what has already been downloaded.`;

const { values: options } = parseArgs({
  options: {
    place: { type: "string" },
    name: { type: "string" },
    side: { type: "string" },
    joined: { type: "string" },
    frame: { type: "string" },
    draft: { type: "boolean" },
    build: { type: "boolean" },
    "no-point-cloud": { type: "boolean" },
    "no-photos": { type: "boolean" },
    refresh: { type: "boolean" },
    help: { type: "boolean" },
  },
});

/** A missing optional source is reported, never replaced by something made up. */
const gaps: string[] = [];
async function step<T>(name: string, work: () => Promise<T>, fallback?: T): Promise<T> {
  process.stdout.write(`- ${name}... `);
  try {
    const r = await work();
    console.log(Array.isArray(r) ? r.length : "ok");
    return r;
  } catch (e) {
    const { message } = e as Error;
    console.log(`FAILED: ${message}`);
    if (fallback === undefined) throw e;
    gaps.push(`${name} : ${message}`);
    return fallback;
  }
}

const toTenth = (v: number) => Math.round(v * 10) / 10;
const percentile = (tri: number[], c: number) => tri[Math.min(tri.length - 1, Math.floor(c * tri.length))];

/** Heights measured by LiDAR inside a building footprint, one point every fifty centimeters. */
function measure(polys: P[][][], dtm: Grid, dsm: Grid) {
  const outlines = polys.flatMap((p) => p[0]);
  const [xs, ys] = [outlines.map((p) => p[0]), outlines.map((p) => p[1])];
  const heights: number[] = [];
  const grounds: number[] = [];
  for (let x = Math.min(...xs) + 0.25; x < Math.max(...xs); x += 0.5) {
    for (let y = Math.min(...ys) + 0.25; y < Math.max(...ys); y += 0.5) {
      if (!polys.some((p) => inPolygon([x, y], p))) continue;
      const ground = read(dtm, x, y);
      const surface = read(dsm, x, y);
      if (Number.isNaN(ground) || Number.isNaN(surface)) continue;
      heights.push(surface - ground);
      grounds.push(ground);
    }
  }
  if (heights.length < 8) return null;
  heights.sort((a, b) => a - b);
  grounds.sort((a, b) => a - b);
  return { ground: toTenth(percentile(grounds, 0.5)), median: toTenth(percentile(heights, 0.5)), top: toTenth(percentile(heights, 0.95)) };
}

// WFS answers are GeoJSON: their properties differ from one layer to the next.
// biome-ignore lint/suspicious/noExplicitAny: outside format, every field used is read again below
type Feature = any;

const buildingsFrom = (objects: Feature[], dtm: Grid | null, dsm: Grid | null) =>
  objects
    .filter((f) => f.properties.etat_de_l_objet !== "En projet")
    .map(({ properties: q, geometry }) => {
      const polys = polygons(geometry);
      return {
        id: q.cleabs as string,
        polys,
        nature: q.nature as string,
        usage: q.usage_1 as string,
        usage2: (q.usage_2 as string) ?? null,
        storeys: (q.nombre_d_etages as number) ?? null,
        height: (q.hauteur as number) ?? null,
        year: q.date_d_apparition ? Number(String(q.date_d_apparition).slice(0, 4)) : null,
        walls: (q.materiaux_des_murs as string) || null,
        roof: (q.materiaux_de_la_toiture as string) || null,
        lite: Boolean(q.construction_legere),
        lidar: dtm && dsm ? measure(polys, dtm, dsm) : null,
      };
    });
type Building = ReturnType<typeof buildingsFrom>[number];

const roadsFrom = (objects: Feature[]) =>
  objects.flatMap(({ properties: q, geometry }) =>
    lines(geometry).map((pts) => ({
      pts,
      name: (q.nom_voie_ban_gauche || q.nom_collaboratif_gauche || q.nom_1_gauche || null) as string | null,
      nature: q.nature as string,
      width: q.largeur_de_chaussee as number | null,
      direction: q.sens_de_circulation as string,
      level: Number(q.position_par_rapport_au_sol ?? 0),
    })),
  );

function summaryOf(buildings: Building[], facades: Facade[], photos: Photo[]) {
  const count = (state: string) => facades.filter((f) => f.state === state).length;
  const meters = (state: string) => Math.round(facades.filter((f) => f.state === state).reduce((t, f) => t + f.length * f.street, 0));
  const byState = (f: (state: string) => number) => ({ good: f("good"), partial: f("partial"), none: f("none") });
  const compared = buildings.filter((b) => b.height != null && b.lidar);
  return {
    buildings: buildings.length,
    withoutHeight: buildings.filter((b) => b.height == null).length,
    withoutHeightNorLidar: buildings.filter((b) => b.height == null && !b.lidar).length,
    gapsOver1m: compared.filter((b) => Math.abs(b.lidar!.median - b.height!) > 1).length,
    comparedHeights: compared.length,
    facades: byState(count),
    meters: byState(meters),
    photos: photos.length,
    fovAssumed: photos.filter((p) => !p.fovKnown).length,
  };
}

/** Table of the facades nobody has photographed, with the public spot to see them from. */
function coverage(name: string, summary: ReturnType<typeof summaryOf>, facades: Facade[]) {
  const degrees = (p: P) => {
    const [lon, lat] = toWGS(...p);
    return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
  };
  const missing = facades.filter((f) => f.state !== "good").sort((a, b) => a.part - b.part || b.length - a.length);
  const rows = missing.map((f) => {
    const middle: P = [(f.a[0] + f.b[0]) / 2, (f.a[1] + f.b[1]) / 2];
    return `| ${f.bat} | ${f.length} m | ${Math.round(f.part * 100)}% | ${f.from ? degrees(f.from) : "not found"} | ${degrees(middle)} |`;
  });
  return `# Photo coverage - ${name}

Computed from the position and direction of the photos: a "good" facade can still be hidden by a tree, a truck or a bus. Only looking at the photos confirms it.

| State | Facades | Length seen from the street |
|---|---|---|
| Good | ${summary.facades.good} | ${summary.meters.good} m |
| Partial | ${summary.facades.partial} | ${summary.meters.partial} m |
| No photo | ${summary.facades.none} | ${summary.meters.none} m |

${summary.fovAssumed} photos out of ${summary.photos} do not state their field of view: 60° is assumed.

## Facades to photograph, from the street

| Building | Length | Already seen | Stand at (lat, lon) | Aim at |
|---|---|---|---|---|
${rows.join("\n")}
`;
}

/** A rectangle beside an open district, in its coordinates. Cut along the real streets, it tells nothing about who asked for it. */
async function beside(asked: string, frame: string): Promise<{ bounds: Bounds; origin: { x: number; y: number }; chain: string }> {
  const id = findZone(FOLDERS.output, asked);
  const { origin, chain, bounds } = JSON.parse(await readFile(path.join(FOLDERS.output, id, "zone.json"), "utf8"));
  const [x0, z0, x1, z1] = frame.split(",").map(Number);
  if (![x0, z0, x1, z1].every((v) => Number.isInteger(v / 5)) || x1 - x0 < 100 || z1 - z0 < 100 || x1 - x0 > 500 || z1 - z0 > 500)
    throw new Error("--frame: west,north,east,south, multiples of 5, sides from 100 to 500 m");
  const e = { xmin: origin.x + x0, xmax: origin.x + x1, ymin: origin.y - z1, ymax: origin.y - z0 };
  if (!touching(e, bounds)) throw new Error(`this rectangle does not touch ${id}`);
  return { bounds: e, origin, chain: chain ?? id };
}

type Mapped = Awaited<ReturnType<typeof osm>>[number];
/** For a draft: what crosses its sides, tram tracks above all, is whole in the files of the districts it touches. */
async function fromNeighbors(e: Bounds, chain?: string): Promise<Mapped[]> {
  if (!chain) return [];
  const list: { id: string }[] = JSON.parse(await readFile(path.join(FOLDERS.output, "index.json"), "utf8"));
  const found = new Map<string, Mapped>();
  for (const { id } of list) {
    const z = JSON.parse(await readFile(path.join(FOLDERS.output, id, "zone.json"), "utf8"));
    if ((z.id === chain || z.chain === chain) && !z.draft)
      for (const o of z.osm as Mapped[]) if (o.pts.some((p) => inBounds(p, e))) found.set(o.id, o);
  }
  return [...found.values()];
}

/** The district that already covers this square, if there is one. Two districts never rebuild the same ground. */
async function alreadyHere(e: Bounds) {
  const index = path.join(FOLDERS.output, "index.json");
  const list: { id: string; name: string; x: number; y: number }[] = existsSync(index) ? JSON.parse(await readFile(index, "utf8")) : [];
  for (const z of list) {
    if ((OFF_GRID.has(z.id) && !options.joined) || Math.hypot(z.x - e.xmin / 1000, z.y - e.ymin / 1000) > 3) continue;
    const { bounds: o } = JSON.parse(await readFile(path.join(FOLDERS.output, z.id, "zone.json"), "utf8")) as { bounds: Bounds };
    if (o.xmin === e.xmin && o.ymin === e.ymin && o.xmax === e.xmax && o.ymax === e.ymax) return z;
    if (o.xmin < e.xmax && o.xmax > e.xmin && o.ymin < e.ymax && o.ymax > e.ymin)
      throw new Error(`part of this square is already in "${z.name}" (${z.id})`);
  }
  return null;
}

async function main() {
  if (options.help || !options.place) {
    console.log(HELP);
    process.exitCode = options.help ? 0 : 1;
    return;
  }
  throughProxy();
  settings.refresh = Boolean(options.refresh);
  const side = Number(options.side ?? TILE_SIDE);
  if (!ALLOWED_SIDES.includes(side)) throw new Error(`--side must be ${ALLOWED_SIDES.join(", ")}`);
  const place = await step("Place", () => geocode(options.place!));
  const next = options.joined ? await beside(options.joined, options.frame ?? "") : null;
  const e: Bounds = next?.bounds ?? tileAround(place.point, side);
  console.log(`\n${place.town} (${place.department}): ${e.xmax - e.xmin} by ${e.ymax - e.ymin} m, south-west corner ${e.xmin}, ${e.ymin}`);
  const before = await alreadyHere(e);

  const topo: Record<string, Feature[]> = {};
  for (const c of BDTOPO_LAYERS) topo[c.key] = await step(`BD TOPO, ${c.key}`, () => wfs(c.layer, e), c.required ? undefined : []);
  const lidar = await step("LiDAR HD, tiles", () => lidarTiles(e), []);
  const dtm = lidar.length ? await step<Grid | null>("LiDAR HD, ground", () => altitudes("dtm", e), null) : null;
  const dsm = lidar.length ? await step<Grid | null>("LiDAR HD, surface", () => altitudes("dsm", e), null) : null;
  if (!options["no-point-cloud"]) {
    for (const d of lidar) {
      const pointCloud = () => download(d.pointCloud, { source: "pointClouds", ext: "copc.laz", delay: 1_800_000 }).then(() => true);
      await step(`LiDAR HD, point cloud ${d.slab}`, pointCloud, false);
    }
  }
  // Both are required: without them, nothing tells whether the square touches a sensitive place.
  const mapped = await step<Mapped[] | null>("OpenStreetMap", () => osm(e), options.draft ? null : undefined);
  const national = await step("BD TOPO, sensitive places", () => nationalPlaces(e));
  const surveyed = mapped ?? (await fromNeighbors(e, next?.chain));
  const refused = refusedIn([...surveyed, ...national]);
  if (refused.length) throw new Error(`sensitive place in this square (${refused.join(", ")}): choose another one, see docs/sensitive-places.md`);
  const discreet = discreetIn([...surveyed, ...national]);
  if (discreet.length) console.log(`  shown without a name: ${discreet.join(", ")}`);
  // Large sites are relations: they only serve the check above, the city is drawn from points and lines.
  const objects = surveyed.filter((o) => !o.id.startsWith("relation/")).map(erased);
  const network = BIKE_NETWORKS.find((r) => r.departments.includes(place.department));
  const stations = network ? await step<BikeStation[]>(network.name, () => bikeStations(network, e), []) : [];
  const photos = await step<Photo[]>("Photos Panoramax", () => panoramax(e), []);
  const others = await step<Photo[]>("Photos Wikimedia Commons", () => commons(e), []);

  const name = options.name ?? before?.name ?? suggestName(objects, roadsFrom(topo.roads), (p) => inBounds(p, e));
  if (!name) throw new Error("no name found for this square: give one with --name");
  const id = before?.id ?? zoneId(place, name);
  if (!before && existsSync(path.join(FOLDERS.output, id))) throw new Error(`"${id}" already exists elsewhere: choose another --name`);
  console.log(`\n${name}: ${id}\n`);
  const folder = path.join(FOLDERS.output, id);
  const surveys = path.join(FOLDERS.surveys, id);
  await mkdir(folder, { recursive: true });
  await mkdir(surveys, { recursive: true });
  const image = await step("BD ORTHO", () => ortho(e, path.join(folder, "ortho.webp")).then(() => true), false);

  const buildings = buildingsFrom(topo.buildings, dtm, dsm);
  const roads = roadsFrom(topo.roads);
  const onGround = roads.filter((r) => r.level === 0).map((r) => r.pts);
  const facades = analyzeFacades(buildings, onGround, photos, (p) => inBounds(p, e));
  const summary = summaryOf(buildings, facades, photos);
  const all = [...photos, ...others];
  if (!options["no-photos"] && all.length)
    await step("Scouting photos", () => downloadPhotos(all, references(facades, all), surveys, gaps).then((here) => here.size), 0);
  await writeFile(path.join(surveys, "coverage.md"), coverage(name, summary, facades));

  const authors = [...new Set(photos.map((p) => `${p.author} (${p.licence})`))].sort();
  const credits = [...CREDITS];
  if (network && stations.length) credits.push({ source: network.name, author: network.author, licence: network.licence, url: network.url });
  if (authors.length)
    credits.push({ source: "Photos Panoramax", author: authors.join(", "), licence: "selon la photo", url: "https://panoramax.fr" });

  const roundings = (polys: P[][][]) => polys.map((poly) => poly.map((ring) => ring.map(truncate)));
  const zone = {
    id,
    name,
    place: `${place.town} (${place.department})`,
    bounds: e,
    origin: next?.origin ?? originOf(e),
    ...(next && { chain: next.chain }),
    ...(!mapped && { draft: true }),
    created: new Date().toISOString().slice(0, 10),
    image,
    lidar,
    stations,
    summary,
    gaps,
    credits,
    buildings: buildings.map((b) => ({ ...b, polys: roundings(b.polys) })),
    roads: roads.map((r) => ({ ...r, pts: r.pts.map(truncate) })),
    water: topo.water.map((f) => roundings(polygons(f.geometry))),
    rails: topo.railways.flatMap((f) => lines(f.geometry).map((l) => l.map(truncate))),
    osm: objects.map((o) => ({ ...o, pts: o.pts.map(truncate) })),
    facades: facades.map((f) => ({ ...f, a: truncate(f.a), b: truncate(f.b), from: f.from && truncate(f.from) })),
    photos: photos.map(({ image: _, ...p }) => p),
  };
  await writeFile(path.join(folder, "zone.json"), JSON.stringify(zone));
  await writeIndex(FOLDERS.output);

  console.log(`\nStreet facades: ${summary.facades.good} well covered, ${summary.facades.partial} in part, ${summary.facades.none} without a photo`);
  console.log(`Heights: ${summary.gapsOver1m} differences over 1 m between BD TOPO and LiDAR out of ${summary.comparedHeights} buildings compared`);
  if (gaps.length) console.log(`\nMissing (nothing was made up instead):\n${gaps.map((m) => `  - ${m}`).join("\n")}`);
  if (!options.build) return console.log(`\nNext: npm run district:build -- --zone ${id}`);
  const { status } = spawnSync(process.execPath, ["--import", "tsx", "tools/zone/build.ts", "--zone", id], { stdio: "inherit" });
  if (status !== 0) throw new Error("the city could not be built");
  console.log(`\nReady: run "npm run dev", then open http://localhost:5173/#${id}`);
}

main().catch((e) => {
  console.error(`\nStopped: ${(e as Error).message}`);
  process.exitCode = 1;
});
