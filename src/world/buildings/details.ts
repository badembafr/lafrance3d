import * as THREE from "three";
import { applyLighting } from "../../rendering/atmosphere.ts";
import { box, cylinder, type Pose, parts, repeat } from "../helpers3d.ts";
import type { Built } from "./buildings.ts";

/** Downpipes, dishes, pots and awnings: what shows that a building is lived in. Assumed places. */
export function buildDetails(b: Built) {
  const group = new THREE.Group();
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const un = new THREE.Vector3(1, 1, 1);
  const color = new THREE.Color();
  // Pipes: shaft stretched to the wall height, collars every 2 m, cast iron foot
  if (b.pipes.length) {
    const material = applyLighting(new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.45 }));
    const shaft = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.043, 0.043, 1, 10, 1, true).translate(0, 0.5, 0), material, b.pipes.length);
    const col: Pose[] = [];
    const foot: Pose[] = [];
    b.pipes.forEach(([x, y, z, h, t], i) => {
      shaft.setMatrixAt(i, matrix.compose(new THREE.Vector3(x, y + 0.9, z), rotation.identity(), new THREE.Vector3(1, h - 0.9, 1)));
      shaft.setColorAt(i, color.set(t));
      foot.push({ x, y, z, tint: 0x4a4d4e });
      for (let v = 1.9; v < h - 0.4; v += 2.1) col.push({ x, y: y + v, z, tint: t });
    });
    shaft.castShadow = shaft.receiveShadow = true;
    group.add(
      shaft,
      repeat(new THREE.CylinderGeometry(0.052, 0.052, 0.035, 10), material, col, false),
      repeat(cylinder(0.055, 0.055, 0.95, 0, 0, 0, 10), material, foot, false),
    );
  }
  // Dishes: all pointing at the same satellite, south-south-east, 32° above the horizon; none on facades that cannot see it
  const S = new THREE.Vector3(0.358 * 0.848, 0.53, 0.934 * 0.848).normalize();
  const by = b.dishes.filter((p) => Math.cos(p[3]) * S.x + Math.sin(p[3]) * S.z > 0.25);
  if (by.length) {
    const cut = new THREE.SphereGeometry(0.62, 24, 6, 0, Math.PI * 2, 0, 0.56).rotateX(Math.PI).translate(0, 0.62, 0);
    const arm = parts([
      [cut, 0xc9cbc9],
      [new THREE.CylinderGeometry(0.009, 0.009, 0.46, 6).rotateZ(0.62).translate(0.17, 0.2, 0), 0x55595b],
      [new THREE.CylinderGeometry(0.026, 0.022, 0.09, 10).translate(0.03, 0.4, 0), 0x33373a],
    ]);
    const material = applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2, side: THREE.DoubleSide }));
    const instances = new THREE.InstancedMesh(arm, material, by.length);
    const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), S);
    by.forEach(([x, y, z], i) => {
      instances.setMatrixAt(i, matrix.compose(new THREE.Vector3(x, y, z), rotation, un));
    });
    instances.castShadow = true;
    group.add(
      instances,
      repeat(
        parts([
          [box(0.34, 0.03, 0.03, -0.17, 0, 0), 0x6b7072],
          [box(0.012, 0.16, 0.12, -0.34, 0, 0), 0x6b7072],
        ]),
        material,
        by.map(([x, y, z, heading]) => ({ x, y: y - 0.02, z, heading })),
        false,
      ),
    );
  }
  // Flower pots of the balconies (the foliage is placed with the hedges)
  if (b.plants.length)
    group.add(
      repeat(
        cylinder(0.1, 0.145, 0.26, 0, 0, 0, 14),
        applyLighting(new THREE.MeshStandardMaterial({ roughness: 0.85 })),
        b.plants.map(([x, y, z, a]) => ({ x, y, z, tint: [0xa8583a, 0x8c4a33, 0x5c6063, 0xd8d3c6, 0x3f5a66][Math.floor(a * 97) % 5] })),
        false,
      ),
    );
  return group;
}
/** Foliage of the pots: x, bottom, z, height, radius. */
export const potFoliage = (b: Built) => b.plants.map(([x, y, z, a]) => [x, y + 0.2, z, 0.42 + ((a * 13) % 1) * 0.55, 0.2 + ((a * 31) % 1) * 0.14]);
