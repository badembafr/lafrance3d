import * as THREE from "three";
import type { Zone } from "../../data/zone.ts";
import { underside } from "../../game/bike.ts";
import { applyLighting } from "../../rendering/atmosphere.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { d2, inRing } from "../../shared/geometry.ts";
import { cylinder, type Pose, parts, repeat } from "../helpers3d.ts";
import { slabMaterial, trackMaterials } from "../street/ground.ts";
import { type Line, tramTracks } from "../street/network.ts";
import { platforms } from "../street/tram-stop.ts";
import { MODULES, module, tramsetMaterials } from "./tramset.ts";

export interface Tramset {
  modules: THREE.Object3D[];
  l: Line;
  s: number;
  v: number;
  halts: number[];
  waiting: number;
  done: number;
  /** Time spent held up by the player, in seconds. */
  held: number;
}

export interface Tram {
  group: THREE.Group;
  tramsets: Tramset[];
  lines: Line[];
  /** `inTheWay`: what must not be run over, as [x, z, radius]. */
  advance: (dt: number, inTheWay: Iterable<readonly [number, number, number]>) => void;
  /** Poles of the overhead lines: [x, z]. */
  posts: V2[];
  /** Waiting spots on the platforms: [x, y, z, heading]. */
  waitings: number[][];
  /** Where to step off a tram of this track, from one of its cars. */
  platform: (line: Line, car: V2) => V2;
}

/** Length of a tram, in meters. */
const TRAIN = MODULES.reduce((sum, l) => sum + l, 0);
/** From the axis of a track to the people who wait beside it, at most. */
const BESIDE = 4.4;
/** From the axis of a track to someone who gets off where there is no platform. */
const STEP_OFF = 2.7;
/** Farthest platform reached by walking through the cars. */
const THROUGH = 45;

