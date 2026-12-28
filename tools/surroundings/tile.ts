/**
 * npm run surroundings -- --zone <id>
 * What one sees around a district: the squares of one kilometer it lies in or comes close to, with simplified buildings, trees, relief and water from the LiDAR.
 * Neighboring districts share them, so each square is made only once. `--again` makes them again, after a survey in zones/<id>/surroundings.json.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { FOLDERS, RASTER_LAYERS } from "../zone/config.ts";
import { type Bounds, type P, polygons } from "../zone/geo.ts";
import { download, fileOf, throughProxy } from "../zone/sources/cache.ts";
import { lidarTiles, mapUrl, wfs } from "../zone/sources/ign.ts";
import { findZone } from "../zone/zone-index.ts";

/** The haze hides what is farther than this from a district, in meters. */
const SEEN = 250;
const SIDE = 1000;
const OUTPUT = path.resolve(FOLDERS.output, "../surroundings");

interface District {
  id: string;
  bounds: Bounds;
  origin: { x: number; y: number };
  rails: P[][];
  osm: { tags: Record<string, string>; pts: P[] }[];
}
interface Survey {
  /** `p`: a point inside the building or the basin, in the coordinates of the game. */
  facades?: { p: P; wall: string; blind: number }[];
  basins?: { p: P; level: number }[];
}

throughProxy();
const { values } = parseArgs({ options: { zone: { type: "string" }, again: { type: "boolean" } } });
const id = findZone(FOLDERS.output, values.zone);
const list = JSON.parse(await readFile(path.join(FOLDERS.output, "index.json"), "utf8")) as { id: string }[];
const districts: District[] = await Promise.all(
  list.map(async (z) => JSON.parse(await readFile(path.join(FOLDERS.output, z.id, "zone.json"), "utf8"))),
);
const asked = districts.find((d) => d.id === id)!;

const holds = (e: Bounds, b: Bounds) => b.xmin >= e.xmin && b.xmax <= e.xmax && b.ymin >= e.ymin && b.ymax <= e.ymax;
const boundsOf = ([x, y]: P): Bounds => ({ xmin: x, ymin: y - SIDE, xmax: x + SIDE, ymax: y });
/** Name of a square: its west and north sides, in kilometers of the national grid. */
const nameOf = (x: number, y: number) => [x, y].map((v) => String(v / SIDE).padStart(4, "0")).join("-");
const { xmin, ymin, xmax, ymax } = asked.bounds;
const squares: P[] = [];
for (let x = Math.floor((xmin - SEEN) / SIDE) * SIDE; x < xmax + SEEN; x += SIDE)
  for (let y = Math.ceil((ymin - SEEN + 1) / SIDE) * SIDE; y - SIDE < ymax + SEEN; y += SIDE) squares.push([x, y]);

/** The color of the ground is learned in a district that is already built, where shadows and cars were removed from the photo. */
const isBuilt = (d: District) => existsSync(path.join(FOLDERS.output, d.id, "ground.webp"));
const lessonOf = (d: District) => path.join(FOLDERS.cache, "surroundings", `${d.id.replaceAll("/", "-")}.joblib`);
const squareOf = ({ bounds: b }: District): P => [Math.floor(b.xmin / SIDE) * SIDE, Math.ceil(b.ymax / SIDE) * SIDE];
const far = (d: District) => Math.hypot(d.bounds.xmin - xmin, d.bounds.ymin - ymin);
const teachers = districts.filter((d) => isBuilt(d) && holds(boundsOf(squareOf(d)), d.bounds)).sort((a, b) => far(a) - far(b));
if (!teachers.length) throw new Error("build a first district before: the color of the ground is learned there");
const teacherOf = (s: P) => teachers.find((d) => holds(boundsOf(s), d.bounds));

