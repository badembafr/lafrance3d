import type * as THREE from "three";
import { clamp } from "../../../shared/geometry.ts";
import { rand } from "../../../shared/random.ts";

/** Surfaces of the model that break: lamps go dark, mirrors fall. Numbers of tools/models/car.ts. */
const SURFACE = { broken: 2, mirror: 6, headlight: 10, signal: 12 };
/** Farthest a point of the bodywork can be pushed in, whatever the number of blows; in meters. */
const DEEPEST = 0.2;
/** The same for a trunk or a post, which digs a notch. */
const NOTCH = 0.46;

/** A blow in the frame of the car: where it lands seen from above, which way it pushes, and how hard, from 0 to 1. */
export interface Blow {
  x: number;
  z: number;
  dx: number;
  dz: number;
  hard: number;
  /** A trunk or a post: narrow and deep. */
  narrow?: boolean;
}
interface Mirror {
  side: number;
  x: number;
  points: number[];
}

/** The bodywork remembers its blows: sheet metal pushed in where it was hit, lamps that go out, mirrors torn off. A garage makes it new again. */
export class Dents {
  private readonly intact: { position: Float32Array; normal: Int8Array; piece: Uint8Array };
  private readonly mirrors: Mirror[];
  /** Headlights still working: left, then right. */
  readonly lit = [true, true];
  private hurt = false;

  constructor(private readonly geometry: THREE.BufferGeometry) {
    const { position, normal, piece } = geometry.attributes;
    this.intact = {
      position: (position.array as Float32Array).slice(),
      normal: (normal.array as Int8Array).slice(),
      piece: (piece.array as Uint8Array).slice(),
    };
    this.mirrors = [-1, 1].flatMap((side) => this.mirror(side) ?? []);
  }

  /** Points of one outside mirror: around its glass, and farther out than the door below. */
  private mirror(side: number): Mirror | null {
    const { position: p, piece } = this.intact;
    const glass: number[] = [];
    for (let k = 0; k < p.length / 3; k++) if (piece[k * 2] === SURFACE.mirror && p[k * 3 + 2] * side > 0.75 && p[k * 3 + 1] > 0.6) glass.push(k);
    if (glass.length < 3) return null;
    const mean = (axis: number) => glass.reduce((s, k) => s + p[k * 3 + axis], 0) / glass.length;
    const [x, y] = [mean(0), mean(1)];
    let door = 0;
    for (let k = 0; k < p.length; k += 3)
      if (Math.abs(p[k] - x) < 0.25 && p[k + 1] > 0.35 && p[k + 1] < y - 0.2) door = Math.max(door, p[k + 2] * side);
    const points: number[] = [];
    for (let k = 0; k < p.length / 3; k++)
      if (Math.abs(p[k * 3] - x) < 0.32 && Math.abs(p[k * 3 + 1] - y) < 0.2 && p[k * 3 + 2] * side > door + 0.012) points.push(k);
    return { side, x, points };
  }

  hit({ x, z, dx, dz, hard, narrow = false }: Blow) {
    const { position, normal, piece } = this.geometry.attributes as Record<string, THREE.BufferAttribute>;
    const [p, n, s] = [position.array as Float32Array, normal.array as Int8Array, piece.array as Uint8Array];
    const { position: p0 } = this.intact;
    const random = rand(Math.round(Math.abs(x * 131 + z * 577) * 10) + 1);
    const reach = narrow ? 0.4 + 0.3 * hard : 0.42 + 0.4 * hard;
    const depth = narrow ? 0.07 + 0.42 * hard : 0.025 + 0.13 * hard;
    const deepest = narrow ? NOTCH : DEEPEST;
    const breaks = hard > 0.16;
    for (let k = 0; k < p.length / 3; k++) {
      const i = k * 3;
      const [ax, ay, az] = [p0[i] - x, (p0[i + 1] - 0.55) * 0.75, p0[i + 2] - z];
      const far = (ax * ax + ay * ay + az * az) / (reach * reach);
      if (far >= 1) continue;
      const w = (1 - far) ** (narrow ? 1.1 : 1.4);
      // Creases rather than a smooth bowl.
      const crease = 0.65 + 0.5 * Math.sin(p0[i] * 31 + p0[i + 1] * 47) * Math.sin(p0[i + 1] * 38 - p0[i + 2] * 29);
      const push = depth * w * crease;
      p[i] = clamp(p[i] + dx * push, p0[i] - deepest, p0[i] + deepest);
      p[i + 2] = clamp(p[i + 2] + dz * push, p0[i + 2] - deepest, p0[i + 2] + deepest);
      // The hood folds up over a trunk, and sinks against a wall.
      p[i + 1] += push * (narrow && p0[i + 1] > 0.72 ? 0.45 : -0.25) * random();
      for (const c of [0, 1, 2]) n[i + c] = clamp(n[i + c] + (random() - 0.5) * 120 * w * (0.4 + hard), -127, 127);
      const surface = s[k * 2];
      if (breaks && w > 0.2 && surface >= SURFACE.headlight && surface <= SURFACE.signal) {
        if (surface === SURFACE.headlight) this.lit[p0[i + 2] < 0 ? 0 : 1] = false;
        s[k * 2] = SURFACE.broken;
      }
    }
    for (const m of this.mirrors) {
      if (!breaks || !m.points.length || z * m.side < 0.6 || Math.abs(x - m.x) > 0.75) continue;
      // Torn off: its points go and hide inside the door.
      for (const k of m.points) {
        p[k * 3] = m.x;
        p[k * 3 + 1] = 0.6;
        p[k * 3 + 2] = m.side * 0.55;
      }
      m.points = [];
    }
    this.hurt = position.needsUpdate = normal.needsUpdate = piece.needsUpdate = true;
  }

  /** As new. */
  repair() {
    if (!this.hurt) return;
    const { position, normal, piece } = this.geometry.attributes as Record<string, THREE.BufferAttribute>;
    (position.array as Float32Array).set(this.intact.position);
    (normal.array as Int8Array).set(this.intact.normal);
    (piece.array as Uint8Array).set(this.intact.piece);
    position.needsUpdate = normal.needsUpdate = piece.needsUpdate = true;
    this.mirrors.splice(0, 2, ...[-1, 1].flatMap((side) => this.mirror(side) ?? []));
    this.lit[0] = this.lit[1] = true;
    this.hurt = false;
  }
}
