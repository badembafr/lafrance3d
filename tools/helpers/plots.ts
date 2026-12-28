/**
 * npm run plots -- --zone <id> [--at x,z] [--side 60] [--write] [--doubts]
 * Finds what the game forgets: walls, fences and gates between a private plot and the street. The land registry says where somebody's land begins, the laser and the
 * surveys what already closes it, the map where one gets in, and the sharpest aerial photo whether something stands on the line.
 * `--at` draws a picture of one place. Green: closed already. Orange: nothing in the game, but the photo shows a line. Red: only likely. White: gates, hollow when guessed.
 * `--doubts` shows, on one picture, the laser walls that follow no property line and leave nothing on the photo: rows of cars, hedges, buses, and also real walls in the
 * shade. Judge the ground, not the roofs, which lean over it. Those that are not there go into `notWalls` of `structures.json`, as `[x, z, x, z]`.
 * `--write` keeps the list in `zones/<id>/enclosures.json`, which `npm run restyle` adds to the game. Read that file and look at the pictures first: this helper proposes, you decide.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { distSegment, inRing, type P, toL93 } from "../zone/geo.ts";
import { throughProxy } from "../zone/sources/cache.ts";
import { wfs } from "../zone/sources/ign.ts";
import { aerial, brightness } from "./aerial.ts";
import { inGame, openDistrict } from "./district.ts";
import { type Closed, frontages, lineSeen, SEEN, type Way } from "./enclosures.ts";
import { boundaries, followed, UNLIKELY } from "./property-lines.ts";
import { sheet } from "./sheet.ts";

const { values } = parseArgs({
  options: {
    zone: { type: "string" },
    at: { type: "string" },
    side: { type: "string", default: "60" },
    write: { type: "boolean", default: false },
    doubts: { type: "boolean", default: false },
  },
});
throughProxy();
const { id, zone } = openDistrict(values.zone);
const city = JSON.parse(readFileSync(`public/zones/${id}/city.json`, "utf8"));
const survey = `zones/${id}/structures.json`;
const game = (p: number[]) => inGame(zone, p as P);
const { xmin, ymin, xmax, ymax } = zone.bounds;
const [x0, z0] = game([xmin, ymax]);
const [x1, z1] = game([xmax, ymin]);

const segments = (l: P[]): Closed[] => l.slice(1).map((b, i) => [...l[i], ...b] as Closed);
// The survey itself, not the game: what this helper added last time is not a proof.
const s = existsSync(survey) ? JSON.parse(readFileSync(survey, "utf8")) : {};
const closed: Closed[] = [
  ...[...(s.walls ?? []), ...(s.hedges ?? []), ...(s.grilles ?? []), ...(s.fences ?? [])].flatMap((w: { pts: P[] }) => segments(w.pts)),
  ...(s.gates ?? []).map((g: { de: P; a: P }) => [...g.de, ...g.a] as Closed),
  ...(city.lowWalls as number[][]).map((w) => w.slice(0, 4) as Closed),
  // The surveyor wrote that nothing closes this place.
  ...((s.open ?? []) as Closed[]),
];
const ways: Way[] = [
  ...zone.roads
    .filter((r) => r.level === 0)
    .map((r) => {
      const foot = /Sentier|Escalier|Chemin/.test(r.nature ?? "");
      return { pts: r.pts.map(game), street: !foot && !!r.name, foot };
    }),
  ...zone.osm
    .filter((o) => o.pts.length > 1 && /^(service|footway|path|steps|cycleway|pedestrian)$/.test(o.tags.highway ?? ""))
    .map((o) => ({ pts: o.pts.map(game), street: false, foot: o.tags.highway !== "service" })),
];
const isRing = (o: { pts: P[] }) => o.pts.length > 3 && o.pts[0][0] === o.pts[o.pts.length - 1][0] && o.pts[0][1] === o.pts[o.pts.length - 1][1];
const common = [
  ...zone.osm
    .filter(
      (o) =>
        isRing(o) &&
        (/park|garden|playground|pitch/.test(o.tags.leisure ?? "") || o.tags.place === "square" || /pedestrian|footway/.test(o.tags.highway ?? "")),
    )
    .map((o) => o.pts.map(game)),
  ...((zone as unknown as { water?: P[][][][] }).water ?? []).flat().map((rings) => rings[0].map(game)),
];
const rails = zone.osm.filter((o) => o.tags.railway === "rail" && o.pts.length > 1).map((o) => o.pts.map(game));
const shared = (p: P) =>
  common.some((ring) => inRing(p, ring)) || rails.some((l) => segments(l).some(([a, b, c, d]) => distSegment(p, [a, b], [c, d]) < 7));
const inside = ([x, z]: P) => x > x0 + 2 && x < x1 - 2 && z > z0 + 2 && z < z1 - 2;

const parcels = await wfs("CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle", { xmin, ymin, xmax, ymax });
const plots = parcels.flatMap((f) => {
  const g = f.geometry;
  return ((g.type === "MultiPolygon" ? g.coordinates.map((p: P[][]) => p[0]) : [g.coordinates[0]]) as P[][]).map((ring, i) => ({
    id: `${f.properties.section ?? ""}${f.properties.numero ?? f.id}${i || ""}`,
    ring: ring.slice(1).map((p) => {
      const [X, Y] = toL93(p[0], p[1]);
      return [X - zone.origin.x, zone.origin.y - Y] as P;
    }),
  }));
});
const buildings = zone.buildings.flatMap((b) =>
  b.polys.map((q) => ({ ring: q[0].slice(1).map(game), usage: b.usage ?? "", height: b.height ?? null })),
);
const missing = frontages(plots, buildings, ways, closed, shared, inside);
const photo = await brightness(zone.bounds, zone.origin);
const round = (v: number) => Math.round(v * 100) / 100;
/** Without a clear line on the photo, neither a strip in front of a facade nor an empty plot is closed: it may well be a sidewalk or a public lawn. */
const DOUBTFUL = 2;
const list = missing
  .map((f) => ({ ...f, seen: photo.sharp ? round(lineSeen(f.a, f.b, photo.light)) : 0 }))
  .filter((f) => f.seen >= (f.strip || f.kind === "empty" ? DOUBTFUL : 0))
  .map(({ strip: _, ...f }) => f);

