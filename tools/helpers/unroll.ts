/**
 * npm run unroll -- --zone <id> --tram | --along="x,z x,z ..." [--width 44] [--from 0] [--to 200] [--scale 10] [--center 0] [--shadows] [--lift 5] [--latest]
 * A street seen from above and laid flat: meters along it from left to right, meters from its axis from top to bottom, the left side of whoever walks on top.
 * Curbs, lawns, lanes and rows of trees become straight lines, so that a kilometer of boulevard is surveyed in a few numbers instead of hundreds of points.
 * `--scale 20 --from 100 --to 200`: closer, to read a curb within ten centimeters. `--lift 5` lights up what lies in the shade of a tall building, `--center -8` looks at one side only. `--tram`: the axis runs halfway between the two tracks. `--latest`: the most recent flight, less sharp, to see what has changed since.
 *
 * npm run unroll -- --zone <id> --tram --write local/<file>.json
 * Turns what was read there into points of the game, and puts it in zones/<id>/structures.json: { "<list of structures.json>": [ { ..., "poly": [[s, t], ...] } ] },
 * with `poly`, `pts`, `de`, `a`, `p`, `from` and `to` in meters along and across, `right` positive. `"every": [from, to, step]` repeats an object along the street.
 * An object that has the same `name` replaces the previous ones.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { Line, tramTracks } from "../../src/world/street/network.ts";
import type { P } from "../zone/geo.ts";
import { throughProxy } from "../zone/sources/cache.ts";
import { aerial, dated, latest } from "./aerial.ts";
import { parseArgs } from "./arguments.ts";
import { inGame, openDistrict } from "./district.ts";

const { values } = parseArgs({
  options: {
    zone: { type: "string" },
    tram: { type: "boolean", default: false },
    along: { type: "string" },
    width: { type: "string", default: "44" },
    from: { type: "string", default: "0" },
    to: { type: "string" },
    scale: { type: "string", default: "10" },
    shadows: { type: "boolean", default: false },
    lift: { type: "string" },
    center: { type: "string", default: "0" },
    latest: { type: "boolean", default: false },
    write: { type: "string" },
  },
});
throughProxy();
/** Pixels per meter, meters per row, rows per picture. */
const SCALE = Number(values.scale);
const ROW = 1100 / SCALE;
const ROWS = 2;
const { id, zone, folder } = openDistrict(values.zone);
const { origin, bounds } = zone;

/** Halfway between the two tracks. */
function betweenTracks(): P[] {
  const frame = { x0: bounds.xmin - origin.x, z0: origin.y - bounds.ymax, x1: bounds.xmax - origin.x, z1: origin.y - bounds.ymin };
  const osm = (zone as unknown as { osm: { id: string; tags: Record<string, string>; pts: P[] }[] }).osm.map((o) => ({
    ...o,
    pts: o.pts.map(([x, y]): P => [x - origin.x, origin.y - y]),
  }));
  const [one, two] = tramTracks({ osm, frame }).sort((a, b) => b.L - a.L);
  if (!two) throw new Error("no pair of tram tracks here: give the axis with --along");
  return one.p
    .filter((_, i) => i % 4 === 0)
    .map((p) => {
      const q = two.p.reduce((a, b) => (Math.hypot(b[0] - p[0], b[1] - p[1]) < Math.hypot(a[0] - p[0], a[1] - p[1]) ? b : a));
      return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    });
}
const given = values.along
  ?.trim()
  .split(/\s+/)
  .map((p) => p.split(",").map(Number) as P);
if (!given && !values.tram) throw new Error('give the axis: --tram, or --along="x,z x,z ..."');
const axis = new Line(given ?? betweenTracks());
/** From meters along and across to the game. */
const at = ([s, t]: P): P => {
  const { x, z, heading } = axis.en(Math.max(0, Math.min(axis.L - 0.001, s)));
  const beyond = s < 0 ? s : s > axis.L ? s - axis.L : 0;
  return [x + Math.cos(heading) * beyond - Math.sin(heading) * t, z + Math.sin(heading) * beyond + Math.cos(heading) * t];
};
const round = ([x, z]: P): P => [Math.round(x * 100) / 100, Math.round(z * 100) / 100];

