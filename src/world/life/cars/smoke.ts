import * as THREE from "three";
import { shared } from "../../../rendering/atmosphere.ts";

const PUFFS = 28;
const LIFE = 2.6;

/** Smoke from a motor that has been hit too hard: a few soft puffs that rise and thin out. One draw call, none when the car is well. */
export class Smoke {
  readonly points: THREE.Points;
  private readonly puffs = Array.from({ length: PUFFS }, () => ({ at: new THREE.Vector3(), speed: new THREE.Vector3(), age: LIFE, thick: 0 }));
  private readonly position = new THREE.BufferAttribute(new Float32Array(PUFFS * 3), 3);
  private readonly color = new THREE.BufferAttribute(new Float32Array(PUFFS * 4), 4);
  private next = 0;
  private due = 0;

  constructor() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const context = canvas.getContext("2d")!;
    const soft = context.createRadialGradient(32, 32, 2, 32, 32, 32);
    soft.addColorStop(0, "rgba(255,255,255,.8)");
    soft.addColorStop(0.5, "rgba(255,255,255,.3)");
    soft.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = soft;
    context.fillRect(0, 0, 64, 64);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", this.position);
    geometry.setAttribute("color", this.color);
    this.points = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({ size: 1.1, map: new THREE.CanvasTexture(canvas), vertexColors: true, transparent: true, depthWrite: false }),
    );
    this.points.name = "smoke";
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  /** `amount` from 0 to 1, leaving from `at`; the wind of the ride carries it back. */
  animate(dt: number, amount: number, at: THREE.Vector3, vx: number, vz: number) {
    if (amount <= 0 && !this.points.visible) return;
    this.due += amount * 11 * dt;
    for (; this.due >= 1; this.due--) {
      const p = this.puffs[this.next++ % PUFFS];
      p.at.set(at.x + (Math.random() - 0.5) * 0.5, at.y, at.z + (Math.random() - 0.5) * 0.5);
      p.speed.set(vx * 0.25 + (Math.random() - 0.5) * 0.4, 1 + Math.random() * 0.5, vz * 0.25 + (Math.random() - 0.5) * 0.4);
      p.age = 0;
      p.thick = 0.25 + amount * 0.5;
    }
    const shade = 0.3 - 0.26 * shared.night.value;
    let alive = false;
    this.puffs.forEach((p, i) => {
      p.age += dt;
      p.at.addScaledVector(p.speed, dt);
      p.speed.multiplyScalar(Math.exp(-dt * 0.7));
      const t = p.age / LIFE;
      const a = t < 1 ? p.thick * Math.min(1, t * 6) * (1 - t) ** 1.5 : 0;
      if (t < 1) alive = true;
      this.position.setXYZ(i, p.at.x, p.at.y, p.at.z);
      this.color.setXYZW(i, shade, shade, shade * 1.03, a);
    });
    this.points.visible = alive;
    this.position.needsUpdate = this.color.needsUpdate = true;
  }
}
