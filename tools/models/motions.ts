/**
 * How people move: motions recorded on real actors, from the Microsoft Rocketbox library (MIT), and what it lacks from the library of Quaternius (`universal.ts`, CC0), reduced to the 24 bones of the game.
 * Turns are stored against the body at rest, so that any person of `characters.ts` can play any motion.
 * Usage: npx tsx tools/models/motions.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import * as THREE from "three";
import { BONES, direction, place, scene, toGame, turnToGame } from "./rocketbox.ts";
import { type Library, universal } from "./universal.ts";

const FOLDER = "Animations/all_animations_max_motextr_";
/** Whose body is the reference, and who else checks it. */
const MODEL = "Avatars/Adults/Male_Adult_04/Export/Male_Adult_04.fbx";
/** Images per second kept: feet need all of them, a chat does not. */
const [QUICK, CALM] = [30, 12];
/** Images kept of a turn on the spot. */
const SPIN = 24;

interface Take {
  /** `xy`: moves forward; `static`: on the spot; `xyz`: turns or sits down. */
  from: "xy" | "static" | "xyz" | Library;
  file: string;
  /** Once, without coming back to its start. */
  once?: boolean;
  quick?: boolean;
  /** Seconds kept, from the start. */
  most?: number;
  /** A turn on the spot, written against the angle already turned instead of the time: the feet then follow the body at any speed. */
  spin?: true;
}
const both = (from: Take["from"], names: Record<string, string>, more: Partial<Take> = {}) =>
  Object.entries(names).flatMap(([name, file]) =>
    ["m", "f"].map((sex): [string, Take] => [`${sex}.${name}`, { from, file: `${sex}_${file}`, ...more }]),
  );
const one = (from: Library, names: Record<string, string>, once = true) =>
  Object.entries(names).map(([name, file]): [string, Take] => [name, { from, file, quick: true, ...(once && { once }) }]);

/** Name in the game, and the recording. */
const TAKES = Object.fromEntries<Take>([
  ...both(
    "xy",
    {
      stroll: "walk_slow_01",
      walk: "walk_neutral_01",
      walk2: "walk_neutral_03",
      hurry: "walk_fast_01",
      hurry2: "walk_fast_02",
      jog: "run_slow_01",
      run: "run_neutral_01",
      sprint: "run_fast_01",
      wounded: "run_injured",
      limp: "walk_bruised",
    },
    { quick: true },
  ),
  ["m.sprint2", { from: "xy", file: "m_run_fast_02", quick: true }],
  ["f.sprint2", { from: "xy", file: "f_run_extremefemale", quick: true }],
  ...both("xyz", { left: "turn_left_90", right: "turn_right_90" }, { once: true, quick: true, spin: true }),
  ["m.cool", { from: "xy", file: "m_walk_cool_01", quick: true }],
  ["f.proud", { from: "xy", file: "f_walk_self-assured", quick: true }],
  ["m.drunk", { from: "xy", file: "m_walk_drunk", quick: true }],
  ...both("static", { idle: "idle_neutral_01", idle2: "idle_neutral_04", breathe: "idle_breathe_01" }, { most: 10 }),
  ...both(
    "static",
    { look: "idle_look_around_01", wait: "idle_waiting_01", leg: "idle_shake_leg_01", face: "idle_touch_face_01", stretch: "idle_stretch_arms_01" },
    { most: 8 },
  ),
  ...both(
    "static",
    {
      text: "cell_phone_textmessage",
      talk: "gestic_talk_neutral_01",
      talk2: "gestic_talk_relaxed_01",
      excited: "gestic_talk_excited_01",
      listen: "gestic_listen_neutral_01",
      agree: "gestic_listen_accept_01",
      refuse: "gestic_listen_deny_01",
      laugh: "gestic_laugh_low",
      shrug: "gestic_shrug_01",
      wave: "wave_01",
      photo: "take_picture",
      umbrella: "umbrella_idle_01",
      sit: "sit_chair_idle_neutral_01",
      sit2: "sit_chair_idle_relaxed_01",
      sitlook: "sit_chair_idle_look_around",
      clap: "claphands_01",
      nervous: "idle_nervous_01",
      nervous2: "idle_nervous_02",
      afraid: "gestic_talk_nervous_01",
      laugh2: "gestic_laugh_loud",
      yawn: "idle_yawn_01",
      music: "headphones_idle",
      glare: "gestic_listen_angry_01",
    },
    { most: 6 },
  ),
  ["m.angry", { from: "xyz", file: "m_gestic_talk_angry_01", most: 8 }],
  ...both("xyz", { angry2: "gestic_talk_angry_02" }, { most: 6 }),
  ["f.angry", { from: "static", file: "f_gestic_talk_angry_01", most: 8 }],
  ["m.furious", { from: "static", file: "m_idle_angry_01", most: 6 }],
  ["m.call", { from: "static", file: "m_cell_phone_talk_01", most: 8 }],
  ["f.call", { from: "xyz", file: "f_cell_phone_talk_01", most: 8 }],
  ["m.door", { from: "static", file: "m_try_door_outwards", once: true, quick: true }],
  ...both("xyz", { sitdown: "sit_down_chair_01", standup: "sit_stand_up_chair_01" }, { once: true, quick: true }),
  ...both("static", { crouch: "crouch_idle" }, { most: 6 }),
  // One take for everybody: blows and how they are received, jumps, water, walls.
  ...one("UAL1_Standard", {
    jab: "Punch_Jab",
    cross: "Punch_Cross",
    chest: "Hit_Chest",
    head: "Hit_Head",
    takeoff: "Jump_Start",
    landing: "Jump_Land",
    roll: "Roll",
  }),
  ...one("UAL2_Standard", { hook: "Melee_Hook", unhook: "Melee_Hook_Rec", hoist: "ClimbUp_1m" }),
  ...one("UAL1_Standard", { crawl: "Swim_Fwd_Loop", tread: "Swim_Idle_Loop" }, false),
]);