if (values.write) {
  type Shape = Record<string, unknown> & { every?: [number, number, number] };
  const drawn = JSON.parse(readFileSync(values.write, "utf8")) as Record<string, Shape[]>;
  const file = `${folder}/structures.json`;
  const structures = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown[]>;
  const moved = (v: unknown, shift: number): unknown =>
    Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number")
      ? round(at([(v[0] as number) + shift, v[1] as number]))
      : Array.isArray(v)
        ? v.map((e) => moved(e, shift))
        : v;
  /** A long straight side needs a point every few meters: the axis turns. */
  const dense = (v: unknown, closed: boolean): unknown => {
    if (!Array.isArray(v) || !Array.isArray(v[0])) return v;
    const pts = v as P[];
    return pts.flatMap((a, i) => {
      const b = pts[(i + 1) % pts.length];
      if (i === pts.length - 1 && !closed) return [a];
      const n = Math.max(1, Math.ceil(Math.abs(b[0] - a[0]) / 10));
      return Array.from({ length: n }, (_, k): P => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    });
  };
  for (const [list, shapes] of Object.entries(drawn)) {
    const names = new Set(shapes.map((s) => s.name).filter(Boolean));
    const kept = (structures[list] ?? []).filter((o) => !names.has((o as Shape).name));
    const placed = shapes.flatMap(({ every, ...shape }) => {
      const steps = every ? Array.from({ length: Math.floor((every[1] - every[0]) / every[2]) + 1 }, (_, k) => every[0] + k * every[2]) : [0];
      return steps.map((shift) =>
        Object.fromEntries(
          Object.entries(shape).map(([key, v]) =>
            key === "heading" && typeof v === "number"
              ? [key, Math.round((v + axis.en(shift).heading) * 1000) / 1000]
              : /^(poly|pts|de|a|p|from|to)$/.test(key)
                ? [key, moved(/^(poly|pts)$/.test(key) ? dense(v, key === "poly") : v, shift)]
                : [key, v],
          ),
        ),
      );
    });
    structures[list] = [...kept, ...placed];
    console.log(`${list}: ${placed.length} written`);
  }
  writeFileSync(file, `${JSON.stringify(structures, null, 1)}\n`);
  console.log(
    `${file}\nNext: npm run restyle -- --zone ${id}, or district:build when trees or ground change; then npx biome check --write ${folder}`,
  );
} else {
  const width = Number(values.width);
  const half = width / 2;
  const middle = Number(values.center);
  const [start, end] = [Number(values.from), Math.min(axis.L, Number(values.to ?? axis.L))];
  const corners = Array.from({ length: Math.ceil(end - start) + 1 }, (_, k) => [
    at([start + k, middle - half]),
    at([start + k, middle + half]),
  ]).flat();
  const box = {
    xmin: Math.floor(Math.min(...corners.map((p) => p[0]))) + origin.x,
    xmax: Math.ceil(Math.max(...corners.map((p) => p[0]))) + origin.x,
    ymin: origin.y - Math.ceil(Math.max(...corners.map((p) => p[1]))),
    ymax: origin.y - Math.floor(Math.min(...corners.map((p) => p[1]))),
  };
  // The photo is asked in pieces that the service accepts, then only the strip is read.
  const PIECE = Math.floor(2000 / SCALE);
  const pieces = new Map<string, { data: Buffer; l: number }>();
  let said = "";
  const pieceAt = async (i: number, j: number) => {
    const b = {
      xmin: box.xmin + i * PIECE,
      xmax: box.xmin + (i + 1) * PIECE,
      ymax: box.ymax - j * PIECE,
      ymin: box.ymax - (j + 1) * PIECE,
    };
    const px = PIECE * SCALE;
    const flight = values.latest ? await latest(b, px, px) : await aerial(b, px, px);
    if (!flight) throw new Error("no dated photo here");
    said = "year" in flight ? `photo of ${dated(flight)}` : "sharpest photo, no date";
    let image = sharp(flight.bytes);
    // Under a tall building the photo is almost black, and still holds every curb.
    if (values.lift) image = image.linear(Number(values.lift), 0);
    if (values.shadows) image = image.clahe({ width: 12 * SCALE, height: 12 * SCALE, maxSlope: 9 });
    const { data, info } = await image.removeAlpha().raw().toBuffer({ resolveWithObject: true });
    return { data, l: info.width };
  };
  const needed = new Set(
    corners.map(([x, z]) => `${Math.floor((x + origin.x - box.xmin) / PIECE)},${Math.floor((box.ymax - (origin.y - z)) / PIECE)}`),
  );
  for (const key of needed) pieces.set(key, await pieceAt(...(key.split(",").map(Number) as [number, number])));
  const output = path.resolve("cache/unroll");
  mkdirSync(output, { recursive: true });
  const [W, H] = [ROW * SCALE, Math.round(width * SCALE)];
  const strip = (from: number) => {
    const rgb = Buffer.alloc(W * H * 3);
    for (let u = 0; u < W; u++) {
      const s = from + u / SCALE;
      if (s > end) break;
      for (let v = 0; v < H; v++) {
        const [x, z] = at([s, v / SCALE - half + middle]);
        const [px, py] = [(x + origin.x - box.xmin) * SCALE, (box.ymax - (origin.y - z)) * SCALE];
        const [i, j] = [Math.floor(px / (PIECE * SCALE)), Math.floor(py / (PIECE * SCALE))];
        const piece = pieces.get(`${i},${j}`);
        if (!piece) continue;
        const o = (Math.floor(py - j * PIECE * SCALE) * piece.l + Math.floor(px - i * PIECE * SCALE)) * 3;
        piece.data.copy(rgb, (v * W + u) * 3, o, o + 3);
      }
    }
    return rgb;
  };
  const scale = (from: number, top: number) => {
    const [long, wide] = SCALE > 14 ? [5, 1] : [10, 5];
    const alongs = Array.from({ length: Math.ceil(ROW / long) + 1 }, (_, k) => k * long);
    const across = Array.from(
      { length: Math.floor(half / wide) * 2 + 1 },
      (_, k) => (k - Math.floor(half / wide) + Math.round(middle / wide)) * wide,
    );
    const y = (t: number) => top + (t + half - middle) * SCALE;
    return `<g stroke="#ffe600" stroke-opacity=".5">${alongs.map((s) => `<path d="M${s * SCALE} ${top}v${H}"/>`).join("")}${across
      .map((t) => `<path d="M0 ${y(t)}h${W}"${t ? "" : ' stroke="#ff3b30" stroke-opacity=".9"'}/>`)
      .join("")}</g><g fill="#ffe600" stroke="#000" stroke-width="3" paint-order="stroke" font-family="sans-serif" font-size="13">${alongs
      .map((s) => `<text x="${s * SCALE + 3}" y="${top + 13}">${from + s}</text>`)
      .join("")}${across.map((t) => `<text x="3" y="${y(t) - 3}">${t}</text>`).join("")}</g>`;
  };
  for (let from = start; from < end; from += ROW * ROWS) {
    const rows = Array.from({ length: ROWS }, (_, k) => from + k * ROW).filter((s) => s < end);
    const file = path.join(output, `${id.split("/").pop()}-${from}${values.latest ? "-latest" : ""}.jpg`);
    await sharp({ create: { width: W, height: H * rows.length, channels: 3, background: "#000" } })
      .composite([
        ...rows.map((s, k) => ({ input: strip(s), raw: { width: W, height: H, channels: 3 as const }, left: 0, top: k * H })),
        {
          input: Buffer.from(
            `<svg width="${W}" height="${H * rows.length}" xmlns="http://www.w3.org/2000/svg">${rows.map((s, k) => scale(s, k * H)).join("")}</svg>`,
          ),
          left: 0,
          top: 0,
        },
      ])
      .jpeg({ quality: 88 })
      .toFile(file);
    console.log(file);
  }
  const [first, last] = [at([0, 0]), at([axis.L, 0])].map((p) => inGame(zone, [p[0] + origin.x, origin.y - p[1]]).join(","));
  console.log(`${said}, IGN. ${Math.round(axis.L)} m from ${first} to ${last}; the left side is on top, meters across are positive on the right.`);
}
