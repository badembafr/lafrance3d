/**
 * A body that has lost its balance: fifteen joints held together by bones, that fall, roll and slide by themselves.
 * Each joint only remembers where it was one moment before (Verlet): nothing can break, and four bodies cost less than one car.
 */
export const JOINTS = {
  pelvis: 0,
  chest: 1,
  head: 2,
  leftShoulder: 3,
  leftElbow: 4,
  leftHand: 5,
  rightShoulder: 6,
  rightElbow: 7,
  rightHand: 8,
  leftHip: 9,
  leftKnee: 10,
  leftFoot: 11,
  rightHip: 12,
  rightKnee: 13,
  rightFoot: 14,
} as const;
const COUNT = 15;
const J = JOINTS;
/** Thickness of the body around each joint, in meters. */
const RADIUS = [0.12, 0.13, 0.11, 0.08, 0.05, 0.04, 0.08, 0.05, 0.04, 0.1, 0.065, 0.05, 0.1, 0.065, 0.05];
/** How easily each joint is moved by the others: the trunk is heavy, hands are light. */
const LIGHT = [0.5, 0.5, 0.9, 0.7, 1.2, 1.4, 0.7, 1.2, 1.4, 0.6, 1, 1.2, 0.6, 1, 1.2];
/** Bones and the braces of the trunk: they keep their length. */
const BONES: [number, number][] = [
  [J.pelvis, J.chest],
  [J.pelvis, J.leftHip],
  [J.pelvis, J.rightHip],
  [J.leftHip, J.rightHip],
  [J.chest, J.leftShoulder],
  [J.chest, J.rightShoulder],
  [J.leftShoulder, J.rightShoulder],
  [J.leftShoulder, J.leftHip],
  [J.rightShoulder, J.rightHip],
  [J.leftShoulder, J.rightHip],
  [J.rightShoulder, J.leftHip],
  [J.chest, J.leftHip],
  [J.chest, J.rightHip],
  [J.chest, J.head],
  [J.head, J.leftShoulder],
  [J.head, J.rightShoulder],
  [J.leftShoulder, J.leftElbow],
  [J.leftElbow, J.leftHand],
  [J.rightShoulder, J.rightElbow],
  [J.rightElbow, J.rightHand],
  [J.leftHip, J.leftKnee],
  [J.leftKnee, J.leftFoot],
  [J.rightHip, J.rightKnee],
  [J.rightKnee, J.rightFoot],
];
/** What never comes closer than this, in meters: a body does not fold like a cloth. */
const APART: [number, number, number][] = [
  [J.leftShoulder, J.leftHand, 0.22],
  [J.rightShoulder, J.rightHand, 0.22],
  [J.leftHip, J.leftFoot, 0.4],
  [J.rightHip, J.rightFoot, 0.4],
  [J.leftKnee, J.rightKnee, 0.14],
  [J.leftFoot, J.rightFoot, 0.12],
  [J.leftKnee, J.chest, 0.34],
  [J.rightKnee, J.chest, 0.34],
  [J.leftElbow, J.pelvis, 0.18],
  [J.rightElbow, J.pelvis, 0.18],
  [J.leftHand, J.pelvis, 0.17],
  [J.rightHand, J.pelvis, 0.17],
  [J.leftHand, J.chest, 0.17],
  [J.rightHand, J.chest, 0.17],
  [J.head, J.leftHip, 0.45],
  [J.head, J.rightHip, 0.45],
];

const H = 1 / 120;
const ROUNDS = 7;
const GRAVITY = 9.81;
/** Friction of clothes on tarmac. */
const RUBS = 0.72;
/** Below this speed, in m/s, for this long, in seconds, the body lies still. Nobody rolls for longer than `most`. */
const REST = { speed: 0.5, time: 0.4, most: 5 };

/** How much a rounded roof sends people to its sides, in m/s². */
const ROUNDED = 3.5;
/** Room under a car, in meters: it passes over what lies lower than that. */
const UNDER = 0.27;
/** Fastest speed upward given by a hood, in m/s. */
const LIFT = 2.1;
/** A bumper gives no more than this speed, in m/s: beyond, the body rolls over the car instead of flying ahead of it. */
const THROWS = 8;

/** What a body falls on. `push`: how far a point must move to leave the walls. */
export interface Floor {
  ground: (x: number, z: number) => number;
  push: (p: { x: number; z: number }, radius: number) => { x: number; z: number };
}
/** A vehicle, as a body meets it: a box whose top follows the hood, the roof and the trunk. */
export interface Bumper {
  x: number;
  y: number;
  z: number;
  heading: number;
  half: number;
  wide: number;
  /** Speed along its heading, in m/s. */
  v: number;
  /** Height of the bodywork above the ground, `along` going from -1 at the back to 1 at the front. */
  top: (along: number) => number;
}

