/**
 * npm run before-after -- --zone <id> --at x,z [--toward x,z] [--since main] [--photo file.jpg --credit "author, license"] [--side 26]
 * npm run before-after -- --share cache/before-after/<name>.jpg
 * One picture for a pull request, or to judge a repair: the real place, the game before the change, the game after it. From above first, then from the street with `--toward`.
 * The real place is the aerial photo of IGN, which shows nobody. A photo of the street needs its credit, and nobody recognizable on it: blur faces and plates first.
 * The picture holds no name of a person, no coordinates, no house number and no hidden data. Show it to the person; only after their yes, `--share` puts it online
 * on the branch `pictures` of their own fork and prints the line to paste in the pull request.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { openGame } from "../game-page.ts";
import type { P } from "../zone/geo.ts";
import { slugify } from "../zone/naming.ts";
import { throughProxy } from "../zone/sources/cache.ts";
import { aerial } from "./aerial.ts";
import { openDistrict, streetAt } from "./district.ts";
import { share } from "./share-picture.ts";
import { BARE, lookDown, photograph } from "./viewer.ts";

const { values } = parseArgs({
  options: {
    zone: { type: "string" },
    at: { type: "string" },
    toward: { type: "string" },
    since: { type: "string", default: "origin/main" },
    photo: { type: "string" },
    credit: { type: "string" },
    side: { type: "string", default: "26" },
    share: { type: "string" },
  },
});
const FOLDER = path.resolve("cache/before-after");
if (values.share) {
  if (path.dirname(path.resolve(values.share)) !== FOLDER) throw new Error("only a picture drawn by this tool is shared");
  const address = await share(path.resolve(values.share));
  console.log(`Paste this in the pull request:\n\n![Réalité, avant, après](${address})`);
  process.exit();
}
if (!values.at) throw new Error("--at x,z is missing: the place to show, in game coordinates");
if (values.photo && !values.credit) throw new Error('--credit "author, license" is missing: no photo without its author');

const PANEL = { width: 620, height: 400 };
const TITLE = 34;
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
const point = (v: string) => v.split(",").map(Number) as P;
throughProxy();
const { id, zone } = openDistrict(values.zone);
const [at, toward] = [point(values.at), values.toward && point(values.toward)];
const side = Number(values.side);

/** The same views of the district, from the files of a folder. */
async function views(root?: string) {
  const { page, close } = await openGame(id, PANEL, root);
  try {
    await page.addStyleTag({ content: BARE });
    const street = toward && (await photograph(page, { at, to: toward, eye: 1.8, aim: 1.6, angle: 74 })).picture;
    return { above: await lookDown(page, at, side), street };
  } finally {
    await close();
  }
}
/** The project as it was: a second copy of its files, removed afterwards. */
async function before() {
  const commit = git("merge-base", "HEAD", values.since!);
  const copy = path.resolve("cache/before", commit.slice(0, 12));
  if (!existsSync(copy)) git("worktree", "add", "--detach", "--force", copy, commit);
  if (!existsSync(path.join(copy, "node_modules"))) symlinkSync(path.resolve("node_modules"), path.join(copy, "node_modules"), "junction");
  try {
    return await views(copy);
  } finally {
    rmSync(path.join(copy, "node_modules"), { force: true });
    git("worktree", "remove", "--force", copy);
  }
}

const after = await views();
const old = await before();
const [X, Y] = [zone.origin.x + at[0], zone.origin.y - at[1]];
const wide = (side * PANEL.width) / PANEL.height;
const sky = await aerial({ xmin: X - wide / 2, xmax: X + wide / 2, ymin: Y - side / 2, ymax: Y + side / 2 }, PANEL.width, PANEL.height);
const fit = (input: Buffer | string) => sharp(input).rotate().resize(PANEL.width, PANEL.height, { fit: "cover" }).toBuffer();
/** Without a photo of the street, the aerial one again, closer, a little ahead of the eyes. */
async function closer(to: P) {
  const far = Math.hypot(to[0] - at[0], to[1] - at[1]) || 1;
  const [x, y] = [X + ((to[0] - at[0]) / far) * 8, Y - ((to[1] - at[1]) / far) * 8];
  const [w, h] = [11, (11 * PANEL.height) / PANEL.width];
  return (await aerial({ xmin: x - w, xmax: x + w, ymin: y - h, ymax: y + h }, PANEL.width, PANEL.height)).bytes;
}
const rows = [[await fit(sky.bytes), await fit(old.above), await fit(after.above)]];
if (toward) rows.push([await fit(values.photo ?? (await closer(toward))), await fit(old.street as Buffer), await fit(after.street as Buffer)]);

const name = streetAt(zone, [X, Y]);
const width = PANEL.width * 3;
const height = TITLE * 2 + PANEL.height * rows.length;
const safe = (s: string) => s.replace(/[&<>"]/g, "");
const text = (x: number, y: number, s: string, size = 19) =>
  `<text x="${x}" y="${y}" font-family="Arial, sans-serif" font-size="${size}" fill="#fff">${safe(s)}</text>`;
const words = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">${["Réalité", "Avant", "Après"]
  .map((s, i) => text(i * PANEL.width + 12, 24, s))
  .join(
    "",
  )}${toward && !values.photo ? text(12, TITLE + PANEL.height + 30, "Aucune photo libre de la rue : le même endroit, de plus près.", 16) : ""}${text(
  12,
  height - 11,
  `${name}, ${zone.place ?? zone.name}. Photo aérienne : IGN, Licence Ouverte 2.0.${values.credit ? ` Photo de la rue : ${values.credit}.` : ""}`,
  15,
)}</svg>`;
mkdirSync(FOLDER, { recursive: true });
const output = path.join(FOLDER, `${slugify(name)}-${Math.abs(Math.round(at[0] * 7 + at[1] * 13)) % 1000}.jpg`);
await sharp({ create: { width, height, channels: 3, background: "#14161a" } })
  .composite([
    ...rows.flatMap((row, j) => row.map((input, i) => ({ input, left: i * PANEL.width, top: TITLE + j * PANEL.height }))),
    { input: Buffer.from(words), left: 0, top: 0 },
  ])
  .jpeg({ quality: 86 })
  .toFile(output);
console.log(output);
console.log(
  "Open it yourself first: is the last picture closer to the first one? Then show it to the person and ask: « Je la joins à ta proposition ? »",
);
