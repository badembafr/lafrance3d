import { readFileSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Bounds } from "./geo.ts";

/** Two rectangles share a side, or a part of one, without overlapping. */
export function touching(a: Bounds, b: Bounds) {
  const [w, h] = [Math.min(a.xmax, b.xmax) - Math.max(a.xmin, b.xmin), Math.min(a.ymax, b.ymax) - Math.max(a.ymin, b.ymin)];
  return (w === 0 && h > 0) || (h === 0 && w > 0);
}

/** Rewrites the list of districts, read by the home page and by the pages meant for search engines. */
export async function writeIndex(folder: string) {
  const zones: { entry: { id: string; name: string; place: string; x: number; y: number }; chain: string; frame: number[] }[] = [];
  for (const file of await readdir(folder, { recursive: true })) {
    if (path.basename(file) !== "zone.json") continue;
    const { id, name, place, bounds: e, origin: o, chain } = JSON.parse(await readFile(path.join(folder, file), "utf8"));
    // To the nearest kilometer: enough for a dot on the map of France.
    const entry = { id, name, place, x: Math.round((e.xmin + e.xmax) / 2000), y: Math.round((e.ymin + e.ymax) / 2000) };
    zones.push({ entry, chain: chain ?? id, frame: [e.xmin - o.x, o.y - e.ymax, e.xmax - o.x, o.y - e.ymin] });
  }
  zones.sort((a, b) => a.entry.id.localeCompare(b.entry.id));
  // Joined districts share one origin: the game goes from one to the other, and needs to know where each of them lies.
  const list = zones.map(({ entry, chain, frame }) => (zones.filter((z) => z.chain === chain).length > 1 ? { ...entry, chain, frame } : entry));
  await writeFile(path.join(folder, "index.json"), `${JSON.stringify(list, null, 2)}\n`);
}

/** Rectangles of the districts that share this origin, on the map of France. */
export const boundsOfAll = (folder: string, { x, y }: { x: number; y: number }): Bounds[] =>
  (JSON.parse(readFileSync(path.join(folder, "index.json"), "utf8")) as { frame?: number[] }[]).flatMap(({ frame }) =>
    frame ? [{ xmin: x + frame[0], ymin: y - frame[3], xmax: x + frame[2], ymax: y - frame[1] }] : [],
  );

/** The district asked for on the command line: its whole folder, or any part of it ("canal", "villette") when only one matches. The first one by default. */
export function findZone(folder: string, asked?: string): string {
  const ids = (JSON.parse(readFileSync(path.join(folder, "index.json"), "utf8")) as { id: string }[]).map((z) => z.id);
  const exact = ids.filter((id) => id === asked || id.endsWith(`/${asked}`));
  const found = !asked ? ids.slice(0, 1) : exact.length ? exact : ids.filter((id) => id.includes(asked));
  if (found.length === 1) return found[0];
  throw new Error(found.length ? `several districts match "${asked}": ${found.join(", ")}` : `unknown district "${asked}"; known: ${ids.join(", ")}`);
}
