/**
 * npm run overhead -- --zone <id> [--at x,z] [--side 60]
 * The aerial photo and the game, from above, at the same scale and with the same grid: sidewalks, crossings, lines, parking spaces, trees, roofs.
 * Blue: plots of the land registry. Green: our walls that follow them. Red: our walls that follow nothing, probably read from a row of cars or a hedge.
 * `--at` is in game coordinates, as every other tool prints them; without it, in front of the first landmark.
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

const { values } = parseArgs({ options: { zone: { type: "string" }, at: { type: "string" }, side: { type: "string", default: "60" } } });
throughProxy();
const SIZE = 900;
const { id, zone, landmarks } = openDistrict(values.zone);
const side = Number(values.side);
const [x, z] = values.at ? (values.at.split(",").map(Number) as P) : inGame(zone, landmarks[0].from);
const center: P = [zone.origin.x + x, zone.origin.y - z];
const half = side / 2;
const bounds = { xmin: center[0] - half, xmax: center[0] + half, ymin: center[1] - half, ymax: center[1] + half };

const { bytes, date } = await download(mapUrl(RASTER_LAYERS.ortho, bounds, SIZE, SIZE, "image/jpeg"), {
  source: "overhead",
  ext: "jpg",
  type: /jpe?g/,
});
const around = { xmin: bounds.xmin - 20, xmax: bounds.xmax + 20, ymin: bounds.ymin - 20, ymax: bounds.ymax + 20 };
const plots = boundaries(await wfs("CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle", around), ([lon, lat]) => {
  const [X, Y] = toL93(lon, lat);
  return [X - zone.origin.x, zone.origin.y - Y];
});
const { page, close } = await openGame(id, { width: SIZE, height: SIZE });
try {
  const picture = await lookDown(page, [x, z], side);
  // biome-ignore lint/suspicious/noExplicitAny: the session is only exposed to tests
  const walls: Piece[] = await page.evaluate(() => (window as any).lafrance3d.scenery.city.lowWalls);
  const here = walls
    .filter(([a, b, c, d]) => Math.abs((a + c) / 2 - x) < half && Math.abs((b + d) / 2 - z) < half)
    .map((wall) => ({ wall, unlikely: followed(wall, plots) < UNLIKELY }));
  const step = side <= 80 ? 10 : 20;
  const lines: string[] = [];
  for (let k = Math.ceil((x - half) / step) * step; k < x + half; k += step) {
    const px = ((k - x + half) / side) * SIZE;
    lines.push(`<path d="M${px} 0V${SIZE}"/><text x="${px + 3}" y="13">${k}</text>`);
  }
  for (let k = Math.ceil((z - half) / step) * step; k < z + half; k += step) {
    const py = ((k - z + half) / side) * SIZE;
    lines.push(`<path d="M0 ${py}H${SIZE}"/><text x="3" y="${py - 3}">${k}</text>`);
  }
  const at = ([a, b, c, d]: Piece) => {
    const [x1, y1, x2, y2] = [a - x + half, b - z + half, c - x + half, d - z + half].map((v) => Math.round((v / side) * SIZE));
    return `M${x1} ${y1}L${x2} ${y2}`;
  };
  const drawn = [
    `<path d="${plots.map(at).join("")}" stroke="#00d5ff" stroke-width="1.5"/>`,
    ...here.map(({ wall, unlikely }) => `<path d="${at(wall)}" stroke="${unlikely ? "#ff2a2a" : "#35ff5a"}" stroke-width="5" stroke-opacity=".85"/>`),
  ].join("");
  const grid = Buffer.from(
    `<svg width="${SIZE}" height="${SIZE}" xmlns="http://www.w3.org/2000/svg"><g stroke="#ffe600" stroke-opacity=".45" fill="none">${lines.join("").replaceAll(/<text.*?<\/text>/g, "")}</g><g fill="none">${drawn}</g><g fill="#ffe600" font-family="sans-serif" font-size="13">${
      lines
        .join("")
        .match(/<text.*?<\/text>/g)
        ?.join("") ?? ""
    }</g></svg>`,
  );
  const output = path.resolve("cache/overhead", `${x},${z}.jpg`);
  mkdirSync(path.dirname(output), { recursive: true });
  const [real, game] = await Promise.all(
    [bytes, picture].map((b) =>
      sharp(b)
        .composite([{ input: grid }])
        .png()
        .toBuffer(),
    ),
  );
  await sharp({ create: { width: SIZE * 2 + 8, height: SIZE, channels: 3, background: "#000" } })
    .composite([
      { input: real, left: 0, top: 0 },
      { input: game, left: SIZE + 8, top: 0 },
    ])
    .jpeg({ quality: 86 })
    .toFile(output);
  console.log(
    `${output}\nleft: aerial photo (IGN), asked on ${date.slice(0, 10)}; right: the game, without trees nor people. ${streetAt(zone, center)}, ${side} m wide, north up.`,
  );
  for (const { wall, unlikely } of here)
    if (unlikely)
      console.log(
        `unlikely wall from ${wall.slice(0, 2).join(",")} to ${wall.slice(2, 4).join(",")}, ${wall[4]} m high: look at a photo before keeping it`,
      );
} finally {
  await close();
}
