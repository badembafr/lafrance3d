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
/** What shows inside a rendered wall once it is broken: hollow bricks, rubble, or gray blocks. */
const HEARTS: [number, number][] = [
  [WALL.brick, 0xa8634a],
  [WALL.stone, 0xb7a88c],
  [WALL.concrete, 0x9a978f],
];

/**
 * Walls and fences surveyed by LiDAR: measured path and height; material derived from the height.
 * After the height come how each end stops (0 held by something, 1 on a pier, 2 fallen down), then the wall that this one goes on: see `finishEnds` of tools/zone/closures.ts.
 */
export function buildLowWalls(l: number[][], ground: (x: number, z: number) => number) {
  const batches = new Map<string, { walls: Heap; grilles: Heap }>();
  const row = rows(l);
  for (const [index, [ax, az, bx, bz, H, endA = 0, endB = 0]] of l.entries()) {
    const random = rand(91 + row[index] * 7);
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 0.8) continue;
    const T =
      batches.get(`${Math.floor(ax / 140)},${Math.floor(az / 140)}`) ??
      batches
        .set(`${Math.floor(ax / 140)},${Math.floor(az / 140)}`, { walls: new Heap(2, 4), grilles: new Heap(4, 4) })
        .get(`${Math.floor(ax / 140)},${Math.floor(az / 140)}`)!;
    const dx = (bx - ax) / L;
    const dz = (bz - az) / L;
    const k = random();
    const solid = H >= 1.55 || k < 0.25;
    const hm = solid ? H : Math.min(H - 0.35, 0.45 + 0.2 * k);
    const mat = k < 0.32 ? WALL.roughcast : k < 0.58 ? WALL.plaster : k < 0.8 ? WALL.stone : k < 0.85 ? WALL.brick : WALL.concrete;
    const t = mat === WALL.brick ? 0x9c5a45 : mat === WALL.concrete ? 0xa8a49b : [0xc9c0ae, 0xbdb3a2, 0xd2cabb, 0xb3aca0][Math.floor(random() * 4)];
    const e = 0.11;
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
    const gone = RUIN.length * BLOCK;
    const [from, to] = [endA === 2 ? gone : 0, endB === 2 ? L - gone : L];
    for (const [end, u, way] of [
      [endA, 0, 1],
      [endB, L, -1],
    ]) {
      const y = ground(ax + dx * u, az + dz * u);
      if (end === 1) {
        bloc(u - 0.19, u + 0.19, 0.19, y, y, -0.4, H + 0.06, mat, t);
        bloc(u - 0.25, u + 0.25, 0.25, y, y, H + 0.06, H + 0.15, WALL.concrete, 0xa39e94);
      } else if (end === 2) {
        const chip = rand(17 + index * 5 + u);
        // The line of the break: it drops by the height of a stone, then runs along the joint, never in even steps.
        const line = RUIN.map((share, i) => H * share * (0.9 + 0.2 * chip()) * (i ? 1 : 0.98));
        const [core, heart] = mat === WALL.brick || mat === WALL.stone ? [mat, t] : HEARTS[Math.floor(chip() * HEARTS.length)];
        RUIN.forEach((_, i) => {
          const a = u + way * (gone - i * BLOCK);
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
      bloc(u0, u1, e, a, b, -0.4, hm - 0.07, mat, t);
      bloc(u0 - (i ? 0 : 0.03), u1 + (i < n - 1 ? 0 : 0.03), e + 0.045, a, b, hm - 0.07, hm, WALL.concrete, 0xa39e94);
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
  return [...batches.values()];
}
/** Stretches used for collisions. */
export const segments = (l: number[][]): [V2, V2][] =>
  l.map((m) => [
    [m[0], m[1]],
    [m[2], m[3]],
  ]);