const body = await scene(MODEL);
const bones = (group: THREE.Group) => BONES.map((name) => group.getObjectByName(name) as THREE.Object3D);
const bind = bones(body).map((b) => turnToGame(direction(b)));
const rest = bones(body).map((b) => toGame(place(b)));
const tall = rest[0].y;

interface Clip {
  fps: number;
  frames: number;
  /** Place of its first number in the series. */
  at: number;
  /** Meters per second; 0 on the spot. */
  speed: number;
  once?: true;
}
/** Of a turn on the spot, one image for each equal share of the angle, facing the same way in all of them. */
function byAngle<T extends { pelvis: THREE.Vector3; turns: THREE.Quaternion[] }>(poses: T[]) {
  const up = new THREE.Vector3(0, 1, 0);
  let last = 0;
  const yaws = poses.map(({ turns }) => {
    const ahead = new THREE.Vector3(1, 0, 0).applyQuaternion(turns[0]);
    const yaw = Math.atan2(-ahead.z, ahead.x);
    last += Math.atan2(Math.sin(yaw - last), Math.cos(yaw - last));
    return last;
  });
  const [from, to] = [yaws[0], yaws[yaws.length - 1]];
  const share = yaws.map((yaw) => (yaw - from) / (to - from));
  return Array.from({ length: SPIN }, (_, k) => {
    const goal = (0.02 + (0.96 * k) / (SPIN - 1)) as number;
    const i = share.findIndex((s) => s >= goal);
    const back = new THREE.Quaternion().setFromAxisAngle(up, -yaws[i]);
    return {
      ...poses[i],
      pelvis: poses[i].pelvis.clone().sub(poses[0].pelvis).applyQuaternion(back).add(poses[0].pelvis),
      turns: poses[i].turns.map((q) => back.clone().multiply(q)),
    };
  });
}

/** A take of the Rocketbox library: how long it lasts, and the body at any time. */
async function recorded(take: Take) {
  const group = await scene(`${FOLDER}${take.from}/${take.file}.max.fbx`);
  const [{ duration }] = group.animations;
  const mixer = new THREE.AnimationMixer(group);
  mixer.clipAction(group.animations[0]).play();
  const own = bones(group);
  return {
    duration,
    pose(t: number) {
      mixer.setTime(Math.min(t, duration - 1e-4));
      group.updateMatrixWorld(true);
      return {
        pelvis: toGame(place(own[0])),
        foot: toGame(place(own[15])),
        turns: own.map((b, k) => turnToGame(direction(b)).multiply(bind[k].clone().invert()).normalize()),
      };
    },
  };
}

