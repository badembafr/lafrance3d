import * as THREE from "three";
import type { V2 } from "../../shared/coordinates.ts";
import { d2 } from "../../shared/geometry.ts";

/** Low concrete bars that keep cars out of a bus lane or a bicycle lane, `separators` in a survey: both ends of each bar. */
export interface SeparatorSurvey {
  name?: string;
  bars: [V2, V2][];
  width: number;
  height: number;
}
/** Their edges are cut, for wheels that touch them. */
const CUT = 0.09;
/** On a street that climbs, a bar follows the ground every so many meters. */
const EACH = 3;

export function buildSeparators(surveys: SeparatorSurvey[], ground: (x: number, z: number) => number): THREE.Mesh | null {
  const position: number[] = [];
  const index: number[] = [];
  for (const { bars, width, height } of surveys)
    for (const [a, b] of bars) {
      const L = d2(a, b);
      if (L < 0.2) continue;
      const [ux, uz] = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      const n = Math.max(1, Math.round(L / EACH));
      const corner = (s: number, side: number, up: number) => {
        const [x, z] = [a[0] + ux * s - uz * side, a[1] + uz * s + ux * side];
        return [x, ground(x, z) + up, z];
      };
      const quad = (...p: number[][]) => {
        const k = position.length / 3;
        position.push(...p.flat());
        index.push(k, k + 1, k + 2, k, k + 2, k + 3);
      };
      const [out, top] = [width / 2, width / 2 - CUT];
      // The two ends slope down too.
      const at = (i: number, high: boolean) => (high ? Math.min(L - CUT, Math.max(CUT, (L * i) / n)) : (L * i) / n);
      for (let i = 0; i < n; i++) {
        const [s0, s1, t0, t1] = [at(i, false), at(i + 1, false), at(i, true), at(i + 1, true)];
        quad(corner(t0, -top, height), corner(t0, top, height), corner(t1, top, height), corner(t1, -top, height));
        quad(corner(s0, out, 0), corner(s1, out, 0), corner(t1, top, height), corner(t0, top, height));
        quad(corner(s1, -out, 0), corner(s0, -out, 0), corner(t0, -top, height), corner(t1, -top, height));
      }
      quad(corner(0, -out, 0), corner(0, out, 0), corner(CUT, top, height), corner(CUT, -top, height));
      quad(corner(L, out, 0), corner(L, -out, 0), corner(L - CUT, -top, height), corner(L - CUT, top, height));
    }
  if (!index.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0xc9c6bd, roughness: 0.95, flatShading: true }));
  mesh.name = "separators";
  mesh.receiveShadow = true;
  return mesh;
}
