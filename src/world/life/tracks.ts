import * as THREE from "three";
import type { Zone } from "../../data/zone.ts";
import { applyLighting } from "../../rendering/atmosphere.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { d2, inRing, projected } from "../../shared/geometry.ts";
import { cylinder, type Pose, parts, repeat } from "../helpers3d.ts";
import { trackMaterials } from "../street/ground.ts";
import { type Line, tramTracks, type Within } from "../street/network.ts";
import { platformGeometry, platformMaterial, railingPieces } from "../street/platform.ts";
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

/** Masts of the line: dark shaft, light head and arm. */
const DARK = 0x3a4146;
const LIGHT = 0xb9bdc0;
/** Height of the arm that carries the wires, in meters. */
const ARM = 6.1;
/** Usual distance between two masts, and how far one may slide along the track to clear a street, in meters. */
const MASTS = 34;
const SLIDE = 15;

/**
 * Where the masts stand. A mast read on a photo is kept, off the rails. Elsewhere they are guessed: between two tracks far enough apart, otherwise beside them,
 * and never where somebody drives or walks: on a street, a crossing or a platform, it slides along the track, or is left out.
 */
export function mastFeet(zone: Pick<Zone, "osm" | "roads">, lines: Line[], road: Field, surveyed: V2[]): V2[] {
  const [line, other] = lines;
  surveyed = surveyed.map((p) => offTheRails(p, lines));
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
/** Closer than this to the middle of a track, in meters, a mast would touch the tram. */
const TOUCHES = 1.9;
/** Seen from a plane a mast leans over the rails: between two tracks it goes back to their middle, elsewhere it steps aside. */
export function offTheRails(p: V2, lines: Line[]): V2 {
  const near = lines.map((line) => ({ line, ...line.chainage(p) })).sort((a, b) => a.d - b.d);
  if (!near.length || near[0].d >= TOUCHES) return p;
  const [a, b] = near.map(({ line, s }) => line.p[s]);
  if (b && Math.abs(near[0].d + near[1].d - d2(a, b)) < 0.4 && d2(a, b) < 7) return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const l = near[0].d || 1;
  return [a[0] + ((p[0] - a[0]) / l) * 2.4, a[1] + ((p[1] - a[1]) / l) * 2.4];
}
/** Foot of a mast that stands beside the tracks, on the side away from the other one. */
const beside = (p: { x: number; z: number; heading: number }, other: V2): V2 => {
  const across: V2 = [Math.sin(p.heading), -Math.cos(p.heading)];
  const side = (other[0] - p.x) * across[0] + (other[1] - p.z) * across[1] > 0 ? -1 : 1;
  return [p.x + across[0] * 2.4 * side, p.z + across[1] * 2.4 * side];
};
/** Height of the wire above the rails, in meters. */
const WIRE = 5.75;
/** The wire goes from one side of the track to the other, so that it does not saw the collector of the tram. */
const ZIGZAG = 0.18;
/** Beyond this distance from the axis of the track, the tram would lose its wire: in a curve, a cable holds it in between. */
const LOST = 0.45;

/** Where a wire is held: along its track, and how far aside. Straight from one mast to the next, it is held again only in a curve. */
export function wireSupports(line: Line, posts: V2[]): { s: number; aside: number }[] {
  const held = posts
    .map((p) => line.chainage(p))
    .filter(({ s, d }) => d < 9 && s > 2 && s < line.L - 2)
    .map(({ s }) => s)
    .sort((a, b) => a - b);
  const stops = [0, ...held.filter((s, i) => !i || s - held[i - 1] > 3), line.L - 0.01];
  const straight = (from: number, to: number): number[] => {
    const [a, b] = [line.en(from), line.en(to)];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    let worst = { s: 0, d: LOST };
    for (let s = from + 2; s < to - 2; s += 2) {
      const q = line.en(s);
      const d = Math.abs((q.x - a.x) * (b.z - a.z) - (q.z - a.z) * (b.x - a.x)) / l;
      if (d > worst.d) worst = { s, d };
    }
    return worst.s ? [...straight(from, worst.s), worst.s, ...straight(worst.s, to)] : [];
  };
  return stops
    .flatMap((s, i) => (i ? [...straight(stops[i - 1], s), s] : [s]))
    .map((s, i) => ({ s, aside: held.includes(s) ? (i % 2 ? ZIGZAG : -ZIGZAG) : 0 }));
}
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
  const hangers: [THREE.BufferGeometry, number][] = [];
  for (const line of lines) {
    const at = wireSupports(line, posts).map(({ s, aside }) => {
      const q = line.en(s);
      return { s, aside, x: q.x - Math.sin(q.heading) * aside, y: ground(q.x, q.z) + WIRE, z: q.z + Math.cos(q.heading) * aside };
    });
    for (let i = 1; i < at.length; i++) {
      const [a, b] = [at[i - 1], at[i]];
      const l = Math.hypot(b.x - a.x, b.z - a.z);
      // A tight wire still hangs a little in the middle of a long stretch.
      const n = Math.max(1, Math.round(l / 6));
      const point = (k: number) => [
        a.x + ((b.x - a.x) * k) / n,
        a.y + ((b.y - a.y) * k) / n - 0.16 * (l / 40) ** 2 * 4 * (k / n) * (1 - k / n),
        a.z + ((b.z - a.z) * k) / n,
      ];
      for (let k = 0; k < n; k++) wires.push(...point(k), ...point(k + 1));
    }
    // Under the arm of each mast, a small triangle holds the wire.
    for (const { aside, x, y, z, s } of at) {
      if (!aside) continue;
      const across = line.en(s).heading + Math.PI / 2;
      const top = y - WIRE + ARM;
      for (const side of [-0.32, 0.32]) {
        const [from, to] = [new THREE.Vector3(x, y, z), new THREE.Vector3(x + Math.cos(across) * side, top, z + Math.sin(across) * side)];
        const way = to.clone().sub(from);
        hangers.push([
          new THREE.CylinderGeometry(0.014, 0.014, way.length(), 5)
            .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize()))
            .translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2),
          LIGHT,
        ]);
      }
    }
  }
  if (hangers.length)
    group.add(new THREE.Mesh(parts(hangers), applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.4 }))));
  const geometry2 = new THREE.BufferGeometry();
  geometry2.setAttribute("position", new THREE.Float32BufferAttribute(wires, 3));
  group.add(new THREE.LineSegments(geometry2, new THREE.LineBasicMaterial({ color: 0x24272a, transparent: true, opacity: 0.85 })));

  // Station platforms, from the OpenStreetMap footprints: slabs, white platform edge and tactile strip on the track side.
  const waitings: number[][] = [];
  const mQuay = applyLighting(platformMaterial());
  const mWhite = applyLighting(new THREE.MeshStandardMaterial({ color: 0xa3a5a4, roughness: 0.8 }));
  const mPodo = applyLighting(new THREE.MeshStandardMaterial({ color: 0x6f7477, roughness: 0.9 }));
  const studs: Pose[] = [];
  const railings: [V2, V2][] = [];
  const bars: Pose[] = [];
  /** Part of each track that runs along a platform: its two ends. */
  const alongside: { line: Line; from: number; to: number }[] = [];
  for (const { pts: p, top } of platforms(zone, ground)) {
    const inside = (x: number, zz: number) => inRing([x, zz], p);
    const center: V2 = [0, 1].map((k) => p.reduce((sum, q) => sum + q[k] / p.length, 0)) as V2;
    const nearest = lines.slice().sort((q, r) => q.chainage(center).d - r.chainage(center).d)[0];
    const geometry = platformGeometry(p, top, nearest.en(nearest.chainage(center).s).heading);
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
    const railing = applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.4 }));
    group.add(
      repeat(
        parts(railingPieces()),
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