const clips: Record<string, Clip> = {};
const series: number[] = [];

for (const [name, take] of Object.entries(TAKES)) {
  const { duration, pose } = take.from.startsWith("UAL") ? await universal(take.from as Library, take.file, rest, tall) : await recorded(take);
  const fps = take.quick ? QUICK : CALM;
  const long = Math.min(duration, take.most ?? 99);
  let frames = Math.round(long * fps) + (take.once ? 1 : 0);
  const speed = take.from === "xy" ? (pose(duration).pelvis.x - pose(0).pelvis.x) / duration : 0;
  let poses = Array.from({ length: frames }, (_, k) => {
    const t = (k / (take.once ? frames - 1 : frames)) * long;
    const p = pose(t);
    p.pelvis.x -= speed * t;
    p.foot.x -= speed * t;
    return p;
  });
  if (take.spin) poses = byAngle(poses);
  // A stride starts when the left foot is the furthest ahead: two motions can then be mixed.
  if (speed) {
    const ahead = poses.map((p) => p.foot.x - p.pelvis.x);
    const first = ahead.indexOf(Math.max(...ahead));
    poses = [...poses.slice(first), ...poses.slice(0, first)];
  }
  frames = poses.length;
  // On the spot, the body stays above its place.
  const mean = new THREE.Vector3();
  if (!take.once) for (const p of poses) mean.addScaledVector(p.pelvis, 1 / frames);
  // A recording cut before its end comes back to its start over the last half second.
  if (!take.once && long < duration) {
    const n = Math.round(fps * 0.6);
    const start = pose(0);
    for (let k = 1; k <= n; k++) {
      const p = poses[frames - n + k - 1];
      const w = k / (n + 1);
      p.pelvis.lerp(start.pelvis, w * w * (3 - 2 * w));
      p.turns.forEach((q, b) => void q.slerp(start.turns[b], w * w * (3 - 2 * w)));
    }
  }
  clips[name] = {
    fps: take.spin ? frames - 1 : fps,
    frames,
    at: series.length,
    speed: Math.round(speed * 1000) / 1000,
    ...(take.once && { once: true as const }),
  };
  const channels = 3 + BONES.length * 3;
  const values = poses.map(({ pelvis, turns }) => [
    ...[(pelvis.x - mean.x) / tall, pelvis.y / tall - 1, (pelvis.z - mean.z) / tall].map((v) => Math.round(v * 16384)),
    ...turns.flatMap((q) => (q.w < 0 ? [-q.x, -q.y, -q.z] : [q.x, q.y, q.z]).map((v) => Math.round(v * 32767))),
  ]);
  // One bone after the other, and only what changes: a smooth motion then takes little room.
  for (let c = 0; c < channels; c++) for (let k = 0; k < frames; k++) series.push(k ? values[k][c] - values[k - 1][c] : values[0][c]);
  console.log(`${name.padEnd(12)} ${long.toFixed(2)} s, ${frames} images${speed ? `, ${speed.toFixed(2)} m/s` : ""}`);
}

const [low, high] = [new Uint8Array(series.length), new Uint8Array(series.length)];
series.forEach((v, k) => {
  const u = v & 0xffff;
  low[k] = u & 255;
  high[k] = u >> 8;
});
const out = JSON.stringify({
  bones: BONES.length,
  tall: Math.round(tall * 1e4) / 1e4,
  bind: bind.map((q) => q.toArray().map((x) => Math.round(x * 1e5) / 1e5)),
  clips,
  low: Buffer.from(low).toString("base64"),
  high: Buffer.from(high).toString("base64"),
});
mkdirSync("public/models", { recursive: true });
writeFileSync("public/models/motions.json", out);
console.log(
  `${Object.keys(clips).length} motions, ${(out.length / 1e6).toFixed(2)} MB, ${(gzipSync(out).length / 1e6).toFixed(2)} MB on the network`,
);
