import * as THREE from "three";
import type { Zone } from "../../data/zone.ts";
import { applyLighting, shared } from "../../rendering/lighting.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { d2, inRing } from "../../shared/geometry.ts";
import { GLSL_MATERIAL, materialMaps } from "../material-maps.ts";
import type { Area } from "./cushions.ts";
import { closest, crossed, footpaths, type Street } from "./network.ts";

/**
 * Ground paint in clean strokes. `c`: 0 white, 1 yellow, 2 dark joint between two slabs, 3 grassy joint, 4 sheet metal, 5 large worn white area on concrete,
 * 6 band of light stone such as a gutter, 7 red-brown concrete, 8 dark slab that warns the feet of blind people.
 */
export interface Stroke {
  a: V2;
  b: V2;
  w: number;
  c: number;
  /** How much of the paint is gone: 0 for usual wear, 1 for what is hardly visible. */
  worn?: number;
}
export interface Paint {
  /** Read on the aerial photo by tools/zone/markings.ts: [ax, az, bx, bz, width, kind]. */ marks?: number[][];
  passages?: { de: V2; a: V2; l: number }[];
  /** Crossings whose bands were read one by one on the sharpest aerial photo by tools/zone/crossings.ts: the two ends of each. */
  crossings?: { at: V2; bands: [number, number, number, number][] }[];
  hatching?: { poly: V2[]; stride: number; heading: number }[];
  lines?: { pts: V2[]; w: number; dashes?: number[]; c?: number }[];
  /** Checkerboards. `cell`: side of a square, half a meter when nothing says it; `within`: outline that they never leave. */
  checkers?: { de: V2; a: V2; l: number; cell?: number; worn?: number; within?: V2[] }[];
  texts?: { t: string; p: V2; heading: number; l: number; h: number }[];
  joints?: {
    pts: V2[];
    l: number;
    e: number[];
    stride: number /** Joints where grass grows: offset from the axis, width, optional start and end along the path. */;
    grass?: number[][];
  }[];
  aplats?: Area[];
  /** Circles `[x, z, radius]` where the paint read by the computer on the photo is wrong, or replaced by a survey. */
  unpainted?: [number, number, number][];
}
/** Middle of each painted crossing, and half its width along the street: what stands beside it is measured from there. */
export function zebrasOf(read: NonNullable<Paint["crossings"]>, drawn: NonNullable<Paint["passages"]>): { p: V2; half: number }[] {
  const mean = (l: number[]) => l.reduce((s, v) => s + v, 0) / l.length;
  return [
    ...read
      .filter(({ bands }) => bands.length)
      .map(({ bands }) => ({
        p: [mean(bands.map((b) => (b[0] + b[2]) / 2)), mean(bands.map((b) => (b[1] + b[3]) / 2))] as V2,
        half: mean(bands.map((b) => Math.hypot(b[2] - b[0], b[3] - b[1]))) / 2,
      })),
    ...drawn.map(({ de, a, l }) => ({ p: [(de[0] + a[0]) / 2, (de[1] + a[1]) / 2] as V2, half: l / 2 })),
  ];
}
const midpoint = (t: Stroke): V2 => [(t.a[0] + t.b[0]) / 2, (t.a[1] + t.b[1]) / 2];
const lg = (t: Stroke) => d2(t.a, t.b);
/** Bands of a pedestrian crossing between two sidewalks. */
function bands(de: V2, a: V2, l: number, on: (p: V2) => boolean): Stroke[] {
  const L = d2(de, a);
  const n = Math.max(1, Math.round(L / 1.06));
  const d: V2 = [(a[0] - de[0]) / L, (a[1] - de[1]) / L];
  const r: Stroke[] = [];
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) * L) / n;
    const m: V2 = [de[0] + d[0] * t, de[1] + d[1] * t];
    if (!on(m)) continue;
    r.push({ a: [m[0] - (-d[1] * l) / 2, m[1] - (d[0] * l) / 2], b: [m[0] + (-d[1] * l) / 2, m[1] + (d[0] * l) / 2], w: 0.5, c: 0 });
  }
  return r;
}

