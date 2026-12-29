import { WALL } from "../material-maps.ts";

/**
 * What gives an old front its face, read on a photo: its frames, its balconies, its ironwork.
 * Floors are counted from the street: 0 is the ground floor. Windows are counted from the left, as seen from the street, starting at 0.
 */
export interface Ornaments {
  /** Stone or plaster of the frames, the string courses and the balconies. */
  trim?: string;
  /** Frames that bite into the wall like teeth, one long block, one short block: how wide they are, 1 being usual. */
  teeth?: number;
  /** Lintels raised in the middle, like an arch, and their tint. */
  arches?: string;
  /** Floors made of `trim`, where the material of the wall only fills a panel between two windows. */
  panels?: number[];
  /** Floors with a balcony along the whole front. */
  running?: number[];
  /** Balconies that hold some windows only: floor, first window, last window. */
  balconies?: [number, number, number][];
  /** Floors that stand on a cornice with its brackets. */
  cornices?: number[];
  /** Small blocks under the main cornice. */
  blocks?: boolean;
  iron?: string;
  /** Middle of each window, in meters from the left, when they are not evenly spread. */
  windows?: number[];
  /** Windows set in the slope of a mansard roof, above the front. */
  dormers?: boolean;
  /** Round pillar with rings at one end: radius, then where it starts and stops above the street. */
  pillar?: { end: "left" | "right"; radius: number; from: number; to: number };
}
/** What a front lends to its ornaments. `d`: how far from the wall. */
export interface Kit {
  /** Flat piece laid on the wall. */
  lay: (u0: number, u1: number, v0: number, v1: number, d: number, material: number, tint: number) => void;
  /** Solid block, from `d0` to `d1`. */
  block: (u0: number, u1: number, v0: number, v1: number, d0: number, d1: number, material: number, tint: number) => void;
  /** Ironwork, parallel to the wall. */
  rail: (u0: number, u1: number, v0: number, v1: number, d: number) => void;
  /** Ironwork, across: the end of a balcony. */
  end: (u: number, v0: number, v1: number, d: number) => void;
  /** Quad of a round piece: corners `[u, v, d]`, and which way it looks, along the wall then out of it. */
  face: (corners: number[][], out: [number, number], wide: number, high: number, material: number, tint: number) => void;
  trim: number;
}
const TOOTH = 0.31;
const BALCONY = { deep: 0.68, thick: 0.13, rail: 1.0 };