const total = (l: typeof list) => Math.round(l.reduce((n, f) => n + Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]), 0));
const seen = list.filter((f) => f.seen >= SEEN);
console.log(
  `${id}: ${plots.length} plots, ${closed.length} walls and fences known. ${total(list)} m of property line are open to the street, on ${new Set(list.map((f) => f.plot)).size} plots; the photo shows a line on ${total(seen)} m of them.`,
);
for (const kind of ["house", "residence", "works", "empty"] as const) {
  const l = list.filter((f) => f.kind === kind);
  const gates = l.flatMap((f) => f.gates);
  if (l.length)
    console.log(
      `${kind.padEnd(10)} ${String(total(l)).padStart(4)} m, ${gates.filter((g) => g.mapped).length} gates known from the map, ${gates.filter((g) => !g.mapped).length} guessed`,
    );
}
const longest = [...list].sort((a, b) => total([b]) - total([a])).slice(0, 12);
for (const f of longest)
  console.log(
    `  ${f.a.map(Math.round).join(",")} to ${f.b.map(Math.round).join(",")}: ${total([f])} m, ${f.kind}, ${f.seen >= SEEN ? `line seen on the photo (${f.seen})` : `nothing clear on the photo (${f.seen})`}, ${f.gates.length} gate(s)`,
  );

