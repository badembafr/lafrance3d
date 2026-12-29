/**
 * npm run walls -- --zone <id> [--near x,z]
 * What closes a street must be there for real. For each wall, hedge, fence and gate that a free street photo looks at: the photo on the left, the game from the same
 * spot on the right, twelve to a page. The laser, the land registry and the aerial photo only propose: these pictures decide.
 * A wall that the photo does not show goes into `notWalls` of `structures.json`; one that is made of something else is written there by hand, as it is.
 */
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { openGame } from "../game-page.ts";
import { distSegment, type P } from "../zone/geo.ts";
import { throughProxy } from "../zone/sources/cache.ts";
import { type Photo, panoramax, photoImage } from "../zone/sources/panoramax.ts";
import { parseArgs } from "./arguments.ts";
import { inGame, openDistrict } from "./district.ts";
import { flatten, SIZE } from "./likeness.ts";
import { BARE, photograph } from "./viewer.ts";

/** From this close, one sees what a wall is made of; from this far, a car hides it. */
const [CLOSEST, FARTHEST] = [3, 20];
const ANGLE = 80;
/** How much the picture looks down, in degrees. */
const DOWN = 4;
/** Two walls this close, seen in the same direction, are judged on the same picture. */
const SAME = { meters: 7, degrees: 25 };
const PAGE = 12;
const SMALL = { width: 480, height: 270 };

const { values } = parseArgs({ options: { zone: { type: "string" }, near: { type: "string" } } });
throughProxy();
const { id, zone } = openDistrict(values.zone);
const city = JSON.parse(readFileSync(`public/zones/${id}/city.json`, "utf8"));
type Piece = { a: P; b: P; what: string };
const lines = (list: { pts: P[] }[] = [], what: string): Piece[] => list.flatMap(({ pts }) => pts.slice(1).map((b, i) => ({ a: pts[i], b, what })));
const s = city.structures ?? {};
const pieces: Piece[] = [
  ...(city.lowWalls as number[][]).map(([x, z, x1, z1, h]): Piece => ({ a: [x, z], b: [x1, z1], what: `wall of the laser, ${h} m` })),
  ...((city.lowHedges ?? []) as number[][]).map(([x, z, x1, z1, h]): Piece => ({ a: [x, z], b: [x1, z1], what: `hedge, ${h} m` })),
  ...lines(s.walls, "wall"),
  ...lines(s.grilles, "fence"),
  ...lines(s.hedges, "hedge"),
  ...(s.gates ?? []).map((g: { de: P; a: P }): Piece => ({ a: g.de, b: g.a, what: "low wall and ironwork" })),
  ...(s.doors ?? []).map((d: { a: P; b: P }): Piece => ({ a: d.a, b: d.b, what: "gate" })),
];
const outlines = zone.buildings.flatMap((b) => b.polys.map(([outer]) => outer.map((p) => inGame(zone, p))));
const cross = (a: P, b: P, c: P, d: P) => {
  const side = (p: P, q: P, r: P) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
};
const photos = (await panoramax(zone.bounds as never)).map((photo) => ({ photo, at: inGame(zone, photo.p) }));
const azimuth = (from: P, to: P) => (Math.atan2(to[0] - from[0], from[1] - to[1]) * 180) / Math.PI;
const turn = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

