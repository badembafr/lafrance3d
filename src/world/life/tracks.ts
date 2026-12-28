import * as THREE from "three";
import type { Zone } from "../../data/zone.ts";
import { applyLighting } from "../../rendering/atmosphere.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { d2, inRing, projected } from "../../shared/geometry.ts";
import { cylinder, type Pose, parts, repeat } from "../helpers3d.ts";
import { slabMaterial, trackMaterials } from "../street/ground.ts";
import { type Line, tramTracks, type Within } from "../street/network.ts";
import { platforms } from "../street/tram-stop.ts";
import type { Served } from "./tram.ts";

/** What stays in place: rails, wires, masts and platforms of one district. */
export interface Tracks extends Served {
  group: THREE.Group;
  lines: Line[];
  /** Poles of the overhead lines: [x, z]. */
  posts: V2[];
  /** Behind the platforms, on the street side. */
  railings: [V2, V2][];
}

/** Height of the railing behind a platform, in meters. */
export const RAILING = 1.05;
/** Masts of the line: dark shaft, light head and arm. */
const DARK = 0x3a4146;
const LIGHT = 0xb9bdc0;
/** Height of the arm that carries the wires, in meters. */
const ARM = 6.1;
/** Usual distance between two masts, and how far one may slide along the track to clear a street, in meters. */
const MASTS = 34;
const SLIDE = 15;

/**
 * Where the masts stand. A mast read on a photo is kept as it is. Elsewhere they are guessed: between two tracks far enough apart, otherwise beside them,
 * and never where somebody drives or walks: on a street, a crossing or a platform, it slides along the track, or is left out.
 */
export function mastFeet(zone: Pick<Zone, "osm" | "roads">, lines: Line[], road: Field, surveyed: V2[]): V2[] {
  const [line, other] = lines;
  if (!other) return surveyed;
  const crossings = zone.osm.filter((o) => o.pts.length === 1 && /crossing/.test(`${o.tags.highway} ${o.tags.railway}`)).map((o) => o.pts[0]);
  const slabs = zone.osm
    .filter((o) => o.pts.length > 3 && (o.tags.railway === "platform" || o.tags.public_transport === "platform"))
    .map((o) => o.pts);
  const streets = zone.roads.filter((r) => r.level === 0);
  const AROUND = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => (k * Math.PI) / 4);
  const clear = (p: V2) =>
    AROUND.every((a) => road(p[0] + Math.cos(a) * 0.9, p[1] + Math.sin(a) * 0.9) < 0.1) &&
    !crossings.some((q) => d2(p, q) < 3.2) &&
    !slabs.some((ring) => inRing(p, ring)) &&
    // Outside the drawn district, the axes of the streets are all that is known.
    !streets.some((r) => r.pts.some((q, i) => i > 0 && projected(p, r.pts[i - 1], q).d < (r.width ?? 4) / 2 + 0.6));
  const foot = (s: number): V2 | null => {
    const p = line.en(s);
    const q = other.chainage([p.x, p.z]);
    const b = other.p[q.s];
    return q.d > 3.6 && q.d < 7 ? [(p.x + b[0]) / 2, (p.z + b[1]) / 2] : q.d < 20 ? beside(p, b) : null;
  };
  const known = surveyed.map((p) => line.chainage(p).s).sort((a, b) => a - b);
  const feet = [...surveyed];
  for (let s = 8; s < line.L - 4; s += MASTS) {
    // The photo has said everything between its first and its last mast.
    if (known.length && s > known[0] - MASTS * 0.7 && s < known[known.length - 1] + MASTS * 0.7) continue;
    for (let k = 0; k <= SLIDE * 2; k++) {
      const along = s + (k % 2 ? 1 : -1) * Math.ceil(k / 2);
      const p = along > 2 && along < line.L - 2 ? foot(along) : null;
      if (!p || !clear(p)) continue;
      feet.push(p);
      break;
    }
  }
  return feet;
}
/** Foot of a mast that stands beside the tracks, on the side away from the other one. */
const beside = (p: { x: number; z: number; heading: number }, other: V2): V2 => {
  const across: V2 = [Math.sin(p.heading), -Math.cos(p.heading)];
  const side = (other[0] - p.x) * across[0] + (other[1] - p.z) * across[1] > 0 ? -1 : 1;
  return [p.x + across[0] * 2.4 * side, p.z + across[1] * 2.4 * side];
};
/** Arms of a mast: heading and length, one on each side where there is a track. */
function armsOf(p: V2, lines: Line[]): { heading: number; l: number }[] {
  const reach = new Map<number, { heading: number; l: number }>();
  for (const line of lines) {
    const { s, d } = line.chainage(p);
    if (d > 9) continue;
    const q = line.p[s];
    const heading = Math.atan2(q[1] - p[1], q[0] - p[0]);
    const side = Math.round(heading / (Math.PI / 2));
    const known = reach.get(side);
    if (!known || known.l < d + 0.7) reach.set(side, { heading, l: d + 0.7 });
  }
  return [...reach.values()];
}