const isMade = (s: P) => existsSync(path.join(OUTPUT, nameOf(...s), "shapes.json"));
const wanted = squares.filter((s) => values.again || !isMade(s));
for (const s of squares) if (!wanted.includes(s)) console.log(`${nameOf(...s)}: here already`);
// First those where a district teaches, and the square of the closest teacher when its lesson has been lost.
const lesson = squareOf(teachers[0]);
if (wanted.some((s) => !teacherOf(s)) && !existsSync(lessonOf(teachers[0])) && !wanted.some((s) => String(s) === String(lesson))) wanted.push(lesson);
wanted.sort((a, b) => Number(Boolean(teacherOf(b))) - Number(Boolean(teacherOf(a))));

for (const [x, y] of wanted) {
  const name = nameOf(x, y);
  const output = path.join(OUTPUT, name);
  const e = boundsOf([x, y]);
  const lidar = (await lidarTiles({ xmin: x + 1, ymin: y - SIDE + 1, xmax: x + SIDE - 1, ymax: y - 1 })).find((l) => l.slab === name);
  if (!lidar) {
    console.log(`${name}: no LiDAR HD, the haze stops before it`);
    continue;
  }
  const cloud = { source: "pointClouds", ext: "copc.laz", delay: 1_800_000 };
  await download(lidar.pointCloud, cloud);
  const folder = path.join(FOLDERS.cache, "surroundings", name);
  await mkdir(folder, { recursive: true });
  await mkdir(output, { recursive: true });
  const photo = await download(mapUrl(RASTER_LAYERS.ortho, e, 2000, 2000, "image/jpeg"), { source: "ortho", ext: "jpg", type: /jpe?g/ });
  await writeFile(path.join(folder, "photo.jpg"), photo.bytes);

  const here = districts.filter(({ bounds: b }) => b.xmin < e.xmax && b.xmax > e.xmin && b.ymin < e.ymax && b.ymax > e.ymin);
  const inside = teacherOf([x, y]);
  const teacher = inside ?? teachers[0];
  const { bounds: t } = teacher;
  const surveys = await Promise.all(
    here.map(async (d) => {
      const file = path.join(FOLDERS.surveys, d.id, "surroundings.json");
      const survey: Survey = existsSync(file) ? JSON.parse(await readFile(file, "utf8")) : {};
      const placed = ([px, pz]: P): P => [d.origin.x + px - x, y - (d.origin.y - pz)];
      return {
        facades: (survey.facades ?? []).map((f) => [...placed(f.p), Number.parseInt(f.wall.slice(1), 16), f.blind]),
        basins: (survey.basins ?? []).map((b) => [...placed(b.p), b.level]),
      };
    }),
  );
  const water = (await wfs("BDTOPO_V3:surface_hydrographique", e)).flatMap((f) => polygons(f.geometry));
  const within = (v: number[]) => v[0] >= 0 && v[0] < SIDE && v[1] >= 0 && v[1] < SIDE;
  const local = (line: P[]) => line.map(([px, py]): P => [px - x, y - py]);
  const rails = here.flatMap((d) => [...d.rails, ...d.osm.filter((o) => /^(tram|rail)$/.test(o.tags.railway ?? "")).map((o) => o.pts)]);
  await writeFile(
    path.join(folder, "tile.json"),
    JSON.stringify({
      corner: [x, y],
      teacher: {
        folder: path.join(FOLDERS.output, teacher.id),
        frame: [t.xmin - x, y - t.ymax, t.xmax - x, y - t.ymin],
        lesson: lessonOf(teacher),
        inside: Boolean(inside),
      },
      facades: surveys.flatMap((s) => s.facades).filter(within),
      basins: surveys.flatMap((s) => s.basins).filter(within),
      water: water.map((poly) => poly.map(local)),
      rails: rails.map(local),
    }),
  );
  console.log(`${name}: colors of the ground learned in ${teacher.id}`);
  const { status } = spawnSync("python3", ["-I", "tools/surroundings/build.py", fileOf(lidar.pointCloud, cloud), folder, output], {
    stdio: "inherit",
  });
  if (status !== 0) throw new Error(`${name} could not be made`);
}
const made = (await readdir(OUTPUT, { withFileTypes: true })).filter((f) => f.isDirectory()).map((f) => f.name);
await writeFile(path.join(OUTPUT, "index.json"), `${JSON.stringify(made.sort())}\n`);
console.log(`squares: ${made.join(", ")}`);
