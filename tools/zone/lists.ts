/**
 * npm run lists
 * Writes again, from the folders themselves, the three lists that every new district changes: the districts, the squares around them, and the page of `zones/`.
 * Two people sent a district the same day? Nobody has to choose between their two lists.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { districtList } from "./progress-page.ts";
import { writeIndex } from "./zone-index.ts";

const ZONES = "public/zones";
const SQUARES = "public/surroundings";

export function writeSquares(folder = SQUARES) {
  const names = readdirSync(folder, { withFileTypes: true }).filter((f) => f.isDirectory());
  const list = names.map((f) => f.name).sort();
  writeFileSync(`${folder}/index.json`, `${JSON.stringify(list)}\n`);
  return list;
}
export async function writeLists() {
  await writeIndex(ZONES);
  writeSquares();
  const districts = (JSON.parse(readFileSync(`${ZONES}/index.json`, "utf8")) as { id: string; name: string; place: string }[]).map((z) => ({
    ...z,
    zone: JSON.parse(readFileSync(`${ZONES}/${z.id}/zone.json`, "utf8")),
    surveys: existsSync(`zones/${z.id}/facades.json`) ? JSON.parse(readFileSync(`zones/${z.id}/facades.json`, "utf8")) : {},
  }));
  writeFileSync("zones/README.md", districtList(districts));
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await writeLists();
