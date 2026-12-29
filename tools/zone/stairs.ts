import type { V2 } from "../../src/shared/coordinates.ts";
import type { Flight } from "../../src/world/street/flights.ts";
import { distSegment, type P } from "./geo.ts";

/** Distances along a staircase, in meters. */
const STEP = 0.2;
/** The map draws a staircase within this distance of its real ends. */
const AROUND = 2;
/** Flat ground looked at before the first step and after the last one. */
const LANDING = 1.4;
/** Usual height of a step in the street, in meters. */
const RISER = 0.16;
/** Less than this is a curb. */
const LOWEST = 0.3;
/** The surface seen by the laser is that of the steps when it is this close to the ground: higher, it is a tree. */
const CLOSE = 1;
/** Beside its axis, a staircase goes on while its height differs from that of its middle by less than this. */
const LEVEL = 0.25;
const WIDTH = { least: 1.4, most: 7, usual: 2.2 };
const MATERIALS: Record<string, { mat: string; tint: string }> = {
  metal: { mat: "concrete", tint: "#8d9a93" },
  wood: { mat: "concrete", tint: "#8a7359" },
  stone: { mat: "stone", tint: "#aba394" },
  sett: { mat: "stone", tint: "#9d968a" },
  paving_stones: { mat: "stone", tint: "#aaa396" },
  concrete: { mat: "concrete", tint: "#b9b4a9" },
};
const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];

/** A staircase of the map: its line in game coordinates, and what the map says of it. */
export interface Drawn {
  pts: V2[];
  tags: Record<string, string>;
}
type Height = (x: number, z: number) => number;

/**
 * Reads the staircases of the map on the laser survey: where each one really starts and ends, how high it climbs, how wide it is.
 * One that hangs in the air, on a footbridge, is surveyed by hand. `known`: those already surveyed.
 */
export function staircases(drawn: Drawn[], ground: Height, surface: Height | null, known: Flight[]): Flight[] {
  const height = (x: number, z: number) => {
    const [low, high] = [ground(x, z), surface?.(x, z) ?? Number.NaN];
    return Math.abs(high - low) < CLOSE ? high : low;
  };
  return drawn.flatMap(({ pts, tags }): Flight[] => {
    if (tags.bridge || tags.tunnel || Number(tags.layer ?? 0) !== 0 || tags.conveying || tags.indoor === "yes") return [];
    const [a, b] = [pts[0], pts[pts.length - 1]];
    const middle: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (
      known.some(({ quad }) =>
        quad.some((p, i) => distSegment(middle, p, quad[(i + 1) % 4]) < 2 || Math.hypot(p[0] - middle[0], p[1] - middle[1]) < 3),
      )
    )
      return [];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.8 || pts.some((p) => distSegment(p, a, b) > 1)) return [];
    const u: V2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const at = (s: number, e: number): V2 => [a[0] + u[0] * s + u[1] * e, a[1] + u[1] * s - u[0] * e];
    const count = Math.round((L + 2 * (AROUND + LANDING)) / STEP);
    const s = Array.from({ length: count + 1 }, (_, k) => -AROUND - LANDING + k * STEP);
    const profile = s.map((d) => median([-0.4, 0, 0.4].map((e) => height(...at(d, e)))));
    if (profile.some(Number.isNaN)) return [];
    // Flat, then a slope, then flat again: the ends that fit best.
    let best = { error: Number.POSITIVE_INFINITY, from: 0, to: 0, first: 0, last: 0 };
    const near = (d: number, end: number) => Math.abs(d - end) <= AROUND;
    for (let i = 0; i < s.length; i++)
      for (let j = i + 3; j < s.length; j++) {
        if (!near(s[i], 0) || !near(s[j], L)) continue;
        const first = median(profile.filter((_, k) => k <= i && s[k] >= s[i] - LANDING));
        const last = median(profile.filter((_, k) => k >= j && s[k] <= s[j] + LANDING));
        const error =
          profile.reduce((t, h, k) => t + Math.abs(h - (k <= i ? first : k >= j ? last : first + ((last - first) * (k - i)) / (j - i))), 0) /
            s.length +
          0.01 * (Math.abs(s[i]) + Math.abs(s[j] - L));
        if (error < best.error) best = { error, from: s[i], to: s[j], first, last };
      }
    const { from, to, first, last } = best;
    if (Math.abs(last - first) < LOWEST) return [];
    const line = (d: number) => first + ((last - first) * (d - from)) / (to - from);
    const inner = s.filter((d) => d > from + 0.3 && d < to - 0.3);
    const reach = (way: number) => {
      let e = 0.4;
      while (e < WIDTH.most / 2 && median(inner.map((d) => Math.abs(height(...at(d, way * (e + STEP))) - line(d)))) < LEVEL) e += STEP;
      return e;
    };
    const told = Number.parseFloat(tags.width ?? "");
    const [left, right] = told ? [told / 2, told / 2] : [reach(1), reach(-1)];
    const [wide, shift] = [Math.max(WIDTH.least, surface || told ? left + right : WIDTH.usual), told ? 0 : (left - right) / 2];
    const climbs = last > first;
    const [foot, head] = climbs ? [from, to] : [to, from];
    const way = climbs ? 1 : -1;
    const corner = (d: number, side: number): V2 => at(d, shift + (way * side * wide) / 2).map((v) => Math.round(v * 100) / 100) as V2;
    const rise = Math.abs(last - first);
    return [
      {
        quad: [corner(foot, 1), corner(foot, -1), corner(head, -1), corner(head, 1)],
        foot: Math.round(Math.min(first, last) * 100) / 100,
        head: Math.round(Math.max(first, last) * 100) / 100,
        steps: Number(tags.step_count) || Math.max(2, Math.round(rise / RISER)),
        ...(MATERIALS[tags.surface] ?? MATERIALS.concrete),
        rails: rise > 0.9 ? [true, true] : [false, false],
      },
    ];
  });
}
