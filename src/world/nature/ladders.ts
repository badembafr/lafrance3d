import * as THREE from "three";
import { applyLighting } from "../../rendering/atmosphere.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { d2, projected } from "../../shared/geometry.ts";
import { cylinder, parts } from "../helpers3d.ts";

/** Ladder on a quay wall too high to climb: where it is fixed, the direction of the land, and its two ends. */
export interface Ladder {
  at: V2;
  land: V2;
  low: number;
  top: number;
}
/** A wall higher than this over the water needs a ladder; there is one at least this often; in meters. */
const HIGH = 1.15;
const STRIDE = 24;
const APART = 17;

/** Quays as [ax, az, bx, bz, water, top or 0, lowest water]. `clear`: one can stand there, up on the quay. */
export function placeLadders(
  quays: number[][],
  ground: (x: number, z: number) => number,
  clear: (p: V2) => boolean,
  gates: [V2, V2][] = [],
): Ladder[] {
  const ladders: Ladder[] = [];
  for (const [ax, az, bx, bz, water, trim, lowest = water] of quays) {
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 1.4) continue;
    const u: V2 = [(bx - ax) / l, (bz - az) / l];
    const land: V2 = [u[1], -u[0]];
    for (let s = Math.min(l / 2, 7); s < l - 0.6; s += STRIDE / 4) {
      const at: V2 = [ax + u[0] * s, az + u[1] * s];
      const up: V2 = [at[0] + land[0] * 0.95, at[1] + land[1] * 0.95];
      const top = trim || ground(...up);
      if (top - lowest < HIGH || !clear(up)) continue;
      if (
        ladders.some(
          (o) => d2(o.at, at) < (o.land[0] * land[0] + o.land[1] * land[1] > 0.3 ? STRIDE : APART) && o.land[0] * land[0] + o.land[1] * land[1] > 0.3,
        )
      )
        continue;
      if (gates.some(([p, q]) => projected(at, p, q).d < 1.6)) continue;
      ladders.push({ at, land, low: lowest - 0.7, top });
    }
  }
  return ladders;
}

/** Galvanized rails and rungs, and two yellow handles that rise over the quay. */
export function drawLadders(ladders: Ladder[]) {
  const steel = 0x8d9490;
  const yellow = 0xd9a92c;
  const pieces: [THREE.BufferGeometry, number][] = [];
  for (const { at, land, low, top } of ladders) {
    const h = top - low;
    const local: [THREE.BufferGeometry, number][] = [];
    // +x toward the land; the wall is at x = 0.
    for (const z of [-0.21, 0.21]) {
      local.push([cylinder(0.022, 0.022, h - 0.12, -0.13, 0, z, 6), steel]);
      const curve = new THREE.CatmullRomCurve3(
        [
          [-0.13, h - 0.14],
          [-0.13, h + 0.62],
          [0.02, h + 0.86],
          [0.24, h + 0.86],
          [0.4, h + 0.62],
          [0.42, h - 0.02],
        ].map(([x, y]) => new THREE.Vector3(x, y, z)),
      );
      local.push([new THREE.TubeGeometry(curve, 18, 0.022, 6), yellow]);
      for (let y = 0.9; y < h - 0.3; y += 1.5)
        local.push([new THREE.CylinderGeometry(0.014, 0.014, 0.15, 5).rotateZ(Math.PI / 2).translate(-0.065, y, z), steel]);
    }
    for (let y = 0.15; y < h - 0.1; y += 0.3)
      local.push([new THREE.CylinderGeometry(0.015, 0.015, 0.42, 6).rotateX(Math.PI / 2).translate(-0.13, y, 0), steel]);
    const heading = Math.atan2(land[1], land[0]);
    for (const [g, c] of local) pieces.push([g.rotateY(-heading).translate(at[0], low, at[1]), c]);
  }
  const mesh = new THREE.Mesh(parts(pieces), applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.4 })));
  mesh.name = "ladders";
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
