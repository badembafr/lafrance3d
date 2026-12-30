import * as THREE from "three";
import type { Obstacles } from "../../game/obstacles.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { inRing } from "../../shared/geometry.ts";
import type { Work } from "../../shared/pacing.ts";
import { type DistantLight, volumeMaterial } from "./materials.ts";
import type { Shapes } from "./square.ts";

type Height = (x: number, z: number) => number;
/** One corner of an outline: x, z, and what its wall shows up to the next one. 0: nothing, another building hides it; 1: windows; 2: a blind wall. */
type Corner = number[];
/** One roof face with the walls under it. */
interface Piece {
  /** Points spread inside it, each with the area it stands for: they tell which building it belongs to. */
  marks: { p: V2; area: number }[];
  /** Its place in the list of triangles of its mesh. */
  from: number;
  count: number;
  /** Its walls, numbered among the obstacles. */
  walls: number[];
}
interface Batch {
  mesh: THREE.Mesh;
  triangles: Uint32Array;
  pieces: Piece[];
}
/** Volumes of the same mesh are in the same cell of this side, in meters. */
const CELL = 250;
/** Higher above the ground than this, an arch or a canopy stops nobody. */
const HEADROOM = 1.6;
/** Points that tell which building a face belongs to. */
const MARKS = 4;

/** Simplified buildings and bridges of a square, `x0`, `z0` being its north-west corner. */
export class Volumes {
  readonly meshes: THREE.Mesh[] = [];
  readonly footprints: V2[][] = [];
  /** Bridges: outline and altitude of the deck. */
  readonly decks: { outline: V2[]; height: Height }[] = [];

  private constructor(
    private readonly walls: Obstacles,
    private readonly batches: Batch[],
  ) {
    this.meshes = batches.map((b) => b.mesh);
  }

  /** What an open district rebuilds in detail goes away; it comes back when the district closes. */
  clear(taken: (p: V2) => boolean) {
    for (const { mesh, triangles, pieces } of this.batches) {
      const index = mesh.geometry.index!;
      // The page has given its copy back to save memory: a new one is written, whole.
      const kept = new Uint32Array(triangles.length);
      let n = 0;
      for (const { marks, from, count, walls } of pieces) {
        const area = marks.reduce((t, m) => t + m.area, 0);
        const gone = marks.reduce((t, m) => t + (taken(m.p) ? m.area : 0), 0) > area / 2;
        for (const k of walls) this.walls.lift(k, !gone);
        if (gone) continue;
        kept.set(triangles.subarray(from, from + count), n);
        n += count;
      }
      index.array = kept;
      index.needsUpdate = true;
      mesh.geometry.setDrawRange(0, n);
      mesh.userData.empty = n === 0;
    }
  }

