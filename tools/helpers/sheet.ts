import { mkdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type { P } from "../zone/geo.ts";
import { aerial } from "./aerial.ts";

/** Something to look at from above: where it is, how it is called, and the line to judge, if there is one. */
export interface Doubt {
  at: P;
  name: string;
  line?: [P, P];
}
const TILE = 360;
const ACROSS = 4;
const GAP = 4;

/** One picture with the aerial photo of each doubtful place, so that a single look answers for all of them. The line itself is not drawn: only its two ends, in red. */
export async function sheet(doubts: Doubt[], origin: { x: number; y: number }, output: string, wide = 16) {
  const tiles = [];
  for (const [i, { at, name, line }] of doubts.entries()) {
    const length = line ? Math.hypot(line[1][0] - line[0][0], line[1][1] - line[0][1]) : 0;
    const side = Math.max(wide, length * 1.25);
    const half = side / 2;
    const [X, Y] = [origin.x + at[0], origin.y - at[1]];
    const photo = await aerial({ xmin: X - half, xmax: X + half, ymin: Y - half, ymax: Y + half }, TILE, TILE);
    const px = (v: number) => ((v / side) * TILE).toFixed(1);
    const end = (p: P, q: P) => {
      const [x, z] = [px(p[0] - at[0] + half), px(p[1] - at[1] + half)];
      return `<path d="M${x} ${z}l${px(((p[0] - q[0]) / length) * 1.2)} ${px(((p[1] - q[1]) / length) * 1.2)}" stroke="red" stroke-width="3"/><circle cx="${x}" cy="${z}" r="4" fill="red"/>`;
    };
    const mark = line
      ? end(...line) + end(line[1], line[0])
      : `<circle cx="${TILE / 2}" cy="${TILE / 2}" r="5" fill="none" stroke="red" stroke-width="2"/>`;
    const label = `<text x="6" y="20" font-size="17" font-family="Arial" fill="#ff0" stroke="#000" stroke-width=".6">${i + 1}. ${name}</text>`;
    const input = await sharp(photo.bytes)
      .linear(1.35, 8)
      .composite([{ input: Buffer.from(`<svg width="${TILE}" height="${TILE}" xmlns="http://www.w3.org/2000/svg">${mark}${label}</svg>`) }])
      .toBuffer();
    tiles.push({ input, left: (i % ACROSS) * (TILE + GAP), top: Math.floor(i / ACROSS) * (TILE + GAP) });
  }
  const file = path.resolve(output);
  mkdirSync(path.dirname(file), { recursive: true });
  const rows = Math.ceil(doubts.length / ACROSS);
  await sharp({ create: { width: ACROSS * (TILE + GAP), height: Math.max(1, rows) * (TILE + GAP), channels: 3, background: "#fff" } })
    .composite(tiles)
    .jpeg({ quality: 85 })
    .toFile(file);
  return file;
}
