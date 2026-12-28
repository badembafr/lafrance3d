/**
 * Short report on a district: what is good, what is missing, what to improve first. Twenty lines to read instead of megabytes of data.
 * It also writes zones/<id>/PROGRESS.md and the list of districts, zones/README.md.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { evidence, proofShares } from "./evidence.ts";
import { type Detailed, progressOf, type Surveys } from "./progress.ts";
import { districtList, progressPage } from "./progress-page.ts";
import { withRecipes } from "./recipes.ts";
import { findZone } from "./zone-index.ts";

interface Report extends Detailed {
  id: string;
  name: string;
  place: string;
  bounds: { xmin: number; ymin: number; xmax: number; ymax: number };
  summary: { buildings: number; withoutHeightNorLidar: number; meters: Record<"good" | "partial" | "none", number> };
  gaps: string[];
}

const { values } = parseArgs({ options: { zone: { type: "string" } } });
const root = "public/zones";
const id = findZone(root, values.zone);
const read = <T>(file: string, otherwise: T): T => (existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as T) : otherwise);
const load = (id: string) => ({
  zone: read<Report>(`${root}/${id}/zone.json`, null as never),
  surveys: read<Surveys>(`zones/${id}/facades.json`, {}),
});

const { zone, surveys } = load(id);
const folder = `zones/${id}`;
writeFileSync(`${folder}/PROGRESS.md`, progressPage(zone, surveys));
const all = read<{ id: string; name: string; place: string }[]>(`${root}/index.json`, []);
writeFileSync("zones/README.md", districtList(all.map((z) => ({ ...z, ...load(z.id) }))));

const files = readdirSync(`${root}/${id}`).map((f) => ({ name: f, size: statSync(path.join(root, id, f)).size }));
const weight = files.reduce((t, f) => t + f.size, 0) / 1e6;
const heaviest = files
  .sort((a, b) => b.size - a.size)
  .slice(0, 3)
  .map((f) => `${f.name} ${(f.size / 1e6).toFixed(2)}`);
const { bounds: e, summary: s } = zone;
const total = s.meters.good + s.meters.partial + s.meters.none || 1;
const seen = Math.round((100 * (s.meters.good + s.meters.partial)) / total);
const { done, toGoal, tasks } = progressOf(zone, surveys);

const found = evidence(zone.buildings, zone.osm, withRecipes(surveys as Parameters<typeof withRecipes>[0]));
/** Longest fronts that rest on no fact at all: the only ones where a guess is allowed. */
const guessed = new Map<string, number>();
for (const f of zone.facades) if (found.get(f.bat)?.proof === "assumed") guessed.set(f.bat, (guessed.get(f.bat) ?? 0) + f.length);
const blind = [...guessed].sort((a, b) => b[1] - a[1]).slice(0, 3);

const next: string[] = [];
if (!existsSync(`${folder}/FIDELITY.md`)) next.push(`write ${folder}/FIDELITY.md: measured, deduced, made up`);
if (zone.gaps.length) next.push(`missing data: ${zone.gaps.join("; ")}`);
if (!existsSync(`${folder}/structures.json`))
  next.push(`add what makes the place recognizable in ${folder}/structures.json: square, stairs, walls, fountain`);
for (const t of tasks.slice(0, 3)) next.push(`${t.where}: ${t.building}, ${Math.round(t.meters)} m of walls, ${t.from}% to ${t.to}%`);
if (blind.length)
  next.push(
    `nothing is known about ${guessed.size} buildings, the longest being ${blind.map(([b]) => b).join(", ")}: npm run photos, then docs/photos.md`,
  );
if (s.withoutHeightNorLidar) next.push(`${s.withoutHeightNorLidar} buildings have no height and are not drawn`);
if (weight > 9) next.push(`lighten the district: ${weight.toFixed(1)} MB, limit 12`);
next.push("look at it: npm run look, then compare with docs/quality.md");

console.log(`${zone.name}, ${zone.place} [${id}]
size       ${Math.round(e.xmax - e.xmin)} x ${Math.round(e.ymax - e.ymin)} m, ${s.buildings} buildings
weight     ${weight.toFixed(1)} MB (${heaviest.join(", ")})
photos     ${seen}% of the walls seen on free photos (${s.meters.good} m well, ${s.meters.partial} m in part, ${s.meters.none} m never)
walls      ${proofShares(zone.facades, found)
  .map((p) => `${p.percent}% ${p.proof}`)
  .join(", ")}
detail     ${done}%, ${toGoal}% of what is worth doing; the whole list is in ${folder}/PROGRESS.md

next, most visible first
${next.map((n, i) => `${i + 1}. ${n}`).join("\n")}

Finish with its grade, in the language of the person:
« ${zone.name} : ${toGoal}/100. ${Math.round(proofShares(zone.facades, found).find((p) => p.proof === "seen")?.percent ?? 0)} % des façades ont leur vraie couleur, vue sur une photo.${
  tasks[0] ? ` Ce qui manque le plus : ${tasks[0].where.replace(", near ", ", vers ")}.` : ""
} »`);
