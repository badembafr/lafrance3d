/**
 * npm run views -- --zone <id> [--time night] [--since origin/main] "x,z,tx,tz[,aim[,eyes[,angle]]]" ...
 * What one sees from given points, on one picture: from x,z toward tx,tz. `aim` and `eyes` are heights above the ground (2.5 and 1.8 m), `angle` is 74 degrees.
 * Up to twelve views for the price of one start of the game: look at a repair from two sides, along the street, and from across it.
 * `--since` puts the same view before the change on the left of each one: one start more, whatever the number of views.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { openGame } from "../game-page.ts";
import { openDistrict } from "./district.ts";
import { asItWas } from "./earlier.ts";
import { BARE, photograph } from "./viewer.ts";

// Views come last, after "--", so that a view that begins with a minus sign is not taken for an option.
const given = process.argv.slice(2).filter((word) => word !== "--");
const isView = (word: string) => /^-?[\d.]+,/.test(word);
const { values, positionals } = parseArgs({
  args: [...given.filter((word) => !isView(word)), "--", ...given.filter(isView)],
  options: { zone: { type: "string" }, time: { type: "string", default: "day" }, since: { type: "string" } },
  allowPositionals: true,
});
if (!positionals.length) throw new Error('give at least one view: "x,z,tx,tz"');
const VIEW = { width: 750, height: 466 };
const { id } = openDistrict(values.zone);
const views = positionals.slice(0, 12).map((view) => view.split(",").map(Number));

async function pictures(root?: string) {
  const { page, close } = await openGame(id, VIEW, root);
  try {
    await page.addStyleTag({ content: BARE });
    const taken: Buffer[] = [];
    for (const [x, z, tx, tz, aim = 2.5, eye = 1.8, angle = 74] of views)
      taken.push((await photograph(page, { at: [x, z], to: [tx, tz], aim, eye, angle, time: values.time })).picture);
    return taken;
  } finally {
    await close();
  }
}

const after = await pictures();
const before = values.since ? await asItWas(values.since, pictures) : null;
const shown = before ? after.flatMap((picture, i) => [before[i], picture]) : after;
const columns = shown.length > 1 ? 2 : 1;
const title = before ? 34 : 0;
const words = ["Avant", "Après"].map(
  (s, i) => `<text x="${i * VIEW.width + 12}" y="24" font-family="Arial, sans-serif" font-size="19" fill="#fff">${s}</text>`,
);
const output = path.resolve("cache/views", `${id.split("/").pop()}${before ? "-before-after" : ""}.jpg`);
mkdirSync(path.dirname(output), { recursive: true });
await sharp({
  create: { width: columns * VIEW.width, height: Math.ceil(shown.length / columns) * VIEW.height + title, channels: 3, background: "#14161a" },
})
  .composite([
    ...shown.map((input, i) => ({ input, left: (i % columns) * VIEW.width, top: Math.floor(i / columns) * VIEW.height + title })),
    ...(before
      ? [
          {
            input: Buffer.from(`<svg width="${2 * VIEW.width}" height="${title}" xmlns="http://www.w3.org/2000/svg">${words.join("")}</svg>`),
            left: 0,
            top: 0,
          },
        ]
      : []),
  ])
  .jpeg({ quality: 86 })
  .toFile(output);
console.log(output);
