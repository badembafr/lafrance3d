import sharp from "sharp";
import type { Zone } from "../../src/data/zone.ts";
import type { V2 } from "../../src/shared/coordinates.ts";
import { crossed, footpaths, streets } from "../../src/world/street/network.ts";
import { aerial } from "../helpers/aerial.ts";

/** One white band of a crossing: its two ends, in game coordinates. */
export type Band = [number, number, number, number];
export interface Crossing {
  at: V2;
  bands: Band[];
}

const FINE = 0.1;
/** Half the side of the ground looked at around a crossing, in meters. */
const REACH = 9;
/** From one band to the next, in meters: 1 m to 1.3 m by the rule, a little less on old streets. */
const [CLOSE, WIDE] = [0.85, 1.3];
/** Widest angle between a band and the street, in radians. */
const ANGLE = 0.8;
/** How much brighter than the ground a band must be, as a ratio, and how many of them make a crossing. */
const BRIGHT = 0.1;
const FEWEST = 3;
/** The map often puts a crossing, or the edge of a street, a little beside the real one, in meters. */
const BEYOND = 1.5;
const LONGEST = 5;

/**
 * Reads the bands of a crossing on the sharpest aerial photo, where the map only gives a point: a series of white bands is the only thing on a carriageway that comes back
 * every meter. Nothing is imagined: a crossing hidden by a tree or a bus gives null. `street`: heading of the street there, `half`: half its width.
 */
export function readBands(light: (x: number, z: number) => number, at: V2, street: number, half: number): Band[] | null {
  const n = Math.round((REACH * 2) / FINE);
  const raw = new Float32Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) raw[j * n + i] = Math.log(light(at[0] - REACH + (i + 0.5) * FINE, at[1] - REACH + (j + 0.5) * FINE) + 12);
  // Shade and slabs change slowly: only what differs from its surroundings is kept.
  const sums = new Float64Array((n + 1) * (n + 1));
  for (let j = 0; j < n; j++)
    for (let i = 0, row = 0; i < n; i++) {
      row += raw[j * n + i];
      sums[(j + 1) * (n + 1) + i + 1] = sums[j * (n + 1) + i + 1] + row;
    }
  const r = Math.round(1.1 / FINE);
  const sharp = new Float32Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const [i0, i1, j0, j1] = [Math.max(0, i - r), Math.min(n, i + r + 1), Math.max(0, j - r), Math.min(n, j + r + 1)];
      const mean = (sums[j1 * (n + 1) + i1] - sums[j0 * (n + 1) + i1] - sums[j1 * (n + 1) + i0] + sums[j0 * (n + 1) + i0]) / ((i1 - i0) * (j1 - j0));
      sharp[j * n + i] = Math.max(-0.7, Math.min(0.7, raw[j * n + i] - mean));
    }
  const see = (x: number, z: number) => {
    const [i, j] = [Math.floor((x + REACH) / FINE), Math.floor((z + REACH) / FINE)];
    return i < 0 || j < 0 || i >= n || j >= n ? 0 : sharp[j * n + i];
  };
  const across = Math.min(REACH - 1, half + 0.6);
  const steps = Math.round((across * 2) / FINE);
  const profile = new Float32Array(steps);
  interface Fit {
    score: number;
    angle: number;
    shift: number;
    skew: number;
    period: number;
    phase: number;
  }
  /** How strongly the ground repeats itself across the street, for bands that go toward `angle`, `shift` meters along the street, each one `skew` further than the last. */
  const fit = (angle: number, shift: number, skew: number, periods: number[]): Fit => {
    const [ux, uz] = [Math.cos(angle), Math.sin(angle)];
    for (let k = 0; k < steps; k++) {
      const v = -across + (k + 0.5) * FINE;
      const c = shift + skew * v;
      let s = 0;
      for (const t of [-1, -0.6, -0.2, 0.2, 0.6, 1]) s += see(ux * (c + t) - uz * v, uz * (c + t) + ux * v);
      profile[k] = s / 6;
    }
    let best: Fit = { score: -1, angle, shift, skew, period: 1, phase: 0 };
    for (const period of periods) {
      let [a, b] = [0, 0];
      for (let k = 0; k < steps; k++) {
        const w = (2 * Math.PI * (-across + (k + 0.5) * FINE)) / period;
        a += profile[k] * Math.cos(w);
        b += profile[k] * Math.sin(w);
      }
      const score = Math.hypot(a, b) / steps;
      if (score > best.score) best = { score, angle, shift, skew, period, phase: (Math.atan2(b, a) / (2 * Math.PI)) * period };
    }
    return best;
  };
  const range = (from: number, to: number, step: number) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
  let best = fit(street, 0, 0, [1]);
  const coarse = range(CLOSE, WIDE, 0.05);
  for (const turn of range(-ANGLE, ANGLE, 0.05))
    for (const shift of range(-4, 4, 0.5))
      for (const skew of range(-0.8, 0.8, 0.2)) {
        const f = fit(street + turn, shift, skew, coarse);
        // As good a match, but straighter: straighter is right.
        if (
          f.score * (1 - 0.08 * Math.abs(skew) - 0.1 * Math.abs(turn)) >
          best.score * (1 - 0.08 * Math.abs(best.skew) - 0.1 * Math.abs(best.angle - street))
        )
          best = f;
      }
  for (const [turn, move, lean, stride] of [
    [0.025, 0.25, 0.1, 0.02],
    [0.0125, 0.1, 0.05, 0.01],
  ]) {
    const from = best;
    for (const a of [-turn, 0, turn])
      for (const b of [-move, 0, move])
        for (const c of [-lean, 0, lean]) {
          const f = fit(from.angle + a, from.shift + b, from.skew + c, range(from.period - 0.04, from.period + 0.04, stride));
          if (f.score > best.score) best = f;
        }
  }
  const { angle, shift, skew, period, phase } = best;
  const [ux, uz] = [Math.cos(angle), Math.sin(angle)];
  /** Brightness of a band compared with the two gaps beside it, `t` meters from its middle. */
  const contrast = (v: number, t: number) => {
    const point = (w: number) => {
      const c = shift + skew * v + t;
      return see(ux * c - uz * w, uz * c + ux * w);
    };
    const band = (point(v - 0.12) + point(v) + point(v + 0.12)) / 3;
    const gap = (point(v - period / 2) + point(v + period / 2)) / 2;
    return band - gap;
  };
  const along = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1];
  const room = REACH - 1;
  const first = Math.ceil((-room - phase) / period);
  const last = Math.floor((room - phase) / period);
  const list = Array.from({ length: last - first + 1 }, (_, k) => {
    const v = phase + (first + k) * period;
    const parts = along.map((t) => contrast(v, t));
    const mean = (from: number) => (parts[from] + parts[from + 1] + parts[from + 2]) / 3;
    // A band is white from one end to the other; a spot of light is not.
    return { v, c: Math.min(parts.reduce((s, c) => s + c, 0) / along.length, 2 * Math.min(mean(0), mean(3), mean(6)) + 0.04) };
  });
  const inStreet = list.filter((b) => Math.abs(b.v) < half + BEYOND);
  const strong = inStreet.map((b) => b.c).sort((a, b) => b - a)[2] ?? 0;
  const seen = list.map((b) => Math.abs(b.v) < half + BEYOND && b.c > Math.max(BRIGHT, strong * 0.45));
  // The longest run, without more than two bands hidden by a car or by leaves.
  let run: [number, number] | null = null;
  for (let i = 0; i < list.length; i++) {
    if (!seen[i]) continue;
    let [to, holes] = [i, 0];
    for (let k = i + 1; k < list.length && holes < 3; k++) {
      if (seen[k]) [to, holes] = [k, 0];
      else holes++;
    }
    if (!run || to - i > run[1] - run[0]) run = [i, to];
    i = to;
  }
  if (!run) return null;
  // The map often makes a street too narrow: the crossing goes on as long as the next band is just as white.
  const next = (k: number) => list[k]?.c > Math.max(BRIGHT, strong * 0.6);
  while (next(run[0] - 1)) seen[--run[0]] = true;
  while (next(run[1] + 1)) seen[++run[1]] = true;
  const kept = list.slice(run[0], run[1] + 1);
  const bright = kept.filter((_, k) => seen[run![0] + k]);
  if (bright.length < FEWEST || bright.length / kept.length < 0.65) return null;
  const mean = (t: number) => bright.reduce((s, b) => s + contrast(b.v, t), 0) / bright.length;
  const middle = along.map(mean).sort((a, b) => b - a)[2];
  const reach = (way: number) => {
    let t = 0.3;
    for (let dark = 0; t < 3 && dark < 3; t += FINE) dark = mean(way * t) < middle * 0.5 ? dark + 1 : 0;
    return t - 3 * FINE;
  };
  const [ahead, behind] = [reach(1), reach(-1)];
  const length = Math.max(2.4, Math.min(LONGEST, ahead + behind));
  const center = (ahead - behind) / 2;
  return kept.map(({ v }): Band => {
    const c = shift + skew * v + center;
    const [x, z] = [at[0] + ux * c - uz * v, at[1] + uz * c + ux * v];
    const h = length / 2;
    return [x - ux * h, z - uz * h, x + ux * h, z + uz * h].map((k) => Math.round(k * 100) / 100) as Band;
  });
}

