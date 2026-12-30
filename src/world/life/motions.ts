import * as THREE from "three";
import { bytes, readJSON } from "../../data/reading.ts";
import { clamp } from "../../shared/geometry.ts";

/** Motions recorded on real people (Microsoft Rocketbox, MIT) or made by hand (Quaternius, CC0), written by tools/models/motions.ts: turns of the bones against the body at rest. */
interface Clip {
  fps: number;
  frames: number;
  at: number;
  speed: number;
  once?: true;
}
interface File {
  bones: number;
  /** Height of the pelvis of the model, and direction of its bones at rest. */
  tall: number;
  bind: number[][];
  clips: Record<string, Clip>;
  low: string;
  high: string;
}
let clips: Record<string, Clip> = {};
let data = new Int16Array(0);
let count = 0;
/** Direction of the bones of the model at rest, to fit the motions on other bodies. */
export let modelBind: THREE.Quaternion[] = [];

export async function loadMotions() {
  if (count) return;
  const file = await readJSON<File>("models/motions.json");
  const [low, high] = [bytes(file.low), bytes(file.high)];
  data = new Int16Array(low.length);
  for (let k = 0; k < low.length; k++) data[k] = low[k] | (high[k] << 8);
  ({ clips } = file);
  count = file.bones;
  // Each number was written as its difference with the previous image.
  for (const { at, frames } of Object.values(clips))
    for (let c = 0; c < channels(); c++) for (let k = 1, i = at + c * frames + 1; k < frames; k++, i++) data[i] += data[i - 1];
  modelBind = file.bind.map((q) => new THREE.Quaternion().fromArray(q));
}
const channels = () => 3 + count * 3;
export const lasts = (name: string) => clips[name].frames / clips[name].fps;
/** Speed at which somebody was recorded, in m/s, for the body of the recordings. */
export const gaitSpeed = (name: string) => clips[name].speed;

/** The pose of a body at one instant: shift of the pelvis, in shares of its height, then four numbers for the turn of each bone. */
export type Pose = Float32Array;
export const newPose = (): Pose => new Float32Array(3 + count * 4);

/** Reads a motion at a time in seconds; between two images, it goes from one to the other. */
export function read(name: string, time: number, into: Pose): Pose {
  const { fps, frames, at, once } = clips[name];
  const t = once ? clamp(time * fps, 0, frames - 1) : (((time * fps) % frames) + frames) % frames;
  const k = Math.min(frames - 1, Math.floor(t));
  const f = t - k;
  const next = k + 1 < frames ? k + 1 : once ? k : 0;
  const value = (c: number) => {
    const i = at + c * frames;
    return data[i + k] * (1 - f) + data[i + next] * f;
  };
  for (let c = 0; c < 3; c++) into[c] = value(c) / 16384;
  for (let b = 0; b < count; b++) {
    const x = value(3 + b * 3) / 32767;
    const y = value(4 + b * 3) / 32767;
    const z = value(5 + b * 3) / 32767;
    into.set([x, y, z, Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z))], 3 + b * 4);
  }
  return into;
}

/** Goes from pose `a` toward pose `b`, bone by bone when `share` is a list. */
export function mix(a: Pose, b: Pose, share: number | readonly number[], into: Pose): Pose {
  const all = typeof share === "number" ? share : share[0];
  for (let c = 0; c < 3; c++) into[c] = a[c] + (b[c] - a[c]) * all;
  for (let k = 0; k < count; k++) {
    const w = typeof share === "number" ? share : share[k];
    const i = 3 + k * 4;
    const near = a[i] * b[i] + a[i + 1] * b[i + 1] + a[i + 2] * b[i + 2] + a[i + 3] * b[i + 3] < 0 ? -w : w;
    let long = 0;
    for (let c = i; c < i + 4; c++) {
      into[c] = a[c] * (1 - w) + b[c] * near;
      long += into[c] * into[c];
    }
    long = 1 / Math.sqrt(long || 1);
    for (let c = i; c < i + 4; c++) into[c] *= long;
  }
  return into;
}

export type Sex = "m" | "f";
/** Gaits from the slowest to the fastest. */
const GAITS = ["stroll", "walk", "hurry", "jog", "run", "sprint"];
/** Above this speed, in m/s, people run; the change takes this wide a range. */
const RUNS = { from: 1.75, over: 0.45 };

/** Walks and runs at any speed: two recordings, mixed so that the feet never slide. `phase` counts strides, from the left heel. */
export class Gait {
  phase = Math.random();
  private readonly a = newPose();
  private readonly b = newPose();
  /** `own`: this person has the second recording of each gait, where there is one. */
  constructor(
    private readonly sex: Sex,
    private readonly own = Math.random() < 0.5,
  ) {}
  private named = (k: number) => {
    const name = `${this.sex}.${GAITS[k]}`;
    return this.own && clips[`${name}2`] ? `${name}2` : name;
  };
  /** `v` in m/s for a body `tall` times the size of the model; below zero, the same steps the other way. */
  read(velocity: number, dt: number, tall: number, into: Pose): Pose {
    const v = Math.abs(velocity);
    const speeds = GAITS.map((_, k) => clips[this.named(k)].speed * tall);
    let k = 0;
    while (k < speeds.length - 2 && v > speeds[k + 1]) k++;
    let w = clamp((v - speeds[k]) / (speeds[k + 1] - speeds[k]), 0, 1);
    // Nobody half runs: between walking and running, one wins quickly.
    if (GAITS[k + 1] === "jog") w = clamp((v - RUNS.from * tall) / RUNS.over, 0, 1);
    const [slow, fast] = [clips[this.named(k)], clips[this.named(k + 1)]];
    const stride = (c: Clip) => (c.speed * tall * c.frames) / c.fps;
    this.phase += (velocity * dt) / (stride(slow) * (1 - w) + stride(fast) * w);
    read(this.named(k), (this.phase * slow.frames) / slow.fps, this.a);
    read(this.named(k + 1), (this.phase * fast.frames) / fast.fps, this.b);
    return mix(this.a, this.b, w, into);
  }
}
