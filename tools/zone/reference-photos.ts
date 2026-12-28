import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { dist, type P } from "./geo.ts";
import { type Facade, space } from "./photo-coverage.ts";
import { type Photo, photoImage } from "./sources/panoramax.ts";

export const fileOf = (p: Photo) => `${p.date || "undated"}_${p.id.startsWith("commons-") ? p.id : p.id.slice(0, 8)}.jpg`;

/** Buildings listed, the longest street fronts first: nobody opens photos for the others. */
const BUILDINGS = 40;
const NEAR = 60;
/** After so many refusals, a photo service is left alone until the next run. */
const TIRED = 2;

export interface Reference {
  bat: string;
  /** Street length of the building, in meters. */
  length: number;
  /** Photos that face one of its walls, the best first. */
  seen: Photo[];
  /** Photos taken nearby, direction unknown. */
  near: Photo[];
}

/** For each building, the photos to open before choosing its colors, the longest street fronts first. */
export function references(facades: Facade[], photos: Photo[]): Reference[] {
  const byId = new Map(photos.map((p) => [p.id, p]));
  const undirected = photos.filter((p) => p.id.startsWith("commons-"));
  const buildings = new Map<string, Facade[]>();
  for (const f of facades) buildings.set(f.bat, [...(buildings.get(f.bat) ?? []), f]);
  return [...buildings]
    .map(([bat, walls]) => {
      const seen = walls
        .flatMap((w) => w.photos.map((q) => ({ photo: byId.get(q.id), meters: q.part * w.length })))
        .sort((a, b) => b.meters - a.meters);
      const gap = (p: Photo) => Math.min(...walls.map((w) => dist(p.p, [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2] as P)));
      return {
        bat,
        length: Math.round(walls.reduce((t, w) => t + w.length * w.street, 0)),
        seen: [...new Set(seen.flatMap((s) => (s.photo ? [s.photo] : [])))].slice(0, 3),
        near: undirected
          .map((photo) => ({ photo, d: gap(photo) }))
          .filter((x) => x.d < NEAR)
          .sort((a, b) => a.d - b.d)
          .slice(0, 3)
          .map((x) => x.photo),
      };
    })
    .sort((a, b) => b.length - a.length);
}

const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
const COLUMNS = ["file", "url", "author", "licence", "date", "angle"];

/** Downloads the photos to look at and credits each of them in sources.csv. What is already listed there stays. */
export async function downloadPhotos(photos: Photo[], list: Reference[], folder: string, gaps: string[]) {
  const chosen = new Set(
    space(
      photos.filter((p) => !p.id.startsWith("commons-")),
      30,
    ),
  );
  for (const p of photos) if (p.id.startsWith("commons-")) chosen.add(p);
  for (const r of list.slice(0, BUILDINGS)) for (const p of r.seen.slice(0, 2)) chosen.add(p);
  await mkdir(folder, { recursive: true });
  const credits = path.join(folder, "sources.csv");
  const lines = existsSync(credits) ? (await readFile(credits, "utf8")).trim().split("\n") : [COLUMNS.map(cell).join(",")];
  const columns = lines[0].split(",").map((c) => c.replace(/"/g, "").trim());
  const listed = lines.join("\n");
  const here = new Set<string>();
  const tired = new Map<string, number>();
  let left = 0;
  for (const p of [...chosen].sort((a, b) => a.id.localeCompare(b.id))) {
    const host = new URL(p.image).host;
    const file = path.join(folder, fileOf(p));
    if (!existsSync(file) && (tired.get(host) ?? 0) >= TIRED) {
      left++;
      continue;
    }
    try {
      if (!existsSync(file)) await writeFile(file, await photoImage(p));
      here.add(p.id);
      const values: Record<string, string> = { file: fileOf(p), url: p.page, author: p.author, license: p.licence, licence: p.licence, date: p.date };
      if (p.fov) values.angle = p.fov >= 360 ? "360°" : `${p.az}°`;
      if (!listed.includes(cell(p.page))) lines.push(columns.map((c) => cell(values[c] ?? "")).join(","));
    } catch (e) {
      gaps.push(`photo ${p.id}: ${(e as Error).message}`);
      tired.set(host, (tired.get(host) ?? 0) + 1);
    }
  }
  if (left) gaps.push(`${left} more photos: the service asks to wait, run the same command again in an hour`);
  await writeFile(credits, `${lines.join("\n")}\n`);
  return here;
}

/** What to open, building by building. Written in the cache: it is a working list, not a survey. */
export function photoList(name: string, folder: string, list: Reference[], here: Set<string>) {
  const names = (photos: Photo[]) =>
    photos
      .filter((p) => here.has(p.id))
      .map((p) => `\`${fileOf(p)}\``)
      .join(", ") || "-";
  return `# Photos to look at - ${name}

In \`${folder}\`. Open the photos of a building before choosing its colors in \`facades.json\`, and write the file you used in its \`note\`.
"Nearby" photos do not say which way they look: check that it really is this building.

| Building | Street front | Facing it | Nearby |
|---|---|---|---|
${list
  .slice(0, BUILDINGS)
  .map((r) => `| ${r.bat} | ${r.length} m | ${names(r.seen)} | ${names(r.near)} |`)
  .join("\n")}
`;
}
