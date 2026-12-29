import { dist, distSegment, inPolygon, type P } from "./geo.ts";
import { PARIS, type Region } from "./regions.ts";
import type { Panel } from "./roofs.ts";

/** 0 blind, 1 suburb (before 1915), 2 brick (1915-1949), 3 slab and tower (1950-1985), 4 recent, 5 house, 6 workshop or warehouse, 7 school or offices. */
export interface Style {
  style: number;
  storey: number;
  baySpan: number;
  seed: number;
  wall: string;
  accent: string;
  shop: boolean;
  /** Same words as `materialMap` in a survey. */
  material?: string;
}
interface Bat {
  id: string;
  nature: string;
  usage: string | null;
  usage2: string | null;
  storeys: number | null;
  year: number | null;
  walls: string | null;
  roof?: string | null;
  lite: boolean;
  polys: P[][][];
}
export interface Survey {
  /** Usual facade it starts from: `recipes.ts`. */
  recipe?: string;
  wall?: string;
  /** stone (sawn blocks with window guards), blocks (the same without), rubble, brick, timber (beams and plaster), plaster whatever its color, or sharp for a smooth plaster. */
  materialMap?: string;
  accent?: string;
  style?: number;
  baySpan?: number;
  balconies?: string;
  note?: string /** Flat roof terrace, height above the foot of the building. */;
  roof?: number /** Roof tint, where a tree hides it on the aerial photo. */;
  roofing?: string /** Lean-to with another covering: faces entirely below this altitude. */;
  lowRoofing?: { under: number; tint: string };
  compositions?: {
    heading: number;
    length?: number;
    wall?: string;
    materialMap?: string;
    cols?: unknown[];
    insets?: number[][];
    assumed?: boolean;
  }[];
  photos?: { a: [number, number]; b: [number, number]; h: number; f: string; hollow?: number[][] }[];
}

const hatched = (s: string) => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  // Two buildings side by side have almost the same number: without this last stir, a whole street got the same wall.
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const choose = <T>(t: T[], x: number) => t[Math.floor(x * t.length) % t.length];
/** Land registry codes used by BD TOPO: 1 stone, 2 millstone, 3 concrete, 4 brick, 5 breeze block, 6 wood, 9 other, 0 unknown; the second digit is the secondary material. */
const BROWNS = ["#a8705a", "#96644f", "#b98a6c", "#a4553c"];
/** Share of the walls declared as brick where it really shows from the street. Of eleven such buildings checked on photos, eight were plastered or built of stone. */
const BARE_BRICK = 0.27;
const MILLSTONES = ["#a18c70", "#988367", "#a89679"];

/** Facade derived from the period, height, use and material declared in BD TOPO, then from the habits of the region; a photo survey always wins. */
export function styleOf(b: Bat, height: number, flat: boolean, survey?: Survey, region: Region = PARIS): Style {
  const g = hatched(b.id);
  const g2 = hatched(`${b.id}b`);
  const an = b.year;
  const area = Math.abs(
    b.polys[0][0].reduce((s, p, i, a) => {
      const q = a[(i + 1) % a.length];
      return s + p[0] * q[1] - q[0] * p[1];
    }, 0) / 2,
  );
  const housing = /R.sidentiel/.test(`${b.usage} ${b.usage2}`);
  let style = 1;
  // A shed is never as high as a house: the map calls "light" some whole blocks of flats, and a warehouse has no window.
  const shed = (b.lite || /Agricole|Annexe/.test(b.usage ?? "")) && height < 8;
  const large = !housing && area > 350;
  if (shed || (height < 4 && !b.storeys) || (/Industriel/.test(b.usage ?? "") && !b.storeys && height < 12)) style = 6;
  else if (an && an >= 1986) style = 4;
  else if (an && an >= 1950) style = height > 9 ? (large ? 7 : 3) : housing ? 5 : 6;
  else if (an && an >= 1915) style = height > 10 ? 2 : 5;
  else if (an) style = height > 7.5 ? 1 : 5;
  else style = large ? (height > 8.5 ? 7 : 6) : height < 8 ? 5 : flat && height > 14 ? 3 : 1;
  // Concrete roof terrace on a building declared pre-war: the date is that of the plot, the building is newer.
  if (an && an < 1950 && flat && height > 12 && b.roof?.startsWith("4")) style = 3;
  if (area < 26 && height > 3.2 && !housing) style = 0; // technical shed: lock office, substation, chimney
  style = survey?.style ?? style;
  // Declared material: most of the time, the brick of an old building hides under plaster.
  const mu = b.walls ?? "";
  const brick = mu[0] === "4" && style !== 4 && style < 6 && g2 < (region === PARIS ? BARE_BRICK : 0.72);
  const millstone = mu[0] === "2" && style !== 4 && style < 6;
  // Old houses follow their region. What nobody declared is only assumed for part of them: a street is never all the same.
  const old = (style === 1 || style === 2 || style === 5) && (!an || an < 1950);
  const assumed = old && !mu && region !== PARIS;
  const stones = region.stones && old && (mu[0] === "1" ? g2 < 0.75 : assumed && region.usual === "stone" && g2 < 0.5) ? region.stones : null;
  const usualBrick = assumed && region.usual === "brick" && g2 < 0.8;
  // Beams are never assumed: only where IGN declares wood.
  const timber = mu[0] === "6" && old && region.timber && (!an || an < 1915) ? region.timber : null;
  const bricks = region.bricks ?? PARIS.bricks!;
  // Said out loud, or a red or ocher plaster would be drawn as brick or millstone.
  const rendered = old && region !== PARIS && !survey?.wall && !brick && !usualBrick && !millstone && !(style === 2 && !mu && region.bricks);
  const n = b.storeys && b.storeys > 0 ? b.storeys : Math.max(1, Math.round(height / (style === 7 ? 3.5 : style === 1 ? 3.1 : 2.85)));
  const storey = Math.min(3.7, Math.max(2.55, (height - (style === 3 || style === 7 ? 0.9 : 0.5)) / n));
  const wall =
    survey?.wall ??
    (brick || usualBrick
      ? choose(style === 3 ? BROWNS : bricks, g)
      : millstone
        ? choose(MILLSTONES, g)
        : stones
          ? choose(stones.tints, g)
          : style === 2 && !mu && region.bricks
            ? choose(bricks, g)
            : style === 3
              ? choose(["#d8cfbe", "#d2ccc2", "#ddd6ca", "#cbc3b4"], g)
              : style === 4
                ? choose(["#e6e3dc", "#dcd8cf", "#d6cdbf", "#e0dad0"], g)
                : style === 6
                  ? choose(["#b9b7b0", "#c4beb2", "#aeb0b0"], g)
                  : style === 7
                    ? choose(["#dcd6ca", "#d6d0c4", "#e2ddd2", "#cfcabf"], g)
                    : choose(region.plasters, g));
  const accent =
    survey?.accent ??
    (timber
      ? choose(timber, g2)
      : style === 1 || style === 5
        ? choose(region.shutters, g2)
        : style === 3
          ? choose(["#8fa3a8", "#b98a5e", "#a9a59c", "#7f8f7a"], g2)
          : style === 7
            ? choose(["#7f9aa6", "#8d9b8c", "#b08a5e", "#a2614a", "#6f8f94"], g2)
            : choose(["#6b6f73", "#7a4634", "#8a7a62", "#4c5a63"], g2));
  return {
    style,
    storey: +storey.toFixed(2),
    baySpan: survey?.baySpan ?? [3, 2.7, 3, 3.15, 3.4, 3.1, 4.5, 2.7][style],
    seed: +(g * 100).toFixed(2),
    wall,
    accent,
    shop: /Commercial/.test(`${b.usage} ${b.usage2}`) && (style === 1 || style === 2),
    material: survey?.materialMap ?? (timber ? "timber" : stones ? (stones.cut ? "blocks" : "rubble") : rendered ? "plaster" : undefined),
  };
}