  static *raise(f: Shapes, [x0, z0]: V2, ground: Height, walls: Obstacles, light: DistantLight): Work<Volumes> {
    const batches = new Map<number, { p: number[]; no: number[]; uv: number[]; q: number[]; c: number[]; i: number[]; pieces: Piece[] }>();
    const batch = (x: number, z: number) => {
      const k = Math.floor((x - x0) / CELL) * 8 + Math.floor((z - z0) / CELL);
      return batches.get(k) ?? batches.set(k, { p: [], no: [], uv: [], q: [], c: [], i: [], pieces: [] }).get(k)!;
    };
    const raise = (
      rings: Corner[][],
      top: Height,
      bottom: number,
      normal: number[],
      seed: number,
      hue: number[],
      blind: boolean,
      wall: number[] | undefined,
      held: number[],
    ) => {
      const l = batch(rings[0][0][0], rings[0][0][1]);
      const from = l.i.length;
      const corner = (x: number, y: number, z: number, no: number[], u: number, v: number, t: number, k: number) => {
        l.p.push(x, y, z);
        l.no.push(no[0] * 127, no[1] * 127, no[2] * 127, 0);
        l.uv.push(u, v);
        const f = wall && k ? wall : hue;
        l.q.push(t, k, seed, f === wall ? 1 : 0);
        l.c.push(f[0], f[1], f[2]);
      };
      for (const ring of rings) {
        let u = 0;
        ring.forEach(([x, z, e], i) => {
          const [a, b] = ring[(i + 1) % ring.length];
          const d = Math.hypot(a - x, b - z) || 1;
          if (e) {
            const o = l.p.length / 3;
            const no = [(b - z) / d, 0, -(a - x) / d];
            const [h1, h2, s] = [top(x, z), top(a, b), bottom + 0.4];
            const k = blind ? 2 : e;
            corner(x, bottom, z, no, u, -0.4, h1 - s, k);
            corner(a, bottom, b, no, u + d, -0.4, h2 - s, k);
            corner(a, h2, b, no, u + d, h2 - s, h2 - s, k);
            corner(x, h1, z, no, u, h1 - s, h1 - s, k);
            l.i.push(o, o + 2, o + 1, o, o + 3, o + 2);
          }
          u += d;
        });
      }
      const outlines = rings.map((r) => r.map(([x, z]) => new THREE.Vector2(x, z)));
      const all = outlines.flat();
      const o = l.p.length / 3;
      for (const r of rings) for (const [x, z] of r) corner(x, top(x, z), z, normal, x - x0, z - z0, 0, 0);
      const marks: Piece["marks"] = [];
      for (const t of THREE.ShapeUtils.triangulateShape(outlines[0], outlines.slice(1))) {
        const [a, b, c] = t.map((k) => all[k]);
        const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
        l.i.push(o + t[0], o + t[area > 0 ? 2 : 1], o + t[area > 0 ? 1 : 2]);
        marks.push({ p: [(a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3], area: Math.abs(area) });
      }
      marks.sort((a, b) => b.area - a.area);
      l.pieces.push({ marks: marks.slice(0, MARKS), from, count: l.i.length - from, walls: held });
    };
    /** Outlines are written in decimeters, each point from the previous one. */
    const outlines = (v: (number | number[])[]) => {
      let [x, z] = [0, 0];
      return (v.slice(10) as number[][]).map((r) => {
        const ring: Corner[] = [];
        for (let k = 0; k < r.length; k += 3) {
          x += r[k];
          z += r[k + 1];
          ring.push([x0 + x / 10, z0 + z / 10, r[k + 2]]);
        }
        return ring;
      });
    };
    yield;
    const drawn = f.volumes.map(outlines);
    const painted = new Map<number, { wall: number[]; blind: boolean }>();
    for (const [x, z, color, blind] of f.facades) {
      yield;
      const k = drawn.findIndex(([outer]) => inRing([x0 + x, z0 + z], outer as unknown as V2[]));
      const c = new THREE.Color(color);
      if (k >= 0) painted.set(f.volumes[k][0] as number, { wall: [c.r, c.g, c.b], blind: blind === 1 });
    }
    const footprints: V2[][] = [];
    for (const [n, v] of f.volumes.entries()) {
      if (n % 64 === 0) yield;
      const [g, bottom, a, b, h, px, pz, least, most, c] = v as number[];
      const rings = drawn[n];
      footprints.push(rings[0].map(([x, z]): V2 => [x, z]));
      const held: number[] = [];
      if (bottom / 10 < ground(rings[0][0][0], rings[0][0][1]) + HEADROOM)
        for (const r of rings)
          r.forEach(([x, z, facade], i) => {
            const [nx, nz] = r[(i + 1) % r.length];
            if (facade) held.push(walls.addPanel([x, z], [nx, nz], Infinity));
          });
      const [slopeX, slopeZ] = [a / 1000, b / 1000];
      const q = Math.hypot(slopeX, slopeZ, 1);
      const color = new THREE.Color(c);
      raise(
        rings,
        (x, z) => Math.max(least / 10, Math.min(most / 10, h / 10 + slopeX * (x - x0 - px / 10) + slopeZ * (z - z0 - pz / 10))),
        bottom / 10,
        [-slopeX / q, 1 / q, -slopeZ / q],
        Math.abs(Math.sin(g * 12.9898) * 43758.5453) % 1,
        [color.r, color.g, color.b],
        painted.get(g)?.blind ?? false,
        painted.get(g)?.wall,
        held,
      );
    }
    const decks: Volumes["decks"] = [];
    for (const [[slopeX, slopeZ, y, px, pz], outline] of f.bridges) {
      const height: Height = (x, z) => y + slopeX * (x - x0 - px) + slopeZ * (z - z0 - pz);
      const ring = outline.map(([x, z]): V2 => [x0 + x, z0 + z]);
      const turn = ring.reduce((t, p, i) => t + p[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * p[1], 0);
      const r = (turn > 0 ? ring : [...ring].reverse()).map(([x, z]) => [x, z, 2]);
      decks.push({ outline: ring, height });
      raise([r], height, Math.min(...r.map(([x, z]) => height(x, z))) - 1.3, [0, 1, 0], 0.6, [0.17, 0.17, 0.17], true, undefined, []);
    }
    const material = volumeMaterial(light);
    const built: Batch[] = [];
    for (const l of batches.values()) {
      yield;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(l.p, 3));
      geometry.setAttribute("normal", new THREE.BufferAttribute(Int8Array.from(l.no), 4, true));
      geometry.setAttribute("uvL", new THREE.Float32BufferAttribute(l.uv, 2));
      geometry.setAttribute("q4", new THREE.Float32BufferAttribute(l.q, 4));
      geometry.setAttribute("color", new THREE.Float32BufferAttribute(l.c, 3));
      const triangles = Uint32Array.from(l.i);
      geometry.setIndex(new THREE.BufferAttribute(triangles.slice(), 1));
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = "surroundings-volumes";
      mesh.matrixAutoUpdate = false;
      built.push({ mesh, triangles, pieces: l.pieces });
    }
    const volumes = new Volumes(walls, built);
    volumes.footprints.push(...footprints);
    volumes.decks.push(...decks);
    return volumes;
  }
}
