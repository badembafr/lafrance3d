import type { V2 } from "../../src/shared/coordinates.ts";
import type { Structures } from "../../src/world/structures.ts";
import { alongside, facadesOf } from "./proof.ts";

/** One line of `zones/<id>/enclosures.json`, written by `npm run plots -- --write`. */
export interface Enclosure {
  plot: string;
  kind: "house" | "residence" | "works" | "empty";
  a: V2;
  b: V2;
  gates: { at: V2; w: number; foot: boolean; mapped: boolean }[];
  /** How clearly the aerial photo shows a line there; above 1, anybody would see it. */
  seen: number;
  /** Height, color or kind of fence, once somebody has seen it on a photo. */
  h?: number;
  tint?: string;
  look?: Look;
  checked?: boolean;
}
/** Bars on a curb, a low wall with ironwork, the same between brick piers, stiff wire panels on a low wall, wooden slats, a plain wall. */
type Look = "bars" | "wall" | "piers" | "mesh" | "slats" | "plain";

/**
 * How each kind of plot is closed, for lack of a photo from the street: the most common way in French cities, never the most spectacular one.
 * A house has a low wall with ironwork, a block of flats bars that a child cannot climb, a workshop taller bars, a lawn low ones.
 */
const USUAL: Record<Enclosure["kind"], { look: Look; h: number; tints: string[] }> = {
  house: { look: "wall", h: 1.55, tints: ["#cfc6b2", "#c4b89f", "#d6d1c4", "#b9ad97"] },
  residence: { look: "bars", h: 1.25, tints: ["#2f4a3c", "#3b4246", "#5a6065"] },
  works: { look: "bars", h: 1.95, tints: ["#4a5560", "#3f5f4c"] },
  empty: { look: "bars", h: 1.1, tints: ["#3b4246", "#2f4a3c"] },
};
const IRON = 0.7;
const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

type Added = Required<Pick<Structures, "walls" | "grilles" | "gates" | "doors">>;
/** Turns the list into what a hand survey describes: walls, bars, and gates that open. */
export function enclose(list: Enclosure[]): Added {
  const out: Added = { walls: [], grilles: [], gates: [], doors: [] };
  for (const e of list) {
    const usual = USUAL[e.kind];
    const look = e.look ?? usual.look;
    const h = e.h ?? usual.h;
    // One owner, one color: every side of a plot looks the same.
    const tint = e.tint ?? usual.tints[hash(e.plot) % usual.tints.length];
    const l = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]);
    const u: V2 = [(e.b[0] - e.a[0]) / l, (e.b[1] - e.a[1]) / l];
    const at = (s: number): V2 => [+(e.a[0] + u[0] * s).toFixed(2), +(e.a[1] + u[1] * s).toFixed(2)];
    const holes = e.gates
      .map((g) => {
        const s = (g.at[0] - e.a[0]) * u[0] + (g.at[1] - e.a[1]) * u[1];
        return { from: Math.max(0, s - g.w / 2), to: Math.min(l, s + g.w / 2), foot: g.foot };
      })
      .filter((g) => g.to - g.from > 0.7)
      .sort((p, q) => p.from - q.from);
    const solid = (from: number, to: number) => {
      if (to - from < 0.25) return;
      const pts: V2[] = [at(from), at(to)];
      if (look === "piers")
        out.gates.push({
          de: at(from),
          a: at(to),
          h: 0.72,
          iron: h - 0.72,
          solids: [[0, to - from, "millstone", tint]],
          doors: [],
          bars: "#24503a",
          piers: { stride: 3, h: h + 0.12, tint: "#8f4b35" },
        });
      else if (look === "mesh") {
        out.walls.push({ pts, h: 0.6, ep: 0.2, mat: "concrete", tint: "#a7a296", wireFence: h - 0.6 });
      } else if (look === "wall")
        out.gates.push({ de: at(from), a: at(to), h: h - IRON, iron: IRON, solids: [[0, to - from, "plaster", tint]], doors: [] });
      else if (look === "plain") out.walls.push({ pts, h, ep: 0.2, mat: "concrete", tint, coping: "#c2bcae" });
      else {
        out.walls.push({ pts, h: 0.22, ep: 0.18, mat: "concrete", tint: "#a7a296" });
        out.grilles.push({ pts, h, type: look === "slats" ? "slatFence" : "barreaux", tint });
      }
    };
    let s = 0;
    for (const g of holes) {
      solid(s, g.from);
      const metal = look === "bars" ? tint : look === "piers" ? "#24503a" : "#34423c";
      out.doors.push({
        a: at(g.from),
        b: at(g.to),
        h: look === "bars" ? 0 : Math.min(1, h - 0.6),
        iron: look === "bars" ? h : Math.max(0.5, h - 1),
        tint: parseInt(metal.slice(1), 16),
        move: g.foot || e.kind === "house" ? "swing" : "slide",
      });
      s = g.to;
    }
    solid(s, l);
  }
  return out;
}

/** Under this length, in meters, what is left of a fence closes nothing. */
const SHORTEST = 1.5;
/** A second fence is not built this close to the first one, in meters. */
const TWICE = 2.2;
/** What `npm run plots` guessed, cut where a facade or a known wall already closes the place. What somebody has checked on a photo stays whole. */
export const sensible = (list: Enclosure[], panels: number[][], walls: number[][]): Enclosure[] => {
  const facades = facadesOf(panels);
  return list.flatMap((e) => {
    if (e.checked) return [e];
    const l = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]);
    const u: V2 = [(e.b[0] - e.a[0]) / l, (e.b[1] - e.a[1]) / l];
    const n = Math.max(3, Math.round(l * 2));
    const at = (k: number): V2 => [e.a[0] + (u[0] * l * k) / n, e.a[1] + (u[1] * l * k) / n];
    const free = Array.from({ length: n }, (_, k) => !alongside(at(k + 0.5), u, facades) && !alongside(at(k + 0.5), u, walls, TWICE));
    const parts: Enclosure[] = [];
    for (let from = 0; from < n; from++) {
      if (!free[from]) continue;
      let to = from;
      while (to < n && free[to]) to++;
      const [s0, s1] = [(from * l) / n, (to * l) / n];
      const gates = e.gates.filter((g) => {
        const s = (g.at[0] - e.a[0]) * u[0] + (g.at[1] - e.a[1]) * u[1];
        return s > s0 && s < s1;
      });
      if (s1 - s0 > SHORTEST) parts.push({ ...e, a: at(from), b: at(to), gates });
      from = to;
    }
    return parts;
  });
};

/** Laser walls, without those that somebody recognized as something else on a photo: `notWalls` in `structures.json`. */
export const withoutMistakes = (walls: number[][], mistakes: number[][] = []) => {
  const same = (w: number[], m: number[]) => Math.hypot(w[0] - m[0], w[1] - m[1]) < 0.6 && Math.hypot(w[2] - m[2], w[3] - m[3]) < 0.6;
  return walls.filter((w) => !mistakes.some((m) => same(w, m) || same(w, [m[2], m[3], m[0], m[1]])));
};
