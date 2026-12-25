import * as THREE from "three";
import type { Zone } from "../data/zone.ts";
import { applyLighting } from "../rendering/atmosphere.ts";
import type { V2 } from "../shared/coordinates.ts";
import { clamp, d2, inPolygon } from "../shared/geometry.ts";
import { box, cylinder, parts } from "../world/helpers3d.ts";
import type { Command, Terrain } from "./riding.ts";

/** Length and half width of the boat, room it needs around it, and height of its floor above the water; in meters. */
const HULL = { length: 4.8, half: 0.92, radius: 1.15, floor: 0.12 };
/** Electric motor: pull in m/s², and drag that settles it around 25 km/h. */
const MOTOR = { pull: 1.9, back: 1.1, drag: 0.036, calm: 0.12 };
/** Farther than this from the bank, nobody can step aboard or ashore. */
const REACH = 5.5;

/** A small open boat with an electric motor, moored on the canal: anyone can take it. */
export class Boat {
  readonly group = new THREE.Group();
  heading = 0;
  /** Speed over the water, in m/s: a boat keeps sliding where it was going. */
  private readonly velocity: V2 = [0, 0];
  private spin = 0;
  private roll = 0;
  private readonly wake: THREE.Mesh;
  private readonly water: V2[][][];

  private constructor(
    zone: Zone,
    private at: V2,
    readonly level: number,
    heading: number,
  ) {
    this.water = zone.water.flat() as V2[][][];
    this.heading = heading;
    this.group.name = "boat";
    this.group.rotation.order = "YZX";
    const hull = new THREE.Mesh(
      shape(),
      applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, side: THREE.DoubleSide })),
    );
    hull.castShadow = hull.receiveShadow = true;
    this.wake = new THREE.Mesh(foam(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false }));
    this.wake.position.y = 0.03;
    this.group.add(hull, this.wake);
    this.place(0, 0);
  }

  /** On the longest straight bank, or nothing where there is no canal. */
  static moored(zone: Zone, quays: number[][] | null) {
    const water = zone.water.flat() as V2[][][];
    const { x0, z0, x1, z1 } = zone.frame;
    const banks = (quays ?? []).map(([ax, az, bx, bz, level]) => {
      const length = d2([ax, az], [bx, bz]);
      const heading = Math.atan2(bz - az, bx - ax);
      // The boat waits near one end of the bank, along it, on the side of the water.
      const m: V2 = [ax + (bx - ax) * 0.3, az + (bz - az) * 0.3];
      const spots = [-1, 1].map((side): V2 => [m[0] - Math.sin(heading) * 1.7 * side, m[1] + Math.cos(heading) * 1.7 * side]);
      const at = spots.find((p) => water.some((w) => inPolygon(p, w)) && p[0] > x0 + 6 && p[0] < x1 - 6 && p[1] > z0 + 6 && p[1] < z1 - 6);
      return { length, heading, at, level };
    });
    const best = banks.filter((b) => b.at && b.length > 8).sort((a, b) => b.length - a.length)[0];
    return best ? new Boat(zone, best.at!, best.level, best.heading) : null;
  }

  get position() {
    return this.at;
  }

  get speed() {
    return Math.hypot(...this.velocity);
  }

  inReach(p: V2) {
    return d2(p, this.at) < REACH;
  }

  /** Point of the bank to step onto: the closest one, the least high above the water. */
  ashore(ground: Terrain["ground"]): V2 | null {
    let best: V2 | null = null;
    let cost = Infinity;
    for (let k = 0; k < 24; k++)
      for (const r of [2.4, 3.4, 4.6]) {
        const p: V2 = [this.at[0] + Math.cos((k * Math.PI) / 12) * r, this.at[1] + Math.sin((k * Math.PI) / 12) * r];
        if (this.water.some((w) => inPolygon(p, w))) continue;
        const c = r + Math.abs(ground(...p) - this.level) * 0.6;
        if (c < cost) [best, cost] = [p, c];
      }
    return best;
  }

  steer(k: Command, dt: number, { walls, limits }: Terrain) {
    const { velocity } = this;
    const [c, s] = [Math.cos(this.heading), Math.sin(this.heading)];
    let along = velocity[0] * c + velocity[1] * s;
    let across = velocity[1] * c - velocity[0] * s;
    along += (k.advance * MOTOR.pull * (k.fast ? 1.25 : 1) - k.brake * MOTOR.back) * dt;
    along -= (Math.sign(along) * MOTOR.calm + along * Math.abs(along) * MOTOR.drag) * dt;
    if (Math.abs(along) < 0.02 && !k.advance && !k.brake) along = 0;
    // The hull barely holds sideways: in a bend, the boat skids outward.
    across *= Math.exp(-dt * 1.7);
    this.spin += (k.turn * clamp(0.25 + Math.abs(along) * 0.16, 0, 0.85) * Math.sign(along || 1) - this.spin) * Math.min(1, dt * 2.2);
    if (Math.abs(along) < 0.15) this.spin *= Math.exp(-dt * 2);
    this.heading += this.spin * dt;
    velocity[0] = c * along - s * across;
    velocity[1] = s * along + c * across;
    const p = { x: this.at[0] + velocity[0] * dt, z: this.at[1] + velocity[1] * dt };
    for (const d of [HULL.length / 2 - 1, 0, 1 - HULL.length / 2]) {
      const push = walls.pushOut({ x: p.x + c * d, z: p.z + s * d }, HULL.radius);
      if (!push.hit) continue;
      p.x += push.x;
      p.z += push.z;
      // Against the bank, the boat rubs and turns along it.
      const l = Math.hypot(push.x, push.z) || 1;
      const into = Math.min(0, (velocity[0] * push.x + velocity[1] * push.z) / l);
      velocity[0] -= (1.3 * into * push.x) / l;
      velocity[1] -= (1.3 * into * push.z) / l;
      this.spin += ((c * push.z - s * push.x) / l) * Math.sign(d) * 0.25;
    }
    const next: V2 = [clamp(p.x, limits.x0 + 3, limits.x1 - 3), clamp(p.z, limits.z0 + 3, limits.z1 - 3)];
    if (this.water.some((w) => inPolygon(next, w)) && walls.isFree(this.at, next)) this.at = next;
    else velocity[0] = velocity[1] = 0;
  }

  /** Rocks on the water, leans in the bends, lifts its bow. */
  place(time: number, dt: number) {
    const v = this.speed;
    this.roll += (this.spin * v * 0.035 - this.roll) * Math.min(1, dt * 3);
    this.group.position.set(this.at[0], this.level + 0.02 + Math.sin(time * 1.1) * 0.018, this.at[1]);
    this.group.rotation.set(this.roll + Math.sin(time * 0.9) * 0.014, -this.heading, clamp(v * 0.009, 0, 0.06) + Math.sin(time * 1.3) * 0.007);
    (this.wake.material as THREE.MeshBasicMaterial).opacity = clamp((v - 0.6) * 0.14, 0, 0.6);
    this.wake.scale.set(0.5 + v * 0.16, 1, 0.8 + v * 0.05);
  }

  /** Where the pilot stands. */
  get deck() {
    return {
      x: this.at[0] - Math.cos(this.heading) * 1.35,
      y: this.level + HULL.floor + this.group.position.y - this.level,
      z: this.at[1] - Math.sin(this.heading) * 1.35,
    };
  }
}