type Field = (x: number, z: number) => number;
/** `road`: 1 on the drawn carriageway, 0 on a sidewalk. `within`: how far the rails go on, out of the district. `surveyed`: feet of the masts read on the aerial photo. */
export function layTracks(zone: Zone, ground: Field, road: Field, within: Within | undefined, surveyed: V2[]): Tracks {
  const group = new THREE.Group();
  const lines = tramTracks(zone, within);
  if (!lines.length) return { zone, group, lines, posts: [], waitings: [], railings: [], middles: [] };
  // Grooved rails flush with the ground, in a rust-stained concrete border; the grass or tarmac between them comes from the aerial photo.
  const ribbon = (dec: number, w: number, h: number) => {
    const pos: number[] = [];
    const uv: number[] = [];
    const P = 0.5;
    for (const line of lines)
      for (let i = 0; i < line.L; i += P) {
        const a = line.en(i);
        const b = line.en(Math.min(line.L - 0.001, i + P));
        const c = (q: typeof a, e: number) => {
          const x = q.x - Math.sin(q.heading) * (dec + e);
          const zz = q.z + Math.cos(q.heading) * (dec + e);
          return [x, ground(x, zz) + h, zz];
        };
        const [p, q, r, s] = [c(a, -w / 2), c(a, w / 2), c(b, w / 2), c(b, -w / 2)];
        pos.push(...p, ...r, ...s, ...p, ...q, ...r);
        uv.push(-w / 2, i, w / 2, i + P, -w / 2, i + P, -w / 2, i, w / 2, i, w / 2, i + P);
      }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute("uvm", new THREE.Float32BufferAttribute(uv, 2));
    geometry.computeVertexNormals();
    return geometry;
  };
  const [concrete, steel] = trackMaterials();
  const groove = new THREE.MeshStandardMaterial({
    color: 0x0e0d0c,
    roughness: 0.95,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -7,
    polygonOffsetUnits: -14,
  });
  for (const e of [-0.7175, 0.7175])
    for (const [d, w, h, m] of [
      [e, 0.34, 0.01, concrete],
      [e - Math.sign(e) * 0.022, 0.125, 0.014, steel],
      [e - Math.sign(e) * 0.056, 0.036, 0.0155, groove],
    ] as const) {
      const mesh = new THREE.Mesh(ribbon(d, w, h), m);
      mesh.receiveShadow = true;
      group.add(mesh);
    }

  const posts = mastFeet(zone, lines, road, surveyed);
  const masts: Pose[] = [];
  const arms: [THREE.BufferGeometry, number][] = [];
  for (const [x, z] of posts) {
    const y = ground(x, z);
    masts.push({ x, y, z });
    // The arm reaches past the farthest track that it holds.
    for (const { heading, l } of armsOf([x, z], lines))
      arms.push([
        new THREE.CylinderGeometry(0.035, 0.035, l, 6)
          .rotateZ(Math.PI / 2)
          .translate(l / 2, 0, 0)
          .rotateY(-heading)
          .translate(x, y + ARM, z),
        LIGHT,
      ]);
  }
  if (masts.length) {
    const steel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.4 });
    group.add(
      repeat(
        parts([
          [cylinder(0.13, 0.12, ARM - 0.2), DARK],
          [cylinder(0.24, 0.2, 0.35), DARK],
          [cylinder(0.12, 0.09, 1.5, 0, ARM - 0.2, 0), LIGHT],
        ]),
        steel,
        masts,
      ),
      new THREE.Mesh(parts(arms), steel),
    );
  }
  const wires: number[] = [];
  for (const line of lines)
    for (let s = 0; s + 9 < line.L; s += 9) {
      const a = line.en(s);
      const b = line.en(s + 9);
      const ya = ground(a.x, a.z);
      const yb = ground(b.x, b.z);
      wires.push(a.x, ya + 5.75, a.z, b.x, yb + 5.75, b.z);
    }
  const geometry2 = new THREE.BufferGeometry();
  geometry2.setAttribute("position", new THREE.Float32BufferAttribute(wires, 3));
  group.add(new THREE.LineSegments(geometry2, new THREE.LineBasicMaterial({ color: 0x24272a, transparent: true, opacity: 0.85 })));

  // Station platforms, from the OpenStreetMap footprints: slabs, white platform edge and tactile strip on the track side.
  const waitings: number[][] = [];
  const mQuay = applyLighting(slabMaterial());
  const mWhite = applyLighting(new THREE.MeshStandardMaterial({ color: 0xcfccc2, roughness: 0.8 }));
  const mPodo = applyLighting(new THREE.MeshStandardMaterial({ color: 0xb9b4a6, roughness: 0.9 }));
  const studs: Pose[] = [];
  const railings: [V2, V2][] = [];
  const bars: Pose[] = [];
  /** Part of each track that runs along a platform: its two ends. */
  const alongside: { line: Line; from: number; to: number }[] = [];
  for (const { pts: p, top } of platforms(zone, ground)) {
    const inside = (x: number, zz: number) => inRing([x, zz], p);
    const geometry = new THREE.ExtrudeGeometry(new THREE.Shape(p.map(([x, y]) => new THREE.Vector2(x, -y))), { depth: 0.24, bevelEnabled: false })
      .rotateX(-Math.PI / 2)
      .translate(0, top - 0.24, 0);
    const mesh = new THREE.Mesh(geometry, mQuay);
    mesh.receiveShadow = mesh.castShadow = true;
    group.add(mesh);
    for (const line of lines)
      for (const side of [-1, 1]) {
        let edge = -1;
        for (let e = 1.2; e < 3.4 && edge < 0; e += 0.05) {
          let n = 0;
          for (let s = 0; s < line.L; s += 2) {
            const q = line.en(s);
            if (inside(q.x - Math.sin(q.heading) * e * side, q.z + Math.cos(q.heading) * e * side)) n++;
          }
          if (n > 5) edge = e;
        }
        if (edge < 0) continue;
        {
          const served: number[] = [];
          for (let s = 0; s < line.L; s++) {
            const q = line.en(s);
            if (inside(q.x - Math.sin(q.heading) * (edge + 0.6) * side, q.z + Math.cos(q.heading) * (edge + 0.6) * side)) served.push(s);
          }
          if (served.length) alongside.push({ line, from: served[0], to: served[served.length - 1] });
          // Another track behind: people get on from both sides, nothing closes it.
          const shared = lines.some(
            (other) =>
              other !== line &&
              served.some((s) => {
                const q = line.en(s);
                return other.chainage([q.x - Math.sin(q.heading) * (edge + 3) * side, q.z + Math.cos(q.heading) * (edge + 3) * side]).d < 4.5;
              }),
          );
          const back = served.flatMap((s): V2[] => {
            const q = line.en(s);
            const at = (e: number): V2 => [q.x - Math.sin(q.heading) * e * side, q.z + Math.cos(q.heading) * e * side];
            let e = edge + 1;
            while (e < 9 && inside(...at(e))) e += 0.1;
            return e < 9 && e > edge + 1.6 ? [at(e - 0.18)] : [];
          });
          if (!shared)
            for (let i = 1; i < back.length; i++) {
              const [a, b] = [back[i - 1], back[i]];
              const l = d2(a, b);
              if (l > 1.6) continue;
              railings.push([a, b]);
              bars.push({ x: (a[0] + b[0]) / 2, y: top, z: (a[1] + b[1]) / 2, heading: Math.atan2(b[1] - a[1], b[0] - a[0]), w: l });
            }
          let k = 0;
          for (let s = 3; s < line.L - 3; s += 1) {
            const q = line.en(s);
            const e = (edge + 1.15 + 0.5 * Math.abs(Math.sin(s * 3.7))) * side;
            const x = q.x - Math.sin(q.heading) * e;
            const zz = q.z + Math.cos(q.heading) * e;
            if (!inside(x, zz)) continue;
            if (k++ % 5 === 2) waitings.push([x, top, zz, Math.atan2(q.z - zz, q.x - x)]);
          }
        } // where people wait for the tram
        for (const [d, w, mat] of [
          [0.02, 0.28, mWhite],
          [0.62, 0.42, mPodo],
        ] as const) {
          const pos: number[] = [];
          for (let s = 0; s + 1 < line.L; s += 1) {
            const a = line.en(s);
            const b = line.en(s + 1);
            const pt = (q: typeof a, e: number) => [q.x - Math.sin(q.heading) * e * side, top + 0.008, q.z + Math.cos(q.heading) * e * side];
            const P = [pt(a, edge + d), pt(a, edge + d + w), pt(b, edge + d + w), pt(b, edge + d)];
            if (!P.every((q) => inside(q[0], q[2]))) continue;
            pos.push(...(side > 0 ? [...P[0], ...P[2], ...P[1], ...P[0], ...P[3], ...P[2]] : [...P[0], ...P[1], ...P[2], ...P[0], ...P[2], ...P[3]]));
            if (d > 0.5)
              for (let u = 0; u < 16; u++)
                for (let v = 0; v < 6; v++) {
                  const q = line.en(s + (u + 0.5) / 16);
                  const e = edge + d + ((v + 0.5) / 6) * w;
                  studs.push({ x: q.x - Math.sin(q.heading) * e * side, y: top + 0.008, z: q.z + Math.cos(q.heading) * e * side });
                }
          }
          if (!pos.length) continue;
          const geometry = new THREE.BufferGeometry();
          geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
          geometry.computeVertexNormals();
          const mesh = new THREE.Mesh(geometry, mat);
          mesh.receiveShadow = true;
          group.add(mesh);
        }
      }
  }
  if (bars.length) {
    const steelGrey = 0x5b6166;
    const tube = (r: number, y: number): [THREE.BufferGeometry, number] => [
      new THREE.CylinderGeometry(r, r, 1.02, 8).rotateZ(Math.PI / 2).translate(0, y, 0),
      steelGrey,
    ];
    const upright = (x: number, r: number): [THREE.BufferGeometry, number] => [
      new THREE.CylinderGeometry(r, r, RAILING - 0.12, 6).translate(x, (RAILING - 0.12) / 2 + 0.06, 0),
      steelGrey,
    ];
    const panel = parts([
      tube(0.024, RAILING),
      tube(0.014, 0.12),
      upright(-0.5, 0.022),
      ...[-0.375, -0.25, -0.125, 0, 0.125, 0.25, 0.375].map((x) => upright(x, 0.008)),
    ]);
    const railing = applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.6 }));
    group.add(
      repeat(
        panel,
        railing,
        bars.map(({ w, ...bar }) => bar),
      ),
    );
  }
  if (studs.length) group.add(repeat(new THREE.CylinderGeometry(0.01, 0.016, 0.006, 4, 1, true).translate(0, 0.003, 0), mPodo, studs, false));
  const middles = alongside.map(({ line, from, to }): V2 => {
    const { x, z } = line.en((from + to) / 2);
    return [x, z];
  });
  return { zone, group, lines, posts, waitings, railings, middles };
}
