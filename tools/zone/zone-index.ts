import { readFileSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/** Rewrites the list of districts, read by the home page and by the pages meant for search engines. */
export async function writeIndex(folder: string) {
  const zones = [];
  for (const file of await readdir(folder, { recursive: true })) {
    if (path.basename(file) !== "zone.json") continue;
    const { id, name, place, bounds: e } = JSON.parse(await readFile(path.join(folder, file), "utf8"));
    // To the nearest kilometer: enough for a dot on the map of France.
    zones.push({ id, name, place, x: Math.round((e.xmin + e.xmax) / 2000), y: Math.round((e.ymin + e.ymax) / 2000) });
  }
  zones.sort((a, b) => a.id.localeCompare(b.id));
  await writeFile(path.join(folder, "index.json"), `${JSON.stringify(zones, null, 2)}\n`);
}

/** The district asked for on the command line: its whole folder, or any part of it ("canal", "villette") when only one matches. The first one by default. */
export function findZone(folder: string, asked?: string): string {
  const ids = (JSON.parse(readFileSync(path.join(folder, "index.json"), "utf8")) as { id: string }[]).map((z) => z.id);
  const exact = ids.filter((id) => id === asked || id.endsWith(`/${asked}`));
  const found = !asked ? ids.slice(0, 1) : exact.length ? exact : ids.filter((id) => id.includes(asked));
  if (found.length === 1) return found[0];
  throw new Error(found.length ? `several districts match "${asked}": ${found.join(", ")}` : `unknown district "${asked}"; known: ${ids.join(", ")}`);
}