/** `destSigns`: line and destination shown, in track order; surveyed by hand. */
export function buildTram(zone: Zone, ground: (x: number, z: number) => number, mobile: boolean, limits?: number[], destSigns: string[] = []): Tram {
  const group = new THREE.Group();
  const lines = tramTracks(zone, limits);
  if (!lines.length) return { group, tramsets: [], lines, advance: () => {}, posts: [], waitings: [], platform: (_, car) => car };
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

  // Overhead line: central mast between the two tracks when they run side by side, otherwise a side mast.
  const [line2, line3] = lines;
  const mats: Pose[] = [];
  const arm: Pose[] = [];
  const posts: V2[] = [];
  for (let s = 8; s < line2.L - 4; s += 27) {
    const p = line2.en(s);
    const q = line3?.chainage([p.x, p.z]);
    if (!q) continue;
    const b = line3.p[q.s];
    const c: V2 = q.d > 2.6 && q.d < 7 ? [(p.x + b[0]) / 2, (p.z + b[1]) / 2] : [p.x + Math.sin(p.heading) * 2, p.z - Math.cos(p.heading) * 2];
    const y = ground(...c);
    mats.push({ x: c[0], y, z: c[1] });
    posts.push(c);
    arm.push({ x: c[0], y: y + 6, z: c[1], heading: Math.atan2(p.z - b[1], p.x - b[0]) });
  }
  const grey = new THREE.MeshStandardMaterial({ color: 0x3f464b, roughness: 0.5, metalness: 0.5 });
  group.add(
    repeat(
      parts([
        [cylinder(0.13, 0.08, 7.2), 0x3f464b],
        [cylinder(0.24, 0.2, 0.35), 0x3f464b],
      ]),
      grey,
      mats,
    ),
    repeat(parts([[new THREE.CylinderGeometry(0.035, 0.035, 4.6, 6).rotateZ(Math.PI / 2), 0x3f464b]]), grey, arm),
  );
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
  if (studs.length) group.add(repeat(new THREE.CylinderGeometry(0.01, 0.016, 0.006, 4, 1, true).translate(0, 0.003, 0), mPodo, studs, false));

  // Trams
  const M = tramsetMaterials();
  const tramsets: Tramset[] = lines.slice(0, 2).map((line, k) => {
    const modules = MODULES.map((_, i) => {
      const group2 = module(i, M, destSigns[k] ?? "TRAMWAY");
      const mesh = underside(MODULES[i] * 1.02, 2.5);
      mesh.position.y = 0.03;
      group2.add(mesh);
      group.add(group2);
      return group2;
    });
    // The middle of the tram stops at the middle of the platform; without a platform on the map, at the mapped stop.
    const middles = alongside.filter((a) => a.line === line).map(({ from, to }) => (from + to) / 2);
    const mapped = zone.osm
      .filter((o) => o.tags.railway === "tram_stop")
      .map((o) => line.chainage(o.pts[0]))
      .filter((a) => a.d < 1.6 && !middles.some((m) => Math.abs(m - a.s) < 60)) // the stop of the other direction is on the other track
      .map((a) => a.s);
    const halts = [...middles, ...mapped].sort((a, b) => a - b).map((middle) => Math.min(line.L - 2, middle + TRAIN / 2));
    return { modules, l: line, s: k ? 40 : line.L * 0.45, v: 8, halts, waiting: 0, done: -1, held: 0 };
  });
  const place = (r: Tramset) => {
    let d = 0;
    r.modules.forEach((object, i) => {
      const L = MODULES[i];
      const s = r.s - d - L / 2;
      const a = r.l.en(Math.max(0, Math.min(r.l.L - 0.01, s + L * 0.32)));
      const b = r.l.en(Math.max(0, Math.min(r.l.L - 0.01, s - L * 0.32)));
      object.visible = s > 1 && s < r.l.L - 1;
      const x = (a.x + b.x) / 2;
      const zz = (a.z + b.z) / 2;
      const ya = ground(a.x, a.z);
      const yb = ground(b.x, b.z);
      object.position.set(x, (ya + yb) / 2 + 0.06, zz);
      object.rotation.set(0, -Math.atan2(a.z - b.z, a.x - b.x), Math.atan2(ya - yb, d2([a.x, a.z], [b.x, b.z]) || 1), "YZX");
      d += L;
    });
  };
  tramsets.forEach(place);
  void mobile;
  const platform = (line: Line, car: V2): V2 => {
    const beside = waitings.map(([x, , z]): V2 => [x, z]).filter((p) => line.chainage(p).d < BESIDE);
    const [nearest] = beside.sort((a, b) => d2(a, car) - d2(b, car));
    if (nearest && d2(nearest, car) < THROUGH) return nearest;
    // No platform: down on the side where no other track runs.
    const q = line.en(line.chainage(car).s);
    const step = (side: number): V2 => [car[0] - Math.sin(q.heading) * STEP_OFF * side, car[1] + Math.cos(q.heading) * STEP_OFF * side];
    const room = (p: V2) => Math.min(99, ...lines.filter((l) => l !== line).map((l) => l.chainage(p).d));
    return room(step(1)) >= room(step(-1)) ? step(1) : step(-1);
  };
  /** Moves the trams: station stops, slowing in curves, braking for whoever is on the track. */
  const advance: Tram["advance"] = (dt, inTheWay) => {
    const obstacles = [...inTheWay];
    for (const r of tramsets) {
      if (r.waiting > 0) {
        r.waiting -= dt;
        r.v = 0;
        if (r.waiting <= 0 && r.s > r.l.L + 34) {
          r.s = 2;
          r.done = -1;
        }
        place(r);
        continue;
      }
      const c1 = r.l.en(Math.min(r.l.L - 1, r.s)).heading;
      const c2 = r.l.en(Math.min(r.l.L - 1, r.s + 14)).heading;
      const curve = Math.abs(Math.atan2(Math.sin(c2 - c1), Math.cos(c2 - c1)));
      let aim = Math.max(4, 11 - curve * 16);
      const a = r.halts.find((x) => x > r.s - 0.3 && r.done !== x);
      if (a !== undefined) aim = Math.min(aim, Math.sqrt(Math.max(0, 2 * 1.0 * (a - r.s))) + 0.15);
      let near = Infinity;
      for (const [x, z, radius] of obstacles) {
        const j = r.l.chainage([x, z]);
        if (j.d < 1.25 + radius && j.s > r.s - 1 && j.s - radius < r.s + 24) near = Math.min(near, j.s - radius - r.s);
      }
      const blocked = near < Infinity;
      r.held = blocked ? r.held + dt : 0;
      if (blocked) aim = Math.min(aim, Math.sqrt(Math.max(0, 2 * 2.2 * (near - 2.5))));
      r.v += Math.max(-2.6 * dt, Math.min(1.1 * dt, aim - r.v));
      r.s += r.v * dt;
      if (a !== undefined && a - r.s < 0.35) {
        r.done = a;
        r.waiting = 9;
      }
      if (r.s > r.l.L + 34) r.waiting = 12;
      place(r);
    }
  };
  return { group, tramsets, lines, advance, posts, waitings, platform };
}