/** Path surveyed every eight meters, drawn without kinks. */
const flexible = (l: V2[]): V2[] => {
  let p = l;
  for (let k = 0; k < 3; k++)
    p = p.flatMap((q, i): V2[] =>
      i === p.length - 1
        ? [q]
        : [
            i ? [q[0] * 0.75 + p[i + 1][0] * 0.25, q[1] * 0.75 + p[i + 1][1] * 0.25] : q,
            [q[0] * 0.25 + p[i + 1][0] * 0.75, q[1] * 0.25 + p[i + 1][1] * 0.75],
          ],
    );
  return p;
};
/** Grassy joints, in stretches. */
export function grassed(P: Paint): Stroke[] {
  const r: Stroke[] = [];
  for (const j of P.joints ?? [])
    for (const [e, w, s0 = 0, s1 = 1e9] of j.grass ?? [])
      for (let i = 1, s = 0; i < j.pts.length; i++) {
        const a = j.pts[i - 1];
        const b = j.pts[i];
        const L = d2(a, b);
        const d: V2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
        const u0 = Math.max(0, s0 - s);
        const u1 = Math.min(L, s1 - s);
        const en = (t: number): V2 => [a[0] + d[0] * t - d[1] * e, a[1] + d[1] * t + d[0] * e];
        if (u1 > u0) r.push({ a: en(u0), b: en(u1), w, c: 3 });
        s += L;
      }
  return r;
}
/** Cuts an outline by the terrain grid: each piece follows the relief. */
/** Side of the pieces of paint laid on a slope, in meters. */
const FINE = 0.125;
const centerOf = (poly: V2[]) => [0, 1].map((k) => poly.reduce((sum, p) => sum + p[k], 0) / poly.length) as V2;
function tiles(poly: V2[], side = 1): V2[][] {
  const xs = poly.map((p) => p[0]);
  const zs = poly.map((p) => p[1]);
  const r: V2[][] = [];
  const edge = (l: V2[], k: 0 | 1, v: number, s: number) =>
    l.flatMap((p, i) => {
      const q = l[(i + 1) % l.length];
      const a = (p[k] - v) * s;
      const b = (q[k] - v) * s;
      const o: V2[] = a >= 0 ? [p] : [];
      if ((a > 0 && b < 0) || (a < 0 && b > 0)) {
        const t = a / (a - b);
        o.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
      return o;
    });
  for (let x = Math.floor(Math.min(...xs)); x < Math.max(...xs); x += side)
    for (let z = Math.floor(Math.min(...zs)); z < Math.max(...zs); z += side) {
      const l = edge(edge(edge(edge(poly, 0, x, 1), 0, x + side, -1), 1, z, 1), 1, z + side, -1);
      if (l.length > 2) r.push(l);
    }
  return r;
}

/** Crossings that the map does not know, seen on an ordinary aerial photo where a band is two pixels wide: only their place and their direction are sure. Their bands are redrawn by the rule, square with the street. */
function regularizers(l: Stroke[], on: (p: V2) => boolean): Stroke[] {
  const r: Stroke[] = [];
  const seen = new Set<Stroke>();
  for (const t0 of l) {
    if (seen.has(t0)) continue;
    const g = [t0];
    seen.add(t0);
    for (let i = 0; i < g.length; i++)
      for (const u of l)
        if (!seen.has(u) && d2(midpoint(u), midpoint(g[i])) < 3.4) {
          seen.add(u);
          g.push(u);
        }
    if (g.length < 3) {
      r.push(...g);
      continue;
    }
    let x = 0;
    let y = 0;
    for (const t of g) {
      const a = 2 * Math.atan2(t.b[1] - t.a[1], t.b[0] - t.a[0]);
      const L = lg(t);
      x += Math.cos(a) * L;
      y += Math.sin(a) * L;
    }
    const c = Math.atan2(y, x) / 2;
    const d: V2 = [Math.cos(c), Math.sin(c)];
    const n: V2 = [-d[1], d[0]];
    const q = g.map((t) => {
      const m = midpoint(t);
      return [m[0] * n[0] + m[1] * n[1], m[0] * d[0] + m[1] * d[1], lg(t)];
    });
    const W = q.reduce((s, e) => s + e[2], 0);
    const v = q.reduce((s, e) => s + e[1] * e[2], 0) / W;
    const L = Math.max(2.4, Math.min(4.2, q.map((e) => e[2]).sort((a, b) => b - a)[Math.floor(q.length * 0.25)]));
    const u0 = Math.min(...q.map((e) => e[0])) - 0.25;
    const u1 = Math.max(...q.map((e) => e[0])) + 0.25;
    const nb = Math.max(2, Math.round((u1 - u0) / 1.02));
    for (let i = 0; i < nb; i++) {
      const u = u0 + ((i + 0.5) * (u1 - u0)) / nb;
      const m: V2 = [n[0] * u + d[0] * v, n[1] * u + d[1] * v];
      if (on(m)) r.push({ a: [m[0] - (d[0] * L) / 2, m[1] - (d[1] * L) / 2], b: [m[0] + (d[0] * L) / 2, m[1] + (d[1] * L) / 2], w: 0.5, c: 0 });
    }
  }
  return r;
}
/** Gathers the paint surveyed by hand, the one read on the aerial photo, and the regulation drawing where a tree hides the carriageway. */
export function strokes(zone: Zone, P: Paint, RC: Street[], road: (x: number, z: number) => number): Stroke[] {
  const on = (p: V2) => road(...p) > 0.7;
  const r: Stroke[] = [];
  const stride: { p: V2; r: number }[] = (P.unpainted ?? []).map(([x, z, radius]) => ({ p: [x, z], r: radius }));
  for (const q of P.passages ?? []) {
    r.push(...bands(q.de, q.a, q.l, on));
    stride.push({ p: [(q.de[0] + q.a[0]) / 2, (q.de[1] + q.a[1]) / 2], r: d2(q.de, q.a) / 2 + 1 });
  }
  for (const { at, bands } of P.crossings ?? []) {
    if (stride.some((q) => d2(q.p, at) < q.r + 3)) continue;
    r.push(...bands.map(([ax, az, bx, bz]): Stroke => ({ a: [ax, az], b: [bx, bz], w: 0.5, c: 0 })).filter((band) => on(midpoint(band))));
    stride.push({ p: at, r: Math.max(...bands.map(([ax, az, bx, bz]) => d2(at, [(ax + bx) / 2, (az + bz) / 2]))) + 1.5 });
  }
  for (const h of P.hatching ?? []) {
    const n = h.poly.length;
    h.poly.forEach((a, i) => {
      r.push({ a, b: h.poly[(i + 1) % n], w: 0.15, c: 0 });
    });
    const d: V2 = [Math.cos(h.heading), Math.sin(h.heading)];
    const v: V2 = [-d[1], d[0]];
    const s = h.poly.map((p) => p[0] * v[0] + p[1] * v[1]);
    for (let u = Math.min(...s) + h.stride * 0.6; u < Math.max(...s); u += h.stride) {
      const t: number[] = [];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const a = s[i] - u;
        const b = s[j] - u;
        if (a * b < 0) {
          const k = a / (a - b);
          const p = h.poly[i];
          const q = h.poly[j];
          t.push((p[0] + (q[0] - p[0]) * k) * d[0] + (p[1] + (q[1] - p[1]) * k) * d[1]);
        }
      }
      if (t.length === 2 && Math.abs(t[1] - t[0]) > 0.5)
        r.push({ a: [d[0] * t[0] + v[0] * u, d[1] * t[0] + v[1] * u], b: [d[0] * t[1] + v[0] * u, d[1] * t[1] + v[1] * u], w: 0.32, c: 0 });
    }
  }
  for (const l of P.lines ?? [])
    for (let i = 1, rest = 0, solid = true; i < l.pts.length; i++) {
      const a = l.pts[i - 1];
      const b = l.pts[i];
      const L = d2(a, b);
      const en = (t: number): V2 => [a[0] + ((b[0] - a[0]) * t) / L, a[1] + ((b[1] - a[1]) * t) / L];
      if (!l.dashes) {
        r.push({ a, b, w: l.w, c: l.c ?? 0 });
        continue;
      }
      let s = 0;
      while (s < L) {
        const f = Math.min(L, s + (rest || l.dashes[solid ? 0 : 1]));
        if (solid) r.push({ a: en(s), b: en(f), w: l.w, c: l.c ?? 0 });
        if (f < L) {
          solid = !solid;
          rest = 0;
        } else rest = (rest || l.dashes[solid ? 0 : 1]) - (f - s);
        s = f;
        if (f >= L) break;
      }
    }
  for (const q of P.checkers ?? []) {
    const L = d2(q.de, q.a);
    const d: V2 = [(q.a[0] - q.de[0]) / L, (q.a[1] - q.de[1]) / L];
    const cell = q.cell ?? 0.5;
    const n = Math.round(L / cell);
    const m = Math.round(q.l / cell);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < m; j++)
        if ((i + j) % 2) {
          const u = i * cell;
          const v = (j + 0.5) * cell - q.l / 2;
          const p: V2 = [q.de[0] + d[0] * u - d[1] * v, q.de[1] + d[1] * u + d[0] * v];
          const end: V2 = [p[0] + d[0] * cell, p[1] + d[1] * cell];
          if (!q.within || (inRing(p, q.within) && inRing(end, q.within))) r.push({ a: p, b: end, w: cell, c: 0, worn: q.worn });
        }
  }
  for (const j0 of P.joints ?? []) {
    const j = { ...j0, pts: flexible(j0.pts) };
    let s = 0;
    for (let i = 1; i < j.pts.length; i++) {
      const a = j.pts[i - 1];
      const b = j.pts[i];
      const L = d2(a, b);
      const d: V2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      for (const e of j.e) r.push({ a: [a[0] - d[1] * e, a[1] + d[0] * e], b: [b[0] - d[1] * e, b[1] + d[0] * e], w: 0.028, c: 2 });
      for (; s < L; s += j.stride) {
        const m: V2 = [a[0] + d[0] * s, a[1] + d[1] * s];
        r.push({ a: [m[0] - (d[1] * j.l) / 2, m[1] + (d[0] * j.l) / 2], b: [m[0] + (d[1] * j.l) / 2, m[1] - (d[0] * j.l) / 2], w: 0.018, c: 2 });
      }
      s -= L;
    }
  }
  r.push(...grassed(P));
  // Automatic survey, where nothing was traced by hand
  const hand = r.filter((t) => t.c !== 2 && t.c !== 3);
  const covered = (m: V2, d: number) =>
    stride.some((q) => d2(q.p, m) < q.r) ||
    hand.some((t) => {
      const L = lg(t) || 1;
      const u = Math.max(0, Math.min(1, ((m[0] - t.a[0]) * (t.b[0] - t.a[0]) + (m[1] - t.a[1]) * (t.b[1] - t.a[1])) / L / L));
      return Math.hypot(m[0] - t.a[0] - u * (t.b[0] - t.a[0]), m[1] - t.a[1] - u * (t.b[1] - t.a[1])) < d;
    });
  const hatch = (P.hatching ?? []).map((h) => {
    const c = h.poly.reduce((s, p) => [s[0] + p[0] / h.poly.length, s[1] + p[1] / h.poly.length] as V2, [0, 0] as V2);
    return { c, r: Math.max(...h.poly.map((p) => d2(p, c))) };
  });
  const car = (P.marks ?? [])
    .map((m): Stroke & { n: number } => ({ a: [m[0], m[1]], b: [m[2], m[3]], w: m[4], c: m[5] === 1 ? 1 : 0, n: m[5] }))
    .filter((t) => {
      const m = midpoint(t);
      return on(m) && !covered(m, 0.7) && !hatch.some((h) => d2(h.c, m) < h.r * 0.75 && lg(t) < 4);
    });
  r.push(
    ...car.filter((t) => t.n !== 2),
    ...regularizers(
      car.filter((t) => t.n === 2),
      on,
    ),
  );
  const groups = car.filter((t) => t.n === 2).map(midpoint);
  const near = (p: V2, d: number) => r.reduce((s, t) => s + (t.c === 2 || d2(midpoint(t), p) > d + lg(t) / 2 ? 0 : 1), 0);
  for (const street of RC)
    if (street.doubled && street.l >= 6) {
      let s = 0;
      let k = 0;
      street.pts.forEach((p, i) => {
        if (!i) return;
        const a = street.pts[i - 1];
        const n = Math.max(1, Math.round(d2(a, p) / 6));
        for (let u = 0; u < n; u++) {
          const m: V2 = [a[0] + ((p[0] - a[0]) * (u + 0.5)) / n, a[1] + ((p[1] - a[1]) * (u + 0.5)) / n];
          if (!on(m)) return;
          k++;
          if (near(m, 1.6)) s++;
        }
      });
      if (k && s / k < 0.3)
        for (let i = 1, dec = 0; i < street.pts.length; i++) {
          const a = street.pts[i - 1];
          const b = street.pts[i];
          const L = d2(a, b);
          for (let u = dec; u < L; u += 13) {
            const f = Math.min(L, u + 3);
            const dash: Stroke = {
              a: [a[0] + ((b[0] - a[0]) * u) / L, a[1] + ((b[1] - a[1]) * u) / L],
              b: [a[0] + ((b[0] - a[0]) * f) / L, a[1] + ((b[1] - a[1]) * f) / L],
              w: 0.12,
              c: 0,
            };
            // The middle of a boulevard may be a planted island, or painted already.
            if ([dash.a, midpoint(dash), dash.b].every((p) => on(p) && !covered(p, 0.7))) r.push(dash);
            dec = u + 13 - L;
          }
        }
    }
  const facts: V2[] = [];
  const paths = footpaths(zone);
  for (const o of zone.osm)
    if (o.pts.length === 1) {
      const p = o.pts[0];
      if (o.tags.highway === "crossing" && o.tags["crossing:markings"] !== "no") {
        const k = crossed(p, RC, paths);
        if (k.d > 8 || stride.some((q) => d2(q.p, k.q) < 11) || groups.some((g) => d2(g, k.q) < 7) || facts.some((g) => d2(g, k.q) < 6)) continue;
        facts.push(k.q);
        const w = k.r.l / 2 - 0.2;
        const n: V2 = [-Math.sin(k.heading), Math.cos(k.heading)];
        r.push(...bands([k.q[0] - n[0] * w, k.q[1] - n[1] * w], [k.q[0] + n[0] * w, k.q[1] + n[1] * w], 3, on));
      } else if (o.tags.highway === "traffic_signals") {
        const k = closest(p, RC);
        if (k.d > 6 || covered(k.q, 3.5)) continue;
        const w = k.r.l / 2 - 0.3;
        const c = Math.cos(k.heading);
        const s = Math.sin(k.heading);
        for (let u = -w; u < w - 0.4; u += 0.75)
          if (!k.r.doubled || u > 0)
            r.push({ a: [k.q[0] - s * u, k.q[1] + c * u], b: [k.q[0] - s * (u + 0.5), k.q[1] + c * (u + 0.5)], w: 0.15, c: 0 });
      }
    }
  return r;
}
/** `under`: a colored surface, on which paint may be laid. */
const material = (map: THREE.Texture | null, under = false) => {
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.62,
    map: map,
    polygonOffset: true,
    polygonOffsetFactor: under ? -1 : -2,
    polygonOffsetUnits: under ? -5 : -40,
  });
  material.onBeforeCompile = (s) => {
    s.uniforms.planC = materialMaps.groundsC;
    s.uniforms.planR = materialMaps.groundsR;
    s.uniforms.wear = materialMaps.wear;
    s.uniforms.scl = materialMaps.groundScale;
    s.uniforms.wet = shared.wet;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 tq; varying vec4 vTq;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n vTq = tq;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec4 vTq;\n${GLSL_MATERIAL}`)
      .replace(
        "#include <map_fragment>",
        `
          vec2 P = vec2(vML.x, -vML.z);
          vec3 nMac = vec3(0., 1., 0.), cM, rM;
          float dM = length(vViewPosition), end = 1. - smoothstep(12., 40., dM);
          materialMap(P, 0., 1., texture2D(wear, P / 9.).g, cM, rM);
          vec3 g1 = texture2D(wear, P / 3.1).rgb, g2 = texture2D(wear, P.yx / .9 + .4).rgb;
          vec3 colS;
          bool grassJ = vTq.z > 2.5 && vTq.z < 3.5;
          if (grassJ) {
            float n = texture2D(wear, P / .31).g * .5 + texture2D(wear, P.yx / 1.7 + .2).g * .5;
            if (n < .26 + .30 * vTq.y * vTq.y) discard;
            colS =
                mix(vec3(.050, .040, .027), mix(vec3(.050, .082, .022), vec3(.105, .105, .042), step(.62, g2.r)), smoothstep(.36, .52, n)) *
                (.7 + .6 * g2.g);
          } else if (vTq.z > 5.5)
            colS = (vTq.z < 6.5   ? vec3(.40, .385, .355)
                    : vTq.z < 7.5 ? vec3(.225, .125, .100)
                    : vTq.z < 8.5 ? vec3(.085, .087, .090)
                                  : vec3(.142, .092, .084)) *
                   (.78 + .36 * g2.g) * (1. - .20 * smoothstep(.45, .8, g1.r));
          else if (vTq.z > 3.5)
            colS = vTq.z < 4.5 ? vec3(.055, .053, .050) * (.7 + .6 * g2.g)
                               : vec3(.615, .580, .530) * (.80 + .26 * g2.g) * (1. - .22 * smoothstep(.45, .8, g1.r)) *
                                     mix(.80, 1., smoothstep(.0, .05, abs(fract((P.x * .4556 - P.y * .8902) / .74) - .5) * .74));
          float us = g1.r * .5 + g2.g * .3 + (1. - rM.z) * .35 * end + .25 * smoothstep(.10, .0, min(vTq.x, vTq.y)) * g2.r;
          if (vTq.z > 4.5 && vTq.z < 5.5) {
            if (us + .26 * smoothstep(.55, .85, texture2D(wear, P / 6.7 + .3).g) > .97) discard;
          }
          if (vTq.z < 1.5) {
            if (us > .74 + .14 * (1. - end) - .3 * vTq.w) discard;
          ${map ? "if (texture2D(map, vMapUv).a < .5) discard;" : ""}
          }
          diffuseColor.rgb = vTq.z > 2.5   ? colS
                             : vTq.z > 1.5 ? vec3(.045, .042, .038)
                                           : (vTq.z > .5 ? vec3(.62, .43, .07) : vec3(.60, .595, .57)) *
                                                 mix(1., .62, smoothstep(.45, .80, us)) * (.86 + .2 * g2.g);
          diffuseColor.rgb *= 1. - .35 * wet;
        `,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(vTq.z > 1.5 ? .92 : .62, .24, wet * step(vTq.z, 2.5));")
      .replace("#include <normal_fragment_maps>", "normal = normalize((viewMatrix * vec4(localFrame(nMac, (rM.xy * 2. - 1.) * .7), 0.)).xyz);");
  };
  material.userData.key = `paint${!!map}`;
  return applyLighting(material, { fixed: "ground" });
};
/** Ribbons laid on the carriageway, following its relief. */
export function buildMarkings(l: Stroke[], P: Paint, ground: (x: number, z: number) => number): THREE.Group {
  const group = new THREE.Group();
  const pose = (pos: number[], tq: number[], ind: number[], material: THREE.Material, uv?: number[]) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute(
      "normal",
      new THREE.Float32BufferAttribute(
        pos.map((_, i) => (i % 3 === 1 ? 1 : 0)),
        3,
      ),
    );
    geometry.setAttribute("tq", new THREE.Float32BufferAttribute(tq, 4));
    if (uv) geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(ind);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    mesh.name = "marking";
    group.add(mesh);
  };
  {
    const pos: number[] = [];
    const tq: number[] = [];
    const ind: number[] = [];
    for (const t of l) {
      const L = lg(t);
      if (L < 0.05) continue;
      const d: V2 = [(t.b[0] - t.a[0]) / L, (t.b[1] - t.a[1]) / L];
      const n = Math.max(1, Math.ceil(L / 0.6));
      const b0 = pos.length / 3;
      for (let i = 0; i <= n; i++)
        for (const e of [-1, 1]) {
          const s = (L * i) / n;
          const x = t.a[0] + d[0] * s - d[1] * e * t.w * 0.5;
          const z = t.a[1] + d[1] * s + d[0] * e * t.w * 0.5;
          pos.push(x, ground(x, z) + 0.004, z);
          tq.push(Math.min(s, L - s), t.c === 3 ? e : 0, t.c, t.worn ?? 0);
        }
      for (let i = 0; i < n; i++) {
        const a = b0 + i * 2;
        ind.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
      }
    }
    if (ind.length) pose(pos, tq, ind, material(null));
  }
  const areas = P.aplats ?? [];
  const raised = areas.filter((a) => a.h).map((a) => a.poly);
  for (const under of [true, false]) {
    const pos: number[] = [];
    const tq: number[] = [];
    const ind: number[] = [];
    // On a cushion, and for its white teeth, the paint follows the slope.
    for (const q of areas.filter((a) => a.c > 5.5 === under))
      for (const l of tiles(q.poly, q.h || raised.some((p) => inRing(centerOf(q.poly), p)) ? FINE : 1)) {
        const b0 = pos.length / 3;
        for (const [x, z] of l) {
          pos.push(x, ground(x, z) + 0.003, z);
          tq.push(1, 1, q.c, 0);
        }
        for (const t of THREE.ShapeUtils.triangulateShape(
          l.map((p) => new THREE.Vector2(p[0], p[1])),
          [],
        )) {
          const [a, b, c] = t.map((k) => l[k]);
          const s = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
          ind.push(b0 + t[0], b0 + t[s > 0 ? 2 : 1], b0 + t[s > 0 ? 1 : 2]);
        }
      }
    if (ind.length) pose(pos, tq, ind, material(null, under));
  }
  const byText = new Map<string, NonNullable<Paint["texts"]>>();
  for (const t of P.texts ?? []) (byText.get(t.t) ?? byText.set(t.t, []).get(t.t)!).push(t);
  for (const [word, q] of byText) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.font = "700 120px Arial, sans-serif";
    const w = context.measureText(word).width;
    context.translate(128, 132);
    context.scale(236 / w, 256 / 92);
    context.fillText(word, 0, 0);
    const texture = new THREE.CanvasTexture(canvas);
    texture.anisotropy = 8;
    const pos: number[] = [];
    const tq: number[] = [];
    const ind: number[] = [];
    const uv: number[] = [];
    for (const t of q) {
      const d: V2 = [Math.cos(t.heading), Math.sin(t.heading)];
      const b0 = pos.length / 3;
      const n = 5;
      for (let i = 0; i <= n; i++)
        for (const e of [0, 1]) {
          const u = (i / n - 0.5) * t.h;
          const v = (e - 0.5) * t.l;
          const X = t.p[0] + d[0] * u - d[1] * v;
          const Z = t.p[1] + d[1] * u + d[0] * v;
          pos.push(X, ground(X, Z) + 0.004, Z);
          tq.push(1, 0, 0, 0);
          uv.push(e, i / n);
        }
      for (let i = 0; i < n; i++) {
        const a = b0 + i * 2;
        ind.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
      }
    }
    pose(pos, tq, ind, material(texture), uv);
  }
  return group;
}
