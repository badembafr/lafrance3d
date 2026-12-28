import * as THREE from "three";
import { rand } from "../../shared/random.ts";
import { type DistantLight, lightDistant } from "./materials.ts";
import { inCells, Repeated } from "./repeated.ts";

/** Parked cars of the surroundings: simple silhouettes at the place and size that the laser measured, in assumed paints. x, ground, z, heading, length, height. */
export function distantCars(cars: number[][], light: DistantLight): Repeated[] {
  const pos: number[] = [];
  const normals: number[] = [];
  const col: number[] = [];
  const P = (a: number[][], c: number) => {
    const u = new THREE.Vector3().fromArray(a[1]).sub(new THREE.Vector3().fromArray(a[0]));
    const v = new THREE.Vector3().fromArray(a[2]).sub(new THREE.Vector3().fromArray(a[0]));
    const n = u.cross(v).normalize();
    for (const k of [0, 1, 2, 0, 2, 3]) {
      pos.push(...a[k]);
      normals.push(n.x, n.y, n.z);
      col.push(c, c, c);
    }
  };
  const trunk = (y0: number, y1: number, a0: number, b0: number, a1: number, b1: number, w0: number, w1: number, c: number, top: number) => {
    const A = [
      [a0, y0, w0],
      [b0, y0, w0],
      [b0, y0, -w0],
      [a0, y0, -w0],
    ];
    const B = [
      [a1, y1, w1],
      [b1, y1, w1],
      [b1, y1, -w1],
      [a1, y1, -w1],
    ];
    for (let k = 0; k < 4; k++) P([A[k], A[(k + 1) % 4], B[(k + 1) % 4], B[k]], c);
    P([B[0], B[1], B[2], B[3]], top);
  };
  trunk(0.08, 0.24, -0.47, 0.47, -0.49, 0.49, 0.44, 0.48, 0.06, 0.06);
  trunk(0.24, 0.42, -0.49, 0.49, -0.5, 0.5, 0.48, 0.5, 1, 1);
  trunk(0.42, 0.62, -0.5, 0.5, -0.47, 0.46, 0.5, 0.47, 1, 1);
  trunk(0.62, 0.97, -0.42, 0.24, -0.33, 0.08, 0.45, 0.37, 0.07, 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const material = lightDistant(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34 }), light, "cars", ".7");
  const random = rand(5);
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const Y = new THREE.Vector3(0, 1, 0);
  const PAINTS = [0xd9dadb, 0xb9bcbf, 0x8d9296, 0x55595e, 0x1d1f22, 0x1d1f22, 0x2b3f5c, 0x7c1d1a, 0x6a6259, 0xe6e6e2];
  return inCells(cars, 250).map((cell) => {
    const instances = new THREE.InstancedMesh(geometry, material, cell.length);
    cell.forEach(([x, s, zz, heading, lo, h], i) => {
      instances.setMatrixAt(
        i,
        matrix.compose(
          new THREE.Vector3(x, s, zz),
          rotation.setFromAxisAngle(Y, -heading + (random() < 0.5 ? Math.PI : 0)),
          new THREE.Vector3(lo, Math.max(1.38, h), h > 1.9 ? 2 : 1.78),
        ),
      );
      instances.setColorAt(i, new THREE.Color(h > 1.9 ? 0xdcdcd8 : PAINTS[Math.floor(random() * PAINTS.length)]));
    });
    instances.name = "surroundings-cars";
    return new Repeated([instances], cell);
  });
}