interface Look {
  photo: Photo;
  at: P;
  to: P;
  what: string;
}
const looks: Look[] = [];
const near = values.near?.split(",").map(Number) as P | undefined;
for (const { a, b, what } of pieces) {
  const to: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (near && Math.hypot(near[0] - to[0], near[1] - to[1]) > 60) continue;
  const best = photos
    .filter(({ photo, at }) => {
      const d = distSegment(at, a, b);
      const l = Math.hypot(to[0] - at[0], to[1] - at[1]);
      if (d < CLOSEST || l > FARTHEST) return false;
      if (photo.fov < 360 && (photo.az === null || turn(photo.az, azimuth(at, to)) > photo.fov / 2 - 12)) return false;
      const short: P = [to[0] + ((at[0] - to[0]) / l) * 0.8, to[1] + ((at[1] - to[1]) / l) * 0.8];
      return !outlines.some((r) => r.some((q, i) => cross(at, short, r[(i || r.length) - 1], q)));
    })
    // Recent ones first, then the closest.
    .sort(
      (p, q) =>
        q.photo.date.slice(0, 4).localeCompare(p.photo.date.slice(0, 4)) ||
        Math.hypot(p.at[0] - to[0], p.at[1] - to[1]) - Math.hypot(q.at[0] - to[0], q.at[1] - to[1]),
    )[0];
  if (!best) continue;
  const seen = looks.some(
    (l) => Math.hypot(l.to[0] - to[0], l.to[1] - to[1]) < SAME.meters && turn(azimuth(l.at, l.to), azimuth(best.at, to)) < SAME.degrees,
  );
  if (!seen) looks.push({ ...best, to, what });
}
console.log(`${pieces.length} walls, fences and gates; ${looks.length} views where a free street photo shows them`);

mkdirSync("cache/walls", { recursive: true });
let written = 0;
/** One page as soon as it is full: a long street takes minutes, and the first pictures already say a lot. */
async function write(tiles: Buffer[]) {
  const file = path.resolve(`cache/walls/${id.split("/").pop()}-${++written}.jpg`);
  await sharp({ create: { width: SMALL.width * 4 + 6, height: Math.ceil(tiles.length / 2) * (SMALL.height + 6), channels: 3, background: "#fff" } })
    .composite(tiles.map((input, i) => ({ input, left: (i % 2) * (SMALL.width * 2 + 6), top: (i >> 1) * (SMALL.height + 6) })))
    .jpeg({ quality: 84 })
    .toFile(file);
  console.log(file);
}

const { page, close } = await openGame(id, SIZE, undefined, false);
let tiles: Buffer[] = [];
try {
  await page.addStyleTag({ content: BARE });
  for (const [i, { photo, at, to, what }] of looks.entries()) {
    const heading = azimuth(at, to);
    const bytes = await photoImage(photo).catch(() => null);
    if (!bytes) continue;
    const whole = photo.fov >= 360;
    const facing = whole ? heading : (photo.az ?? heading);
    const real = whole
      ? await flatten(bytes, photo.az ?? 0, heading, ANGLE, -DOWN)
      : await sharp(bytes).resize(SIZE.width, SIZE.height, { fit: "cover" }).png().toBuffer();
    const far: P = [at[0] + Math.sin((facing * Math.PI) / 180) * 30, at[1] - Math.cos((facing * Math.PI) / 180) * 30];
    const eye = 2.2;
    const { picture } = await photograph(page, {
      at,
      to: far,
      eye,
      aim: eye - 30 * Math.tan((DOWN * Math.PI) / 180),
      angle: whole ? ANGLE : photo.fov,
      images: 2,
    });
    const label = `<svg width="${SMALL.width}" height="24" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="24" fill="#000a"/><text x="6" y="17" font-size="14" font-family="Arial" fill="#ff0">${i + 1}. ${to.map(Math.round)} ${what}, photo of ${photo.date.slice(0, 7)}</text></svg>`;
    const [left, right] = await Promise.all([real, picture].map((b) => sharp(b).resize(SMALL.width, SMALL.height).png().toBuffer()));
    tiles.push(
      await sharp({ create: { width: SMALL.width * 2, height: SMALL.height, channels: 3, background: "#000" } })
        .composite([
          { input: left, left: 0, top: 0 },
          { input: right, left: SMALL.width, top: 0 },
          { input: Buffer.from(label), left: 0, top: 0 },
        ])
        .png()
        .toBuffer(),
    );
    if (tiles.length === PAGE) {
      await write(tiles);
      tiles = [];
    }
  }
  if (tiles.length) await write(tiles);
} finally {
  await close();
}
