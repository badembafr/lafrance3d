import type { V2 } from "../../shared/coordinates.ts";
import { rand } from "../../shared/random.ts";
import { Heap } from "../buildings/buildings.ts";
import { WALL } from "../material-maps.ts";

/** Walls that touch were built together: each one gets the number of the first of its row. */
function rows(l: number[][]): number[] {
  const first = l.map((w, k) => Math.min(k, w[7] ?? k));
  const touch = (a: number[], b: number[]) =>
    [0, 2].some((i) => [0, 2].some((j) => Math.hypot(a[i] - b[j], a[i + 1] - b[j + 1]) < 0.8)) && Math.abs(a[4] - b[4]) < 0.9;
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < l.length; i++)
      for (let j = 0; j < i; j++)
        if (first[i] !== first[j] && touch(l[i], l[j])) {
          first[i] = first[j] = Math.min(first[i], first[j]);
          changed = true;
        }
  }
  return first;
}
/** What a wall that fell down leaves standing, from its sound part to its end: share of its height, one block every 28 cm. */
const RUIN = [0.92, 0.78, 0.83, 0.55, 0.36, 0.14];
const BLOCK = 0.28;
/** Length of the torn part, in meters. */
export const RUINED = RUIN.length * BLOCK;
/** What shows inside a rendered wall once it is broken: hollow bricks, rubble, or gray blocks. */
const HEARTS: [number, number][] = [
  [WALL.brick, 0x94664f],
  [WALL.stone, 0xb7a88c],
  [WALL.concrete, 0x9a978f],
];

interface Batch {
  walls: Heap;
  grilles: Heap;
}
/** What a wall is made of. */
export interface Look {
  mat: number;
  tint: number;
  /** Half of its thickness, and the height where its stones stop: a fence goes on above. */
  half: number;
  solid: number;
  coping: number | null;
}
/** What it is built with, and its color: under its render, or what one sees. The same all along the wall: `at` is any number of its own. */
export const heartOf = ({ mat, tint }: Look, at: number) =>
  mat === WALL.plaster || mat === WALL.roughcast ? HEARTS[Math.round(Math.abs(at)) % HEARTS.length] : [mat, tint];
/** One wall as it is drawn, straight piece by straight piece: what it takes to draw it again, broken. */
export interface DrawnWall {
  walls: number[][];
  look: Look;
  /** Its vertices in the shape of its batch. */
  first: number;
  many: number;
}
/** Side of the squares whose walls are drawn at once, in meters. */
const BATCH = 140;

/** Walls and fences surveyed by LiDAR: measured path and height; material derived from the height. */
export function buildLowWalls(l: number[][], ground: Ground) {
  const batches = new Map<string, Batch>();
  const drawn: (DrawnWall & { batch: number })[] = [];
  const row = rows(l);
  l.forEach((wall, k) => {
    if (Math.hypot(wall[2] - wall[0], wall[3] - wall[1]) < 0.8) return;
    const key = `${Math.floor(wall[0] / BATCH)},${Math.floor(wall[1] / BATCH)}`;
    if (!batches.has(key)) batches.set(key, { walls: new Heap(2, 4), grilles: new Heap(4, 4) });
    const batch = batches.get(key)!;
    const first = batch.walls.nb;
    const look = lookOf(wall[4], rand(91 + row[k] * 7));
    drawWall(batch, wall, look, ground);
    drawn.push({ walls: [wall], look, batch: [...batches.keys()].indexOf(key), first, many: batch.walls.nb - first });
  });
  return { batches: [...batches.values()], drawn };
}
type Ground = (x: number, z: number) => number;
/** A wall of the laser that is solid up to its top: lower, some carry a fence. */
const SOLID = 1.55;

/** Walls of the same row share their draw: same material, same color. */
function lookOf(tall: number, random: () => number): Look {
  const k = random();
  const mat = k < 0.32 ? WALL.roughcast : k < 0.58 ? WALL.plaster : k < 0.8 ? WALL.stone : k < 0.85 ? WALL.brick : WALL.concrete;
  const tint = mat === WALL.brick ? 0x9c5a45 : mat === WALL.concrete ? 0xa8a49b : [0xc9c0ae, 0xbdb3a2, 0xd2cabb, 0xb3aca0][Math.floor(random() * 4)];
  return { mat, tint, half: 0.11, solid: tall >= SOLID || k < 0.25 ? tall : Math.min(tall - 0.35, 0.45 + 0.2 * k), coping: 0xa39e94 };
}

