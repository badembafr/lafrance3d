import * as THREE from "three";
import { applyLighting } from "../../rendering/atmosphere.ts";
import { rand } from "../../shared/random.ts";

/** White water, lit like everything else: thick in the middle, gone at the edges. The stream of a propeller, a sluice that empties. */
export const foamMaterial = () =>
  applyLighting(
    // In full sun, plain white would hide the water at once.
    new THREE.MeshStandardMaterial({ color: 0xb9c7c4, roughness: 1, vertexColors: true, transparent: true, opacity: 0, depthWrite: false }),
  );

/** Flecks of foam, flat on the water: each one is a lozenge, thicker in its middle. */
class Flecks {
  private readonly pos: number[] = [];
  private readonly alpha: number[] = [];

  /** Long side toward `turn`; `strong` from 0 to 1. */
  add(x: number, z: number, long: number, wide: number, turn: number, strong: number) {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const tips = [
      [long, 0],
      [0, -wide],
      [-long, 0],
      [0, wide],
    ].map(([u, v]) => [x + c * u - s * v, z + s * u + c * v]);
    // Turned so that every face looks at the sky.
    tips.forEach(([ax, az], i) => {
      const [bx, bz] = tips[(i + 1) % 4];
      this.pos.push(x, 0, z, ax, 0, az, bx, 0, bz);
      this.alpha.push(strong, strong * 0.12, strong * 0.12);
    });
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    const n = this.pos.length / 3;
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute(
      "normal",
      new THREE.Float32BufferAttribute(
        new Float32Array(n * 3).fill(1).map((_, i) => (i % 3 === 1 ? 1 : 0)),
        3,
      ),
    );
    g.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(
        new Float32Array(n * 4).fill(1).map((_, i) => (i % 4 === 3 ? this.alpha[i >> 2] : 1)),
        4,
      ),
    );
    return g;
  }
}

/** Churned water, one meter around the origin: ragged flecks rather than a clean disc. */
export function churn(seed = 1) {
  const random = rand(seed);
  const flecks = new Flecks();
  for (let k = 0; k < 70; k++) {
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * 0.85;
    flecks.add(
      Math.cos(a) * r,
      Math.sin(a) * r,
      0.1 + random() * 0.22,
      0.03 + random() * 0.07,
      a + Math.PI / 2 + (random() - 0.5) * 1.6,
      (1.1 - r) * (0.35 + random() * 0.65),
    );
  }
  return flecks.geometry();
}

/** What a boat leaves behind: two lines of foam that open, and the stream of its propeller between them, all fading; `long` and `wide` in meters. */
export function wake(stern: number, long: number, wide: number) {
  const random = rand(11);
  const flecks = new Flecks();
  const N = 150;
  for (let k = 0; k < N; k++) {
    const t = (k + random()) / N;
    const fade = (1 - t) ** 1.5;
    const size = wide * (0.16 + t * 0.2);
    const side = k % 3 === 0 ? 0 : k % 3 === 1 ? 1 : -1;
    // On the sides, flecks follow the line; in the middle, they lie anyhow.
    const spread = side ? side * wide * (0.42 + t * 1.25) + (random() - 0.5) * wide * 0.2 : (random() - 0.5) * wide * (0.5 + t * 0.7);
    const turn = side ? side * -Math.atan2(wide * 1.25, long) + (random() - 0.5) * 0.5 : random() * Math.PI;
    flecks.add(
      stern - t * long,
      spread,
      size * (0.7 + random() * 0.9),
      size * (0.12 + random() * 0.2),
      turn,
      fade * (side ? 0.75 : 0.55) * (0.4 + random() * 0.6),
    );
  }
  return flecks.geometry();
}
