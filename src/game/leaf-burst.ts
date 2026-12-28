import * as THREE from "three";
import { applyLighting } from "../rendering/lighting.ts";

const LEAVES = 56;
const LIFE = 1.5;
const GREENS = [0x4c5a2b, 0x5d6b33, 0x3e4d27, 0x6d7440];

/** Leaves torn off when somebody goes through a bush: a handful that flies up, then flutters down. */
export class LeafBurst {
  readonly mesh: THREE.InstancedMesh;
  private readonly leaves = Array.from({ length: LEAVES }, () => ({
    at: new THREE.Vector3(),
    speed: new THREE.Vector3(),
    turn: new THREE.Vector3(),
    age: LIFE,
  }));
  private next = 0;
  private due = 0;
  private flying = false;
  private readonly matrix = new THREE.Matrix4();
  private readonly turned = new THREE.Quaternion();
  private readonly angles = new THREE.Euler();
  private readonly scale = new THREE.Vector3();

  constructor() {
    const leaf = new THREE.PlaneGeometry(0.075, 0.045);
    const material = applyLighting(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.7 }), { mobile: true });
    this.mesh = new THREE.InstancedMesh(leaf, material, LEAVES);
    this.mesh.name = "torn-leaves";
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    const color = new THREE.Color();
    for (let i = 0; i < LEAVES; i++) this.mesh.setColorAt(i, color.set(GREENS[i % GREENS.length]));
  }

  /** `amount`: how deep in the leaves, from 0 to 1; `v`: speed of whoever goes through, in m/s, toward `heading`. */
  animate(dt: number, amount: number, v: number, { x, y, z, heading }: { x: number; y: number; z: number; heading: number }) {
    this.due += amount * Math.min(9, Math.abs(v)) * 6 * dt;
    for (; this.due >= 1; this.due--) {
      const leaf = this.leaves[this.next++ % LEAVES];
      const [a, b, c] = [Math.random() - 0.5, Math.random(), Math.random() - 0.5];
      leaf.at.set(x + a * 1.5, y + 0.35 + b * 0.8, z + c * 1.5);
      leaf.speed.set(Math.cos(heading) * v * 0.4 + a * 3.4, 1.2 + b * 2.2, Math.sin(heading) * v * 0.4 + c * 3.4);
      leaf.turn.set(a * 26, b * 14, c * 26);
      leaf.age = 0;
      this.flying = true;
    }
    if (!this.flying) return;
    this.flying = false;
    this.leaves.forEach((leaf, i) => {
      leaf.age += dt;
      const left = 1 - leaf.age / LIFE;
      if (left > 0) this.flying = true;
      // A leaf falls slowly: the air stops it almost at once.
      const air = Math.exp(-dt * 2.6);
      leaf.speed.multiplyScalar(air);
      leaf.speed.y -= 3.4 * dt;
      leaf.at.addScaledVector(leaf.speed, dt);
      leaf.at.y = Math.max(y + 0.02, leaf.at.y);
      this.turned.setFromEuler(this.angles.set(leaf.turn.x * leaf.age, leaf.turn.y * leaf.age, leaf.turn.z * leaf.age));
      this.mesh.setMatrixAt(i, this.matrix.compose(leaf.at, this.turned, this.scale.setScalar(Math.max(0, Math.min(1, left * 3)))));
    });
    this.mesh.count = this.flying ? LEAVES : 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
