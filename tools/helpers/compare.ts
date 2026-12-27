/**
 * npm run compare -- --zone <id> --building <id> [--photo file.jpg]
 * The real photo and the game, from the same spot, on one picture. Whoever supervises looks at it and decides.
 */
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { openGame } from "../game-page.ts";
import type { P } from "../zone/geo.ts";
import { inGame, openDistrict, photoFile, photosOf } from "./district.ts";
import { DOUBTFUL, flatten, likeness, SIZE } from "./likeness.ts";
import { BARE, photograph } from "./viewer.ts";

const { values } = parseArgs({ options: { zone: { type: "string" }, building: { type: "string" }, photo: { type: "string" } } });
const { id, zone, landmarks, folder } = openDistrict(values.zone);
const mark = landmarks.find((l) => l.id === (values.building ?? landmarks[0].id));
if (!mark) throw new Error(`unknown building "${values.building}": npm run next gives one`);
const candidates = photosOf(zone, mark.id);
const chosen = values.photo
  ? zone.photos.find((p) => values.photo!.includes(p.id.slice(0, 8)))
  : candidates.find((p) => existsSync(photoFile(folder, p)));
const file = values.photo ?? (chosen && photoFile(folder, chosen));

const ANGLE = 75;
const from: P = chosen?.p ?? mark.from;
const azimuth = (Math.atan2(mark.center[0] - from[0], mark.center[1] - from[1]) * 180) / Math.PI;
const { page, close } = await openGame(id, SIZE);
try {
  await page.addStyleTag({ content: BARE });
  const around = chosen && chosen.fov >= 360;
  const facing = chosen && !around && chosen.az !== null ? chosen.az : azimuth;
  // An ordinary photo is cut to the shape of the picture: it then shows a little less on the sides.
  const { width = SIZE.width, height = SIZE.height } = file && existsSync(file) ? await sharp(file).metadata() : {};
  const kept = Math.min(1, SIZE.width / SIZE.height / (width / height));
  const angle = chosen && !around ? (2 * Math.atan(Math.tan((chosen.fov * Math.PI) / 360) * kept) * 180) / Math.PI : ANGLE;
  const to: P = [from[0] + Math.sin((facing * Math.PI) / 180) * 30, from[1] + Math.cos((facing * Math.PI) / 180) * 30];
  const { picture } = await photograph(page, { at: inGame(zone, from), to: inGame(zone, to), eye: 2.2, aim: around ? 5.3 : 2.2, angle });
  const real =
    file && existsSync(file)
      ? await (around
          ? flatten(file, chosen.az ?? 0, azimuth, ANGLE)
          : sharp(file).resize(SIZE.width, SIZE.height, { fit: "cover" }).png().toBuffer())
      : null;
  const output = path.resolve("cache/compare", `${mark.id}.jpg`);
  mkdirSync(path.dirname(output), { recursive: true });
  const pictures = real ? [real, picture] : [picture];
  await sharp({ create: { width: SIZE.width * pictures.length, height: SIZE.height, channels: 3, background: "#000" } })
    .composite(pictures.map((input, i) => ({ input, left: i * SIZE.width, top: 0 })))
    .jpeg({ quality: 88 })
    .toFile(output);
  console.log(output);
  if (real) {
    console.log(`left: photo of ${chosen?.date ?? "?"} (${chosen?.author ?? "?"}, ${chosen?.licence ?? "?"}); right: the game.`);
    if ((await likeness(real, picture)).score < DOUBTFUL)
      console.log("They hardly match: wrong spot, something in front, or a street that has changed since. Try another photo.");
  } else console.log("no photo on this computer: npm run photos. Only the game is shown.");
} finally {
  await close();
}