const PER_METER = 10;
/** Two points of the map this close are the two halves of one crossing, in meters. */
const SAME = 6;
/** Every crossing of the map whose bands can be read on the photo. */
export async function crossingsOf(zone: Zone): Promise<Crossing[]> {
  const [network, paths] = [streets(zone), footpaths(zone)];
  const places: { q: V2; heading: number; half: number }[] = [];
  for (const { pts, tags } of zone.osm) {
    if (pts.length !== 1 || tags.highway !== "crossing" || tags["crossing:markings"] === "no") continue;
    const { q, d, heading, r } = crossed(pts[0], network, paths);
    if (d < 8 && !places.some((o) => Math.hypot(o.q[0] - q[0], o.q[1] - q[1]) < SAME)) places.push({ q, heading, half: r.l / 2 });
  }
  const { x, y } = zone.origin;
  const side = Math.ceil(REACH * 2 + 2);
  const found: Crossing[] = [];
  for (const { q, heading, half } of places) {
    const [west, north] = [x + q[0] - side / 2, y - q[1] + side / 2];
    const photo = await aerial({ xmin: west, xmax: west + side, ymin: north - side, ymax: north }, side * PER_METER, side * PER_METER).catch(
      () => null,
    );
    // On an ordinary photo, a band is two pixels wide: `markings.ts` does what it can with it.
    if (!photo?.sharp) continue;
    const { data, info } = await sharp(photo.bytes).greyscale().raw().toBuffer({ resolveWithObject: true });
    const light = (px: number, pz: number) => {
      const [i, j] = [Math.floor((px - q[0] + side / 2) * PER_METER), Math.floor((pz - q[1] + side / 2) * PER_METER)];
      return data[(Math.max(0, Math.min(info.height - 1, j)) * info.width + Math.max(0, Math.min(info.width - 1, i))) * info.channels];
    };
    const bands = readBands(light, q, heading, half);
    if (bands) found.push({ at: q, bands });
  }
  return found;
}
