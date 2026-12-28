/**
 * npm run shops -- --zone <id> [--only 3,7]
 * Every shop of a district seen from the pavement in front of it, sixteen on a sheet: the sign above its own door and windows, its colors, what stands in the way.
 * Compare each one with a free photo: same kind, same place, same main color, another name. Colors and doors of a shop come from `shops` in `structures.json`.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { openGame } from "../game-page.ts";
import type { P } from "../zone/geo.ts";
import { openDistrict } from "./district.ts";
import { BARE, photograph } from "./viewer.ts";

const { values } = parseArgs({ options: { zone: { type: "string" }, only: { type: "string" } } });
const VIEW = { width: 450, height: 300 };
const COLUMNS = 4;
const PER_SHEET = 16;
const { id } = openDistrict(values.zone);
const { page, close } = await openGame(id, VIEW);
try {
  await page.addStyleTag({ content: BARE });
  /** Where to stand: as far as nine meters, without a wall in between. */
  const shops: { name: string; at: P; to: P; open: boolean }[] = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: the session is only exposed to tests
    const { city, walls } = (window as any).lafrance3d.scenery;
    return city.shops.map(({ sign, q, out, front }: { sign: { name: string }; q: P; out: P; front: { at: number[] } | null }) => {
      const to: P = front ? [front.at[0], front.at[2]] : q;
      const ahead = (d: number): P => [to[0] + out[0] * d, to[1] + out[1] * d];
      let far = 9;
      while (far > 4 && !walls.isFree(ahead(0.6), ahead(far + 0.5))) far -= 0.5;
      return { name: sign.name, at: ahead(far), to, open: !!front };
    });
  });
  for (const [i, { name, to, open }] of shops.entries())
    if (!open) console.log(`shop ${i} ${name} at ${to.map(Math.round).join(",")}: no door, no window, no sign`);
  const chosen = values.only ? values.only.split(",").map(Number) : [...shops.keys()];
  mkdirSync("cache/shops", { recursive: true });
  for (let sheet = 0; sheet * PER_SHEET < chosen.length; sheet++) {
    const part = chosen.slice(sheet * PER_SHEET, (sheet + 1) * PER_SHEET);
    const tiles = [];
    for (const [k, i] of part.entries()) {
      const { name, at, to } = shops[i];
      const { picture } = await photograph(page, { at, to, eye: 2, aim: 2.1, angle: 72 });
      const label = `<svg width="${VIEW.width}" height="24"><rect width="${name.length * 11 + 50}" height="24"/><text x="6" y="17" font-size="15" font-family="Arial" fill="#ff0">${i} ${name}</text></svg>`;
      const input = await sharp(picture)
        .composite([{ input: Buffer.from(label), left: 0, top: 0 }])
        .toBuffer();
      tiles.push({ input, left: (k % COLUMNS) * VIEW.width, top: Math.floor(k / COLUMNS) * VIEW.height });
    }
    const output = path.resolve("cache/shops", `${id.split("/").pop()}-${sheet + 1}.jpg`);
    const rows = Math.ceil(part.length / COLUMNS);
    await sharp({ create: { width: COLUMNS * VIEW.width, height: rows * VIEW.height, channels: 3, background: "#fff" } })
      .composite(tiles)
      .jpeg({ quality: 84 })
      .toFile(output);
    console.log(output);
  }
} finally {
  await close();
}