/** Toothed frame of a window, and its lintel. */
export function toothedFrame({ lay, trim }: Kit, u0: number, u1: number, v0: number, v1: number, wideness: number) {
  for (let v = v0 - 0.1, k = 0; v < v1 + 0.02; v += TOOTH, k++) {
    const wide = (k % 2 ? 0.46 : 0.24) * wideness;
    const top = Math.min(v + TOOTH, v1 + 0.02);
    lay(u0 - wide, u0, v, top, 0.014, WALL.stone, trim);
    lay(u1, u1 + wide, v, top, 0.014, WALL.stone, trim);
  }
  lay(u0 - 0.46 * wideness, u1 + 0.46 * wideness, v1 + 0.02, v1 + 0.34, 0.014, WALL.stone, trim);
}
/** Lintel that rises in the middle, as an arch does. */
export function archedLintel({ lay, trim }: Kit, u0: number, u1: number, v1: number, tint: number) {
  const c = (u0 + u1) / 2;
  const w = (u1 - u0) / 2;
  lay(u0 - 0.2, u1 + 0.2, v1, v1 + 0.2, 0.03, WALL.plaster, trim);
  for (const [share, high] of [
    [0.86, 0.27],
    [0.62, 0.32],
    [0.34, 0.35],
  ])
    lay(c - (w + 0.2) * share, c + (w + 0.2) * share, v1 + 0.2, v1 + high, 0.03, WALL.plaster, trim);
  lay(u0 + 0.04, u1 - 0.04, v1 + 0.03, v1 + 0.15, 0.045, WALL.plaster, tint);
}
/** Balcony between two points of the front, on its brackets: under each pier for a window or two, close to each other when it runs along the wall. */
export function balcony({ block, rail, end, trim }: Kit, a: number, b: number, floor: number, brackets: number[], deep = BALCONY.deep) {
  block(a, b, floor - BALCONY.thick + 0.02, floor + 0.02, 0, deep, WALL.plaster, trim);
  block(a + 0.04, b - 0.04, floor - BALCONY.thick - 0.08, floor - BALCONY.thick + 0.02, 0, deep - 0.09, WALL.plaster, trim);
  const under = floor - BALCONY.thick - 0.08;
  for (const u of brackets) {
    block(u - 0.085, u + 0.085, under - 0.16, under, 0, deep - 0.16, WALL.plaster, trim);
    block(u - 0.075, u + 0.075, under - 0.34, under - 0.16, 0, deep * 0.45, WALL.plaster, trim);
    block(u - 0.065, u + 0.065, under - 0.52, under - 0.34, 0, deep * 0.2, WALL.plaster, trim);
  }
  rail(a + 0.03, b - 0.03, floor + 0.03, floor + BALCONY.rail, deep - 0.04);
  for (const u of [a + 0.03, b - 0.03]) end(u, floor + 0.03, floor + BALCONY.rail, deep - 0.04);
}
/** Cornice on brackets under a floor. */
export function bracketedCornice({ block, trim }: Kit, a: number, b: number, floor: number) {
  block(a, b, floor - 0.12, floor + 0.02, 0, 0.3, WALL.plaster, trim);
  block(a, b, floor - 0.2, floor - 0.12, 0, 0.22, WALL.plaster, trim);
  const n = Math.max(1, Math.round((b - a) / 0.62));
  for (let k = 0; k < n; k++) {
    const u = a + ((k + 0.5) * (b - a)) / n;
    block(u - 0.07, u + 0.07, floor - 0.42, floor - 0.2, 0, 0.19, WALL.plaster, trim);
  }
}
/** Small blocks in a row under the cornice of the roof. */
export function corniceBlocks({ block, trim }: Kit, a: number, b: number, under: number) {
  const n = Math.max(1, Math.round((b - a) / 0.42));
  for (let k = 0; k < n; k++) {
    const u = a + ((k + 0.5) * (b - a)) / n;
    block(u - 0.07, u + 0.07, under - 0.15, under, 0, 0.13, WALL.plaster, trim);
  }
}
/** Round pillar at the corner of a building: rings of stone, one on top of the other. */
export function pillar({ face, trim }: Kit, u: number, { radius, from, to }: NonNullable<Ornaments["pillar"]>) {
  const RING = 0.56;
  const sides = 22;
  const ring = (r: number, low: number, high: number) => {
    for (let k = 0; k < sides; k++) {
      const [a, b] = [k, k + 1].map((i) => (i / sides) * Math.PI * 2);
      const at = (t: number, v: number) => [u + Math.cos(t) * r, v, -radius * 0.35 + Math.sin(t) * r];
      const m = (a + b) / 2;
      face([at(b, low), at(a, low), at(a, high), at(b, high)], [Math.cos(m), Math.sin(m)], b - a, high - low, WALL.stone, trim);
    }
  };
  // Closed underneath, on a wider ring: seen from the sidewalk, a pillar is never a hollow tube.
  ring(radius + 0.07, from - 0.12, from + 0.1);
  for (let k = 0; k < sides; k += 2) {
    const at = (i: number, r: number) => [
      u + Math.cos((i / sides) * Math.PI * 2) * r,
      from - 0.12,
      -radius * 0.35 + Math.sin((i / sides) * Math.PI * 2) * r,
    ];
    face([at(k, 0), at(k, radius + 0.07), at(k + 1, radius + 0.07), at(k + 2, radius + 0.07)], [0, 0], 1, 1, WALL.stone, trim);
  }
  for (let v = from; v < to - 0.1; v += RING) {
    ring(radius, v, Math.min(to, v + RING - 0.03));
    ring(radius - 0.02, v + RING - 0.03, Math.min(to, v + RING));
  }
}
/** Brackets of a balcony that runs along a front of `length`, every 90 cm or so. */
export const alongTheFront = (a: number, b: number) => {
  const n = Math.max(2, Math.round((b - a) / 0.92));
  return Array.from({ length: n }, (_, k) => a + 0.18 + (k * (b - a - 0.36)) / (n - 1));
};
