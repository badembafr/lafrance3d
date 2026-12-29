/**
 * npm run drive -- --zone <id>
 * Drives through every street: what blocks a car, holes, missing road, and what each view costs to draw.
 * It also keeps twelve views without any name on one picture: show it to someone who knows the place.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { openGame } from "../game-page.ts";
import { curbside } from "./curbside.ts";
import { inGame, openDistrict } from "./district.ts";
import { viewpoints } from "./landmarks.ts";
import { nonsense } from "./nonsense.ts";
import { misplacedIn, waters } from "./placed.ts";
import { cross, summary, sunkDoors } from "./roadworthy.ts";
import { streetLife } from "./street-life.ts";
import { BARE, photograph } from "./viewer.ts";

const { values } = parseArgs({ options: { zone: { type: "string" } } });
const { id, zone } = openDistrict(values.zone);
const VIEW = { width: 480, height: 270 };
const BUDGET = { calls: 900, triangles: 6e6 };
const VIEWS = 12;

const { page, errors, close } = await openGame(id, VIEW, undefined, false);
try {
  const defects = await cross(page);
  console.log(summary(defects));
  const { doors, wrong: sunk } = await sunkDoors(page);
  if (sunk.length)
    console.log(
      `sunk doors    ${sunk.length} of ${doors}: ${sunk
        .slice(0, 6)
        .map((s) => `${Math.abs(s.depth).toFixed(1)} m ${s.depth > 0 ? "of earth" : "of air"} at ${s.x},${s.z}`)
        .join("; ")}${sunk.length > 6 ? "; ..." : ""}`,
    );
  const { found } = await nonsense(page, waters(zone));
  const lost = [
    ...misplacedIn(id, zone)
      .filter((m) => m.what === "over the water")
      .map((m) => ({ ...m, more: "" })),
    ...found,
  ];
  const { found: astray } = await curbside(page);
  for (const { what, x, z } of astray) console.log(`curbside      ${what} at ${x},${z}`);
  for (const { what, x, z, more } of lost) console.log(`nonsense      ${what} at ${x},${z}${more ? ` (${more})` : ""}`);
  const life = await streetLife(page);
  console.log(
    `street life   farthest step aside ${life.farthest} m, ${life.strays} strays, ${life.onTracks} s on the tracks, up to ${life.packed} people packed together`,
  );
  for (const { x, z, seconds } of life.stopped) console.log(`street life   a car stopped ${seconds} s for no light at ${x},${z}`);
  for (const { x, z } of life.vanished) console.log(`street life   a car vanished in plain sight at ${x},${z}`);
  await page.addStyleTag({ content: BARE });
  const stops = viewpoints(zone, 5);
  const pictures: Buffer[] = [];
  const key: string[] = [];
  let worst = { calls: 0, triangles: 0, at: "" };
  for (let i = 0; i < VIEWS; i++) {
    const { p, along, name } = stops[Math.floor(((i + 0.5) * stops.length) / VIEWS)];
    const at = inGame(zone, p);
    const shot = await photograph(page, { at, to: inGame(zone, [p[0] + along[0] * 30, p[1] + along[1] * 30]), aim: 3 });
    pictures.push(shot.picture);
    key.push(`${i + 1}. ${name ?? "unnamed street"} (${at.join(", ")})`);
    if (shot.calls > worst.calls) worst = { calls: shot.calls, triangles: shot.triangles, at: at.join(", ") };
  }
  const over = worst.calls > BUDGET.calls || worst.triangles > BUDGET.triangles ? "  OVER BUDGET" : "";
  console.log(`heaviest view: ${worst.calls} draw calls, ${(worst.triangles / 1e6).toFixed(2)} M triangles at ${worst.at}${over}`);
  const output = path.resolve("cache/drive", `${id.split("/").slice(1).join("-")}.jpg`);
  mkdirSync(path.dirname(output), { recursive: true });
  await sharp({ create: { width: VIEW.width * 4, height: VIEW.height * 3, channels: 3, background: "#000" } })
    .composite(pictures.map((input, i) => ({ input, left: (i % 4) * VIEW.width, top: Math.floor(i / 4) * VIEW.height })))
    .jpeg({ quality: 84 })
    .toFile(output);
  writeFileSync(output.replace(/jpg$/, "txt"), `${key.join("\n")}\n`);
  console.log(`${output}\nWithout names on purpose: the answers are in the .txt beside it.`);
  if (errors.length) console.error([...new Set(errors)].slice(0, 3).join("\n"));
  process.exitCode = defects.length || sunk.length || lost.length || astray.length || errors.length ? 1 : 0;
} finally {
  await close();
}
