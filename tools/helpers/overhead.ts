/**
 * npm run overhead -- --zone <id> [--at x,z] [--side 60] [--shadows] [--photo-only]
 * The place and the game, from above, at the same scale and with the same grid: sidewalks, crossings, lines, parking spaces, trees, roofs.
 * First the sharpest photo that covers the place: 5 cm a pixel in most of Greater Paris, enough to read slabs, gates, fences and drains with `--side 30`.
 * It has no date and is often several years old: beside it, the most recent flight. Colors, lines, trees and works are read on that one.
 * Blue: plots of the land registry. Green: our walls that follow them. Red: our walls that follow nothing, probably read from a row of cars or a hedge.
 * `--at` is in game coordinates, as every other tool prints them; without it, in front of the first landmark.
 * `--shadows` lifts what lies in the shade of a building or a tree. `--photo-only` leaves the game out: larger, and a few seconds a picture.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { openGame } from "../game-page.ts";
import { type P, toL93 } from "../zone/geo.ts";
import { throughProxy } from "../zone/sources/cache.ts";
import { wfs } from "../zone/sources/ign.ts";
import { aerial, dated, latest } from "./aerial.ts";
import { parseArgs } from "./arguments.ts";
import { inGame, openDistrict, streetAt } from "./district.ts";
import { grid } from "./grid.ts";
import { boundaries, followed, type Piece, UNLIKELY } from "./property-lines.ts";
import { lookDown } from "./viewer.ts";

const { values } = parseArgs({
  options: {
    zone: { type: "string" },
    at: { type: "string" },
    side: { type: "string", default: "60" },
    shadows: { type: "boolean", default: false },
    "photo-only": { type: "boolean", default: false },
  },
});
throughProxy();
const alone = values["photo-only"];
const SIZE = alone ? 1100 : 800;
const { id, zone, landmarks } = openDistrict(values.zone);
const side = Number(values.side);
const [x, z] = values.at ? (values.at.split(",").map(Number) as P) : inGame(zone, landmarks[0].from);
const center: P = [zone.origin.x + x, zone.origin.y - z];
const half = side / 2;
const bounds = { xmin: center[0] - half, xmax: center[0] + half, ymin: center[1] - half, ymax: center[1] + half };

const photo = await aerial(bounds, SIZE, SIZE);
const cell = Math.round(SIZE / 6);
const real = values.shadows ? await sharp(photo.bytes).clahe({ width: cell, height: cell, maxSlope: 6 }).toBuffer() : photo.bytes;

const around = { xmin: bounds.xmin - 20, xmax: bounds.xmax + 20, ymin: bounds.ymin - 20, ymax: bounds.ymax + 20 };
const plots = boundaries(await wfs("CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle", around), ([lon, lat]) => {
  const [X, Y] = toL93(lon, lat);
  return [X - zone.origin.x, zone.origin.y - Y];
});

let game: Buffer | null = null;
let here: { wall: Piece; unlikely: boolean }[] = [];
if (!alone) {
  const { page, close } = await openGame(id, { width: SIZE, height: SIZE });
  try {
    game = await lookDown(page, [x, z], side);
    // biome-ignore lint/suspicious/noExplicitAny: the session is only exposed to tests
    const walls: Piece[] = await page.evaluate(() => (window as any).lafrance3d.scenery.city.lowWalls);
    here = walls
      .filter(([a, b, c, d]) => Math.abs((a + c) / 2 - x) < half && Math.abs((b + d) / 2 - z) < half)
      .map((wall) => ({ wall, unlikely: followed(wall, plots) < UNLIKELY }));
  } finally {
    await close();
  }
}

const px = (v: number) => Math.round((v / side) * SIZE);
const at = ([a, b, c, d]: Piece) => `M${px(a - x + half)} ${px(b - z + half)}L${px(c - x + half)} ${px(d - z + half)}`;
const lines = `<g fill="none"><path d="${plots.map(at).join("")}" stroke="#00d5ff" stroke-width="1.5"/>${here
  .map(({ wall, unlikely }) => `<path d="${at(wall)}" stroke="${unlikely ? "#ff2a2a" : "#35ff5a"}" stroke-width="5" stroke-opacity=".85"/>`)
  .join("")}</g>`;
const recent = await latest(bounds, SIZE, SIZE);
const views = [
  { bytes: real, label: photo.sharp ? "sharpest photo, no date" : "photo" },
  ...(recent ? [{ bytes: recent.bytes, label: `photo of ${dated(recent)}` }] : []),
  ...(game ? [{ bytes: game, label: "the game" }] : []),
];
const output = path.resolve("cache/overhead", `${x},${z}${alone ? "-photo" : ""}.jpg`);
mkdirSync(path.dirname(output), { recursive: true });
const pictures = await Promise.all(
  views.map(({ bytes, label }) =>
    sharp(bytes)
      .composite([{ input: grid([x, z], side, SIZE, label, lines) }])
      .png()
      .toBuffer(),
  ),
);
await sharp({ create: { width: SIZE * pictures.length + 8 * (pictures.length - 1), height: SIZE, channels: 3, background: "#000" } })
  .composite(pictures.map((input, k) => ({ input, left: k * (SIZE + 8), top: 0 })))
  .jpeg({ quality: 88 })
  .toFile(output);
console.log(
  `${output}\n${views.map((v) => v.label).join(" | ")}. IGN, ${photo.grain} a pixel for the first one, asked on ${photo.date.slice(0, 10)}. The game is drawn without trees nor people. ${streetAt(zone, center)}, ${side} m wide, north up.\nWhere the two photos disagree, the dated one is right: \`npm run years\` shows every flight.`,
);
for (const { wall, unlikely } of here)
  if (unlikely)
    console.log(
      `unlikely wall from ${wall.slice(0, 2).join(",")} to ${wall.slice(2, 4).join(",")}, ${wall[4]} m high: look at a photo before keeping it`,
    );
