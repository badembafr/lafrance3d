/**
 * npm run views -- --zone <id> [--time night] "x,z,tx,tz[,aim[,eyes[,angle]]]" ...
 * What one sees from given points, on one picture: from x,z toward tx,tz. `aim` and `eyes` are heights above the ground (2.5 and 1.8 m), `angle` is 74 degrees.
 * Up to twelve views for the price of one start of the game: look at a repair from two sides, along the street, and from across it.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { openGame } from "../game-page.ts";
import { openDistrict } from "./district.ts";
import { BARE, photograph } from "./viewer.ts";

const { values, positionals } = parseArgs({
  options: { zone: { type: "string" }, time: { type: "string", default: "day" } },
  allowPositionals: true,
});
if (!positionals.length) throw new Error('give at least one view: "x,z,tx,tz"');
const VIEW = { width: 750, height: 466 };
const { id } = openDistrict(values.zone);
const { page, close } = await openGame(id, VIEW);
try {
  await page.addStyleTag({ content: BARE });
  const columns = positionals.length > 1 ? 2 : 1;
  const tiles: { input: Buffer; left: number; top: number }[] = [];
  for (const [i, view] of positionals.slice(0, 12).entries()) {
    const [x, z, tx, tz, aim = 2.5, eye = 1.8, angle = 74] = view.split(",").map(Number);
    const { picture } = await photograph(page, { at: [x, z], to: [tx, tz], aim, eye, angle, time: values.time });
    tiles.push({ input: picture, left: (i % columns) * VIEW.width, top: Math.floor(i / columns) * VIEW.height });
  }
  const output = path.resolve("cache/views", `${id.split("/").pop()}.jpg`);
  mkdirSync(path.dirname(output), { recursive: true });
  await sharp({ create: { width: columns * VIEW.width, height: Math.ceil(tiles.length / columns) * VIEW.height, channels: 3, background: "#000" } })
    .composite(tiles)
    .jpeg({ quality: 86 })
    .toFile(output);
  console.log(output);
} finally {
  await close();
}
