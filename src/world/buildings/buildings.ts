import * as THREE from "three";
import { besideLine } from "../../shared/geometry.ts";
import type { Work } from "../../shared/pacing.ts";
import { SHARP, WALL } from "../material-maps.ts";
import { type Front, type Opening, plainBoard, type Shop, shareOpenings, surveyedBoard } from "../street/shopfronts.ts";
import { HIGHEST, LOWEST, raiseGroundFloor, risesAlong } from "./climb.ts";
import {
  alongTheFront,
  archedLintel,
  balcony,
  bracketedCornice,
  corniceBlocks,
  type Kit,
  type Ornaments,
  pillar,
  toothedFrame,
} from "./ornaments.ts";
import { TRADE, tradeOf } from "./shop-interior.ts";

/** Facades in real geometry: recessed bays, sills, string courses, cornices, shutters, balconies. A facade is a relief laid on a grid (u along the wall, v up). */
type Style = [number, number, number, number, string, string, string?];
interface Seg {
  a: [number, number];
  dx: number;
  dz: number;
  L: number;
  u0: number;
  u1: number;
  ground: number;
  hA: number;
  hB: number;
  partyWall: number;
  shop: number;
  /** Where the wall starts, above the street: more than 0 over a passage. */
  foot: number;
  k: number;
}
interface Rect {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  d: number;
  mat: number;
  t: number;
  bay?: Bay;
}
export interface Bay {
  type: number;
  shutter?: number;
  hue?: number;
  part?: number /** Forced dark window frames. */;
  dark?: boolean /** At the back of a loggia or a porch: the sky is hardly reflected. */;
  sheltered?: boolean;
}
export const BAY = { wood: 0, pvc: 1, alu: 2, frenchDoor: 3, woodDoor: 4, hall: 5, shopWindow: 6, curtain: 7, workshop: 8, garage: 9 } as const;
const rand = (a: number, b: number, c: number) => {
  let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  h = Math.imul(h, 2246822519);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};
type Cuboid = [u0: number, u1: number, v0: number, v1: number, d0: number, d1: number, mat: number, tint: number];
const hexa = (s: string) => parseInt(s.slice(1), 16);
const blend = (a: number, b: number, k: number) =>
  [16, 8, 0].reduce((r, s) => r | (Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k) << s), 0);

/** Triangle accumulator. `g`: floats per vertex after the position (3); `o`: bytes per vertex. It empties itself into a geometry, only once. */
export class Heap {
  p: number[] = [];
  n: number[] = [];
  g: number[] = [];
  o: number[] = [];
  i: number[] = [];
  get nb() {
    return this.p.length / 3;
  }
  constructor(
    readonly ng: number,
    readonly no: number,
  ) {}
  /** Counterclockwise quad seen from the front. `g` and `o`: values per vertex. */
  quad(P: number[][], N: number[], g: number[][], o: number[]) {
    const b = this.nb;
    for (let k = 0; k < 4; k++) {
      this.p.push(P[k][0], P[k][1], P[k][2]);
      this.n.push(N[0] * 127, N[1] * 127, N[2] * 127);
      for (const x of g[k]) this.g.push(x);
      for (const x of o) this.o.push(x);
    }
    this.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  geo(gn: [string, number][], on: [string, number][]) {
    const geometry = new THREE.BufferGeometry();
    const nb = this.nb;
    geometry.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(this.p), 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(Int8Array.from(this.n), 3, true));
    geometry.setIndex(new THREE.BufferAttribute(nb > 65535 ? Uint32Array.from(this.i) : Uint16Array.from(this.i), 1));
    const cut = (src: number[], total: number, l: [string, number][], T: typeof Float32Array | typeof Uint8Array, norm: boolean) => {
      let d = 0;
      for (const [name, t] of l) {
        const a = new T(nb * t);
        for (let k = 0; k < nb; k++) for (let q = 0; q < t; q++) a[k * t + q] = src[k * total + d + q];
        geometry.setAttribute(name, new THREE.BufferAttribute(a, t, norm));
        d += t;
      }
    };
    cut(this.g, this.ng, gn, Float32Array, false);
    cut(this.o, this.no, on, Uint8Array, true);
    this.p = [];
    this.n = [];
    this.g = [];
    this.o = [];
    this.i = [];
    return geometry;
  }
}
/** A pack of neighboring buildings, to draw only what is visible. */
export interface Batch {
  walls: Heap;
  bays: Heap;
  grilles: Heap;
  dirt: Heap /** Simplified walls, set behind the windows: cast shadows of distant buildings. */;
  shadow: Heap;
}
/**
 * Facade observed on a photo: orientation (degrees, from north), columns from left to right seen from the street [kind, axis in meters, width], colors.
 * F French window with guard rail and colored spandrel, G the same but wide, p small window, B balcony with alternating panel, C continuous balcony, O projecting duct, o painted band, R recess, v barred window, m slit, A bay framed in brick, d solid door, q corner quoins.
 */
export interface Composition {
  /** Color and material of this side alone, when they are not those of the street: bare stone of a gable, plaster of a wall in a courtyard. */
  wall?: string;
  materialMap?: string;
  heading: number /** Length of the facade meant, if several face the same way. */;
  length?: number;
  cols?: [string, number, number, ...number[]][];
  accent?: string;
  lighten?: string;
  keep?: string;
  storeys?: number /** Facade replaced by a straightened photo. */;
  empty?: boolean;
  /** Free survey, in laying order: [kind, u0, u1, y0, y1, ...], y above the path (`ground`: offset from the foot of the wall). m plaster, c concrete and q brick [depth, color], b block [d0, d1, color], g guard rail [depth, pattern, color], a window, w window with white frames and h glazed hall [depth, shutter], n nothing at all: the wall is open there, or, past one end of it, a recess goes on without a side. */
  rects?: [string, number, number, number, number, number, (number | string)?, string?][];
  ground?: number /** Height of the wall, parapet included. */;
  h?: number /** Set-back terraces of the top floor: [u0, u1, depth]. */;
  insets?: number[][];
  /** Frames, balconies and cornices of an old front: it keeps the rhythm of its style. */
  ornaments?: Ornaments;
}
export interface Entry {
  compositions?: Record<string, Composition[]>;
  panels: number[][];
  styles: (Style | null)[];
  balconies: number[][];
  setbacks: Float32Array;
  batches: [number, number][];
  shops?: Shop[];
  /** Doors of car parks: middle, way out, width, height of their top. */
  openings?: { q: [number, number]; out: [number, number]; width: number; top: number }[];
  /** Underground, walls stop above the ceiling of the car parks: the part of a segment that passes over one, from 0 to 1, and that height. */
  cellars?: (a: [number, number], b: [number, number]) => { part: [number, number]; top: number }[];
  /** Walls and fences that end against a building: no door opens there. */
  touching?: [[number, number], [number, number]][];
  /** Height of the ground: on a slope, a facade starts where one walks, not at the lowest corner of its building. */
  street?: (x: number, z: number) => number;
}
export interface Built {
  batches: Batch[];
  /** Sill of each door and shop window: x, height, z, then the direction it looks to. A check walks in front of them. */
  thresholds: number[][];
  /** What opens on the street for each shop, in the order they were given; none on a wall that cannot open. */
  fronts: (Front | null)[];
  pipes: number[][];
  dishes: number[][];
  plants: number[][];
}

/** Far away, a plain sheet casts the shadow of a wall: it stands this far behind it, in meters. In front of it, the whole front would be in its own shade. */
const BEHIND = -0.32;

/** How far along a facade a point of it is, if it looks the same way. */
function facing(S: Seg[], q: [number, number], out: [number, number], beyond = 0) {
  return S.flatMap((s) => {
    const [x, z] = [q[0] - s.a[0], q[1] - s.a[1]];
    const u = x * s.dx + z * s.dz;
    const same = -s.dz * out[0] + s.dx * out[1];
    return Math.abs(-x * s.dz + z * s.dx) > 0.8 || u < -beyond || u > s.L + beyond || same < 0.8 ? [] : [{ s, u: s.u0 + u }];
  });
}

