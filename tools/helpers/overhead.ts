/**
 * npm run overhead -- --zone <id> [--at x,z] [--side 60] [--shadows] [--photo-only]
 * The aerial photo and the game, from above, at the same scale and with the same grid: sidewalks, crossings, lines, parking spaces, trees, roofs.
 * The photo is the sharpest one that covers the place: 5 cm a pixel in most of Greater Paris, enough to read slabs, gates, fences and drains with `--side 30`.
 * Blue: plots of the land registry. Green: our walls that follow them. Red: our walls that follow nothing, probably read from a row of cars or a hedge.
 * `--at` is in game coordinates, as every other tool prints them; without it, in front of the first landmark.
 * `--shadows` lifts what lies in the shade of a building or a tree. `--photo-only` leaves the game out: larger, and two seconds a picture.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { openGame } from "../game-page.ts";
import { RASTER_LAYERS } from "../zone/config.ts";
import { type P, toL93 } from "../zone/geo.ts";
import { download, throughProxy } from "../zone/sources/cache.ts";
import { mapUrl, wfs } from "../zone/sources/ign.ts";
import { inGame, openDistrict, streetAt } from "./district.ts";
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
const SIZE = alone ? 1600 : 900;
const { id, zone, landmarks } = openDistrict(values.zone);
const side = Number(values.side);
const [x, z] = values.at ? (values.at.split(",").map(Number) as P) : inGame(zone, landmarks[0].from);
const center: P = [zone.origin.x + x, zone.origin.y - z];
const half = side / 2;
const bounds = { xmin: center[0] - half, xmax: center[0] + half, ymin: center[1] - half, ymax: center[1] + half };

const aerial = (layer: string) => download(mapUrl(layer, bounds, SIZE, SIZE, "image/jpeg"), { source: "overhead", ext: "jpg", type: /jpe?g/ });
/** Where the sharpest photo has nothing, the service answers one flat color. */
const blank = async (picture: Buffer) => (await sharp(picture).stats()).channels.every((c) => c.stdev < 2);
let photo = await aerial(RASTER_LAYERS.sharp);
let grain = "5 to 10 cm";
if (await blank(photo.bytes)) [photo, grain] = [await aerial(RASTER_LAYERS.ortho), "20 cm"];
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
const step = side <= 24 ? 2 : side <= 40 ? 5 : side <= 80 ? 10 : 20;
const along = (c: number) =>
  Array.from({ length: Math.floor((c + half) / step) - Math.ceil((c - half) / step) + 1 }, (_, k) => (Math.ceil((c - half) / step) + k) * step);
const at = ([a, b, c, d]: Piece) => `M${px(a - x + half)} ${px(b - z + half)}L${px(c - x + half)} ${px(d - z + half)}`;
const grid = Buffer.from(
  `<svg width="${SIZE}" height="${SIZE}" xmlns="http://www.w3.org/2000/svg">
<g stroke="#ffe600" stroke-opacity=".45" fill="none">${along(x).map((v) => `<path d="M${px(v - x + half)} 0V${SIZE}"/>`)}${along(z).map((v) => `<path d="M0 ${px(v - z + half)}H${SIZE}"/>`)}</g>
<g fill="none"><path d="${plots.map(at).join("")}" stroke="#00d5ff" stroke-width="1.5"/>${here.map(({ wall, unlikely }) => `<path d="${at(wall)}" stroke="${unlikely ? "#ff2a2a" : "#35ff5a"}" stroke-width="5" stroke-opacity=".85"/>`).join("")}</g>
<g fill="#ffe600" stroke="#000" stroke-width="3" paint-order="stroke" font-family="sans-serif" font-size="13">${along(x)
    .map((v) => `<text x="${px(v - x + half) + 3}" y="13">${v}</text>`)
    .join("")}${along(z)
    .map((v) => `<text x="3" y="${px(v - z + half) - 3}">${v}</text>`)
    .join("")}</g></svg>`,
);
const output = path.resolve("cache/overhead", `${x},${z}${alone ? "-photo" : ""}.jpg`);
mkdirSync(path.dirname(output), { recursive: true });
const pictures = await Promise.all(
  [real, ...(game ? [game] : [])].map((b) =>
    sharp(b)
      .composite([{ input: grid }])
      .png()
      .toBuffer(),
  ),
);
await sharp({ create: { width: SIZE * pictures.length + 8 * (pictures.length - 1), height: SIZE, channels: 3, background: "#000" } })
  .composite(pictures.map((input, k) => ({ input, left: k * (SIZE + 8), top: 0 })))
  .jpeg({ quality: 88 })
  .toFile(output);
console.log(
  `${output}\n${alone ? "aerial photo" : "left: aerial photo"} (IGN, ${grain} a pixel), asked on ${photo.date.slice(0, 10)}${alone ? "" : "; right: the game, without trees nor people"}. ${streetAt(zone, center)}, ${side} m wide, north up.`,
);
for (const { wall, unlikely } of here)
  if (unlikely)
    console.log(
      `unlikely wall from ${wall.slice(0, 2).join(",")} to ${wall.slice(2, 4).join(",")}, ${wall[4]} m high: look at a photo before keeping it`,
    );
