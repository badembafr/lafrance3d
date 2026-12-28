import * as THREE from "three";
import { applyLighting } from "../../rendering/lighting.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { box, parts } from "../helpers3d.ts";
import { headroom, inRamp, type Ramp, rampHeight } from "./relief.ts";

type Height = (x: number, z: number) => number;
const CONCRETE = 0x9d9a92;
/** Side walls: half thickness, and height above the sidewalk. */
const HALF = 0.11;
const PARAPET = 0.75;

const corner = ({ q, out }: Ramp, s: number, w: number): V2 => [q[0] + out[0] * s - out[1] * w, q[1] + out[1] * s + out[0] * w];
/** Height of the street where the ramp starts. */
export const streetAt = (r: Ramp, sidewalk: Height) => sidewalk(...corner(r, r.length, 0));

/** What a player bumps into: the two side walls. The door is on the facade, which stops already. */
export const rampWalls = (r: Ramp): [V2, V2][] => [-1, 1].map((k) => [corner(r, 0, (k * r.width) / 2), corner(r, r.length - 0.6, (k * r.width) / 2)]);

/** One-meter cells of the ground that a ramp cuts through. */
export function cutCells(ramps: Ramp[], x0: number, z0: number) {
  const cut = new Set<string>();
  for (const r of ramps)
    for (let s = 0; s <= r.length; s += 0.2)
      for (let w = -r.width / 2; w <= r.width / 2 + 1e-6; w += r.width / 26) {
        const [x, z] = corner(r, s, w);
        cut.add(`${Math.floor(x - x0)},${Math.floor(z - z0)}`);
      }
  return cut;
}

/** Outline of a group of cells, as one loop of grid points. */
function outlineOf(cells: [number, number][]) {
  const next = new Map<string, [number, number]>();
  const set = new Set(cells.map(String));
  for (const [i, j] of cells) {
    if (!set.has(`${i},${j - 1}`)) next.set(`${i},${j}`, [i + 1, j]);
    if (!set.has(`${i + 1},${j}`)) next.set(`${i + 1},${j}`, [i + 1, j + 1]);
    if (!set.has(`${i},${j + 1}`)) next.set(`${i + 1},${j + 1}`, [i, j + 1]);
    if (!set.has(`${i - 1},${j}`)) next.set(`${i},${j + 1}`, [i, j]);
  }
  const start = [...next.keys()][0];
  const loop: [number, number][] = [];
  for (let k = start; loop.length <= next.size; ) {
    const p = next.get(k)!;
    loop.push(p);
    k = String(p);
    if (k === start) break;
  }
  return loop;
}

/** The sidewalk around a ramp, up to its exact edge: fills what is left of the cells that were cut. */
export function rampCollar(r: Ramp, x0: number, z0: number): { points: V2[]; triangles: number[][] } {
  const cells = [...cutCells([r], x0, z0)].map((k) => k.split(",").map(Number) as [number, number]);
  const outer = outlineOf(cells).map(([i, j]) => new THREE.Vector2(x0 + i, z0 + j));
  const inner = [corner(r, 0, -r.width / 2), corner(r, r.length, -r.width / 2), corner(r, r.length, r.width / 2), corner(r, 0, r.width / 2)].map(
    (p) => new THREE.Vector2(...p),
  );
  const triangles = THREE.ShapeUtils.triangulateShape(outer, [inner]);
  return { points: [...outer, ...inner].map((p): V2 => [p.x, p.y]), triangles };
}

/** Floor, side walls with their parapet, and the frame of the door; `car-parks.ts` draws what is behind, `gates.ts` what closes it. */
export function drawRamps(ramps: Ramp[], sidewalk: Height) {
  const group = new THREE.Group();
  if (!ramps.length) return group;
  const material = applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide }));
  for (const r of ramps) {
    const door = headroom(r);
    const parapet = r.parapet ?? PARAPET;
    const street = streetAt(r, sidewalk);
    const quads: number[] = [];
    const quad = (a: number[], b: number[], c: number[], d: number[]) => quads.push(...a, ...b, ...c, ...a, ...c, ...d);
    const N = 10;
    const at = (s: number, w: number, y: number) => {
      const [x, z] = corner(r, s, w);
      return [x, y, z];
    };
    const half = r.width / 2;
    for (let i = 0; i < N; i++) {
      const [s0, s1] = [(i / N) * r.length, ((i + 1) / N) * r.length];
      const [y0, y1] = [rampHeight(r, s0, street), rampHeight(r, s1, street)];
      quad(at(s0, -half, y0), at(s1, -half, y1), at(s1, half, y1), at(s0, half, y0));
      for (const k of [-1, 1]) {
        const rim = (s: number) => sidewalk(...corner(r, s, k * (half + 0.3))) + 0.02;
        // A finger in front of the parapet, which goes down behind it.
        const w = k * (half - 0.01);
        quad(at(s0, w, y0), at(s1, w, y1), at(s1, w, rim(s1)), at(s0, w, rim(s0)));
      }
    }
    const surface = new THREE.BufferGeometry();
    surface.setAttribute("position", new THREE.Float32BufferAttribute(quads, 3));
    surface.computeVertexNormals();
    const heading = Math.atan2(r.out[1], r.out[0]);
    const L = r.length - 0.6;
    // The sheet of the floor would shade itself: only what stands casts a shadow.
    const floor = new THREE.Mesh(parts([[surface, 0x6f6e6b]]), material);
    floor.name = "ramp-floor";
    floor.receiveShadow = true;
    group.add(floor);
    const pieces: [THREE.BufferGeometry, number][] = [];
    const put = (g: THREE.BufferGeometry, s: number, w: number, y: number): THREE.BufferGeometry => {
      const [x, z] = corner(r, s, w);
      return g.rotateY(-heading).translate(x, y, z);
    };
    for (const k of [-1, 1]) {
      const y = sidewalk(...corner(r, L / 2, k * (half + 0.4)));
      pieces.push([put(box(L, parapet + 0.3, HALF * 2, 0, (parapet - 0.3) / 2, 0), L / 2, k * (half + HALF), y), CONCRETE]);
      pieces.push([put(box(L + 0.06, 0.07, HALF * 2 + 0.08, 0, parapet + 0.03, 0), L / 2, k * (half + HALF), y), 0xb9b6ad]);
    }
    // The concrete frame of the door.
    for (const k of [-1, 1]) pieces.push([put(box(0.2, door + 0.25, 0.25, 0, (door + 0.25) / 2, 0), 0.1, k * (half - 0.125), r.floor), CONCRETE]);
    const lintel = Math.max(0.3, r.top - r.floor - door + (r.parapet === undefined ? 0.35 : 0.06));
    pieces.push([put(box(0.22, lintel, r.width, 0, lintel / 2, 0), 0.1, 0, r.floor + door), CONCRETE]);
    const mesh = new THREE.Mesh(parts(pieces), material);
    mesh.name = "ramp";
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** Height of the ground, ramps included. */
export const withRamps = (ramps: Ramp[], ground: Height, sidewalk: Height): Height => {
  if (!ramps.length) return ground;
  const streets = ramps.map((r) => streetAt(r, sidewalk));
  return (x, z) => {
    for (const [k, r] of ramps.entries())
      if (Math.abs(x - r.q[0]) < 16 && Math.abs(z - r.q[1]) < 16 && inRamp(r, x, z)) {
        const s = (x - r.q[0]) * r.out[0] + (z - r.q[1]) * r.out[1];
        return rampHeight(r, s, streets[k]);
      }
    return ground(x, z);
  };
};
