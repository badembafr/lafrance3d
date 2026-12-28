/**
 * npm run photos -- --zone <id>
 * Looks for every free photo of a district (Panoramax and Wikimedia Commons), downloads the useful ones and writes which to open for each building.
 * Run it again before detailing a street: new photos are published every week.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { FOLDERS } from "./config.ts";
import type { Bounds, P } from "./geo.ts";
import { analyzeFacades, type Building } from "./photo-coverage.ts";
import { downloadPhotos, photoList, references } from "./reference-photos.ts";
import { settings, throughProxy } from "./sources/cache.ts";
import { commons } from "./sources/commons.ts";
import { type Photo, panoramax } from "./sources/panoramax.ts";
import { findZone } from "./zone-index.ts";

const { values } = parseArgs({ options: { zone: { type: "string" } } });
throughProxy();
// The searches are made again each time; a photo already on the disk is not downloaded twice.
settings.refresh = true;
const id = findZone(FOLDERS.output, values.zone);
const zone = JSON.parse(await readFile(path.join(FOLDERS.output, id, "zone.json"), "utf8")) as {
  name: string;
  bounds: Bounds;
  buildings: Building[];
  roads: { level: number; pts: P[] }[];
};
const gaps: string[] = [];
const search = async (name: string, work: Promise<Photo[]>) => {
  const photos = await work.catch((e: Error) => {
    gaps.push(`${name}: ${e.message}`);
    return [];
  });
  console.log(`- ${name}: ${photos.length} photos`);
  return photos;
};
const photos = [...(await search("Panoramax", panoramax(zone.bounds))), ...(await search("Wikimedia Commons", commons(zone.bounds)))];
const { xmin, xmax, ymin, ymax } = zone.bounds;
const streets = zone.roads.filter((r) => r.level === 0).map((r) => r.pts);
const facades = analyzeFacades(zone.buildings, streets, photos, ([x, y]) => x >= xmin && x <= xmax && y >= ymin && y <= ymax);
const list = references(facades, photos);
const folder = path.join(FOLDERS.surveys, id);
const here = await downloadPhotos(photos, list, folder, gaps);
const page = path.join(FOLDERS.cache, "photos", `${id.replaceAll("/", "_")}.md`);
await mkdir(path.dirname(page), { recursive: true });
await writeFile(page, photoList(zone.name, path.relative(".", folder), list, here));
// Where each photo was taken: `compare` stands on the same spot.
await writeFile(page.replace(/md$/, "json"), JSON.stringify(photos.filter((p) => here.has(p.id))));
const blind = list.filter((r) => !r.seen.length && !r.near.length).length;
console.log(`\n${here.size} photos ready. ${list.length - blind} buildings out of ${list.length} have one. Open: ${path.relative(".", page)}`);
if (blind) console.log(`${blind} buildings without a photo: follow the order of docs/photos.md (map, record, neighbors, region).`);
if (gaps.length) console.log(`\nMissing:\n${gaps.map((g) => `  - ${g}`).join("\n")}`);
if (!photos.length && gaps.length) process.exitCode = 1;