/** Height, from the foot of the panel, up to which a neighboring building touches it: no window below. */
export function sharedWall(panel: Panel, self: number, neighbors: { i: number; polys: P[][][]; h: number; box: number[] }[]): number {
  const L = dist(panel.a, panel.b);
  if (L < 0.01) return 99;
  const n: P = [(panel.b[1] - panel.a[1]) / L, -(panel.b[0] - panel.a[0]) / L];
  const m: P = [(panel.a[0] + panel.b[0]) / 2 + n[0] * 0.7, (panel.a[1] + panel.b[1]) / 2 + n[1] * 0.7];
  let h = 0;
  for (const v of neighbors)
    if (v.i !== self && m[0] >= v.box[0] && m[0] <= v.box[2] && m[1] >= v.box[1] && m[1] <= v.box[3] && v.polys.some((q) => inPolygon(m, q)))
      h = Math.max(h, v.h);
  return h;
}
export const near = (panel: Panel, points: P[], d: number) => points.some((q) => distSegment(q, panel.a, panel.b) < d);

/** Balconies: [x, y (altitude), z, angle, width, depth, color index]. */
/** Whole fronts: under a roof with several slopes, a wall is made of several panels, as high as the lowest of them. */
export function fronts<T extends Panel>(panels: T[]): T[] {
  const whole: T[] = [];
  for (const p of panels) {
    const last = whole[whole.length - 1];
    if (last && p.s > 0.01 && p.L === last.L && dist(p.a, last.b) < 0.03) {
      whole[whole.length - 1] = { ...last, b: p.b, hA: Math.min(last.hA, p.hA), hB: Math.min(last.hB, p.hB) };
    } else whole.push(p);
  }
  return whole;
}
export function balconies(panel: Panel, style: Style, bat: Survey | undefined, origin: { x: number; y: number }, color: number): number[][] {
  if (style.style !== 3 && style.style !== 4) return [];
  const nb = Math.floor(panel.L / style.baySpan);
  if (nb < 2 || panel.s > 0.01 || dist(panel.a, panel.b) < panel.L * 0.97) return [];
  const w = panel.L / nb;
  // Nobody invents a balcony: without a survey, the facade stays flat.
  const pattern = bat?.balconies;
  if (!pattern) return [];
  const d: P = [(panel.b[0] - panel.a[0]) / panel.L, (panel.b[1] - panel.a[1]) / panel.L];
  const n: P = [d[1], -d[0]];
  const angle = Math.atan2(d[1], d[0]);
  const r: number[][] = [];
  for (let i = 0; i < nb; ) {
    if (pattern[i % pattern.length] !== "B") {
      i++;
      continue;
    }
    let f = i;
    while (f < nb && pattern[f % pattern.length] === "B") f++;
    const c = ((i + f) / 2) * w;
    const l = (f - i) * w - 0.25;
    const depth = style.style === 3 ? 1.15 : 1.35;
    for (let e = 1; e * style.storey + 2.3 < Math.min(panel.hA, panel.hB); e++)
      r.push([
        panel.a[0] + d[0] * c + (n[0] * depth) / 2 - origin.x,
        panel.ground + e * style.storey,
        origin.y - (panel.a[1] + d[1] * c + (n[1] * depth) / 2),
        angle,
        l,
        depth,
        color,
      ]);
    i = f;
  }
  return r;
}