if (values.at) {
  const [x, z] = values.at.split(",").map(Number);
  const side = Number(values.side);
  const SIZE = 1400;
  const half = side / 2;
  const center = [zone.origin.x + x, zone.origin.y - z];
  const picture = await aerial({ xmin: center[0] - half, xmax: center[0] + half, ymin: center[1] - half, ymax: center[1] + half }, SIZE, SIZE);
  const px = (v: number) => Math.round((v / side) * SIZE);
  const line = ([a, b, c, d]: number[]) => `M${px(a - x + half)} ${px(b - z + half)}L${px(c - x + half)} ${px(d - z + half)}`;
  const dots = list
    .flatMap((f) => f.gates)
    .map(
      (g) =>
        `<circle cx="${px(g.at[0] - x + half)}" cy="${px(g.at[1] - z + half)}" r="${g.foot ? 8 : 13}" fill="${g.mapped ? "#fff" : "none"}" stroke="#fff" stroke-width="3"/>`,
    );
  const overlay = `<svg width="${SIZE}" height="${SIZE}" xmlns="http://www.w3.org/2000/svg"><g fill="none" stroke-width="5" stroke-opacity=".9">
<path d="${plots.flatMap((p) => segments([...p.ring, p.ring[0]]).map(line)).join("")}" stroke="#00d5ff" stroke-width="1.2"/>
<path d="${closed.map(line).join("")}" stroke="#35ff5a"/>
<path d="${seen.map((f) => line([...f.a, ...f.b])).join("")}" stroke="#ffa200"/>
<path d="${list
    .filter((f) => f.seen < SEEN)
    .map((f) => line([...f.a, ...f.b]))
    .join("")}" stroke="#ff2a2a"/></g>${dots.join("")}</svg>`;
  const output = path.resolve("cache/plots", `${x},${z}.jpg`);
  mkdirSync(path.dirname(output), { recursive: true });
  await sharp(picture.bytes)
    .composite([{ input: Buffer.from(overlay) }])
    .jpeg({ quality: 88 })
    .toFile(output);
  console.log(output);
}
if (values.doubts) {
  const lines = boundaries(parcels, (p) => {
    const [X, Y] = toL93(p[0], p[1]);
    return [X - zone.origin.x, zone.origin.y - Y];
  });
  const doubtful = (city.lowWalls as number[][])
    .map((w) => ({ w, seen: lineSeen([w[0], w[1]], [w[2], w[3]], photo.light) }))
    .filter(({ w, seen }) => seen < SEEN / 2 && followed(w.slice(0, 4), lines) < UNLIKELY)
    .sort((p, q) => p.seen - q.seen)
    .slice(0, 24);
  for (const [i, { w }] of doubtful.entries()) console.log(`  ${i + 1}. ${w.slice(0, 4).join(",")}, ${w[4]} m high`);
  const doubts = doubtful.map(({ w: [a, b, c, d, h] }) => ({
    at: [(a + c) / 2, (b + d) / 2] as P,
    name: `${h} m high`,
    line: [
      [a, b],
      [c, d],
    ] as [P, P],
  }));
  if (doubts.length) console.log(await sheet(doubts, zone.origin, `cache/plots/${id.split("/").slice(1).join("-")}-doubts.jpg`));
}
if (values.write) {
  const file = `zones/${id}/enclosures.json`;
  // What somebody checked or changed by hand stays as it is.
  const kept = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { checked?: boolean; a: P; b: P }[]).filter((f) => f.checked) : [];
  const here = (f: { a: P; b: P }) => kept.some((k) => distSegment([(f.a[0] + f.b[0]) / 2, (f.a[1] + f.b[1]) / 2], k.a, k.b) < 1);
  const rows = [
    ...kept,
    ...list
      .filter((f) => !here(f))
      .map((f) => ({ ...f, a: f.a.map(round), b: f.b.map(round), gates: f.gates.map((g) => ({ ...g, at: g.at.map(round) })) })),
  ];
  writeFileSync(file, `[\n${rows.map((r) => `  ${JSON.stringify(r)}`).join(",\n")}\n]\n`);
  console.log(`${file}: ${rows.length} stretches. Now: npm run restyle -- --zone ${id}`);
}