/** Hull seen from above: pointed bow, straight sides, flat stern; a dark floor, two benches, the motor and its tiller. */
function shape() {
  const [L, w] = [HULL.length / 2, HULL.half];
  const outline = (k: number): V2[] => [
    [-L, -w * 0.86 * k],
    [0.2, -w * k],
    [1.3, -w * 0.8 * k],
    [2, -w * 0.42 * k],
    [L * (0.9 + 0.1 * k), 0],
    [2, w * 0.42 * k],
    [1.3, w * 0.8 * k],
    [0.2, w * k],
    [-L, w * 0.86 * k],
  ];
  const wall = (low: [V2[], number], high: [V2[], number]) => {
    const g = new THREE.BufferGeometry();
    const pos: number[] = [];
    low[0].forEach((a, i) => {
      const j = (i + 1) % low[0].length;
      const [b, c, d] = [low[0][j], high[0][j], high[0][i]];
      pos.push(a[0], low[1], a[1], b[0], low[1], b[1], c[0], high[1], c[1], a[0], low[1], a[1], c[0], high[1], c[1], d[0], high[1], d[1]);
    });
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  };
  const flat = (o: V2[], y: number) =>
    new THREE.ShapeGeometry(new THREE.Shape(o.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2).translate(0, y, 0);
  return parts([
    [wall([outline(0.82), -0.3], [outline(1), 0.34]), 0xe9e8e2],
    [wall([outline(1), 0.34], [outline(1.03), 0.46]), 0x1f4a6e],
    [wall([outline(1.03), 0.46], [outline(0.9), 0.46]), 0x8a5f3c],
    [wall([outline(0.9), 0.46], [outline(0.84), HULL.floor]), 0xd8d5cb],
    [flat(outline(0.84), HULL.floor), 0x9a7650],
    [box(0.36, 0.05, 1.5, 0.55, 0.38, 0), 0x8a5f3c],
    [box(0.36, 0.05, 1.5, -0.6, 0.38, 0), 0x8a5f3c],
    [box(0.28, 0.42, 0.26, -L - 0.08, 0.6, 0), 0x23272b],
    [cylinder(0.05, 0.05, 0.7, -L - 0.12, -0.3, 0), 0x3b4046],
    [box(0.62, 0.035, 0.035, -L + 0.34, 0.76, 0), 0x23272b],
  ]);
}

/** Foam behind the boat: two streaks that open and fade. */
function foam() {
  const pos: number[] = [];
  const color: number[] = [];
  const N = 14;
  for (const side of [-1, 1])
    for (let i = 0; i < N; i++) {
      const at = (t: number, out: number) => [-HULL.length / 2 - t * 9, 0, side * (0.3 + t * 2.1 + out * (0.18 + t * 0.5))];
      const [t0, t1] = [i / N, (i + 1) / N];
      const [a, b, c, d] = [at(t0, 0), at(t0, 1), at(t1, 1), at(t1, 0)];
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      const fade = (t: number) => [0.85, 0.92, 0.92, (1 - t) ** 1.6];
      color.push(...fade(t0), ...fade(t0), ...fade(t1), ...fade(t0), ...fade(t1), ...fade(t1));
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(color, 4));
  return g;
}