/** Facades, panel by panel. It yields between two of them: a game that is running builds them little by little. */
export function* buildBuildings(E: Entry): Work<Built> {
  const batches = new Map<string, Batch>();
  const pipes: number[][] = [];
  const dishes: number[][] = [];
  const plants: number[][] = [];
  const thresholds: number[][] = [];
  const fronts: (Front | null)[] = (E.shops ?? []).map(() => null);
  const batch = (x: number, z: number) => {
    const k = `${Math.floor(x / 72)},${Math.floor(z / 72)}`;
    return (
      batches.get(k) ??
      batches.set(k, { walls: new Heap(2, 4), bays: new Heap(4, 8), grilles: new Heap(4, 4), dirt: new Heap(3, 4), shadow: new Heap(0, 0) }).get(k)!
    );
  };
  /** Two fronts of different heights, side by side in one building, when a survey describes each of them. */
  const twoFronts = (b: number) => (E.compositions?.[b] ?? []).filter((c) => c.ornaments && c.length).length > 1;
  // Successive panels of the same facade
  const groups: { b: number; s: Seg[]; L: number }[] = [];
  let av: number[] | null = null;
  E.panels.forEach((p, k) => {
    const [b, ax, az, bx, bz] = p.map((x, i) => (i ? x / 100 : x));
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 0.02) return;
    const u0 = p[8] / 100;
    const s: Seg = {
      a: [ax, az],
      dx: (bx - ax) / L,
      dz: (bz - az) / L,
      L,
      u0,
      u1: u0 + L,
      ground: p[5] / 100,
      hA: p[6] / 100,
      hB: p[7] / 100,
      partyWall: p[10] / 100,
      shop: p[11],
      foot: (p[12] ?? 0) / 100,
      k,
    };
    const g = groups[groups.length - 1];
    const next = g && av && g.b === b && av[9] === p[9] && Math.abs(av[8] / 100 + g.s[g.s.length - 1].L - u0) < 0.05 && u0 > 0.001;
    if (next && twoFronts(b) && Math.abs(g.s[g.s.length - 1].hB - s.hA) > 2) {
      g.L = g.s[g.s.length - 1].u1;
      groups.push({ b, s: [{ ...s, u0: 0, u1: L }], L: p[9] / 100 - u0 });
    } else if (next) {
      s.u0 = g.s[g.s.length - 1].u1;
      s.u1 = s.u0 + L;
      g.s.push(s);
    } else groups.push({ b, s: [s], L: p[9] / 100 });
    av = p;
  });
  const byBuilding = new Map<number, number[][]>();
  for (const q of E.balconies) (byBuilding.get(q[6]) ?? byBuilding.set(q[6], []).get(q[6])!).push(q);
  const point = (s: Seg, u: number, v: number, d: number) => {
    const t = u - s.u0;
    return [s.a[0] + s.dx * t - s.dz * d, s.ground + v, s.a[1] + s.dz * t + s.dx * d];
  };

  const raise = (G: (typeof groups)[number], ig: number) => {
    const style2 = E.styles[G.b];
    if (!style2) return;
    const [style, storey, tr, gr0, wallT0, accT, force0] = style2;
    const S = G.s;
    const sm = S[Math.floor(S.length / 2)];
    const az = Math.atan2(-sm.dz, -sm.dx);
    const survey = E.compositions?.[G.b]?.find(
      (c) => Math.cos(az - (c.heading * Math.PI) / 180) > 0.94 && G.L > 2.5 && (!c.length || Math.abs(c.length - G.L) < 1),
    );
    const ornaments = survey?.ornaments;
    const composition = ornaments ? undefined : survey;
    const fh = (ornaments && survey?.storeys) ?? storey;
    const wallT = survey?.wall ?? wallT0;
    const force = survey?.materialMap ?? (survey?.wall ? undefined : force0);
    const L = S[S.length - 1].u1;
    const m0 = point(S[Math.floor(S.length / 2)], (S[0].u0 + L) / 2, 0, 0);
    const T = batch(m0[0], m0[2]);
    const gr = Math.round(gr0 * 100);
    const wall = hexa(wallT);
    const acc = hexa(accT);
    const random = rand(gr, 5, 9);
    /** The survey or the region names the material: its color no longer decides. */
    const named = /^(stone|blocks|rubble|timber|plaster)$/.test(force ?? "");
    const brick = force === "brick" || (!named && ((wall >> 16) & 255) > ((wall >> 8) & 255) * 1.35);
    const stone = force === "stone";
    const blocks = force === "blocks";
    const timber = force === "timber";
    const rubble =
      force === "rubble" || (!named && !brick && ((wall >> 16) & 255) > ((wall >> 8) & 255) * 1.19 && ((wall >> 8) & 255) > (wall & 255) * 1.3);
    const observed = ((acc >> 16) & 255) > 140 && ((acc >> 8) & 255) < 90;
    const base =
      force === "sharp"
        ? WALL.plaster + SHARP
        : timber
          ? WALL.roughcast
          : stone || blocks
            ? WALL.stone
            : brick
              ? WALL.brick
              : rubble
                ? WALL.millstone
                : style === 1
                  ? random < 0.16
                    ? WALL.stone
                    : WALL.plaster
                  : style === 2
                    ? WALL.plaster
                    : style === 3
                      ? WALL.concrete
                      : style === 4
                        ? WALL.plaster
                        : style === 5
                          ? WALL.roughcast
                          : style === 6
                            ? random < 0.4
                              ? WALL.cladding
                              : WALL.roughcast
                            : style === 7
                              ? WALL.plaster
                              : WALL.roughcast;
    const bright = ornaments?.trim ? hexa(ornaments.trim) : blend(wall, 0xffffff, 0.22);
    const dark = blend(wall, 0x4a4640, 0.45);
    const concrete = ornaments?.trim ? bright : 0xb9b3a7;
    const freeR = composition?.rects;
    if (composition?.empty) return;
    const shops = (E.shops ?? []).flatMap((shop, k) =>
      facing(S, shop.q, shop.out, 0.05)
        .slice(0, 1)
        .map(({ u }) => ({ ...shop, k, u })),
    );
    // A straight front whose top goes up or down by a storey keeps its parts: each one stops at its own roof.
    const stepped = S.some((s, i) => i > 0 && Math.abs(s.hA - S[i - 1].hB) > 1.5) && S.every((s) => Math.abs(s.dx * S[0].dz - s.dz * S[0].dx) < 0.03);
    if (freeR && !stepped) {
      const a = S[0];
      const z = S[S.length - 1];
      const b = point(z, z.u1, 0, 0);
      const l = Math.hypot(b[0] - a.a[0], b[2] - a.a[1]);
      S.splice(0, S.length, {
        ...a,
        dx: (b[0] - a.a[0]) / l,
        dz: (b[2] - a.a[1]) / l,
        L,
        u1: L,
        hA: composition!.h ?? a.hA,
        hB: composition!.h ?? a.hB,
        partyWall: 0,
      });
    }
    const segA = (u: number) => {
      let i = 0;
      while (i < S.length - 1 && S[i].u1 <= u + 1e-6) i++;
      return S[i];
    };
    const flats = S.map((s) => Math.min(s.hA, s.hB));
    const R: Rect[] = [];
    const add = (u0: number, u1: number, v0: number, v1: number, d: number, mat: number, t: number, bay?: Bay) => {
      if (u1 - u0 > 0.004 && v1 - v0 > 0.004) R.push({ u0, u1, v0, v1, d, mat, t, bay });
    };
    const nb = ornaments?.windows?.length ?? Math.max(1, Math.floor(G.L / tr + 0.2));
    const cw = G.L / nb;
    const shop = S.some((s) => s.shop > 0.5);
    const h0 = shop ? Math.max(fh, 3.5) : style === 1 ? Math.max(fh, 3) : fh;
    const Hmax = Math.max(...flats);
    const isFree = Math.min(...S.map((s) => s.partyWall)) < 90;
    // Where a ramp goes down under this facade, there is no wall, and nothing else opens there.
    const holes = (E.openings ?? []).flatMap(({ q, out, width, top }) =>
      facing(S, q, out).map(({ s, u }) => ({
        u0: Math.max(0, u - width / 2 + 0.15),
        u1: Math.min(L, u + width / 2 - 0.15),
        v0: 0,
        v1: top - s.ground,
      })),
    );
    // Nor under the floors that pass above a street, nor where a survey says so.
    if (S[0].foot) holes.push({ u0: 0, u1: L, v0: 0, v1: S[0].foot });
    const offset = composition?.ground ?? 0;
    for (const [kind, u0, u1, v0, v1] of freeR ?? []) if (kind === "n") holes.push({ u0, u1, v0: v0 + offset, v1: v1 + offset });
    const cellars = S.flatMap((s) =>
      (E.cellars?.(s.a, [s.a[0] + s.dx * s.L, s.a[1] + s.dz * s.L]) ?? []).map(({ part, top }) => ({
        u0: s.u0 + part[0] * s.L,
        u1: s.u0 + part[1] * s.L,
        v1: Math.min(top - s.ground, 1.2),
      })),
    );
    /** The band [u0, u1] is straight, clear and high enough. */
    const possible = (u0: number, u1: number, v0: number, v1: number) => {
      if (u0 < 0.12 || u1 > L - 0.12) return false;
      if (holes.some((h) => u1 > h.u0 - 0.3 && u0 < h.u1 + 0.3 && v0 < h.v1 + 0.3)) return false;
      const q = S.filter((s) => s.u1 > u0 + 0.01 && s.u0 < u1 - 0.01);
      return q.every(
        (s) =>
          v0 > s.partyWall - 0.4 &&
          v1 < Math.min(s.hA, s.hB) - 0.28 &&
          Math.abs(s.dx * q[0].dz - s.dz * q[0].dx) < 0.03 &&
          Math.abs(s.ground - q[0].ground) < 0.02,
      );
    };
    const balc = (byBuilding.get(G.b) ?? []).flatMap((q) => {
      const s = S.find((s) => {
        const ux = q[0] - s.a[0];
        const uz = q[2] - s.a[1];
        const d = -ux * s.dz + uz * s.dx;
        const t = ux * s.dx + uz * s.dz;
        return t > -0.5 && t < s.L + 0.5 && d > 0.2 && d < 1.6;
      });
      return s ? [{ s, u: s.u0 + (q[0] - s.a[0]) * s.dx + (q[2] - s.a[1]) * s.dz, v: q[1] - s.ground, l: q[4], p: q[5] }] : [];
    });
    const grille = (u0: number, u1: number, v0: number, v1: number, d: number, pattern: number, t: number) => {
      const s = segA((u0 + u1) / 2);
      const P = [point(s, u0, v0, d), point(s, u1, v0, d), point(s, u1, v1, d), point(s, u0, v1, d)];
      const w = u1 - u0;
      const h = v1 - v0;
      T.grilles.quad(
        P,
        [-s.dz, 0, s.dx],
        [
          [0, 0, w, h],
          [w, 0, w, h],
          [w, h, w, h],
          [0, h, w, h],
        ],
        [(t >> 16) & 255, (t >> 8) & 255, t & 255, pattern * 25],
      );
    };
    /** The same ironwork across the wall, from `d0` to `d1`. */
    const across = (u: number, v0: number, v1: number, d0: number, d1: number, pattern: number, t: number) => {
      const s = segA(u);
      const [w, h] = [d1 - d0, v1 - v0];
      T.grilles.quad(
        [point(s, u, v0, d0), point(s, u, v0, d1), point(s, u, v1, d1), point(s, u, v1, d0)],
        [s.dx, 0, s.dz],
        [
          [0, 0, w, h],
          [w, 0, w, h],
          [w, h, w, h],
          [0, h, w, h],
        ],
        [(t >> 16) & 255, (t >> 8) & 255, t & 255, pattern * 25],
      );
    };
    const streak = (u0: number, u1: number, v1: number, h: number, f: number, d = 0) => {
      const s = segA((u0 + u1) / 2);
      const P = [point(s, u0, v1 - h, d + 0.006), point(s, u1, v1 - h, d + 0.006), point(s, u1, v1, d + 0.006), point(s, u0, v1, d + 0.006)];
      const w = u1 - u0;
      T.dirt.quad(
        P,
        [-s.dz, 0, s.dx],
        [
          [0, 0, u0],
          [1, 0, u1],
          [1, 1, u1],
          [0, 1, u0],
        ],
        [f * 255, Math.min(255, h * 60), rand(gr, u0 * 100, v1 * 100) * 255, Math.min(255, w * 25)],
      );
    };
    /** Solid block set against the facade. */
    const cuboid = (s: Seg, ...[u0, u1, v0, v1, d0, d1, mat, t]: Cuboid) => {
      const o = [(t >> 16) & 255, (t >> 8) & 255, t & 255, mat * 16 + 8];
      const n = [-s.dz, 0, s.dx];
      const f = (P: number[][], N: number[], w: number, h: number) =>
        T.walls.quad(
          P,
          N,
          [
            [0, 0],
            [w, 0],
            [w, h],
            [0, h],
          ],
          o,
        );
      const X = (u: number, v: number, d: number) => point(s, u, v, d);
      f([X(u0, v0, d1), X(u1, v0, d1), X(u1, v1, d1), X(u0, v1, d1)], n, u1 - u0, v1 - v0);
      f([X(u1, v0, d0), X(u0, v0, d0), X(u0, v1, d0), X(u1, v1, d0)], [s.dz, 0, -s.dx], u1 - u0, v1 - v0);
      f([X(u1, v0, d1), X(u1, v0, d0), X(u1, v1, d0), X(u1, v1, d1)], [s.dx, 0, s.dz], d1 - d0, v1 - v0);
      f([X(u0, v0, d0), X(u0, v0, d1), X(u0, v1, d1), X(u0, v1, d0)], [-s.dx, 0, -s.dz], d1 - d0, v1 - v0);
      f([X(u0, v1, d1), X(u1, v1, d1), X(u1, v1, d0), X(u0, v1, d0)], [0, 1, 0], u1 - u0, d1 - d0);
      f([X(u0, v0, d0), X(u1, v0, d0), X(u1, v0, d1), X(u0, v0, d1)], [0, -1, 0], u1 - u0, d1 - d0);
    };
    const iron = hexa(ornaments?.iron ?? "#191a1c");
    const kit: Kit = {
      trim: bright,
      lay: add,
      block: (...r) => cuboid(segA((r[0] + r[1]) / 2), ...r),
      rail: (u0, u1, v0, v1, d) => grille(u0, u1, v0, v1, d, 0, iron),
      end: (u, v0, v1, d) => across(u, v0, v1, 0.02, d, 0, iron),
      face: (corners, [along, out], w, h, material, t) => {
        const s = segA(corners[0][0]);
        T.walls.quad(
          corners.map(([u, v, d]) => point(s, u, v, d)),
          along || out ? [s.dx * along - s.dz * out, 0, s.dz * along + s.dx * out] : [0, -1, 0],
          [
            [0, corners[0][1]],
            [w, corners[0][1]],
            [w, corners[0][1] + h],
            [0, corners[0][1] + h],
          ],
          [(t >> 16) & 255, (t >> 8) & 255, t & 255, material * 16 + 8],
        );
      },
    };
    /** Middle of a window, along the front. */
    const axis = (i: number, floor: number) => (floor && ornaments?.windows?.[i]) || (i + 0.5) * cw;
    /** Does this window open on a balcony? */
    const opens = (i: number, floor: number) =>
      ornaments?.running?.includes(floor) || ornaments?.balconies?.some(([j, from, to]) => j === floor && i >= from && i <= to) || false;
    const bays: Rect[] = [];
    const bay = (u0: number, u1: number, v0: number, v1: number, d: number, b: Bay) => {
      add(u0, u1, v0, v1, d, base, wall, b);
      bays.push(R[R.length - 1]);
    };

    /** Painted woodwork from the pavement to the board, tall windows on a low wall, and the glass door that lets customers in. */
    const storefront = (u0: number, u1: number, v: number, top: number, color: number, kind: string) => {
      const wood = blend(color, 0x1f2124, 0.35);
      const shutter = tradeOf(kind) * TRADE;
      add(u0 - 0.12, u1 + 0.12, v + 0.01, v + top + 0.62, 0.05, WALL.plaster, wood);
      const n = Math.max(2, Math.round((u1 - u0) / 1.35));
      const each = (u1 - u0) / n;
      const door = Math.floor(n / 2);
      for (let i = 0; i < n; i++) {
        const [a, b] = [u0 + i * each + 0.05, u0 + (i + 1) * each - 0.05];
        if (i === door) {
          sill((a + b) / 2, v);
          bay(a, b, v + 0.02, v + Math.min(top, 2.4), -0.12, { type: BAY.hall, hue: wood, part: 2, shutter });
        } else bay(a, b, v + 0.42, v + top, -0.02, { type: BAY.shopWindow, hue: wood, part: 3, shutter });
      }
    };
    const sill = (u: number, v: number) => {
      const s = segA(u);
      thresholds.push([...point(s, u, v, 0), Math.atan2(s.dx, -s.dz)]);
    };

    add(0, L, -0.7, Hmax + 0.01, 0, base, wall);
    const v4 = [[], [], [], []];
    const cache = (a: number[], b: number[], c: number[], d: number[]) => T.shadow.quad([a, b, c, d], [0, 1, 0], v4, []);
    for (const s of freeR ? [] : S)
      cache(point(s, s.u0, -0.7, BEHIND), point(s, s.u1, -0.7, BEHIND), point(s, s.u1, s.hB, BEHIND), point(s, s.u0, s.hA, BEHIND));
    const pane = !composition && style > 0.5 && isFree && cw > 1.5 && L > 1.9 && G.L > 1.9;
    /** Height of the street above the foot of the facade. */
    const rise = (u: number) => {
      const s = segA(u);
      const levels = [0.7, 1.5].map((d) => {
        const [x, , z] = point(s, Math.max(s.u0, Math.min(s.u1, u)), 0, d);
        return (E.street?.(x, z) ?? s.ground) - s.ground;
      });
      return Math.max(0, Math.min(...levels));
    };
    const climb = pane ? risesAlong(rise, nb, cw, S[0].u0, L, Hmax) : { foot: 0, more: [] };
    const { foot } = climb;
    /** The street in front of a bay, above the foot of the building. */
    const step = (i: number) => foot + (climb.more[i] ?? 0);
    const stepAt = (u: number) => step(Math.max(0, Math.min(nb - 1, Math.floor(u / cw))));
    const storeys: { j: number; v: number; h: number }[] = [];
    const rows = (first: number, each: number) => {
      for (let j = 0, v = foot; v + 2.2 < Hmax + 0.3 && j < 40; j++) {
        const h = j ? each : first;
        storeys.push({ j, v, h });
        v += h;
      }
    };
    // Floors stay at the same height all around the building: only the ground floor takes up the slope.
    let above = h0;
    while (above - foot < LOWEST) above += fh;
    const left = Hmax - foot - h0;
    if (!foot || above - foot < HIGHEST || balc.length || left < 2) rows(above - foot, fh);
    else rows(h0, Math.max(2.5, Math.min(3.6, left / Math.max(1, Math.round(left / fh)))));
    const last = storeys.filter((e) => e.v + e.h < Hmax + 0.5).length - 1;
    const wanted = Math.floor(random * nb);
    /** A wall or a fence comes across the way in. */
    const blocked = (i: number) => {
      const c = (i + 0.5) * cw;
      const [x, , z] = point(segA(c), c, 0, 0.7);
      return !!E.touching?.some(([a, b]) => besideLine([x, z], [a, b]).d < 1);
    };
    const fits = (i: number) => {
      const c = (i + 0.5) * cw;
      if (blocked(i)) return false;
      return step(i) - foot + 2.3 < (storeys[0]?.h ?? 0) - 0.2 && possible(c - 0.8, c + 0.8, step(i) + 0.01, step(i) + 2.4);
    };
    // Where the street has climbed too high for a door, or a wall comes against it, it opens a little further.
    const doorI = climb.more.length || blocked(wanted) ? (Array.from({ length: nb }, (_, k) => (wanted + k) % nb).find(fits) ?? wanted) : wanted;
    const doorOk = pane && style !== 6 && fits(doorI);
    // Base, floor string courses and cornice
    if (pane || (style > 0.5 && L > 3 && !freeR)) {
      const threshold = doorOk ? [(doorI + 0.5) * cw - 1, (doorI + 0.5) * cw + 1] : null;
      const bottom = style === 4 ? 0.25 : style > 5.5 ? 0.35 : 0.55;
      if (!shop && S.every((s) => s.partyWall < 1)) {
        // On a slope, the base climbs in steps, one per bay.
        const stretches = climb.more.length ? climb.more.map((_, i) => [i * cw, Math.min(L, (i + 1) * cw), step(i)]) : [[0, L, foot]];
        for (const [from, to, y] of stretches)
          for (const [a, b] of threshold
            ? [
                [from, Math.min(to, threshold[0])],
                [Math.max(from, threshold[1]), to],
              ]
            : [[from, to]])
            add(
              a,
              b,
              -0.7,
              y + bottom,
              0.022,
              style === 1 && random > 0.5 ? WALL.stone : WALL.concrete,
              style < 3 ? blend(wall, 0x8b857a, 0.6) : dark,
            );
      }
      if (style < 2.5)
        for (const e of storeys)
          if (e.j && e.v < Hmax - 0.6) add(0, L, e.v - 0.16, e.v, style < 1.5 ? 0.05 : 0.03, brick ? WALL.concrete : base, brick ? concrete : bright);
      if (style === 1 || (style === 2 && !brick) || (style === 5 && random > 0.6))
        S.forEach((s, i) => {
          const h = flats[i];
          if (Math.abs(s.hA - s.hB) < 0.25 && h > 5 && s.partyWall < h - 1.5)
            for (const [a, b, d] of [
              [0.62, 0.44, 0.05],
              [0.44, 0.3, 0.13],
              [0.3, 0.14, 0.24],
              [0.14, 0, 0.3],
            ])
              add(s.u0, s.u1, h - a, h - b, d, WALL.plaster, bright);
          // Usual under the roof of a tall old building: small blocks in a row.
          if (ornaments?.blocks ?? (style === 1 && !timber && h > 11 && random > 0.5))
            if (Math.abs(s.hA - s.hB) < 0.25 && h > 5 && s.partyWall < h - 1.5) corniceBlocks(kit, s.u0, s.u1, h - 0.3);
        });
      else if (style === 3 || style === 4 || style === 2 || style === 7)
        S.forEach((s, i) => {
          if (Math.abs(s.hA - s.hB) < 0.25 && flats[i] > 4 && s.partyWall < flats[i] - 1)
            add(s.u0, s.u1, flats[i] - (style === 3 ? 0.34 : 0.1), flats[i], 0.045, WALL.plaster, style === 4 ? 0x8d9194 : 0xd3d0c6);
        });
      if (style === 3 && brick) for (const e of storeys) if (e.j && e.v < Hmax - 0.6) add(0, L, e.v - 0.2, e.v, 0.012, WALL.concrete, 0xcfcabd);
      if (style === 3) {
        for (const e of storeys) if (e.j && e.v < Hmax - 0.3) add(0, L, e.v - 0.02, e.v + 0.012, -0.014, base, dark);
        for (let i = 1; i < nb; i++) add(i * cw - 0.01, i * cw + 0.01, 0.55, Hmax - 0.12, -0.014, base, dark);
      }
    }
    // Parapets of roof terraces: the wall rises above the roof, with a light coping
    if ((style === 3 || style === 4 || style === 7) && !freeR)
      S.forEach((s, i) => {
        const h = flats[i];
        const ha = 0.42;
        const e2 = 0.2;
        const m = (wall >> 16) & 255;
        const o = [m, (wall >> 8) & 255, wall & 255, base * 16 + 8];
        const ta = [0xb2, 0xb0, 0xa8, WALL.plaster * 16 + 8];
        if (Math.abs(s.hA - s.hB) > 0.3 || h < 5 || s.partyWall > h - 1) return;
        const h1 = Math.max(s.hA, s.hB);
        const a = s.u0 - (i ? 0 : 0.01);
        const b = s.u1 + 0.01;
        const q = (P: number[][], N: number[], w: number, g2: number, c: number[]) =>
          T.walls.quad(
            P,
            N,
            [
              [a, h],
              [a + w, h],
              [a + w, h + g2],
              [a, h + g2],
            ],
            c,
          );
        const w = b - a;
        q([point(s, a, h - 0.02, 0.0), point(s, b, h - 0.02, 0.0), point(s, b, h1 + ha, 0.0), point(s, a, h1 + ha, 0.0)], [-s.dz, 0, s.dx], w, ha, o);
        q([point(s, b, h - 0.3, -e2), point(s, a, h - 0.3, -e2), point(s, a, h1 + ha, -e2), point(s, b, h1 + ha, -e2)], [s.dz, 0, -s.dx], w, ha, [
          0x9a,
          0x98,
          0x92,
          WALL.concrete * 16 + 8,
        ]);
        q(
          [point(s, a, h1 + ha, 0.045), point(s, b, h1 + ha, 0.045), point(s, b, h1 + ha + 0.05, 0.045), point(s, a, h1 + ha + 0.05, 0.045)],
          [-s.dz, 0, s.dx],
          w,
          0.05,
          ta,
        );
        q(
          [
            point(s, a, h1 + ha + 0.05, 0.045),
            point(s, b, h1 + ha + 0.05, 0.045),
            point(s, b, h1 + ha + 0.05, -e2 - 0.045),
            point(s, a, h1 + ha + 0.05, -e2 - 0.045),
          ],
          [0, 1, 0],
          w,
          0.3,
          ta,
        );
        q(
          [
            point(s, b, h1 + ha, -e2 - 0.045),
            point(s, a, h1 + ha, -e2 - 0.045),
            point(s, a, h1 + ha + 0.05, -e2 - 0.045),
            point(s, b, h1 + ha + 0.05, -e2 - 0.045),
          ],
          [s.dz, 0, -s.dx],
          w,
          0.05,
          ta,
        );
      });
    // Edges of the floors of a school or of offices
    if (style === 7 && pane) for (const e of storeys) if (e.j && e.v < Hmax - 0.6) add(0, L, e.v - 0.13, e.v + 0.03, 0.1, WALL.concrete, bright);
    /** The end of a long building: one line of windows, those of its corridors. */
    const gable = style === 7 && G.L < 15 && G.L > 4 * cw;
    // Colored projecting volumes of recent buildings
    const protrusion = new Map<string, number>();
    const ochre = 0xc07f24;
    if (style === 4 && pane)
      for (let gi = 0; gi * 2 < nb; gi++)
        for (let gj = 1; gj * 2 <= last + 1; gj++) {
          const random = rand(gi, gj, gr + 1);
          if (random < 0.7) continue;
          const e0 = storeys[gj * 2 - 1];
          const e1 = storeys[Math.min(last, gj * 2)];
          const a = Math.max(0.3, gi * 2 * cw + 0.15);
          const b = Math.min(L - 0.3, (gi * 2 + 2) * cw - 0.15);
          if (!e0 || !e1 || b - a < 2.5 || !possible(a, b, e0.v, e1.v + e1.h - 0.05)) continue;
          add(a, b, e0.v + 0.02, e1.v + e1.h - 0.12, 0.42, WALL.plaster, random > 0.85 || !observed ? acc : ochre);
          for (const j of [e0.j, e1.j]) for (const i of [gi * 2, gi * 2 + 1]) protrusion.set(`${i},${j}`, 0.42);
        }
    if (style === 4 && pane && storeys[2]) add(0, L, 0.25, storeys[Math.min(2, last)].v, 0.0, WALL.plaster, blend(wall, 0x9a8f80, 0.42));

    /** The front of a shop, once it is known what opens there: its sign goes above, and stays on the facade. */
    const front = (k: number, o: Opening, from: number, { awning, y, ...board }: ReturnType<typeof plainBoard>) => {
      const u = (o.u0 + o.u1) / 2;
      const s = segA(u);
      const street = Math.max(from, rise(u));
      const wide = Math.min(Math.max(1.9, o.u1 - o.u0 + 0.24), 2 * Math.min(u, L - u) - 0.1, 5.6);
      fronts[k] = {
        at: point(s, u, street, 0),
        heading: Math.atan2(s.dx, -s.dz),
        width: o.u1 - o.u0,
        high: Math.min(s.hA, s.hB) - street,
        board: { wide, y: from + y - street, ...board },
        awning,
      };
    };
    // A garage opens through its own door; the other shops get bays of the ground floor.
    const garages = shops.filter(({ kind, u }) => /^(car|motorcycle|tyres)/.test(kind) && holes.some((h) => u > h.u0 - 5 && u < h.u1 + 5));
    const kept = new Set<number>();
    for (const [n, o] of shareOpenings(garages, holes, () => 0).entries()) {
      if (!o) continue;
      const { k, sign, out } = garages[n];
      const ends = [sign.band?.from, sign.band?.to].flatMap((p) => (p ? facing(S, p, out, 0.3).slice(0, 1) : [])).map(({ u }) => u);
      if (!sign.band || ends.length < 2) {
        front(k, o, 0, plainBoard(o));
        continue;
      }
      const [low, high] = sign.band.y;
      add(Math.min(...ends), Math.max(...ends), low, high, 0.04, WALL.plaster + SHARP, hexa(sign.band.tint));
      front(k, o, 0, { tall: Math.min(0.8, high - low - 0.1), y: (low + high) / 2, out: 0.05, awning: false });
    }
    // Its office has a window beside the door, behind a metal shutter.
    for (const { k } of pane ? garages : []) {
      const door = fronts[k] && holes[0];
      const i = door ? Array.from({ length: nb }, (_, b) => b).filter((b) => possible(b * cw + 0.3, (b + 1) * cw - 0.3, 0.1, 3.1))[0] : undefined;
      if (i === undefined) continue;
      kept.add(i);
      const [a, b] = [i * cw + 0.3, (i + 1) * cw - 0.3];
      add(a - 0.16, b + 0.16, 0, 3.1, 0.03, WALL.plaster + SHARP, 0xd9dadb);
      bay(a, b, 0.35, 2.95, -0.14, { type: BAY.curtain, hue: 0x8f959b, part: 3 });
    }
    if (pane && storeys[0]) {
      const others = shops.filter((q) => !garages.includes(q));
      const level = (u: number) => stepAt(u) - foot;
      const cells = (door: boolean) =>
        Array.from({ length: nb }, (_, i) => i)
          .filter((i) => !kept.has(i) && (door || !doorOk || i !== doorI))
          .map(
            (i): Opening => ({ u0: i * cw + 0.22, u1: (i + 1) * cw - 0.22, v0: 0, v1: Math.min(2.78, storeys[0].h - level((i + 0.5) * cw) - 0.62) }),
          );
      const fits = ({ u0, u1, v1 }: Opening) =>
        Math.abs(stepAt(u0) - stepAt(u1)) < 0.12 && possible(u0, u1, stepAt(u0) + 0.3, stepAt(u0) + v1 + 0.07);
      // The door of the building stays, unless nothing else is left.
      for (const door of [false, true]) {
        const waiting = others.filter(({ k }) => !fronts[k]);
        shareOpenings(waiting, cells(door), () => 0, fits).forEach((o, n) => {
          if (!o) return;
          const { k, sign, kind } = waiting[n];
          for (let i = Math.floor(o.u0 / cw); i <= Math.floor(o.u1 / cw); i++) kept.add(i);
          storefront(o.u0, o.u1, stepAt(o.u0), o.v1, sign.board, kind);
          front(k, o, stepAt(o.u0), plainBoard(o));
        });
      }
    }

    // Floors of plaster or stone, where the wall only shows in panels
    if (pane && ornaments?.panels)
      for (const e of storeys.filter(({ j }) => ornaments.panels!.includes(j))) {
        add(0, L, e.v, Math.min(Hmax, e.v + e.h), 0.008, WALL.plaster, bright);
        for (let i = 0; i <= nb; i++) {
          const from = i ? axis(i - 1, e.j) + 0.95 : 0.35;
          const to = i < nb ? axis(i, e.j) - 0.95 : L - 0.35;
          for (const [low, high] of [
            [0.42, 0.46],
            [0.56, 0.86],
          ].map(([a, b]) => [e.v + a * e.h - 0.75, e.v + b * e.h]))
            if (to - from > 0.35 && high > low) add(from, to, low, high, 0, base, wall);
        }
      }
    if (pane)
      for (const e of storeys)
        for (let i = 0; i < nb; i++) {
          if ((!e.j && kept.has(i)) || (gable && i !== nb >> 1)) continue;
          const c = axis(i, e.j);
          const open = opens(i, e.j);
          const random2 = rand(i, e.j, gr);
          const random3 = rand(e.j + 7, i, gr + 3);
          const h = rand(i * 3, e.j + 11, gr + 9);
          const D = protrusion.get(`${i},${e.j}`) ?? 0;
          const door = doorOk && !e.j && i === doorI;
          const store = shop && !e.j;
          let w = 1.15;
          let y0 = 0.95;
          let y1 = 2.3;
          let type: number = BAY.pvc;
          let depth = 0.2;
          if (style === 1) {
            w = Math.min(1.12, cw - 0.5);
            y0 = open ? 0.05 : e.j && (e.j < last || ornaments) ? 0.42 : e.j ? 0.75 : 1;
            y1 = Math.min(2.45, e.h - 0.42);
            type = random > 0.3 ? BAY.wood : BAY.pvc;
            depth = 0.24;
          } else if (style === 2) {
            w = 1.36;
            depth = 0.18;
          } else if (style === 3) {
            w = Math.min(1.75, cw - 1.05);
            y1 = 2.25;
            depth = 0.13;
          } else if (style === 4) {
            w = random2 > 0.55 ? Math.min(2.2, cw - 0.9) : 1.02;
            y0 = random3 > 0.5 ? 0.1 : 0.9;
            type = BAY.alu;
            depth = 0.17;
          } else if (style === 5) {
            if (random2 > 0.84) continue;
            type = random > 0.55 ? BAY.wood : BAY.pvc;
            depth = 0.2;
          } else if (style === 7) {
            w = gable ? 1.4 : cw - 0.34;
            y0 = 0.92;
            y1 = 2.95;
            type = BAY.alu;
            depth = 0.16;
          } else {
            w = cw * 0.72;
            y0 = e.h * 0.58;
            y1 = e.h * 0.84;
            type = BAY.workshop;
            depth = 0.12;
            if (random < 0.35 || e.v + e.h * 1.4 < Hmax) continue;
          }
          y1 = Math.min(y1, e.h - 0.3);
          /** What the street has climbed in front of this bay. */
          const up = e.j ? 0 : step(i) - foot;
          if (up) {
            // The window keeps its lintel; its sill goes up with the street, until there is no room for a window.
            y0 = Math.max(y0, up + 0.8);
            if (!store && !door && y1 - y0 < 0.75) continue;
          }
          const base0 = e.v + up;
          let u0 = c - w / 2;
          let u1 = c + w / 2;
          const v0 = e.v + y0;
          const v1 = e.v + y1;
          if (store) {
            const seen0 = i * cw + 0.22;
            const seen1 = (i + 1) * cw - 0.22;
            const roof = Math.min(2.78, e.h - up - 0.62);
            if (roof > 1.9 && possible(seen0, seen1, base0 + 0.3, base0 + roof + 0.07)) {
              sill(c, base0);
              bay(seen0, seen1, base0 + 0.34, base0 + roof, -0.16, {
                type: random2 > 0.7 ? BAY.curtain : BAY.shopWindow,
                hue: blend(acc, 0x202326, 0.5),
                part: 3,
              });
              add(seen0 - 0.12, seen1 + 0.12, base0 + roof + 0.02, base0 + roof + 0.58, 0.07, WALL.plaster, blend(acc, 0x2a2622, 0.35));
            }
            continue;
          }
          if (door) {
            const wood = style < 2.5 || style === 5;
            const dw = wood ? 1.24 : 1.7;
            const a0 = c - dw / 2;
            const a1 = c + dw / 2;
            if (possible(a0, a1, base0 + 0.02, base0 + 2.45)) {
              sill(c, base0);
              bay(a0, a1, base0 + 0.02, base0 + Math.min(2.42, e.h - up - 0.3), -0.26, {
                type: wood ? BAY.woodDoor : BAY.hall,
                hue: wood ? [0x4a2f22, 0x23392f, 0x5a1f1c, 0x26364d, 0x6b5a46][Math.floor(h * 5)] : 0x6f7478,
                part: 2,
              });
              if (wood) {
                add(a0 - 0.15, a0, base0, base0 + 2.58, 0.03, base === WALL.stone ? WALL.stone : WALL.plaster, bright);
                add(a1, a1 + 0.15, base0, base0 + 2.58, 0.03, base === WALL.stone ? WALL.stone : WALL.plaster, bright);
                add(a0 - 0.15, a1 + 0.15, base0 + 2.42, base0 + 2.6, 0.05, WALL.plaster, bright);
              } else add(a0 - 0.4, a1 + 0.4, base0 + 2.52, base0 + 2.66, 0.9, WALL.concrete, concrete);
            }
            continue;
          }
          if (!possible(u0 - 0.06, u1 + 0.06, v0, v1)) continue;
          const bal = balc.find((q) => Math.abs(q.v - e.v) < 0.5 && c > q.u - q.l / 2 - 0.3 && c < q.u + q.l / 2 + 0.3);
          const loggia = style === 4 && !D && !bal && e.j > 0 && rand(Math.floor(i / 2), Math.floor(e.j / 2), gr + 1) < 0.2;
          const shutter =
            (style > 1.5 && style < 5.5) || type === BAY.pvc
              ? random3 < 0.5
                ? 0
                : random3 < 0.72
                  ? 0.12 + 0.3 * random2
                  : random3 < 0.9
                    ? 0.5 + 0.2 * random2
                    : 1
              : style === 7 && random3 > 0.68
                ? 0.15 + 0.4 * random2
                : 0;
          if (loggia) {
            const l0 = i * cw + 0.22;
            const l1 = (i + 1) * cw - 0.22;
            if (possible(l0, l1, e.v + 0.05, e.v + e.h - 0.3)) {
              add(l0, l1, e.v + 0.06, e.v + e.h - 0.32, -1.35, WALL.plaster, blend(wall, 0x8a8378, 0.3));
              bay(l0 + 0.4, l1 - 0.55, e.v + 0.1, e.v + e.h - 0.55, -1.47, { type: BAY.alu, shutter: random3 > 0.7 ? 0.3 : 0, part: 0 });
              grille(l0, l1, e.v + 0.08, e.v + 1.06, -0.05, random > 0.5 ? 2 : 1, 0x3a3d40);
              plants.push([...point(segA(c), c + (random2 - 0.5) * 0.8, e.v + 0.07, -0.45), random2]);
            }
            continue;
          }
          if (bal) {
            w = Math.min(2.1, cw - 0.7);
            u0 = c - w / 2;
            u1 = c + w / 2;
            if (possible(u0, u1, e.v + 0.1, v1)) {
              bay(u0, u1, e.v + 0.06, v1, D - depth, { type: BAY.frenchDoor, shutter: shutter > 0.6 ? 0.25 : shutter, part: 0 });
              if (h > 0.55) plants.push([...point(segA(c), c + (h - 0.75) * 2.4, e.v + 0.02, 0.72), h]);
              continue;
            }
          }
          bay(u0, u1, v0, v1, D - depth, { type, shutter, part: style === 6 ? 4 : e.j ? 0 : 1 });
          const ap = style < 2.5 || style === 5;
          if (!open)
            add(
              u0 - (ap ? 0.08 : 0.03),
              u1 + (ap ? 0.08 : 0.03),
              v0 - (ap ? 0.075 : 0.04),
              v0,
              D + (ap ? 0.075 : 0.05),
              ap ? WALL.concrete : WALL.plaster,
              ap ? bright : style === 4 ? 0x8f9396 : 0xc4c0b6,
            );
          streak(u0 - 0.1, u1 + 0.1, v0 - 0.07, Math.min(1.5, y0 + 0.7), 0.14 + 0.42 * rand(i, e.j, gr + 21) ** 2, D);
          if (style === 1) {
            if (ornaments?.teeth) toothedFrame(kit, u0, u1, v0, v1, ornaments.teeth);
            else {
              add(u0 - 0.15, u0, v0, v1, 0.028, WALL.plaster, bright);
              add(u1, u1 + 0.15, v0, v1, 0.028, WALL.plaster, bright);
              if (!ornaments?.arches) add(u0 - 0.15, u1 + 0.15, v1, v1 + 0.17, 0.034, WALL.plaster, bright);
              if (!ornaments && (e.j === 1 || random > 0.7)) add(u0 - 0.2, u1 + 0.2, v1 + 0.17, v1 + 0.24, 0.11, WALL.plaster, bright);
            }
            if (ornaments?.arches) archedLintel(kit, u0, u1, v1, hexa(ornaments.arches));
            if (y0 < 0.8 && !open) grille(u0, u1, v0 + 0.02, e.v + 1.06, ornaments ? 0.16 : 0.03, 0, iron);
          }
          if (style === 7 && e.j) add(u0, u1, e.v + 0.1, v0 - 0.05, -0.05, WALL.plaster, acc);
          if (style === 2 || (style === 5 && brick)) add(u0 - 0.14, u1 + 0.14, v1, v1 + 0.2, 0.012, WALL.concrete, concrete);
          if (style === 3 && observed && u1 + 0.5 < (i + 1) * cw) add(u1 + 0.03, u1 + 0.5, v0, v1, 0.012, WALL.plaster, 0xa77a3c);
          if (timber && (e.j || storeys.length === 1)) {
            // Beams follow the windows: two posts, a sill and a lintel, then the floor below and the corner of the bay.
            const top = Math.min(e.v + e.h, Hmax - 0.05);
            const beam = (a: number, b: number, c: number, d: number) => add(a, b, c, d, 0.022, WALL.plaster, acc);
            for (const u of [u0 - 0.17, u1 + 0.02]) beam(u, u + 0.15, e.v, top);
            for (const v of [e.v, v0 - 0.18, v1 + 0.02]) beam(i * cw, (i + 1) * cw, v, v + 0.15);
            beam(i * cw, i * cw + 0.16, e.v, top);
            if (i === nb - 1) beam(L - 0.16, L, e.v, top);
          }
          if (stone && y0 >= 0.8) grille(u0, u1, v0 + 0.03, v0 + 0.3, 0.05, 0, acc);
          if (
            (style === 1 || style === 5) &&
            !stone &&
            !timber &&
            !ornaments &&
            random > (style === 1 ? 0.45 : 0.25) &&
            cw > w + 1.35 &&
            !(style === 1 && !e.j && h > 0.5)
          )
            for (const [a0, a1] of [
              [u0 - 0.17 - w / 2, u0 - 0.17],
              [u1 + 0.17, u1 + 0.17 + w / 2],
            ]) {
              add(a0, a1, v0 + 0.02, v1 - 0.02, 0.05, WALL.louver, acc);
            }
          if (style === 3 && rand(i, e.j, gr + 31) > 0.955)
            dishes.push([...point(segA(u1), u1 + 0.3, v0 + 0.5, 0.35), Math.atan2(segA(c).dx, -segA(c).dz)]);
        }
    if (ornaments && pane) {
      for (const j of ornaments.running ?? []) if (storeys[j]) balcony(kit, 0.1, L - 0.1, storeys[j].v, alongTheFront(0.1, L - 0.1));
      for (const [j, from, to] of ornaments.balconies ?? []) {
        if (!storeys[j]) continue;
        const [a, b] = [axis(from, j) - 0.98, axis(to, j) + 0.98];
        const between = Array.from({ length: to - from }, (_, k) => (axis(from + k, j) + axis(from + k + 1, j)) / 2);
        balcony(kit, a, b, storeys[j].v, [a + 0.2, ...between, b - 0.2]);
      }
      for (const j of ornaments.cornices ?? []) if (storeys[j]) bracketedCornice(kit, 0, L, storeys[j].v);
      if (ornaments.pillar) pillar(kit, ornaments.pillar.end === "left" ? 0 : L, ornaments.pillar);
      if (ornaments.dormers)
        for (let i = 0; i < nb; i++) {
          const c = axis(i, 1);
          const [low, high] = [Hmax + 0.35, Hmax + 1.85];
          kit.block(c - 0.62, c + 0.62, low - 0.3, high + 0.12, -1.7, -0.3, WALL.plaster + SHARP, 0x5f6a70);
          kit.block(c - 0.72, c + 0.72, high + 0.12, high + 0.2, -1.7, -0.14, WALL.plaster + SHARP, 0x6d787e);
          bays.push({ u0: c - 0.5, u1: c + 0.5, v0: low, v1: high, d: -0.29, mat: base, t: wall, bay: { type: BAY.wood, part: 0 } });
        }
    }
    const recesses: { s: Seg; u: number; v: number; l: number; side: number; n: number }[] = [];
    const surveyedRects = raiseGroundFloor(freeR ?? [], (u) => rise(u) - (composition?.ground ?? 0), Hmax - (composition?.ground ?? 0));
    if (composition) compose(composition);
    // A facade surveyed on a photo keeps its own doors and windows: the sign goes above the closest ones.
    if (composition) {
      const others = shops.filter((q) => !garages.includes(q));
      shareOpenings(others, bays, rise).forEach((o, n) => {
        if (!o) return;
        front(others[n].k, o, 0, composition.rects ? surveyedBoard(o, surveyedRects, composition.ground ?? 0) : plainBoard(o));
        // Every pane under its sign shows the same shop, not the curtains of a flat.
        const { wide } = fronts[others[n].k]!.board;
        const middle = (o.u0 + o.u1) / 2;
        for (const { u0, u1, v0, bay: pane } of bays)
          if (pane && v0 < o.v1 - 0.5 && Math.abs((u0 + u1) / 2 - middle) < Math.max(wide, o.u1 - o.u0) / 2)
            Object.assign(pane, {
              type: v0 - o.v0 > 0.25 ? BAY.shopWindow : BAY.hall,
              shutter: tradeOf(others[n].kind) * TRADE,
              hue: pane.hue ?? 0x2a2c2e,
            });
      });
    }
    if (style === 6 && !composition && isFree && G.L > 7 && !shop) {
      const c = L * (0.3 + 0.4 * random);
      const y = stepAt(c);
      if (possible(c - 1.6, c + 1.6, y + 0.02, y + 3.1))
        bay(c - 1.5, c + 1.5, y + 0.02, y + 3, -0.14, { type: BAY.garage, hue: blend(acc, 0x8a8f92, 0.6) });
    }
    if (isFree && !freeR && L > 3 && S.every((s) => s.partyWall < 1)) {
      for (let u = 0; u < L - 0.8; u += 3.2) streak(u, Math.min(L, u + 3.2), stepAt(u + 1.6) + 1.25, 1.95, 0.1 + 0.16 * rand(u, gr, 3));
    }
    S.forEach((s, i) => {
      if (s.L > 1.2 && flats[i] > 3.5 && !freeR)
        for (let u = s.u0; u < s.u1 - 0.5; u += 4) {
          const f = style === 4 ? 0.14 : 0.3;
          streak(u, Math.min(s.u1, u + 4), flats[i] - (style === 1 ? 0.62 : 0.1), Math.min(2.6, flats[i] * 0.3), f * (0.5 + rand(u, i, gr + 5)));
        }
    });
    if (style > 0.5 && style < 5.5 && isFree && !freeR && G.L > 5 && S[0].partyWall < 1) {
      const s = S[0];
      const h = flats[0];
      if (h > 4 && s.L > 0.5)
        pipes.push([...point(s, 0.16, 0, 0.075), h - (style === 1 ? 0.6 : 0.1), style === 3 ? 0x8f8b82 : style === 4 ? 0x7d8184 : 0x9a9c9b]);
    }

    // Grid, then merging of identical neighboring cells (2 mm overlap: no gap between two quads)
    const plain = (l: number[]) => {
      l.sort((a, b) => a - b);
      const r = [l[0]];
      for (const x of l) if (x - r[r.length - 1] > 0.003) r.push(x);
      return r;
    };
    const U = plain([...S.flatMap((s) => [s.u0, s.u1]), ...[...R, ...holes, ...cellars].flatMap((r) => [Math.max(0, r.u0), Math.min(L, r.u1)])]);
    const V = plain(
      [...flats, ...R.flatMap((r) => [r.v0, r.v1]), ...[...holes, ...cellars].map((h) => h.v1), ...holes.flatMap((h) => (h.v0 ? [h.v0] : []))].filter(
        (v) => v <= Hmax + 0.001,
      ),
    );
    const bare = U.length - 1;
    const nv = V.length - 1;
    if (bare < 1 || nv < 1) return;
    const rank = (A: number[], x: number) => {
      let a = 0;
      let b = A.length - 1;
      while (a < b) {
        const m = (a + b) >> 1;
        if (A[m] < x - 0.0031) a = m + 1;
        else b = m;
      }
      return a;
    };
    const C = new Int32Array(bare * nv).fill(-1);
    R.forEach((r, k) => {
      const a = rank(U, Math.max(0, r.u0));
      const b = rank(U, Math.min(L, r.u1));
      const c = rank(V, r.v0);
      const d = rank(V, Math.min(Hmax, r.v1));
      for (let j = c; j < d; j++) for (let i = a; i < b; i++) C[j * bare + i] = k;
    });
    for (const h of [...holes, ...cellars.map((c) => ({ ...c, v0: 0 }))])
      for (let j = 0; j < nv; j++)
        for (let i = 0; i < bare; i++)
          if ((!h.v0 || V[j] > h.v0 - 0.004) && V[j + 1] < h.v1 + 0.004 && U[i] > h.u0 - 0.004 && U[i + 1] < h.u1 + 0.004) C[j * bare + i] = -2;
    const segFrom = Array.from({ length: bare }, (_, i) => S.indexOf(segA((U[i] + U[i + 1]) / 2)));
    for (let i = 0; i < bare; i++) for (let j = 0; j < nv; j++) if ((V[j] + V[j + 1]) / 2 > flats[segFrom[i]]) C[j * bare + i] = -2;
    const key = (k: number) => (k < 0 ? "x" : R[k].bay ? `b${k}` : `${R[k].d},${R[k].mat},${R[k].t}`);
    const ids = new Map<string, number>();
    const I = new Int32Array(bare * nv);
    for (let q = 0; q < I.length; q++) {
      const k = key(C[q]);
      let v = ids.get(k);
      if (v === undefined) {
        v = ids.size;
        ids.set(k, v);
      }
      I[q] = v;
    }
    const oct = (r: Rect) => [(r.t >> 16) & 255, (r.t >> 8) & 255, r.t & 255, r.mat * 16 + 8];
    const done = new Uint8Array(bare * nv);
    const e = 0.002;
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < bare; i++) {
        const q = j * bare + i;
        if (done[q] || C[q] < 0) continue;
        const r = R[C[q]];
        if (r.bay) {
          done[q] = 1;
          continue;
        }
        let i1 = i + 1;
        while (i1 < bare && I[j * bare + i1] === I[q] && segFrom[i1] === segFrom[i] && !done[j * bare + i1]) i1++;
        let j1 = j + 1;
        outer: while (j1 < nv) {
          for (let k = i; k < i1; k++) if (I[j1 * bare + k] !== I[q] || done[j1 * bare + k]) break outer;
          j1++;
        }
        for (let b = j; b < j1; b++) for (let a = i; a < i1; a++) done[b * bare + a] = 1;
        const s = S[segFrom[i]];
        const ua = U[i] - (i ? e : 0);
        const ub = U[i1] + (i1 < bare ? e : 0);
        const goTo = V[j] - e;
        const vb = V[j1] + (j1 < nv ? e : 0);
        T.walls.quad(
          [point(s, ua, goTo, r.d), point(s, ub, goTo, r.d), point(s, ub, vb, r.d), point(s, ua, vb, r.d)],
          [-s.dz, 0, s.dx],
          [
            [ua, goTo],
            [ub, goTo],
            [ub, vb],
            [ua, vb],
          ],
          oct(r),
        );
      }
    // Returns between two cells of different depth
    const depth = (i: number, j: number) => {
      if (i < 0 || i >= bare || j < 0 || j >= nv) return { d: 0, r: null };
      const k = C[j * bare + i];
      return k < 0 ? { d: 0, r: null } : { d: R[k].d, r: R[k] };
    };
    for (let i = 0; i <= bare; i++)
      for (let j = 0; j < nv; ) {
        const A = depth(i - 1, j);
        const B = depth(i, j);
        const beyond = (i === 0 || i === bare) && holes.some((h) => (i ? h.u0 > L - 0.01 : h.u1 < 0.01) && V[j] > h.v0 - 0.01 && V[j] < h.v1);
        if (Math.abs(A.d - B.d) < 0.004 || (!A.r && !B.r) || beyond) {
          j++;
          continue;
        }
        const strong = A.d > B.d ? A : B;
        const src = strong.r ?? (A.r ?? B.r)!;
        const id = I[j * bare + Math.min(bare - 1, i)];
        const ia = I[j * bare + Math.max(0, i - 1)];
        let k = j + 1;
        while (k < nv && I[k * bare + Math.min(bare - 1, i)] === id && I[k * bare + Math.max(0, i - 1)] === ia) k++;
        const s = S[segFrom[Math.min(bare - 1, A.d > B.d && i ? i - 1 : i)]] ?? S[S.length - 1];
        const u = U[i];
        const g1 = A.d > B.d ? 1 : -1;
        const dh = Math.max(A.d, B.d);
        const db = Math.min(A.d, B.d);
        const goTo = V[j] - e;
        const vb = V[k] + e;
        const p0 = g1 > 0 ? dh : db;
        const p1 = g1 > 0 ? db : dh;
        T.walls.quad(
          [point(s, u, goTo, p0), point(s, u, goTo, p1), point(s, u, vb, p1), point(s, u, vb, p0)],
          [s.dx * g1, 0, s.dz * g1],
          [
            [p0, goTo],
            [p1, goTo],
            [p1, vb],
            [p0, vb],
          ],
          oct(src),
        );
        j = k;
      }
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i < bare; ) {
        const A = depth(i, j - 1);
        const B = depth(i, j);
        if (Math.abs(A.d - B.d) < 0.004 || (!A.r && !B.r) || (j === nv && A.d <= 0)) {
          i++;
          continue;
        }
        const strong = A.d > B.d ? A : B;
        const src = strong.r ?? (A.r ?? B.r)!;
        const id = j < nv ? I[j * bare + i] : -1;
        const ia = j ? I[(j - 1) * bare + i] : -1;
        let k = i + 1;
        while (k < bare && segFrom[k] === segFrom[i] && (j < nv ? I[j * bare + k] : -1) === id && (j ? I[(j - 1) * bare + k] : -1) === ia) k++;
        const s = S[segFrom[i]];
        const ua = U[i] - e;
        const ub = U[k] + e;
        const v = V[j];
        const top = A.d > B.d;
        const dh = Math.max(A.d, B.d);
        const db = Math.min(A.d, B.d);
        const P = top
          ? [point(s, ua, v, dh), point(s, ub, v, dh), point(s, ub, v, db), point(s, ua, v, db)]
          : [point(s, ua, v, db), point(s, ub, v, db), point(s, ub, v, dh), point(s, ua, v, dh)];
        T.walls.quad(
          P,
          [0, top ? 1 : -1, 0],
          [
            [ua, 0],
            [ub, 0],
            [ub, dh - db],
            [ua, dh - db],
          ],
          oct(src),
        );
        i = k;
      }
    S.forEach((s, i) => {
      if (Math.abs(s.hA - s.hB) < 0.012) return;
      const v = flats[i];
      const P = [point(s, s.u0, v - e, 0), point(s, s.u1, v - e, 0), point(s, s.u1, s.hB, 0), point(s, s.u0, s.hA, 0)];
      T.walls.quad(
        P,
        [-s.dz, 0, s.dx],
        [
          [s.u0, v],
          [s.u1, v],
          [s.u1, s.hB],
          [s.u0, s.hA],
        ],
        [(wall >> 16) & 255, (wall >> 8) & 255, wall & 255, base * 16 + 8],
      );
    });
    for (const r of bays) {
      const b = r.bay!;
      const s0 = segA(r.u0 + 0.01);
      const s1 = segA(r.u1 - 0.01);
      const w = r.u1 - r.u0;
      const h = r.v1 - r.v0;
      const P = [point(s0, r.u0, r.v0, r.d), point(s1, r.u1, r.v0, r.d), point(s1, r.u1, r.v1, r.d), point(s0, r.u0, r.v1, r.d)];
      const t = b.hue ?? 0xe8e6e0;
      const sd = (k: number) => rand(r.u0 * 97 + k, r.v0 * 89, gr + ig) * (k === 1 && b.dark ? 150 : 255);
      T.bays.quad(
        P,
        [-s0.dz, 0, s0.dx],
        [
          [0, 0, w, h],
          [w, 0, w, h],
          [w, h, w, h],
          [0, h, w, h],
        ],
        [b.type * 25, (b.shutter ?? 0) * 255, sd(1), sd(2), (t >> 16) & 255, (t >> 8) & 255, t & 255, (b.part ?? 0) * 50 + (b.sheltered ? 20 : 0)],
      );
    }
    for (const q of [...recesses.map((x) => ({ s: x.s, u: x.u, v: x.v, l: x.l, p: 1.2 })), ...balc]) {
      const a = q.u - q.l / 2;
      const b = q.u + q.l / 2;
      cache(point(q.s, a, q.v - 0.1, 0), point(q.s, b, q.v - 0.1, 0), point(q.s, b, q.v - 0.1, q.p), point(q.s, a, q.v - 0.1, q.p));
      cache(point(q.s, a, q.v, q.p), point(q.s, b, q.v, q.p), point(q.s, b, q.v + 0.9, q.p), point(q.s, a, q.v + 0.9, q.p));
    }
    for (const q of recesses) recess(q);
    // Balconies: slab, solid smooth guard rail
    for (const q of balc) {
      const s = q.s;
      const a = q.u - q.l / 2;
      const b = q.u + q.l / 2;
      const p = q.p;
      const bloc = (...r: Cuboid) => cuboid(s, ...r);
      bloc(a, b, q.v - 0.17, q.v, 0, p, WALL.concrete, 0xb8b2a6);
      if (style === 3) {
        bloc(a, b, q.v, q.v + 0.82, p - 0.07, p, WALL.plaster, acc);
        bloc(a, a + 0.05, q.v, q.v + 0.82, 0, p - 0.07, WALL.plaster, acc);
        bloc(b - 0.05, b, q.v, q.v + 0.82, 0, p - 0.07, WALL.plaster, acc);
        bloc(a, b, q.v + 0.98, q.v + 1.03, p - 0.06, p - 0.01, WALL.plaster, 0x8f9294);
        for (let u = a + 0.05; u < b; u += (b - a - 0.1) / Math.max(1, Math.round((b - a) / 1.4)))
          bloc(u - 0.015, u + 0.015, q.v + 0.8, q.v + 1, p - 0.05, p - 0.02, WALL.plaster, 0x8f9294);
        streak(a, b, q.v + 0.8, 0.8, 0.35, p);
      } else {
        grille(a, b, q.v + 0.03, q.v + 1.03, p - 0.03, 1, 0x4a4e52);
      }
      const partitions = Math.floor(q.l / 3.4);
      for (let k = 1; k <= partitions; k++) {
        const u = a + (q.l * k) / (partitions + 1);
        bloc(u - 0.03, u + 0.03, q.v, q.v + 1.95, 0.05, p - 0.1, WALL.plaster, 0xc9c5bb);
      }
    }

    /** Facade drawn after a photo. */
    function compose(c: Composition) {
      if (c.rects) {
        const o = c.ground ?? 0;
        const H = Hmax;
        const s = S[0];
        for (const [q, a, b, y, y2, d, x, z] of surveyedRects) {
          const v0 = y + o;
          const v1 = y2 + o;
          if (q === "h" && y < y2 - 1.7) sill((a + b) / 2, v0);
          if (q === "n") continue;
          if (q === "m" || q === "q" || q === "c")
            add(a, b, v0, v1, d, (q === "q" ? WALL.brick : q === "c" ? WALL.concrete : WALL.plaster) + SHARP, hexa(x as string));
          else if (q === "b") {
            const e = x as number;
            cuboid(s, a, b, v0, v1, d, e, WALL.plaster + SHARP, hexa(z!));
            if (e - d > 1 && v1 - v0 > 2) {
              cache(point(s, a, v0, e), point(s, b, v0, e), point(s, b, v1, e), point(s, a, v1, e));
              cache(point(s, a, v0, d), point(s, a, v0, e), point(s, a, v1, e), point(s, a, v1, d));
              cache(point(s, b, v0, e), point(s, b, v0, d), point(s, b, v1, d), point(s, b, v1, e));
            }
          } else if (q === "g") grille(a, b, v0, v1, d, x as number, hexa(z!));
          else
            bay(a, b, v0, v1, d, {
              type: q === "h" ? BAY.hall : q === "w" ? BAY.pvc : BAY.alu,
              shutter: (x as number) ?? 0,
              part: q === "h" ? 2 : 0,
              dark: q !== "w",
              sheltered: d < -0.6,
            });
        }
        // Parapets and shadow screen, with the set-backs of the top floor terraces
        const l = [...(c.insets ?? []), [L, L, 0]].sort((p, q) => p[0] - q[0]);
        const screen = (a: number, b: number, v0: number, v1: number, d: number) =>
          cache(point(s, a, v0, d), point(s, b, v0, d), point(s, b, v1, d), point(s, a, v1, d));
        let u = 0;
        for (const [a, b, p] of l) {
          for (const part of S) {
            const [from, to, top] = [Math.max(u, part.u0), Math.min(a, part.u1), stepped ? Math.min(part.hA, part.hB) : H];
            if (to <= from) continue;
            cuboid(s, from, to, top - 0.4, top, -0.22, 0.004, WALL.plaster, 0xa5a29b);
            screen(from, to, part.foot || -0.7, top, BEHIND);
          }
          if (b > a) {
            cuboid(s, a, b, H - 0.4, H, -p - 0.22, -p + 0.004, WALL.plaster, 0xa5a29b);
            screen(a, b, s.foot || -0.7, 10.8, BEHIND);
            screen(a, b, 10.8, H, -p - 0.3);
          }
          u = b;
        }
        return;
      }
      const he = c.storeys ?? fh;
      const ne = Math.max(1, Math.floor((Hmax + 0.35) / he));
      const ochreA = hexa(c.lighten ?? "#d8b277");
      const keep = hexa(c.keep ?? "#d6d8d4");
      const brick = 0xa3543a;
      for (const [t, x, w, ...z] of c.cols ?? []) {
        const u0 = x - w / 2;
        const u1 = x + w / 2;
        if (t === "O") add(u0, u1, 0, Hmax, z[0] ?? 0.42, WALL.plaster, 0xc0a47c);
        else if (t === "o") add(u0, u1, 0.3, Hmax - 0.35, 0.012, WALL.plaster, 0xcbb38c);
        else if (t === "R") add(u0, u1, 0, Hmax, -0.85, WALL.plaster, 0x5d5348);
        else if (t === "q")
          for (let v = 0.1, k = 0; v < Hmax - 0.3; v += 0.36, k++) {
            const e = k % 2 ? 0 : 0.12;
            add(u0 - (z[0] === 1 ? e : 0), u1 + (z[0] === 1 ? 0 : e), v, v + 0.36, 0.025, WALL.brick, brick);
          }
      }
      for (let j = 0; j < ne; j++) {
        const v = j * he;
        const random = rand(j, 3, gr + ig);
        for (const [t, x, w, y0 = 0, y1 = 0] of c.cols ?? []) {
          const u0 = x - w / 2;
          const u1 = x + w / 2;
          const random3 = rand(j, Math.round(x * 10), gr + 7);
          const h = rand(Math.round(x * 10), j, gr + 13);
          const shut = random3 < 0.42 ? 0 : random3 < 0.66 ? 0.15 + 0.35 * random : random3 < 0.86 ? 0.5 : 1;
          const top = Math.min(...S.filter((s) => s.u1 > u0 && s.u0 < u1).map((s) => Math.min(s.hA, s.hB)));
          if (v + 2.1 > top) continue;
          if (t === "F" || t === "G") {
            bay(u0, u1, v + 0.12, v + 2.28, -0.15, { type: BAY.frenchDoor, shutter: shut, part: 0 });
            grille(u0 - 0.02, u1 + 0.02, v + 0.14, v + 1.1, 0.035, 1, keep);
            add(u0 - 0.03, u1 + 0.03, v + 1.1, v + 1.17, 0.05, WALL.plaster, 0xe4e4e0);
            if (j) add(u0, u1, v - he + 2.3, v + 0.1, -0.03, WALL.plaster, ochreA);
            if (h > 0.93) plants.push([...point(segA(x), x + (h - 0.965) * 6, v + 0.2, 0.12), h]);
          } else if (t === "p") bay(u0, u1, v + 1.12, v + 2.22, -0.14, { type: BAY.pvc, shutter: shut > 0.9 ? 0.4 : 0, part: 1 });
          else if (t === "f") {
            bay(u0, u1, v + 0.95, v + 2.25, -0.14, { type: BAY.pvc, shutter: shut, part: 0 });
            add(u0 - 0.03, u1 + 0.03, v + 0.88, v + 0.95, 0.04, WALL.plaster, 0xc4c0b6);
            if (j) add(u0, u1, v - he + 2.27, v + 0.86, -0.02, WALL.plaster, ochreA);
          } else if (t === "B" || t === "C") {
            const n = t === "C" ? Math.max(1, Math.round(w / 3.4)) : 1;
            const l = w / n;
            for (let k = 0; k < n; k++) {
              const m = u0 + l * (k + 0.5);
              const dw = Math.min(2.2, l - 0.8);
              bay(m - dw / 2, m + dw / 2, v + 0.06, v + 2.26, -0.15, { type: BAY.frenchDoor, shutter: rand(k, j, gr + 5) > 0.7 ? 0.35 : 0, part: 0 });
              if (j && rand(k, j, gr + 17) > 0.6)
                plants.push([...point(segA(m), m + (rand(k, j, 5) - 0.5) * l * 0.7, v + 0.02, 0.85), rand(k, j, 23)]);
            }
            if (j) recesses.push({ s: segA(x), u: x, v, l: w, side: (j + (x > L / 2 ? 1 : 0)) % 2 ? 1 : -1, n });
          } else if (t === "v" && j < 2) {
            const b0 = v + (y0 || (j ? 0.25 : 0.55));
            const b1 = b0 + (y1 || 1.95);
            bay(u0, u1, b0, b1, -0.16, { type: BAY.wood, part: 1 });
            add(u0 - 0.13, u0, b0, b1, 0.02, WALL.plaster, 0xf0efea);
            add(u1, u1 + 0.13, b0, b1, 0.02, WALL.plaster, 0xf0efea);
            add(u0 - 0.13, u1 + 0.13, b1, b1 + 0.14, 0.02, WALL.plaster, 0xf0efea);
            add(u0 - 0.16, u1 + 0.16, b0 - 0.1, b0, 0.05, WALL.plaster, 0xe2e0d9);
            const bars = c.keep ? keep : 0x20241f;
            grille(u0 - 0.03, u1 + 0.03, b0 + 0.02, b1 - 0.04, 0.045, 1, bars);
            // Upstairs, a window down to the knees has a rail in front of it.
            if (j && b1 - b0 > 1.7) grille(u0 - 0.1, u1 + 0.1, b0 - 0.02, b0 + 0.5, 0.17, 1, bars);
          } else if (t === "m" && j < 2) {
            const b0 = v + (y0 || 1.25);
            const b1 = b0 + (y1 || 0.95);
            bay(u0, u1, b0, b1, -0.13, { type: BAY.pvc, part: 1 });
            add(u0 - 0.07, u0, b0 - 0.07, b1 + 0.07, 0.018, WALL.plaster, 0xefeee9);
            add(u1, u1 + 0.07, b0 - 0.07, b1 + 0.07, 0.018, WALL.plaster, 0xefeee9);
          } else if (t === "A" && !j) {
            const b0 = 0.55;
            const b1 = 2.65;
            bay(u0, u1, b0, b1, -0.2, { type: BAY.wood, part: 1 });
            grille(u0, u1, b0 + 0.02, b1 - 0.02, 0.0, 1, 0x3c4a40);
            for (let k = 0; k < 7; k++) {
              const e = k % 2 ? 0.2 : 0.32;
              const a0 = b0 - 0.1 + k * 0.32;
              add(u0 - e, u0, a0, Math.min(b1, a0 + 0.32), 0.03, WALL.brick, brick);
              add(u1, u1 + e, a0, Math.min(b1, a0 + 0.32), 0.03, WALL.brick, brick);
            }
            add(u0 - 0.32, u1 + 0.32, b1, b1 + 0.3, 0.04, WALL.brick, brick);
            add(u0 - 0.12, u1 + 0.12, b0 - 0.12, b0, 0.06, WALL.concrete, 0xb8b2a6);
          } else if (t === "d" && !j) {
            bay(u0, u1, 0.02, y0 || 2.2, -0.12, { type: BAY.garage, hue: 0x7fb58a });
          }
        }
      }
    }
    /** Balcony whose solid panel switches sides on each floor, the rest in light bars. */
    function recess(q: { s: Seg; u: number; v: number; l: number; side: number; n: number }) {
      const { s, v } = q;
      const p = 1.2;
      const a = q.u - q.l / 2;
      const b = q.u + q.l / 2;
      const red = hexa(composition?.accent ?? "#b64a33");
      const bright = hexa(composition?.keep ?? "#d6d8d4");
      const X = (u: number, y: number, d: number) => point(s, u, y, d);
      const bloc = (...r: Cuboid) => cuboid(s, ...r);
      const flank = (u: number) => {
        const P = [X(u, v + 0.02, 0.02), X(u, v + 0.02, p - 0.04), X(u, v + 1.02, p - 0.04), X(u, v + 1.02, 0.02)];
        const w = p - 0.06;
        T.grilles.quad(
          P,
          [s.dx, 0, s.dz],
          [
            [0, 0, w, 1],
            [w, 0, w, 1],
            [w, 1, w, 1],
            [0, 1, w, 1],
          ],
          [(bright >> 16) & 255, (bright >> 8) & 255, bright & 255, 25],
        );
      };
      bloc(a, b, v - 0.17, v, 0, p, WALL.concrete, 0xb5afa2);
      const w = q.l / q.n;
      for (let k = 0; k < q.n; k++) {
        const c = k % 2 ? -q.side : q.side;
        const u0 = a + k * w;
        const u1 = u0 + w;
        const m = c > 0 ? u1 - w * 0.42 : u0 + w * 0.42;
        const [r0, r1, g0, g1] = c > 0 ? [m, u1, u0, m] : [u0, m, m, u1];
        bloc(r0, r1, v, v + 0.98, p - 0.06, p, WALL.plaster, red);
        grille(g0, g1, v + 0.02, v + 1.0, p - 0.03, 1, bright);
        if (k > 0) bloc(u0 - 0.03, u0 + 0.03, v, v + 1.9, 0.02, p - 0.08, WALL.plaster, 0xc9c5bb);
        if (!k) c < 0 ? bloc(a, a + 0.05, v, v + 0.98, 0, p - 0.06, WALL.plaster, red) : flank(a + 0.02);
        if (k === q.n - 1) c > 0 ? bloc(b - 0.05, b, v, v + 0.98, 0, p - 0.06, WALL.plaster, red) : flank(b - 0.02);
      }
      bloc(a, b, v + 1.0, v + 1.05, p - 0.065, p - 0.005, WALL.plaster, 0xdadbd7);
      streak(a, b, v - 0.0, 0.17, 0.5, p);
    }
  };
  for (const [k, group] of groups.entries()) {
    yield;
    raise(group, k);
  }
  // Blind walls between two roof levels
  let k = 0;
  const D = E.setbacks;
  for (const [b, m] of E.batches) {
    const style = E.styles[b];
    const sharp = style?.[6] === "sharp";
    const wall = style ? (sharp ? hexa(style[4]) : blend(hexa(style[4]), 0x8a8378, 0.12)) : 0xc8c0b2;
    const o = [(wall >> 16) & 255, (wall >> 8) & 255, wall & 255, (sharp ? WALL.plaster + SHARP : WALL.roughcast) * 16 + 8];
    for (let t = 0; t < m; t += 3, k += 9) {
      const P = [0, 1, 2].map((q) => [D[k + q * 3], D[k + q * 3 + 1], D[k + q * 3 + 2]]);
      const e1 = P[1].map((x, i) => x - P[0][i]);
      const e2 = P[2].map((x, i) => x - P[0][i]);
      const N = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const l = Math.hypot(...N);
      if (l < 1e-6) continue;
      const n = N.map((x) => x / l);
      const tx = Math.hypot(n[2], n[0]) || 1;
      const T = batch(P[0][0], P[0][2]).walls;
      const b0 = T.nb;
      for (const p of P) {
        T.p.push(...p);
        T.n.push(n[0] * 127, n[1] * 127, n[2] * 127);
        T.g.push((p[0] * n[2] - p[2] * n[0]) / tx, p[1]);
        T.o.push(...o);
      }
      T.i.push(b0, b0 + 1, b0 + 2);
    }
  }
  return { batches: [...batches.values()], pipes, thresholds, fronts, dishes, plants };
}
