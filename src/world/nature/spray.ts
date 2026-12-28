import * as THREE from "three";
import { applyLighting } from "../../rendering/atmosphere.ts";

const DROPS = 96;
const RINGS = 5;
const LIFE = { drop: 0.9, ring: 1.6 };

/** Thin wave seen from above, one meter wide: soft on both sides. */
function ripple() {
  const [N, radii] = [40, [0.8, 0.93, 1]];
  const pos: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= N; i++)
    radii.forEach((r, k) => {
      const a = (i / N) * Math.PI * 2;
      pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
      color.push(1, 1, 1, k === 1 ? 1 : 0);
      if (i < N && k < 2) {
        const o = i * 3 + k;
        index.push(o, o + 3, o + 1, o + 1, o + 3, o + 4);
      }
    });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute(
    "normal",
    new THREE.Float32BufferAttribute(
      pos.map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  g.setAttribute("color", new THREE.Float32BufferAttribute(color, 4));
  g.setIndex(index);
  return g;
}

/** Drops thrown up by whatever hits water, and the rings that open on its surface. Nothing is drawn when it is calm. */
export class Spray {
  readonly group = new THREE.Group();
  private readonly drops = Array.from({ length: DROPS }, () => ({
    at: new THREE.Vector3(),
    speed: new THREE.Vector3(),
    size: 1,
    floor: 0,
    age: LIFE.drop,
  }));
  private readonly rings: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>; size: number; age: number }[];
  private readonly mesh: THREE.InstancedMesh;
  private next = 0;
  private nextRing = 0;
  private alive = false;
  private readonly matrix = new THREE.Matrix4();

  constructor() {
    const water = (o: THREE.MeshStandardMaterialParameters) =>
      applyLighting(new THREE.MeshStandardMaterial({ color: 0xc3d0d1, roughness: 0.35, transparent: true, depthWrite: false, ...o }));
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.012, 1), water({ opacity: 0.45 }), DROPS);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    const wave = ripple();
    this.rings = Array.from({ length: RINGS }, () => {
      const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(wave, water({ vertexColors: true, opacity: 0, side: THREE.DoubleSide }));
      mesh.visible = false;
      return { mesh, size: 1, age: LIFE.ring };
    });
    this.group.name = "spray";
    this.group.add(this.mesh, ...this.rings.map((r) => r.mesh));
  }

  /** `strength` from 0 to 1; `vx`, `vz`: what the water keeps of the speed of whoever hit it. */
  burst(x: number, y: number, z: number, strength: number, vx = 0, vz = 0, ring = true) {
    const n = Math.round(6 + strength * 34);
    for (let k = 0; k < n; k++) {
      const d = this.drops[this.next++ % DROPS];
      const a = Math.random() * Math.PI * 2;
      const out = (0.4 + Math.random() * 1.3) * (0.5 + strength);
      d.at.set(x + Math.cos(a) * 0.2 * strength, y + 0.03, z + Math.sin(a) * 0.2 * strength);
      d.speed.set(Math.cos(a) * out + vx * 0.35, (1 + Math.random() * 2.4) * (0.35 + strength), Math.sin(a) * out + vz * 0.35);
      d.size = 0.5 + Math.random() * 1.1;
      d.floor = y;
      d.age = Math.random() * 0.12;
    }
    if (ring) {
      const r = this.rings[this.nextRing++ % RINGS];
      r.mesh.position.set(x, y + 0.02, z);
      r.size = 0.7 + strength * 1.9;
      r.age = 0;
    }
    this.alive = true;
  }

  animate(dt: number) {
    if (!this.alive) return;
    this.alive = false;
    this.drops.forEach((d, i) => {
      d.age += dt;
      d.speed.y -= 9.8 * dt;
      d.at.addScaledVector(d.speed, dt);
      const falls = d.age < LIFE.drop && d.at.y > d.floor;
      if (falls) this.alive = true;
      this.mesh.setMatrixAt(i, this.matrix.makeScale(falls ? d.size : 0, falls ? d.size * 1.3 : 0, falls ? d.size : 0).setPosition(d.at));
    });
    for (const r of this.rings) {
      r.age += dt;
      const t = r.age / LIFE.ring;
      r.mesh.visible = t < 1;
      if (t >= 1) continue;
      this.alive = true;
      const s = r.size * (0.15 + 0.85 * Math.sqrt(t));
      r.mesh.scale.set(s, 1, s);
      r.mesh.material.opacity = 0.4 * (1 - t) ** 1.4;
    }
    this.mesh.count = this.alive ? DROPS : 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