export class Ragdoll {
  /** Joints in the scene, three numbers each. */
  readonly at = new Float64Array(COUNT * 3);
  private readonly was = new Float64Array(COUNT * 3);
  private readonly lengths: number[];
  private rest = 0;
  private time = 0;
  private late = 0;

  /** `joints` in the scene; `velocity` of each of them, in m/s. */
  constructor(joints: ArrayLike<number>, velocity: (joint: number, height: number) => [number, number, number]) {
    this.at.set(joints);
    const low = Math.min(...Array.from({ length: COUNT }, (_, k) => joints[k * 3 + 1]));
    for (let k = 0; k < COUNT; k++) {
      const v = velocity(k, joints[k * 3 + 1] - low);
      for (let c = 0; c < 3; c++) this.was[k * 3 + c] = this.at[k * 3 + c] - v[c] * H;
    }
    this.lengths = BONES.map(([a, b]) => this.gap(a, b));
  }
  private gap(a: number, b: number) {
    const { at } = this;
    return Math.hypot(at[a * 3] - at[b * 3], at[a * 3 + 1] - at[b * 3 + 1], at[a * 3 + 2] - at[b * 3 + 2]);
  }
  /** The body no longer moves. */
  get still() {
    return this.rest > REST.time || this.time > REST.most;
  }

  step(dt: number, floor: Floor, bumpers: readonly Bumper[] = []) {
    this.late = Math.min(this.late + dt, 0.06);
    this.time += dt;
    let fastest = 0;
    while (this.late >= H) {
      this.late -= H;
      this.fall();
      for (let round = 0; round < ROUNDS; round++) this.hold();
      for (const b of bumpers) this.meet(b);
      this.land(floor);
      fastest = this.fastest();
    }
    this.rest = fastest < REST.speed ? this.rest + dt : 0;
  }

  /** Moves the whole body without any speed: someone who drags themselves along. */
  drag(x: number, z: number) {
    for (const list of [this.at, this.was])
      for (let i = 0; i < list.length; i += 3) {
        list[i] += x;
        list[i + 2] += z;
      }
  }

  private fall() {
    const { at, was } = this;
    for (let i = 0; i < at.length; i++) {
      const v = (at[i] - was[i]) * 0.9992;
      was[i] = at[i];
      at[i] += v - (i % 3 === 1 ? GRAVITY * H * H : 0);
    }
  }
  /** Brings two joints to a length; `least`: only when they are closer. */
  private pull(a: number, b: number, length: number, least: boolean) {
    const { at } = this;
    const [i, j] = [a * 3, b * 3];
    const [x, y, z] = [at[j] - at[i], at[j + 1] - at[i + 1], at[j + 2] - at[i + 2]];
    const d = Math.hypot(x, y, z) || 1e-6;
    if (least && d >= length) return;
    const k = (d - length) / d / (LIGHT[a] + LIGHT[b]);
    const [p, q] = [k * LIGHT[a], -k * LIGHT[b]];
    at[i] += x * p;
    at[i + 1] += y * p;
    at[i + 2] += z * p;
    at[j] += x * q;
    at[j + 1] += y * q;
    at[j + 2] += z * q;
  }
  private hold() {
    for (let k = 0; k < BONES.length; k++) this.pull(BONES[k][0], BONES[k][1], this.lengths[k], false);
    for (const [a, b, d] of APART) this.pull(a, b, d, true);
    const f = this.front();
    this.bend(J.leftHip, J.leftKnee, J.leftFoot, f, 1);
    this.bend(J.rightHip, J.rightKnee, J.rightFoot, f, 1);
    this.bend(J.leftShoulder, J.leftElbow, J.leftHand, f, -1);
    this.bend(J.rightShoulder, J.rightElbow, J.rightHand, f, -1);
  }
  /** Where the chest looks, as a unit vector. */
  front(): [number, number, number] {
    const { at } = this;
    const across = [0, 1, 2].map((c) => at[J.rightHip * 3 + c] - at[J.leftHip * 3 + c] + at[J.rightShoulder * 3 + c] - at[J.leftShoulder * 3 + c]);
    const up = [0, 1, 2].map((c) => at[J.chest * 3 + c] - at[c]);
    const f = [up[1] * across[2] - up[2] * across[1], up[2] * across[0] - up[0] * across[2], up[0] * across[1] - up[1] * across[0]];
    const d = Math.hypot(f[0], f[1], f[2]) || 1;
    return [f[0] / d, f[1] / d, f[2] / d];
  }
  /** Knees only bend forward, elbows backward: `way` is 1 or -1. */
  private bend(a: number, middle: number, b: number, f: [number, number, number], way: number) {
    const { at } = this;
    const [i, m, j] = [a * 3, middle * 3, b * 3];
    let out = 0;
    for (let c = 0; c < 3; c++) out += (at[m + c] - (at[i + c] + at[j + c]) / 2) * f[c] * way;
    if (out > -0.01) return;
    for (let c = 0; c < 3; c++) {
      const back = f[c] * way * out;
      at[m + c] -= back * 0.5;
      at[i + c] += back * 0.2;
      at[j + c] += back * 0.3;
    }
  }

