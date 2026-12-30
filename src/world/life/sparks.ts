import * as THREE from "three";
import { OVER } from "./clouds.ts";

const MANY = { computer: 260, phone: 90 };
const GRAVITY = 9.81;
/** A spark is seen as the streak it leaves in the eye, over this long, in seconds. */
const STREAK = 0.05;
const LASTS = [0.35, 1.3] as const;
/** Share of the speed kept when it bounces on the road. */
const BOUNCES = 0.42;

/** Burning bits of metal, when sheet metal scrapes or bends: short bright streaks that fall and bounce. One draw call, none the rest of the time. */
export class Sparks {
  readonly mesh: THREE.Mesh;
  private readonly bits: { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; lasts: number; floor: number }[];
  private next = 0;

  constructor(
    mobile: boolean,
    private readonly ground: (x: number, z: number) => number,
  ) {
    const many = MANY[mobile ? "phone" : "computer"];
    this.bits = Array.from({ length: many }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 1, lasts: 1, floor: 0 }));
    const g = new THREE.BufferGeometry();
    for (const [name, size] of [
      ["position", 3],
      ["tail", 3],
      ["heat", 1],
    ] as const)
      g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(many * 4 * size), size).setUsage(THREE.DynamicDrawUsage));
    // Four corners per streak: which end, and which side of it.
    g.setAttribute(
      "corner",
      new THREE.BufferAttribute(
        Float32Array.from({ length: many * 8 }, (_, i) => [0, -1, 0, 1, 1, -1, 1, 1][i % 8]),
        2,
      ),
    );
    g.setIndex(Array.from({ length: many }, (_, k) => [0, 1, 2, 2, 1, 3].map((i) => k * 4 + i)).flat());
    const material = new THREE.ShaderMaterial({
      ...OVER,
      blendDst: THREE.OneFactor,
      side: THREE.DoubleSide,
      // As wide as a match far away or close up: a line of one pixel would be lost on a fine screen.
      vertexShader: `
        attribute vec3 tail;
        attribute vec2 corner;
        attribute float heat;
        varying float vHeat, vSide;
        void main() {
          vec4 a = projectionMatrix * modelViewMatrix * vec4(position, 1.), b = projectionMatrix * modelViewMatrix * vec4(tail, 1.);
          vHeat = heat * (1. - .75 * corner.x);
          vSide = corner.y;
          vec4 p = corner.x < .5 ? a : b;
          float ratio = projectionMatrix[1][1] / projectionMatrix[0][0];
          vec2 way = (a.xy / max(a.w, .05) - b.xy / max(b.w, .05)) * vec2(ratio, 1.) + vec2(1e-5, 0.);
          vec2 across = normalize(vec2(-way.y, way.x)) / vec2(ratio, 1.);
          gl_Position = heat > 0. ? p + vec4(across * corner.y * max(.0026 * p.w, .011 * projectionMatrix[1][1]), 0., 0.) : vec4(2., 2., 2., 1.);
        }
      `,
      // White when it flies off, then yellow, then a dying red.
      fragmentShader: `
        varying float vHeat, vSide;
        void main() {
          float core = 1. - vSide * vSide;
          gl_FragColor = vec4(mix(vec3(1., .16, .02), vec3(1., .74, .36), vHeat) * (1.5 + 16. * vHeat * vHeat), smoothstep(0., .3, vHeat) * core);
        }
      `,
    });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.name = "sparks";
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** `many` sparks from a point, mostly toward (`vx`, `vz`), in m/s. */
  burst(many: number, x: number, y: number, z: number, vx: number, vz: number) {
    const fast = Math.hypot(vx, vz);
    for (let k = 0; k < many; k++) {
      const b = this.bits[this.next++ % this.bits.length];
      const a = Math.random() * Math.PI * 2;
      const out = Math.random() * (1.5 + fast * 0.45);
      const along = 0.3 + Math.random();
      Object.assign(b, {
        x,
        y,
        z,
        vx: vx * along + Math.cos(a) * out,
        vy: Math.random() * (2 + fast * 0.3),
        vz: vz * along + Math.sin(a) * out,
        age: 0,
      });
      b.lasts = LASTS[0] + Math.random() * (LASTS[1] - LASTS[0]);
      b.floor = this.ground(x, z);
    }
    this.mesh.visible = true;
  }

  animate(dt: number) {
    if (!this.mesh.visible) return;
    const { position, tail, heat } = this.mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
    let alive = false;
    this.bits.forEach((b, k) => {
      if (b.age < 1) {
        b.age = Math.min(1, b.age + dt / b.lasts);
        alive = true;
        b.vy -= GRAVITY * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        if (b.y < b.floor && b.vy < 0) {
          b.y = b.floor;
          b.vy *= -BOUNCES;
          b.vx *= 0.7;
          b.vz *= 0.7;
        }
      }
      const hot = b.age < 1 ? 1 - b.age : 0;
      for (let i = k * 4; i < k * 4 + 4; i++) {
        position.setXYZ(i, b.x, b.y, b.z);
        tail.setXYZ(i, b.x - b.vx * STREAK, b.y - b.vy * STREAK, b.z - b.vz * STREAK);
        heat.setX(i, hot);
      }
    });
    position.needsUpdate = tail.needsUpdate = heat.needsUpdate = true;
    this.mesh.visible = alive;
  }
}
