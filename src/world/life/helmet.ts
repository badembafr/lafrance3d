import * as THREE from "three";
import { applyLighting } from "../../rendering/atmosphere.ts";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** City helmet: vented shell, short visor and straps. Frame of the head joint. */
export function helmet(hue = 0xf0efea) {
  const geometry = new THREE.SphereGeometry(1, 72, 44, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const p = geometry.attributes.position;
  const c = new Float32Array(p.count * 3);
  const color = new THREE.Color(hue);
  const color2 = new THREE.Color(0x101214);
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k);
    const y = p.getY(k);
    const z = p.getZ(k);
    const cord = [-0.62, -0.22, 0.22, 0.62].map((l) => Math.abs(z - l * (0.55 + 0.45 * y)) / 0.085);
    const m = Math.min(...cord);
    const slit = Math.max(0, 1 - m) * Math.max(0, 1 - Math.abs(((x + 1.18) % 0.62) - 0.31) / 0.26) > 0.12 && y > 0.32 ? 1 : 0;
    const r = 1 - slit * 0.1 + 0.035 * Math.cos(z * 14) * y - (y < 0.02 ? 0.03 : 0);
    p.setXYZ(k, x * r * (x > 0 ? 1.02 : 1.1), y * r, z * r);
    (slit || y < -0.09 ? color2 : color).toArray(c, k * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(c, 3));
  geometry.computeVertexNormals();
  geometry.scale(0.122, 0.112, 0.096);
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(
    geometry,
    applyLighting(
      new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.18, side: THREE.DoubleSide }),
      { mobile: true },
    ),
  );
  const black = applyLighting(new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.8 }), { mobile: true });
  const vis = new THREE.Mesh(
    new THREE.TorusGeometry(0.103, 0.011, 8, 32, Math.PI * 0.72)
      .rotateX(Math.PI / 2)
      .rotateY(Math.PI * 0.36 + Math.PI)
      .scale(1.18, 0.7, 0.98),
    black,
  );
  vis.position.set(0.012, 0.004, 0);
  void vis;
  group.add(mesh);
  for (const s of [-1, 1])
    for (const x of [0.055, -0.045])
      group.add(
        new THREE.Mesh(
          new THREE.TubeGeometry(
            new THREE.CatmullRomCurve3([V(x, 0.0, s * 0.088), V(x * 0.7 + 0.004, -0.06, s * 0.083), V(0.022, -0.118, s * 0.062)]),
            10,
            0.0042,
            5,
          ),
          black,
        ),
      );
  group.add(
    new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0.022, -0.118, -0.062), V(0.045, -0.148, 0), V(0.022, -0.118, 0.062)]), 12, 0.0045, 5),
      black,
    ),
  );
  group.traverse((object) => {
    object.castShadow = true;
  });
  return group;
}
