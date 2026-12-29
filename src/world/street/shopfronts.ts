import type { Zone } from "../../data/zone.ts";
import { isRaised } from "../../game/obstacles.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { d2, projected } from "../../shared/geometry.ts";
import { closest, type Street } from "./network.ts";
import { type ShopSurvey, type Sign, signOf } from "./trades.ts";

/** A shop of the map: its sign, and the facade it opens on. */
export interface Shop {
  sign: Sign;
  /** Kind of trade, in the words of OpenStreetMap. */
  kind: string;
  /** Where its front is wanted: a point of the facade, and the way out. */
  q: V2;
  out: V2;
  width: number;
}
/** What really opens on the street for a shop: a sign hangs above this, never above a blank wall. */
export interface Front {
  /** Middle of the opening, at the level of the street. */
  at: number[];
  /** Where it looks. */
  heading: number;
  width: number;
  /** Height of the facade there. */
  high: number;
  board: Board;
  /** A survey already hung one. */
  awning: boolean;
}

export interface Storefront extends Shop {
  front: Front | null;
}

/** Width of an ordinary front, in meters. */
const FRONT = 4.6;
/** Farther than this from any facade, the map speaks of a stall. */
const REACH = 24;

/** The shops of the map, each on the closest facade that looks at a street. */
export function shopsOf(zone: Zone, panels: number[][], streets: Street[], surveys: ShopSurvey[]): Shop[] {
  const facades = panels
    .filter((q) => !isRaised(q))
    .map((q) => ({ a: [q[1] / 100, q[2] / 100] as V2, b: [q[3] / 100, q[4] / 100] as V2, high: Math.min(q[6], q[7]) / 100, partyWall: q[10] / 100 }))
    .filter((f) => d2(f.a, f.b) > 2.8 && f.high > 3.4 && f.partyWall < 1)
    .map((f) => ({ ...f, away: closest([(f.a[0] + f.b[0]) / 2, (f.a[1] + f.b[1]) / 2], streets).d }));
  const placed: V2[] = [];
  const used = new Set<string>();
  const unknown = surveys.flatMap(({ kind, name, at }) => (kind ? [{ tags: { shop: kind, name } as Record<string, string>, pts: [at] }] : []));
  return [...unknown, ...zone.osm].flatMap(({ tags, pts }): Shop[] => {
    const [p] = pts;
    const sign = pts.length === 1 && !placed.some((o) => d2(o, p) < 1.5) ? signOf(tags, p, surveys, used) : null;
    if (!sign) return [];
    let best: { q: V2; out: V2; width: number; d: number } | null = null;
    for (const { a, b, away } of facades) {
      const { q, d } = projected(p, a, b);
      const L = d2(a, b);
      if (d + away * 0.6 < (best?.d ?? REACH))
        best = { q, out: [-(b[1] - a[1]) / L, (b[0] - a[0]) / L], width: Math.min(L - 0.3, FRONT), d: d + away * 0.6 };
    }
    if (!best) return [];
    placed.push(p);
    return [{ sign, kind: tags.shop ?? tags.amenity ?? "", q: best.q, out: best.out, width: best.width }];
  });
}

/** People come in and out here: nothing grows there. */
export function atItsDoor({ q, out, width }: Shop, p: V2) {
  const [x, z] = [p[0] - q[0], p[1] - q[1]];
  const ahead = x * out[0] + z * out[1];
  return ahead > -0.5 && ahead < 4 && Math.abs(z * out[0] - x * out[1]) < width / 2 + 0.8;
}

/** An opening of a facade, in meters: along it, then above the street. */
export interface Opening {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}
/** Two windows this close belong to the same shop. */
const JOINT = 0.9;
/** A shop is not farther than this from its own door. */
const NEAR = 8;
/** What one walks in through, or looks at from the pavement. `street`: its height above the foot of the facade. */
const atStreetLevel = (o: Opening, street: number) => o.v0 - street < 1.3 && o.v1 - street > 1.6 && o.v1 - street < 4.4 && o.u1 - o.u0 > 0.65;

