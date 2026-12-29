/**
 * npm run overlay -- --zone <id> --at x,z [--photo id] [--turn degrees] [--angle 40] [--tilt 8] [--shift x,z]
 * The walls of the game laid over a free 360° photo: which bay is which, where a passage goes, how high a floor is, without guessing.
 * Without --photo, takes the closest one and lists the others. A tick every meter along the foot of a wall, a longer one every five.
 * A photo is often turned by ten degrees and moved by two meters. First aim at buildings around that you are sure of, correct with --turn then --shift until they fit,
 * and only then read the wall you came for.
 */
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { HOSTS } from "../zone/config.ts";
import type { P } from "../zone/geo.ts";
import { download, downloadJSON, throughProxy } from "../zone/sources/cache.ts";
import { panoramax } from "../zone/sources/panoramax.ts";
import { parseArgs } from "./arguments.ts";
import { inGame, openDistrict } from "./district.ts";

const { values } = parseArgs({
  options: {
    zone: { type: "string" },
    at: { type: "string" },
    photo: { type: "string" },
    turn: { type: "string", default: "0" },
    angle: { type: "string", default: "40" },
    tilt: { type: "string", default: "8" },
    shift: { type: "string", default: "0,0" },
  },
});
if (!values.at) throw new Error("--at x,z is missing: the wall to look at, in game coordinates");
throughProxy();
const [W, H] = [1800, 1200];
/** Around the wall, one looks for a photo this far; and walls farther than that from the camera are not drawn, in meters. */
const REACH = 90;
/** The camera stands on a head or on a car, above the ground, in meters. */
const EYE = 2.3;
const RADIANS = Math.PI / 180;

const { id, zone } = openDistrict(values.zone);
const pair = (words: string) => words.split(",").map(Number) as P;
const [ax, az] = pair(values.at);
const [X, Y] = [zone.origin.x + ax, zone.origin.y - az];
const around = (await panoramax({ xmin: X - REACH, xmax: X + REACH, ymin: Y - REACH, ymax: Y + REACH }))
  .filter((p) => p.fov >= 350 && p.az !== null)
  .map((p) => ({ ...p, away: Math.hypot(p.p[0] - X, p.p[1] - Y) }))
  .sort((a, b) => a.away - b.away);
const photo = values.photo ? around.find((p) => p.id.startsWith(values.photo!)) : around[0];
if (!photo) throw new Error(`no 360° photo ${values.photo ?? ""} within ${REACH} m`);

// The full picture: the wall is far, and every pixel counts.
const found = await downloadJSON(`${HOSTS.panoramax}/search?ids=${photo.id}`, "panoramax");
const { bytes } = await download(found.features[0].assets.hd?.href ?? photo.image, { source: "photos", ext: "jpg", type: /image|octet/ });
const { data, info } = await sharp(bytes, { limitInputPixels: false }).rotate().removeAlpha().raw().toBuffer({ resolveWithObject: true });

const [sx, sz] = pair(values.shift);
const [px, pz] = inGame(zone, photo.p);
const [cx, cz] = [px + sx, pz + sz];
const north = (photo.az! + Number(values.turn)) * RADIANS;
const toward = Math.atan2(ax - cx, cz - az);
const tilt = Number(values.tilt) * RADIANS;
const focal = W / 2 / Math.tan((Number(values.angle) * RADIANS) / 2);

const view = Buffer.alloc(W * H * 3);
for (let j = 0; j < H; j++)
  for (let i = 0; i < W; i++) {
    const [across, high] = [i - W / 2, H / 2 - j];
    const [up, ahead] = [high * Math.cos(tilt) + focal * Math.sin(tilt), focal * Math.cos(tilt) - high * Math.sin(tilt)];
    const turn = Math.atan2(across, ahead) + toward - north;
    const rise = Math.atan2(up, Math.hypot(across, ahead));
    const u = Math.floor(((((turn / (2 * Math.PI) + 0.5) % 1) + 1) % 1) * info.width);
    const v = Math.min(info.height - 1, Math.max(0, Math.floor((0.5 - rise / Math.PI) * info.height)));
    data.copy(view, (j * W + i) * 3, (v * info.width + u) * 3, (v * info.width + u) * 3 + 3);
  }

/** Where a point of the district is on the picture: `y` above the feet of the photographer. */
function onPicture(x: number, y: number, z: number): [number, number] | null {
  const [angle, away] = [Math.atan2(x - cx, cz - z) - toward, Math.hypot(x - cx, z - cz)];
  const [ahead, side, rise] = [away * Math.cos(angle), away * Math.sin(angle), y - EYE];
  const [depth, up] = [ahead * Math.cos(tilt) + rise * Math.sin(tilt), rise * Math.cos(tilt) - ahead * Math.sin(tilt)];
  return depth > 0.5 ? [W / 2 + (side / depth) * focal, H / 2 - (up / depth) * focal] : null;
}
const strokes: string[] = [];
const line = (a: P | null, b: P | null, color: string) => {
  if (a && b) strokes.push(`<path d="M${a.map((v) => v.toFixed(1)).join(" ")}L${b.map((v) => v.toFixed(1)).join(" ")}" stroke="${color}"/>`);
};
const { panels } = JSON.parse(readFileSync(`public/zones/${id}/city.json`, "utf8")) as { panels: number[][] };
/** Ground under the photographer: that of the closest wall. */
const foot = panels.map((p) => ({ y: p[5] / 100, d: Math.hypot(p[1] / 100 - cx, p[2] / 100 - cz) })).sort((a, b) => a.d - b.d)[0]?.y ?? 0;
panels.forEach((p, k) => {
  const [xa, za, xb, zb, ground, left, right] = p.slice(1, 8).map((v) => v / 100);
  const long = Math.hypot(xb - xa, zb - za);
  const seen = (cx - xa) * (zb - za) - (cz - za) * (xb - xa) < 0;
  if (!seen || long < 1 || Math.hypot((xa + xb) / 2 - cx, (za + zb) / 2 - cz) > REACH) return;
  const y = ground - foot;
  const at = (u: number, high: number) => onPicture(xa + ((xb - xa) * u) / long, y + high, za + ((zb - za) * u) / long);
  line(at(0, 0), at(0, left), "#ff0");
  line(at(long, 0), at(long, right), "#ff0");
  line(at(0, left), at(long, right), "#0ff");
  for (let u = 1; u < long; u++) line(at(u, 0), at(u, u % 5 ? 0.5 : 1.4), "#f0f");
  const middle = at(long / 2, Math.min(left, right) - 1.5);
  if (middle) strokes.push(`<text x="${middle[0]}" y="${middle[1]}" font-size="14" fill="#fff">${k}: ${long.toFixed(1)} m</text>`);
});
const output = path.resolve("cache/overlay", `${values.at}.jpg`);
mkdirSync(path.dirname(output), { recursive: true });
await sharp(view, { raw: { width: W, height: H, channels: 3 } })
  .composite([{ input: Buffer.from(`<svg width="${W}" height="${H}" stroke-width="1.2">${strokes.join("")}</svg>`), left: 0, top: 0 }])
  .jpeg({ quality: 90 })
  .toFile(output);
console.log(`${output}\n${photo.id}, ${photo.date}, ${photo.author}, ${photo.licence}, ${photo.away.toFixed(0)} m away at ${px},${pz}`);
console.log(
  `others: ${around
    .filter((p) => p !== photo)
    .slice(0, 8)
    .map((p) => `${p.id.slice(0, 8)} ${p.date} ${p.away.toFixed(0)} m`)
    .join(", ")}`,
);
