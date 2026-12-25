import type { V2 } from "../../shared/coordinates.ts";
import { rand } from "../../shared/random.ts";
import { Heap } from "../buildings/buildings.ts";
import { WALL } from "../material-maps.ts";

/** Walls and fences surveyed by LiDAR: measured path and height; material derived from the height. */
export function buildLowWalls(l: number[][], ground: (x: number, z: number) => number) {
  const batches = new Map<string, { walls: Heap; grilles: Heap }>();
  const random = rand(91);
  for (const [ax, az, bx, bz, H] of l) {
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
    const mat = k < 0.3 ? WALL.roughcast : k < 0.52 ? WALL.plaster : k < 0.72 ? WALL.stone : k < 0.86 ? WALL.brick : WALL.concrete;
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
    for (let i = 0; i < n; i++) {
      const u0 = (L * i) / n;
      const u1 = (L * (i + 1)) / n;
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
