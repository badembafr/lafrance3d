/**
 * npm run temperature [-- --zone <id>]
 * How close each building is to the real one, on a map: warm when it was drawn after a photo, cold when it is a guess.
 * Computed from the files of the district, never typed by hand. It judges the walls only: not the street furniture, nor beauty.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { evidence } from "../zone/evidence.ts";
import { LEVELS } from "../zone/progress.ts";
import { withRecipes } from "../zone/recipes.ts";
import { type District, openDistrict, photosOf, streetAt } from "./district.ts";

/** From the warmest to the coldest. */
export const STATES = [
  { name: "Fenêtres et couleurs d'après photo", color: "#d9432f" },
  { name: "Couleur d'après photo, fenêtres supposées", color: "#f0a03c" },
  { name: "Une photo existe, pas encore utilisée", color: "#f3e08a" },
  { name: "Carte ou voisins, sans photo", color: "#8fc1de" },
  { name: "Rien de connu : supposé", color: "#2f62b5" },
] as const;

export function temperatures({ zone, surveys, levels }: Pick<ReturnType<typeof openDistrict>, "zone" | "surveys" | "levels">) {
  const proofs = evidence(zone.buildings as Parameters<typeof evidence>[0], zone.osm, withRecipes(surveys as Parameters<typeof withRecipes>[0]));
  const meters = new Map<string, number>();
  for (const f of zone.facades) meters.set(f.bat, (meters.get(f.bat) ?? 0) + f.length);
  return zone.buildings
    .filter((b) => meters.has(b.id))
    .map((b) => {
      const proof = proofs.get(b.id)?.proof ?? "assumed";
      const photo = photosOf(zone, b.id).length > 0;
      const state = (levels.get(b.id) ?? 0) >= LEVELS.windows - 8 ? 0 : proof === "seen" ? 1 : photo ? 2 : proof === "assumed" ? 4 : 3;
      return { building: b, state, meters: meters.get(b.id)! };
    });
}

const WIDTH = 900;
const safe = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
function draw(zone: District, found: ReturnType<typeof temperatures>) {
  const { xmin, ymin, xmax, ymax } = zone.bounds;
  const scale = WIDTH / (xmax - xmin);
  const height = Math.round((ymax - ymin) * scale);
  const at = ([x, y]: [number, number]) => `${((x - xmin) * scale).toFixed(1)},${((ymax - y) * scale).toFixed(1)}`;
  const line = (pts: [number, number][]) => `M${pts.map(at).join("L")}`;
  const shape = (polys: [number, number][][][]) => polys.flatMap((p) => p.map((ring) => `${line(ring)}Z`)).join("");
  const known = new Map(found.map((f) => [f.building.id, STATES[f.state].color]));
  const water = (zone as unknown as { water: [number, number][][][] }).water ?? [];
  const whole = found.reduce((t, f) => t + f.meters, 0) || 1;
  const names = new Map<string, [number, number]>();
  for (const r of zone.roads) {
    const middle = r.pts[Math.floor(r.pts.length / 2)];
    if (r.name && !names.has(r.name) && middle[0] > xmin + 25 && middle[0] < xmax - 25 && middle[1] > ymin + 8 && middle[1] < ymax - 8)
      names.set(r.name, middle);
  }
  const legend = STATES.map(({ name, color }, i) => {
    const percent = Math.round((100 * found.filter((f) => f.state === i).reduce((t, f) => t + f.meters, 0)) / whole);
    return `<rect x="24" y="${height + 78 + i * 34}" width="26" height="22" fill="${color}"/><text x="62" y="${height + 95 + i * 34}" font-size="19">${percent}%  ${safe(name)}</text>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height + 268}" font-family="DejaVu Sans, sans-serif" fill="#1d2430">
<rect width="100%" height="100%" fill="#ffffff"/><svg width="${WIDTH}" height="${height}"><rect width="100%" height="100%" fill="#eceae4"/>
${water.map((p) => `<path d="${shape([p])}" fill="#c9dbe2"/>`).join("")}
${zone.roads.map((r) => `<path d="${line(r.pts)}" fill="none" stroke="#fff" stroke-width="${(((r as { width?: number }).width ?? 4) * scale).toFixed(1)}" stroke-linecap="round"/>`).join("")}
${zone.buildings.map((b) => `<path d="${shape(b.polys)}" fill="${known.get(b.id) ?? "#c4c4c4"}" stroke="#fff" stroke-width="1" fill-rule="evenodd"/>`).join("")}
${[...names].map(([n, p]) => `<text x="${at(p).split(",")[0]}" y="${at(p).split(",")[1]}" font-size="14" text-anchor="middle" stroke="#fff" stroke-width="4" paint-order="stroke">${safe(n)}</text>`).join("")}</svg>
<text x="24" y="${height + 42}" font-size="24" font-weight="bold">${safe(zone.name)}</text><text x="24" y="${height + 64}" font-size="15" fill="#5b6472">Part des murs sur rue. Gris : pas de mur sur une rue.</text>${legend}</svg>`;
}

if (process.argv[1]?.endsWith("temperature.ts")) {
  const { values } = parseArgs({ options: { zone: { type: "string" } } });
  const district = openDistrict(values.zone);
  const found = temperatures(district);
  const output = path.resolve("cache/temperature", `${district.id.split("/").slice(1).join("-")}.png`);
  mkdirSync(path.dirname(output), { recursive: true });
  await sharp(Buffer.from(draw(district.zone, found)))
    .png()
    .toFile(output);
  const rank = new Map(district.landmarks.map((l, i) => [l.id, i]));
  const cold = found.filter((f) => f.state >= 3).sort((a, b) => rank.get(a.building.id)! - rank.get(b.building.id)!);
  console.log(`${output}\nphotos to look for first, the most visible buildings without any:`);
  for (const { building, meters } of cold.slice(0, 6)) {
    const mark = district.landmarks[rank.get(building.id)!];
    console.log(
      `  ${building.id}  ${Math.round(meters)} m, ${streetAt(district.zone, mark.center)}, number ${rank.get(building.id)! + 1} for recognition`,
    );
  }
}