  private land({ ground, push }: Floor) {
    const { at, was } = this;
    for (let k = 0; k < COUNT; k++) {
      const i = k * 3;
      if (k === J.pelvis || k === J.head || k === J.leftFoot || k === J.rightFoot) {
        const out = push({ x: at[i], z: at[i + 2] }, RADIUS[k] + 0.04);
        const d = Math.hypot(out.x, out.z);
        if (d > 1e-5) {
          at[i] += out.x;
          at[i + 2] += out.z;
          // What went into the wall stops there; what slides along it goes on.
          const [nx, nz] = [out.x / d, out.z / d];
          const into = (at[i] - was[i]) * nx + (at[i + 2] - was[i + 2]) * nz;
          was[i] += nx * into;
          was[i + 2] += nz * into;
        }
      }
      const under = ground(at[i], at[i + 2]) + RADIUS[k] - at[i + 1];
      if (under <= 0) continue;
      at[i + 1] += under;
      was[i + 1] = at[i + 1];
      this.rub(i, 0, 0, RUBS * under);
    }
  }
  /** Friction against something that moves at (`vx`, `vz`) per step: it takes away at most `most`. */
  private rub(i: number, vx: number, vz: number, most: number) {
    const { at, was } = this;
    const [x, z] = [at[i] - was[i] - vx, at[i + 2] - was[i + 2] - vz];
    const d = Math.hypot(x, z);
    const kept = d > most ? 1 - most / d : 0;
    was[i] = at[i] - vx - x * kept;
    was[i + 2] = at[i + 2] - vz - z * kept;
  }

  /** A vehicle pushes what stands in front of it, and carries what lies on it. */
  private meet({ x, y, z, heading, half, wide, v, top }: Bumper) {
    const { at, was } = this;
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    const [vx, vz] = [c * v * H, s * v * H];
    for (let k = 0; k < COUNT; k++) {
      const i = k * 3;
      const r = RADIUS[k];
      if (at[i + 1] < y + UNDER) continue;
      const [dx, dz] = [at[i] - x, at[i + 2] - z];
      const along = dx * c + dz * s;
      const across = dz * c - dx * s;
      if (Math.abs(along) > half + r || Math.abs(across) > wide + r) continue;
      const height = y + top(Math.max(-1, Math.min(1, along / half))) + r;
      const above = height - at[i + 1];
      if (above <= 0) continue;
      const [ahead, beside] = [half + r - Math.abs(along), wide + r - Math.abs(across)];
      if (above < Math.min(ahead, beside) + 0.12) {
        // Lifted by the hood, never thrown by the arithmetic.
        const rises = Math.min(Math.max(0, at[i + 1] - was[i + 1]) + above * 0.3, LIFT * H);
        at[i + 1] = height;
        was[i + 1] = height - rises;
        // Paint is slippery, and a roof is rounded: nobody travels up there for long.
        const slides = (ROUNDED * H * H * across) / wide;
        was[i] += s * slides;
        was[i + 2] -= c * slides;
        this.rub(i, vx, vz, RUBS * 0.3 * above);
      } else if (ahead < beside) {
        const way = Math.sign(along) || 1;
        at[i] += c * way * ahead;
        at[i + 2] += s * way * ahead;
        // Whatever the bumper touches leaves at its speed.
        const own = (at[i] - was[i]) * c + (at[i + 2] - was[i + 2]) * s;
        const extra = own - Math.max(-THROWS, Math.min(THROWS, v)) * H;
        was[i] += c * extra;
        was[i + 2] += s * extra;
      } else {
        const way = Math.sign(across) || 1;
        at[i] -= s * way * beside;
        at[i + 2] += c * way * beside;
        const own = -(at[i] - was[i]) * s + (at[i + 2] - was[i + 2]) * c;
        was[i] -= s * own;
        was[i + 2] += c * own;
      }
    }
  }
  private fastest() {
    const { at, was } = this;
    let most = 0;
    for (let i = 0; i < at.length; i += 3) most = Math.max(most, Math.hypot(at[i] - was[i], at[i + 1] - was[i + 1], at[i + 2] - was[i + 2]));
    return most / H;
  }
}