/** After its two ends and its height come how each end stops (0 held by something, 1 on a pier, 2 fallen down): see `finishEnds` of tools/zone/closures.ts. */
export function drawWall(T: Batch, [ax, az, bx, bz, H, endA = 0, endB = 0]: number[], look: Look, ground: Ground) {
  const { mat, tint: t, half: e, solid: hm, coping } = look;
  const solid = hm === H;
  const L = Math.hypot(bx - ax, bz - az);
  const dx = (bx - ax) / L;
  const dz = (bz - az) / L;
  const n = Math.max(1, Math.ceil(L / 5));
  const bloc = (u0: number, u1: number, d: number, a0: number, a1: number, v0: number, v1: number, m: number, c: number) => {
    const P = (u: number, w: number, y: number) => [ax + dx * u - dz * w, y, az + dz * u + dx * w];
    const o = [(c >> 16) & 255, (c >> 8) & 255, c & 255, m * 16 + 8];
    const q = (p: number[][], N: number[], g: number[][]) => T.walls.quad(p, N, g, o);
    const w = u1 - u0;
    q(
      [P(u0, d, a0 + v0), P(u1, d, a1 + v0), P(u1, d, a1 + v1), P(u0, d, a0 + v1)],
      [-dz, 0, dx],
      [
        [u0, Math.max(0, v0)],
        [u1, Math.max(0, v0)],
        [u1, v1],
        [u0, v1],
      ],
    );
    q(
      [P(u1, -d, a1 + v0), P(u0, -d, a0 + v0), P(u0, -d, a0 + v1), P(u1, -d, a1 + v1)],
      [dz, 0, -dx],
      [
        [-u1, Math.max(0, v0)],
        [-u0, Math.max(0, v0)],
        [-u0, v1],
        [-u1, v1],
      ],
    );
    q(
      [P(u0, d, a0 + v1), P(u1, d, a1 + v1), P(u1, -d, a1 + v1), P(u0, -d, a0 + v1)],
      [0, 1, 0],
      [
        [u0, 0],
        [u1, 0],
        [u1, 2 * d],
        [u0, 2 * d],
      ],
    );
    for (const [u, s, a] of [
      [u0, -1, a0],
      [u1, 1, a1],
    ])
      q(
        s > 0
          ? [P(u, d, a + v0), P(u, -d, a + v0), P(u, -d, a + v1), P(u, d, a + v1)]
          : [P(u, -d, a + v0), P(u, d, a + v0), P(u, d, a + v1), P(u, -d, a + v1)],
        [dx * s, 0, dz * s],
        [
          [0, Math.max(0, v0)],
          [2 * d, Math.max(0, v0)],
          [2 * d, v1],
          [0, v1],
        ],
      );
    void w;
  };
  /** A piece of the wall whose top was torn off: `inner` high at `u0`, `outer` high at `u1`, and what the wall is made of shows there. */
  const brokenBlock = (u0: number, u1: number, y: number, inner: number, outer: number, m: number, c: number, core: number, heart: number) => {
    const P = (u: number, w: number, v: number) => [ax + dx * u - dz * w, y + v, az + dz * u + dx * w];
    const face = [(c >> 16) & 255, (c >> 8) & 255, c & 255, m * 16 + 8];
    const torn = [(heart >> 16) & 255, (heart >> 8) & 255, heart & 255, core * 16 + 8];
    const [lo, hi, vLo, vHi] = u0 < u1 ? [u0, u1, inner, outer] : [u1, u0, outer, inner];
    const s = u1 > u0 ? 1 : -1;
    const uv = [
      [lo, 0],
      [hi, 0],
      [hi, vHi],
      [lo, vLo],
    ];
    T.walls.quad([P(lo, e, -0.4), P(hi, e, -0.4), P(hi, e, vHi), P(lo, e, vLo)], [-dz, 0, dx], uv, face);
    T.walls.quad([P(hi, -e, -0.4), P(lo, -e, -0.4), P(lo, -e, vLo), P(hi, -e, vHi)], [dz, 0, -dx], [uv[1], uv[0], uv[3], uv[2]], face);
    const across = (u: number, v: number) => [
      [u, v],
      [u, v + 2 * e],
    ];
    T.walls.quad([P(lo, e, vLo), P(hi, e, vHi), P(hi, -e, vHi), P(lo, -e, vLo)], [0, 1, 0], [...across(lo, 0), ...across(hi, 0).reverse()], torn);
    const end = [P(u1, e, -0.4), P(u1, -e, -0.4), P(u1, -e, outer), P(u1, e, outer)];
    T.walls.quad(
      s > 0 ? end : [end[1], end[0], end[3], end[2]],
      [dx * s, 0, dz * s],
      [
        [0, 0],
        [2 * e, 0],
        [2 * e, outer],
        [0, outer],
      ],
      torn,
    );
  };
  /** A stone on the ground, turned any way. */
  const rubble = (x: number, y: number, z: number, turn: number, half: number, high: number, m: number, c: number) => {
    const [p, q] = [Math.cos(turn) * half, Math.sin(turn) * half];
    const foot = [
      [x + p, z + q],
      [x - q * 0.7, z + p * 0.7],
      [x - p, z - q],
      [x + q * 0.7, z - p * 0.7],
    ];
    const o = [(c >> 16) & 255, (c >> 8) & 255, c & 255, m * 16 + 8];
    const flat = [
      [0, 0],
      [half, 0],
      [half, half],
      [0, half],
    ];
    const top = foot.map(([a, b]) => [x + (a - x) * 0.82, y + high, z + (b - z) * 0.82]);
    T.walls.quad([top[3], top[2], top[1], top[0]], [0, 1, 0], flat, o);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const [nx, nz] = [(foot[i][0] + foot[j][0]) / 2 - x, (foot[i][1] + foot[j][1]) / 2 - z];
      const l = Math.hypot(nx, nz) || 1;
      T.walls.quad([[foot[j][0], y - 0.05, foot[j][1]], [foot[i][0], y - 0.05, foot[i][1]], top[i], top[j]], [nx / l, 0, nz / l], flat, o);
    }
  };
  /** Where the sound part of the wall starts and stops. */
  const [from, to] = [endA === 2 ? RUINED : 0, endB === 2 ? L - RUINED : L];
  for (const [end, u, way] of [
    [endA, 0, 1],
    [endB, L, -1],
  ]) {
    const y = ground(ax + dx * u, az + dz * u);
    if (end === 1) {
      bloc(u - 0.19, u + 0.19, 0.19, y, y, -0.4, H + 0.06, mat, t);
      bloc(u - 0.25, u + 0.25, 0.25, y, y, H + 0.06, H + 0.15, WALL.concrete, 0xa39e94);
    } else if (end === 2) {
      const chip = rand(17 + Math.round(ax * 3 + az * 5) + u);
      // The line of the break: it drops by the height of a stone, then runs along the joint, never in even steps.
      const line = RUIN.map((share, i) => H * share * (0.9 + 0.2 * chip()) * (i ? 1 : 0.98));
      const [core, heart] = heartOf(look, ax + az);
      RUIN.forEach((_, i) => {
        const a = u + way * (RUINED - i * BLOCK);
        const drop = line[i] - (line[i + 1] ?? 0);
        const inner = line[i] + 0.04 * chip();
        const outer = Math.max(0.04, line[i] - Math.max(0.03, drop) * (0.25 + 0.5 * chip()));
        brokenBlock(a, a + way * BLOCK, y, inner, outer, mat, t, core, heart);
      });
      // What fell lies at its foot, on both sides, never far: nobody has to jump over it.
      for (let i = 0; i < 16; i++) {
        const side = chip() < 0.5 ? -1 : 1;
        const [at, aside, size] = [u + way * (chip() * 1.9 - 0.4), side * (0.16 + 0.75 * chip() ** 2), 0.07 + 0.15 * chip() ** 2];
        const [x, z] = [ax + dx * at - dz * aside, az + dz * at + dx * aside];
        const g = ground(x, z);
        const turn = chip() * Math.PI;
        rubble(x, g, z, turn, size, size * (0.55 + 0.5 * chip()), i % 3 ? core : mat, i % 3 ? heart : t);
      }
    }
  }
  for (let i = 0; i < n; i++) {
    const u0 = from + ((to - from) * i) / n;
    const u1 = from + ((to - from) * (i + 1)) / n;
    const a = ground(ax + dx * u0, az + dz * u0);
    const b = ground(ax + dx * u1, az + dz * u1);
    bloc(u0, u1, e, a, b, -0.4, coping === null ? hm : hm - 0.07, mat, t);
    if (coping !== null) bloc(u0 - (i ? 0 : 0.03), u1 + (i < n - 1 ? 0 : 0.03), e + 0.045, a, b, hm - 0.07, hm, WALL.concrete, coping);
    if (!solid) {
      const P = (u: number, y: number) => [ax + dx * u, y, az + dz * u];
      const g = H - hm;
      T.grilles.quad(
        [P(u0, a + hm), P(u1, b + hm), P(u1, b + H), P(u0, a + H)],
        [-dz, 0, dx],
        [
          [0, 0, u1 - u0, g],
          [u1 - u0, 0, u1 - u0, g],
          [u1 - u0, g, u1 - u0, g],
          [0, g, u1 - u0, g],
        ],
        [38, 46, 44, 25],
      );
    }
  }
}
/** Stretches used for collisions. */
export const segments = (l: number[][]): [V2, V2][] =>
  l.map((m) => [
    [m[0], m[1]],
    [m[2], m[3]],
  ]);
