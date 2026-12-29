/**
 * npm run years -- --zone <id> --at x,z [--side 40]
 * The same place on every aerial photo of IGN, the most recent first, with the day of each flight: what was repainted, planted, built or taken away.
 * The sharpest photo comes last: it shows the smallest things, and it has no date. Where two photos disagree, the most recent one is right.
 * Look at them yourself, then measure on the sharpest one only what did not change since.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type { P } from "../zone/geo.ts";
import { throughProxy } from "../zone/sources/cache.ts";
import { aerial, dated, flights } from "./aerial.ts";
import { parseArgs } from "./arguments.ts";
import { openDistrict, streetAt } from "./district.ts";
import { grid } from "./grid.ts";

const { values } = parseArgs({ options: { zone: { type: "string" }, at: { type: "string" }, side: { type: "string", default: "40" } } });
if (!values.at) throw new Error("--at x,z is missing: the place to show, in game coordinates");
throughProxy();
const SIZE = 700;
const COLUMNS = 3;
const { zone } = openDistrict(values.zone);
const [x, z] = values.at.split(",").map(Number) as P;
const side = Number(values.side);
const [X, Y] = [zone.origin.x + x, zone.origin.y - z];
const bounds = { xmin: X - side / 2, xmax: X + side / 2, ymin: Y - side / 2, ymax: Y + side / 2 };

const pictures: { bytes: Buffer; label: string }[] = [];
for await (const flight of flights(bounds, SIZE, SIZE)) pictures.push({ bytes: flight.bytes, label: dated(flight) });
const best = await aerial(bounds, SIZE, SIZE);
if (best.sharp) pictures.push({ bytes: best.bytes, label: "the sharpest, no date" });

const tiles = await Promise.all(
  pictures.map(async ({ bytes, label }, i) => ({
    input: await sharp(bytes)
      .composite([{ input: grid([x, z], side, SIZE, label) }])
      .toBuffer(),
    left: (i % COLUMNS) * (SIZE + 6),
    top: Math.floor(i / COLUMNS) * (SIZE + 6),
  })),
);
const output = path.resolve("cache/years", `${x},${z}.jpg`);
mkdirSync(path.dirname(output), { recursive: true });
const columns = Math.min(COLUMNS, tiles.length);
const rows = Math.ceil(tiles.length / COLUMNS);
await sharp({ create: { width: columns * (SIZE + 6) - 6, height: rows * (SIZE + 6) - 6, channels: 3, background: "#000" } })
  .composite(tiles)
  .jpeg({ quality: 88 })
  .toFile(output);
console.log(`${output}\n${pictures.map((p) => p.label).join(", ")}. ${streetAt(zone, [X, Y])}, ${side} m wide, north up. IGN, Licence Ouverte 2.0.`);