/** Gives each shop what opens closest to where the map puts it, then the windows beside it as long as they touch and nobody else wants them. */
export function shareOpenings(
  shops: { u: number; width: number }[],
  openings: Opening[],
  street: (u: number) => number,
  fits: (o: Opening) => boolean = () => true,
) {
  const left = new Set(openings.filter((o) => atStreetLevel(o, street((o.u0 + o.u1) / 2)) && fits(o)));
  const fronts: (Opening | null)[] = shops.map(() => null);
  const off = (o: Opening, u: number) => Math.max(0, o.u0 - u, u - o.u1) + Math.abs(o.u0 + o.u1 - 2 * u) / 1000;
  for (;;) {
    const pairs = shops.flatMap(({ u }, k) => (fronts[k] ? [] : [...left].map((o) => ({ k, o, d: off(o, u) }))));
    const best = pairs.filter(({ d }) => d < NEAR).sort((a, b) => a.d - b.d)[0];
    if (!best) break;
    fronts[best.k] = best.o;
    left.delete(best.o);
  }
  for (let grown = true; grown; ) {
    grown = false;
    shops.forEach(({ u, width }, k) => {
      const front = fronts[k];
      if (!front) return;
      const next = [...left]
        .filter((o) => o.u0 - front.u1 < JOINT && front.u0 - o.u1 < JOINT && Math.abs(o.v1 - front.v1) < 0.5)
        .sort((a, b) => off(a, u) - off(b, u))
        .map((o) => ({
          o,
          both: { u0: Math.min(front.u0, o.u0), u1: Math.max(front.u1, o.u1), v0: Math.min(front.v0, o.v0), v1: Math.min(front.v1, o.v1) },
        }))
        .find(({ both }) => both.u1 - both.u0 < width + 1 && fits(both));
      if (!next) return;
      fronts[k] = next.both;
      left.delete(next.o);
      grown = true;
    });
  }
  return fronts;
}

/** The board that carries a name. */
export interface Board {
  wide: number;
  tall: number;
  /** Height of its middle, and how far the wall already stands out there. */
  y: number;
  out: number;
}
const BOARD = 0.62;
/** Above an ordinary front. */
export const plainBoard = (o: Opening) => ({ tall: BOARD, y: o.v1 + 0.32, out: 0.05, awning: false });
/** What a survey already draws above an opening: the painted band where the name goes, and the awning. `rects`: see `Composition`. */
export function surveyedBoard(o: Opening, rects: [string, number, number, number, number, number, (number | string)?, string?][], ground: number) {
  const u = (o.u0 + o.u1) / 2;
  const over = rects
    .filter(([kind, a, b, y0, y1]) => /[mqb]/.test(kind) && a < u && b > u && y1 + ground > o.v1 + 0.15 && y0 + ground < o.v1 + 1.3)
    .map(([kind, a, b, y0, y1, d, e]) => ({ block: kind === "b", wide: b - a, y0: y0 + ground, y1: y1 + ground, out: kind === "b" ? Number(e) : d }));
  const awning = over.filter((r) => r.block && r.out > 0.5);
  const foot = awning.length ? Math.max(...over.filter((r) => r.block).map((r) => r.y1)) : o.v1 + 0.04;
  const band = over
    .filter((r) => !r.block && r.wide > 1.2 && r.out > 0.03 && r.y1 - Math.max(r.y0, foot) > 0.34)
    .sort((a, b) => b.out - a.out || b.wide - a.wide)[0];
  const low = band ? Math.max(band.y0, foot) : foot;
  const y = band ? (low + band.y1) / 2 : foot + 0.36;
  const tall = band ? Math.min(BOARD, band.y1 - low - 0.08) : BOARD;
  // In front of the moldings it crosses.
  const crossed = over.filter((r) => !r.block && r.y0 < y + tall / 2 && r.y1 > y - tall / 2).map((r) => r.out);
  return { tall, y, out: Math.max(0.05, ...crossed), awning: awning.length > 0 };
}
