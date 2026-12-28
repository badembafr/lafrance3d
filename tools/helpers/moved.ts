/**
 * npm run moved -- --zone <id> [--since origin/main] [--views 24]
 * What else did this change move? The same views all over the district, before and after: a correction in one place often spoils another that was right.
 * It prints the share of each view that changed, and draws the most changed ones, before on the left, after on the right.
 * Open the picture. Every change you did not want is a defect of your change, even if nobody asked about that place.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { openGame } from "../game-page.ts";
import type { P } from "../zone/geo.ts";
import { inGame, openDistrict } from "./district.ts";
import { asItWas } from "./earlier.ts";
import { viewpoints } from "./landmarks.ts";
import { BARE, photograph } from "./viewer.ts";

const { values } = parseArgs({
  options: { zone: { type: "string" }, since: { type: "string", default: "origin/main" }, views: { type: "string", default: "24" } },
});
const VIEW = { width: 480, height: 270 };
/** Compared at this size, without the noise of leaves and shadows. */
const SMALL = { width: 96, height: 54 };
/** A point has changed when one of its three colors moved by more than this, out of 255. */
const VISIBLE = 26;
/** Below this share of the view, nobody sees it. */
const SEEN = 0.04;
const SHOWN = 6;

const { id, zone } = openDistrict(values.zone);
const spots = viewpoints(zone, 5);
const count = Math.min(spots.length, Number(values.views));
const views = Array.from({ length: count }, (_, i) => spots[Math.floor(((i + 0.5) * spots.length) / count)]).map(({ p, along, name }) => ({
  at: inGame(zone, p),
  to: inGame(zone, [p[0] + along[0] * 30, p[1] + along[1] * 30]) as P,
  name: name ?? "unnamed street",
}));
async function pictures(root?: string) {
  const { page, close } = await openGame(id, VIEW, root);
  try {
    await page.addStyleTag({ content: BARE });
    // People walk wherever they like: they are not a change.
    await page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: the session is only exposed to tests
      const { crowd } = (window as any).lafrance3d;
      for (const { human } of crowd.walkers) human.group.visible = false;
      for (const { frozen } of crowd.frozen) frozen.mesh.visible = false;
    });
    const taken: Buffer[] = [];
    for (const { at, to } of views) taken.push((await photograph(page, { at, to, aim: 3 })).picture);
    return taken;
  } finally {
    await close();
  }
}
const small = (b: Buffer) => sharp(b).resize(SMALL.width, SMALL.height).removeAlpha().raw().toBuffer();
async function change(a: Buffer, b: Buffer) {
  const [p, q] = await Promise.all([small(a), small(b)]);
  let changed = 0;
  for (let i = 0; i < p.length; i += 3) if ([0, 1, 2].some((k) => Math.abs(p[i + k] - q[i + k]) > VISIBLE)) changed++;
  return changed / (p.length / 3);
}

const after = await pictures();
const before = await asItWas(values.since, pictures);
const changes = (await Promise.all(views.map(async (view, i) => ({ ...view, i, share: await change(before[i], after[i]) })))).sort(
  (a, b) => b.share - a.share,
);
const moved = changes.filter((c) => c.share > SEEN);
console.log(`${moved.length} views out of ${views.length} changed`);
for (const { share, name, at } of moved) console.log(`  ${Math.round(share * 100)}% ${name}, from ${at.join(",")}`);
if (moved.length) {
  const shown = moved.slice(0, SHOWN);
  const output = path.resolve("cache/moved", `${id.split("/").pop()}.jpg`);
  mkdirSync(path.dirname(output), { recursive: true });
  await sharp({ create: { width: VIEW.width * 2 + 6, height: shown.length * (VIEW.height + 6) - 6, channels: 3, background: "#000" } })
    .composite(
      shown.flatMap(({ i }, row) => [
        { input: before[i], left: 0, top: row * (VIEW.height + 6) },
        { input: after[i], left: VIEW.width + 6, top: row * (VIEW.height + 6) },
      ]),
    )
    .jpeg({ quality: 84 })
    .toFile(output);
  console.log(`${output}\nBefore on the left, after on the right, the most changed first.`);
}
