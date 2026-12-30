import * as THREE from "three";
import { compressed } from "../../data/compressed.ts";
import { decode, type MeshData } from "../../data/mesh.ts";
import { bytes, readJSON } from "../../data/reading.ts";
import { bend } from "../../game/bike.ts";
import { applyLighting, shared } from "../../rendering/atmosphere.ts";
import { clamp, wrapAngle } from "../../shared/geometry.ts";
import { type Posture, risesFrom, STRAIGHTENS } from "./getting-up.ts";
import { Gait, gaitSpeed, lasts, loadMotions, mix, modelBind, newPose, type Pose, read, type Sex } from "./motions.ts";

/**
 * People: bodies and clothes of the Microsoft Rocketbox library (MIT), written by tools/models/characters.ts, moved by recordings of real people.
 * The front faces +x, the left faces -z.
 */
interface FactSheet extends MeshData {
  i2: string;
  i3: string;
  oi: string;
  ow: string;
  bones: number[][];
  ends: number[][];
  palms: number[][];
  bind: number[][];
  /** Average light of the trousers, then of the top: 0 when there is no such cloth. */
  shine: [number, number];
  woman: boolean;
}
const people: Record<string, FactSheet> = {};
/** The player, on foot and on a bike. */
export const PLAYER = "tracksuit";
/** Everybody else, in the order in which they arrive: the first ones are enough to start, and a phone stops after `POCKET`. */
export const PEDESTRIANS = [
  "denim",
  "checked",
  "hoodie",
  "jacket",
  "courier",
  "cardigan",
  "retired",
  "redhead",
  "hood",
  "pink",
  "sweatshirt",
  "blazer",
  "knit",
  "green",
  "leather",
  "sporty",
  "office",
  "grey",
  "tshirt",
  "suit",
  "jumper",
  "blonde",
  "bomber",
  "skirt",
  "shirt",
  "blue",
  "brown",
  "shorts",
  "elder",
  "aviator",
  "safari",
  "purple",
  "jeans",
  "curls",
];
export const WORKER = "worker";
const FIRST = 9;
const POCKET = 16;
/** Those whose body is there. */
export const present = () => PEDESTRIANS.filter((name) => name in people);

const load = async (name: string) => {
  people[name] ??= await readJSON<FactSheet>(`models/people/${name}.json`);
};
export async function loadPeople() {
  await Promise.all([loadMotions(), ...[PLAYER, WORKER, ...PEDESTRIANS.slice(0, FIRST)].map(load)]);
}
/** The rest of the crowd, one after the other, while people already play. */
export async function morePeople(phone: boolean) {
  for (const name of PEDESTRIANS.slice(FIRST, phone ? POCKET : undefined))
    await load(name)
      .then(() => pictures(name).ready)
      .catch(() => {});
}

const BASIN = 0;
const BACK = 1;
const TORSO = 2;
const NECK = 3;
const HEAD = 4;
/** Jaw, then the fingers of each hand. */
const JAW = 21;
const FINGERS = [22, 23];
const HANDS = [8, 12];
const PARENT = [-1, 0, 1, 2, 3, 2, 5, 6, 7, 2, 9, 10, 11, 0, 13, 14, 15, 0, 17, 18, 19, 4, 8, 12];
/** Bones that carry the joints of a falling body, in the order of `ragdoll.ts`. */
const FALLS = [BASIN, TORSO, HEAD, 6, 7, 8, 10, 11, 12, 13, 14, 15, 17, 18, 19];
/** What the upper body does while the legs do something else: how much each bone follows. */
const UPPER = PARENT.map((_, k) => (k === TORSO ? 0.6 : (k > TORSO && k < 13) || k >= JAW ? 1 : 0));
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Y = V(0, 1);
/** Seconds to go from one motion to the next, and to stop looking somewhere. */
const FADE = 0.28;

/** Colors of clothes that replace those of the picture. */
export interface Look {
  top?: number;
  bottom?: number;
}
interface Pictures {
  color: { value: THREE.Texture };
  relief: { value: THREE.Texture };
  ready: Promise<void>;
}
const plain = (r: number, g: number, b: number, a: number) => {
  const dot = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1);
  dot.needsUpdate = true;
  return dot;
};
const sheets = new Map<string, Pictures>();
const materials = new Map<string, THREE.MeshStandardMaterial>();
/** A new graphics card context starts empty: people read their pictures again. */
export function forgetPictures() {
  sheets.clear();
  materials.clear();
}
/** The two sheets of a person: gray until they arrive. */
function pictures(name: string): Pictures {
  const already = sheets.get(name);
  if (already) return already;
  const color = { value: plain(122, 104, 92, 255) as THREE.Texture };
  const relief = { value: plain(128, 128, 30, 128) as THREE.Texture };
  const ready = Promise.all([compressed(`materials/people/${name}.ktx2`), compressed(`materials/people/${name}-relief.ktx2`, { color: false })]).then(
    ([c, r]) => {
      [color.value, relief.value] = [c, r];
      for (const [key, material] of materials) if (key.startsWith(`${name}|`)) material.map = c;
    },
  );
  const made = { color, relief, ready };
  sheets.set(name, made);
  return made;
}

/** Clothes and hands fill the upper half of a sheet; below, the head on the left and the locks of hair on the right. */
const RELIEF = `
  bool cloth = vMapUv.y > .5, hair = !cloth && vMapUv.x > .65;
  {
    // The three parts are not stretched the same way.
    vec2 u = vMapUv * (cloth ? vec2(1., 2.) : hair ? vec2(2.857, 2.) : vec2(1.538, 2.));
    vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
    vec2 s0 = dFdx(u), s1 = dFdy(u);
    vec3 a = cross(q1, normal), b = cross(normal, q0), T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y;
    float dt = max(dot(T, T), dot(B, B)), k = dt == 0. ? 0. : inversesqrt(dt);
    vec2 g = hair ? vec2(0.) : (sheet.xy * 2. - 1.) * 1.1 + (cloth ? (texture2D(grain, u * 24.).xy - .5) * .35 : vec2(0.));
    normal = normalize(normal + (T * g.x + B * g.y) * k);
  }
`;
const DYES = `
  #include <map_fragment>
  vec4 sheet = texture2D(relG, vMapUv);
  {
    float l = dot(diffuseColor.rgb, vec3(.3, .6, .1)), side = sheet.a * 2. - 1.;
    diffuseColor.rgb = mix(diffuseColor.rgb, dyeTop.rgb * min(l * dyeTop.a, 2.6), dyeTop.a > 0. ? smoothstep(.15, .85, side) : 0.);
    diffuseColor.rgb = mix(diffuseColor.rgb, dyeBottom.rgb * min(l * dyeBottom.a, 2.6), dyeBottom.a > 0. ? smoothstep(.15, .85, -side) : 0.);
  }
`;
const WIND = `
  #include <skinning_vertex>
  #ifndef USE_SKINNING
  {
    float ph = modelMatrix[3].x * 7.1 + modelMatrix[3].z * 3.7, kB = smoothstep(.72, 1.7, position.y);
    transformed.x += kB * .008 * sin(tG * .9 + ph);
    transformed.z += kB * .011 * sin(tG * .57 + ph * 1.7);
  } // a person standing still sways a little
  #endif
  if (wind > .01 && uv.y > .5) {
    float k = smoothstep(.95, 1.1, position.y) * smoothstep(1.52, 1.3, position.y) * smoothstep(.25, -.45, normal.x);
    transformed += objectNormal * wind * k *
                   (.008 + .011 * sin(position.y * 31. + tG * 19.) * sin(position.z * 17. - tG * 13.) +
                    .006 * sin(position.y * 57. - tG * 31. + position.z * 23.));
  }
`;

/** The color, then how much brighter it is than the cloth it covers. */
const dye = (color: number | undefined, shine: number) => {
  if (color === undefined || !shine) return new THREE.Vector4(0, 0, 0, 0);
  const c = new THREE.Color(color);
  return new THREE.Vector4(c.r, c.g, c.b, 1 / shine);
};
function material(name: string, look: Look) {
  const key = `${name}|${look.top ?? ""}|${look.bottom ?? ""}`;
  const already = materials.get(key);
  if (already) return already;
  const { color, relief } = pictures(name);
  const [bottom, top] = people[name].shine;
  const made = new THREE.MeshStandardMaterial({
    map: color.value,
    metalness: 0,
    side: THREE.DoubleSide,
    shadowSide: THREE.BackSide,
    alphaTest: 0.32,
  });
  const wind = { value: 0 };
  made.userData = { key: "people", wind, vanishes: true };
  made.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      relG: relief,
      wind,
      tG: shared.time,
      dyeTop: { value: dye(look.top, top) },
      dyeBottom: { value: dye(look.bottom, bottom) },
    });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float wind, tG;")
      .replace("#include <skinning_vertex>", WIND);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D relG;\nuniform vec4 dyeTop, dyeBottom;")
      .replace("#include <map_fragment>", DYES)
      .replace("#include <normal_fragment_maps>", RELIEF)
      .replace(
        "#include <roughnessmap_fragment>",
        `
          // Eyes are wet: their pupil lies in the lower left corner of the head.
          bool eye = vMapUv.y < .085 && vMapUv.x > .12 && vMapUv.x < .22;
          float roughnessFactor = eye ? .12 : vMapUv.y < .5 && vMapUv.x > .65 ? .55 : clamp(.94 - sheet.b * 1.05, .34, .94);
        `,
      )
      .replace(
        "#include <aomap_fragment>",
        `
          {
            float rasant = pow(1. - abs(dot(normal, normalize(vViewPosition))), 3.);
            reflectedLight.indirectDiffuse *= 1. + .3 * rasant;
            if (!cloth && !hair) reflectedLight.directDiffuse *= vec3(1.07, .99, .95);
          }
          #include <aomap_fragment>
        `,
      );
  };
  materials.set(key, applyLighting(made, { mobile: true }));
  return made;
}

/** Three levels of detail on the same points: close, in the street, far away. */
const shapes = new Map<string, THREE.BufferGeometry[]>();
function geometry(name: string) {
  const already = shapes.get(name);
  if (already) return already;
  const d = people[name];
  const near = decode(d);
  near.setAttribute("skinIndex", new THREE.Uint8BufferAttribute(bytes(d.oi), 4));
  near.setAttribute("skinWeight", new THREE.BufferAttribute(bytes(d.ow), 4, true));
  near.boundingSphere = new THREE.Sphere(V(0, 0.95, 0), 1.35);
  const others = [d.i2, d.i3].map((list) => {
    const g = new THREE.BufferGeometry();
    for (const k in near.attributes) g.setAttribute(k, near.attributes[k]);
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(list).buffer), 1));
    g.boundingSphere = near.boundingSphere;
    return g;
  });
  const made = [near, ...others];
  shapes.set(name, made);
  return made;
}

/** How far a forehead goes, in meters ahead of the feet: what is beyond, up there, is the visor of a cap. */
const FOREHEAD = 0.13;
/** The same person without the visor of a cap, which has no room under a helmet. */
function withoutVisor(name: string) {
  const already = shapes.get(`${name} bare`);
  if (already) return already;
  const made = geometry(name).map((whole) => {
    const p = whole.attributes.position;
    let top = 0;
    for (let k = 0; k < p.count; k++) top = Math.max(top, p.getY(k));
    const visor = (k: number) => p.getX(k) > FOREHEAD && p.getY(k) > top - 0.1;
    const corners = (whole.index as THREE.BufferAttribute).array;
    const kept: number[] = [];
    for (let k = 0; k < corners.length; k += 3) {
      const three = [corners[k], corners[k + 1], corners[k + 2]];
      if (!three.some(visor)) kept.push(...three);
    }
    const g = new THREE.BufferGeometry();
    for (const k in whole.attributes) g.setAttribute(k, whole.attributes[k]);
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(kept), 1));
    g.boundingSphere = whole.boundingSphere;
    return g;
  });
  shapes.set(`${name} bare`, made);
  return made;
}

/** Turning on the spot: from which speed in radians per second, from which angle, and how long a pause ends it, in seconds. */
const SPIN = { least: 0.35, from: 0.12, settle: 0.2 };

/** Faster than this, in m/s, whoever is hurt runs holding their side. */
const HOBBLES = 1.9;

const LEGS = [13, 14, 15, 16, 17, 18, 19, 20];

export class Human {
  readonly group = new THREE.Group();
  readonly mesh: THREE.SkinnedMesh;
  private bones: THREE.Bone[] = [];
  private L: THREE.Vector3[] = [];
  private ends: THREE.Vector3[] = [];
  private palms: THREE.Vector3[] = [];
  /** From the body of the recordings to this one. */
  private fit: THREE.Quaternion[] = [];
  private q = PARENT.map(() => new THREE.Quaternion());
  private p: THREE.Vector3[] = PARENT.map(() => V());
  private dir: THREE.Vector3[] = [];
  private shape: THREE.BufferGeometry[] = [];
  private level = 0;
  private t = Math.random() * 9;
  sex: Sex = "m";
  private gait = new Gait("m");
  private steps = 0;
  /** The motion being played, its clock, and the pose left behind when it changed. */
  private doing = "";
  private clock = 0;
  private fade = 1;
  private readonly now = newPose();
  private readonly before = newPose();
  private readonly spare = newPose();
  /** What the arms do while the legs walk. */
  private gesture: { name: string; clock: number; weight: number; wanted: number } | null = null;
  /** What this person does when nothing makes them walk. */
  pastime = "idle";
  /** From 0 to 1: the mouth of someone who speaks. */
  voice = 0;
  /** Hurt, this person limps. */
  limps = false;
  private stride = 0;

  constructor(
    public name: string,
    readonly scale = 1,
    look: Look = {},
  ) {
    this.mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), material(name, look));
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    for (let k = 0; k < PARENT.length; k++) {
      const bone = new THREE.Bone();
      this.bones.push(bone);
      this.group.add(bone);
    }
    // Left alone, three.js measures the body in its first pose, folded on itself, and hides it as soon as the hips leave the picture.
    this.mesh.boundingSphere = new THREE.Sphere(V(0, 0.8), 2);
    this.group.add(this.mesh);
    this.become(name, look);
    this.walk(0, 0);
  }

  /** Another person takes this place, out of sight. */
  become(name: string, look: Look = {}) {
    const d = people[name];
    this.name = name;
    this.sex = d.woman ? "f" : "m";
    const { phase } = this.gait;
    this.gait = new Gait(this.sex);
    this.gait.phase = phase;
    const point = (o: number[]) => V(...(o as [number, number, number]));
    this.L = d.bones.map(point);
    this.ends = d.ends.map(point);
    this.palms = d.palms.map((o) => point(o).normalize());
    this.fit = d.bind.map((q, k) => modelBind[k].clone().multiply(new THREE.Quaternion().fromArray(q).invert()));
    const tips: Record<number, THREE.Vector3> = {
      8: this.ends[0],
      12: this.ends[1],
      16: this.ends[2],
      20: this.ends[3],
      4: this.L[4].clone().add(V(0, 0.2)),
    };
    this.dir = this.L.map((v, i) => (tips[i] ?? this.L[PARENT.indexOf(i, i === 0 ? 1 : i)] ?? v.clone().add(Y)).clone().sub(v).normalize());
    this.dir[TORSO] = this.L[NECK].clone().sub(this.L[TORSO]).normalize();
    this.dir[15] = this.L[16].clone().sub(this.L[15]).normalize();
    this.dir[19] = this.L[20].clone().sub(this.L[19]).normalize();
    this.shape = geometry(name);
    this.mesh.geometry = this.shape[this.level];
    this.mesh.material = material(name, look);
    this.mesh.skeleton?.dispose();
    this.mesh.bind(
      new THREE.Skeleton(
        this.bones,
        this.L.map((v) => new THREE.Matrix4().makeTranslation(-v.x, -v.y, -v.z)),
      ),
      new THREE.Matrix4(),
    );
    this.group.scale.setScalar(this.scale);
  }
  private get thigh() {
    return this.L[13].distanceTo(this.L[14]);
  }
  private get shinBone() {
    return this.L[14].distanceTo(this.L[15]);
  }
  /** Where the eyes go, from straight ahead: radians, to the right. The neck does a part of the way. */
  gaze = 0;
  private turned = 0;

  /** Before a helmet goes on. */
  bareForehead() {
    this.shape = withoutVisor(this.name);
    this.mesh.geometry = this.shape[this.level];
  }
  /** Bones of the head and torso, to attach a helmet or a bag. */
  tagline(object: THREE.Object3D, where: "head" | "torso") {
    this.bones[where === "head" ? HEAD : TORSO].add(object);
  }
  /** Puts something in a hand; `null` empties it. */
  carry(object: THREE.Object3D | null, side: "left" | "right") {
    const hand = this.bones[HANDS[side === "left" ? 0 : 1]];
    hand.clear();
    if (object) hand.add(object);
  }
  articulation(where: "head" | "torso") {
    return this.L[where === "head" ? HEAD : TORSO];
  }
  set wind(v: number) {
    (this.mesh.material as THREE.Material).userData.wind.value = v;
  }
  /** 0 from close, 1 in the street, 2 far away. */
  detail(level: number) {
    this.level = level;
    if (this.mesh.geometry !== this.shape[level]) this.mesh.geometry = this.shape[level];
  }
  far(yes: boolean) {
    this.detail(yes ? 1 : 0);
  }
  /** Turns bone `i` so that it points at `c`, starting from the orientation `base`. */
  private aim(i: number, base: THREE.Quaternion, c: THREE.Vector3) {
    const a = this.dir[i].clone().applyQuaternion(base);
    this.q[i].setFromUnitVectors(a, c.clone().normalize()).multiply(base);
  }
  private follow(i: number) {
    const j = PARENT[i];
    this.p[i].copy(this.L[i]).sub(this.L[j]).applyQuaternion(this.q[j]).add(this.p[j]);
    return this.p[i];
  }
  /** Fingers and jaw follow what carries them, when no recording moves them. */
  private atRest() {
    this.q[JAW].copy(this.q[HEAD]);
    FINGERS.forEach((f, k) => void this.q[f].copy(this.q[HANDS[k]]));
  }
  private applied() {
    if (this.voice > 0.01) {
      const open = 0.2 * this.voice * (0.55 + 0.45 * Math.sin(this.t * 17) * Math.sin(this.t * 7.3));
      this.q[JAW].copy(this.q[HEAD]).multiply(TURN.setFromAxisAngle(ACROSS, -Math.max(0, open)));
    }
    for (let i = 0; i < PARENT.length; i++) {
      if (i) this.follow(i);
      this.bones[i].position.copy(this.p[i]);
      this.bones[i].quaternion.copy(this.q[i]);
    }
  }
  private rot(x: number, y: number, z: number) {
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, "YZX"));
  }

  /** True once each time a foot touches the ground. */
  stepped() {
    const steps = Math.floor(this.gait.phase * 2);
    const yes = steps !== this.steps;
    this.steps = steps;
    return yes;
  }

  /** Takes the pose of a recording. */
  private wear(pose: Pose) {
    const tall = this.L[BASIN].y;
    this.p[BASIN].set(pose[0] * tall, (1 + pose[1]) * tall, pose[2] * tall);
    for (let b = 0, i = 3; b < PARENT.length; b++, i += 4) this.q[b].set(pose[i], pose[i + 1], pose[i + 2], pose[i + 3]).multiply(this.fit[b]);
    if (Math.abs(this.turned) < 0.01) return;
    this.q[NECK].premultiply(TURN.setFromAxisAngle(Y, -this.turned * 0.4));
    this.q[HEAD].premultiply(TURN.setFromAxisAngle(Y, -this.turned));
  }
  /** Bodies differ: the lowest foot comes back to the ground. */
  private land() {
    let low = 9;
    for (const i of [13, 14, 15, 16, 17, 18, 19, 20]) {
      this.follow(i);
      if (i === 15 || i === 16 || i === 19 || i === 20) low = Math.min(low, this.p[i].y - this.L[i].y);
    }
    this.p[BASIN].y -= low;
  }

  /** Moves the arms while the legs go on: a phone, a sign of the hand. `null`: nothing any more. */
  gesturing(name: string | null) {
    if (!name) {
      if (this.gesture) this.gesture.wanted = 0;
    } else if (this.gesture?.name !== name) this.gesture = { name, clock: 0, weight: 0, wanted: 1 };
    else this.gesture.wanted = 1;
  }

  private yaw: number | null = null;
  /** Angle turned since this turn began, and seconds since the body last moved. */
  private angle = 0;
  private rested = 1;
  /** Which way the body turns on the spot, if it does: the feet step around with it. */
  private spun(dt: number) {
    const now = this.group.rotation.y;
    const by = this.yaw === null ? 0 : wrapAngle(now - this.yaw);
    this.yaw = now;
    // Put down somewhere else, or barely moving, nobody steps around.
    const turns = dt > 0 && Math.abs(by) < 1 && Math.abs(by) / dt > SPIN.least;
    this.rested = turns ? 0 : this.rested + dt;
    if (this.rested > SPIN.settle) this.angle = 0;
    else if (turns) this.angle += Math.abs(by);
    if (turns) this.side = by > 0 ? "left" : "right";
    return this.angle > SPIN.from ? this.side : null;
  }
  private side: "left" | "right" = "left";

  /** Walking, running or waiting: v in m/s. `jump`: 1 when the person is in the air. */
  walk(v: number, dt: number, jump = 0) {
    this.t += dt;
    this.turned += (clamp(this.gaze, -1.2, 1.2) - this.turned) * Math.min(1, dt * 5);
    const spin = this.spun(dt);
    const wanted = jump ? "leap" : v > 0.06 ? "gait" : (spin ?? this.pastime);
    if (wanted !== this.doing) {
      this.before.set(this.now);
      this.fade = this.doing ? 0 : 1;
      this.clock = wanted === "gait" || wanted === "leap" || spin ? 0 : Math.random() * 2;
      this.doing = wanted;
    }
    this.clock += dt;
    this.fade = Math.min(1, this.fade + dt / (jump ? 0.14 : FADE));
    const { now, sex } = this;
    const tall = (this.L[BASIN].y / TALL) * this.scale;
    if (wanted === "gait" && this.limps) {
      const name = `${sex}.${v > HOBBLES ? "wounded" : "limp"}`;
      this.stride += (v * dt) / (gaitSpeed(name) * tall);
      read(name, this.stride, now);
    } else if (wanted === "gait") this.gait.read(v, dt, tall, now);
    else if (wanted === spin) read(`${sex}.${spin}`, (this.angle / (Math.PI / 2)) % 1, now);
    else if (wanted === "leap") read(`${sex}.sprint`, lasts(`${sex}.sprint`) * FLIGHT, now);
    else read(`${sex}.${wanted}`, this.clock, now);
    this.arms(dt);
    if (this.fade < 1) mix(this.before, now, this.fade * this.fade * (3 - 2 * this.fade), now);
    this.wear(now);
    if (!jump && v < RUNNING) this.land();
    this.applied();
  }

  /** Joints of the body as it stands now, in the scene, for whoever makes it fall. */
  joints(): number[] {
    this.group.updateMatrixWorld();
    return FALLS.flatMap((i) => {
      const p = this.p[i].clone();
      if (i === HEAD) p.add(V(0, 0.09).applyQuaternion(this.q[HEAD]));
      return p.applyMatrix4(this.group.matrixWorld).toArray();
    });
  }
  /** Takes the pose of a body that fell. `at`: its joints in the scene, three numbers each. */
  collapse(at: ArrayLike<number>) {
    this.group.updateMatrixWorld();
    const into = this.group.matrixWorld.clone().invert();
    const j = FALLS.map((_, k) => V(at[k * 3], at[k * 3 + 1], at[k * 3 + 2]).applyMatrix4(into));
    const to = (a: number, b: number) => j[b].clone().sub(j[a]);
    const facing = (across: THREE.Vector3) => {
      const up = to(0, 1).normalize();
      const front = up.clone().cross(across).normalize();
      return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(front, up, front.clone().cross(up)));
    };
    this.p[BASIN].copy(j[0]);
    this.q[BASIN].copy(facing(to(9, 12)));
    this.q[TORSO].copy(facing(to(3, 6)));
    this.q[BACK].slerpQuaternions(this.q[BASIN], this.q[TORSO], 0.5);
    this.aim(NECK, this.q[TORSO], to(1, 2));
    this.q[HEAD].copy(this.q[NECK]);
    for (const [k, i] of [
      [3, 5],
      [6, 9],
    ]) {
      this.q[i].copy(this.q[TORSO]);
      this.aim(i + 1, this.q[TORSO], to(k, k + 1));
      this.aim(i + 2, this.q[i + 1], to(k + 1, k + 2));
      this.q[i + 3].copy(this.q[i + 2]);
    }
    for (const [k, i] of [
      [9, 13],
      [12, 17],
    ]) {
      this.aim(i, this.q[BASIN], to(k, k + 1));
      this.aim(i + 1, this.q[i], to(k + 1, k + 2));
      this.q[i + 2].copy(this.q[i + 1]);
      this.q[i + 3].copy(this.q[i + 1]);
    }
    this.atRest();
    this.applied();
    this.recall();
    this.doing = "fallen";
  }
  /** Keeps the pose as a recording would be, so that the next motion starts from there. */
  private recall() {
    const tall = this.L[BASIN].y;
    const { x, y, z } = this.p[BASIN];
    this.now.set([x / tall, y / tall - 1, z / tall]);
    for (let b = 0; b < PARENT.length; b++)
      TURN.copy(this.fit[b])
        .invert()
        .premultiply(this.q[b])
        .toArray(this.now, 3 + b * 4);
  }
  /** Gets up from where the body lies, one hand and one knee at a time. Returns true once it stands. */
  getUp(dt: number, belly: boolean) {
    if (this.doing !== "rises") {
      const lying = this.moment(0);
      const between = risesFrom(belly).map((posture) => {
        this.take(posture);
        return this.moment(posture.lasts);
      });
      this.hold("wait", 0, 5);
      this.moments = [lying, ...between, this.moment(STRAIGHTENS)];
      this.clock = 0;
      this.doing = "rises";
    }
    this.t += dt;
    this.clock += dt;
    let [k, spent] = [1, this.clock];
    while (k < this.moments.length - 1 && spent > this.moments[k].lasts) spent -= this.moments[k++].lasts;
    const [from, to] = [this.moments[k - 1], this.moments[k]];
    const part = clamp(spent / to.lasts, 0, 1);
    // It never stops on the way: only the first and the last movement are slow at one end.
    const soft = part * part * (3 - 2 * part);
    const how = k === 1 || k === this.moments.length - 1 ? soft : (part + soft) / 2;
    this.p[BASIN].lerpVectors(from.pelvis, to.pelvis, how);
    this.q.forEach((q, i) => void q.slerpQuaternions(from.turns[i], to.turns[i], how));
    this.applied();
    if (part < 1 || k < this.moments.length - 1) return false;
    this.moments = [];
    this.recall();
    return true;
  }
  private moments: { lasts: number; pelvis: THREE.Vector3; turns: THREE.Quaternion[] }[] = [];
  private moment(lasts: number) {
    return { lasts, pelvis: this.p[BASIN].clone(), turns: this.q.map((q) => q.clone()) };
  }
  /** Takes a posture written point by point. */
  private take({ pelvis: [x, y, z], leans, feet, hands }: Posture) {
    const tall = this.L[HEAD].y / 1.68;
    const at = ([a, b, c]: [number, number, number]) => V(a * tall, b * tall, c * tall);
    this.p[BASIN].copy(at([x, y, z]));
    [BASIN, BACK, TORSO, NECK, HEAD].forEach((bone, k) => void this.q[bone].copy(this.rot(0, 0, leans[k])));
    feet.forEach(({ at: foot, heel = 0, knee }, k) => {
      this.leg(k as 0 | 1, at(foot), V(...knee), 0, -heel);
    });
    this.follow(BACK);
    this.follow(TORSO);
    hands.forEach(({ at: hand, elbow, fingers }, k) => {
      this.arm(k as 0 | 1, at(hand), V(...elbow), V(...fingers), V(0, -1, 0));
    });
    this.atRest();
    this.applied();
  }
  private arms(dt: number) {
    const { gesture } = this;
    if (!gesture) return;
    gesture.clock += dt;
    gesture.weight += clamp(gesture.wanted - gesture.weight, -dt / 0.4, dt / 0.4);
    if (gesture.weight <= 0 && !gesture.wanted) {
      this.gesture = null;
      return;
    }
    read(`${this.sex}.${gesture.name}`, gesture.clock, this.spare);
    const w = gesture.weight;
    mix(
      this.now,
      this.spare,
      UPPER.map((k) => k * w),
      this.now,
    );
  }
  /** A recording at one instant, or the same one on a seat of another height. */
  still(name: string, time: number, seat?: number) {
    this.wear(read(`${this.sex}.${name}`, time, this.now));
    if (seat === undefined) this.land();
    else {
      const feet = [13, 17].map((i) => {
        this.follow(i);
        this.follow(i + 1);
        return this.follow(i + 2).clone();
      });
      const down = Math.min(...feet.map((f, k) => f.y - this.L[15 + k * 4].y));
      this.p[BASIN].y = seat + 0.095;
      feet.forEach((f, k) => {
        const s = k ? 1 : -1;
        this.leg(k as 0 | 1, V(f.x, f.y - down - this.L[15 + k * 4].y, f.z), V(0.6, 1, s * 0.1), -s * 0.12);
      });
    }
    this.applied();
  }
  /** Bends a leg or an arm to reach a point, in the frame of the person. */
  private leg(k: 0 | 1, c: THREE.Vector3, pole: THREE.Vector3, yaw = 0, foot = 0) {
    const i = 13 + k * 4;
    const h = this.follow(i).clone();
    const rotation = this.rot(0, yaw, foot);
    const av = V(0, this.L[i + 2].y, 0);
    const goal = c.clone().add(av);
    const g = bend(h, goal, this.thigh, this.shinBone, pole);
    this.aim(i, this.q[BASIN], g.clone().sub(h));
    this.aim(i + 1, this.q[i], goal.clone().sub(g));
    this.q[i + 2].copy(rotation);
    this.q[i + 3].copy(rotation);
  }
  private arm(k: 0 | 1, hand: THREE.Vector3, pole: THREE.Vector3, fingers: THREE.Vector3, palm: THREE.Vector3, shoulder = 0) {
    const i = 5 + k * 4;
    const s = k ? 1 : -1;
    this.q[i].copy(this.q[TORSO]).multiply(this.rot(s * -shoulder, 0, 0));
    this.follow(i);
    const e = this.follow(i + 1).clone();
    const l1 = this.L[i + 1].distanceTo(this.L[i + 2]);
    const l2 = this.L[i + 2].distanceTo(this.L[i + 3]);
    const c = bend(e, hand, l1, l2, pole);
    this.aim(i + 1, this.q[TORSO], c.clone().sub(e));
    this.aim(i + 2, this.q[i + 1], hand.clone().sub(c));
    const rep = (d: THREE.Vector3, n: THREE.Vector3) => {
      const x = d.clone().normalize();
      const y = n.clone().addScaledVector(x, -n.dot(x)).normalize();
      return new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y));
    };
    this.q[i + 3].setFromRotationMatrix(rep(fingers, palm).multiply(rep(this.dir[i + 3], this.palms[k]).transpose()));
  }
  /** Takes a still attitude, computed for what no recording shows: a wheel, a rail, hands in pockets. */
  hold(a: Attitude, seat = 0.45, seed = 0) {
    const al = (n: number) => {
      const v = Math.sin((seed + 1) * 91.7 + n * 47.3 + this.L[0].y * 311) * 43758.5;
      return v - Math.floor(v);
    };
    const L = this.L;
    const seated = a === "seated" || a === "seatedPhone" || a === "steeringWheel";
    const scl = L[HEAD].y / 1.68;
    const side = al(1) < 0.5 ? -1 : 1;
    const y0 = L[0].y;
    const dh = y0 - L[13].y;
    const V3 = V;
    if (seated) {
      const av = a === "steeringWheel" ? 0.16 : a === "seatedPhone" ? -0.16 : 0.05 - al(2) * 0.2;
      this.p[BASIN].set(0, seat + 0.095 + dh, 0);
      this.q[BASIN].copy(this.rot(0, 0, av + 0.06));
      this.q[BACK].copy(this.rot(0, 0, av * 0.8));
      this.q[TORSO].copy(this.rot(0, (al(3) - 0.5) * 0.2, av * 0.6));
      this.q[NECK].copy(this.rot(0, 0, av * 0.3 - (a === "seatedPhone" ? 0.28 : 0.05)));
      this.q[HEAD].copy(this.rot(0, a === "steeringWheel" ? 0 : (al(4) - 0.5) * 0.9, a === "seatedPhone" ? -0.42 : -0.02));
    } else {
      const pen = a === "accoude" ? -0.42 : -0.02;
      this.p[BASIN].set(a === "accoude" ? -0.12 : 0, y0 - 0.018, side * 0.035);
      this.q[BASIN].copy(this.rot(side * 0.055, 0, pen * 0.7));
      this.q[BACK].copy(this.rot(-side * 0.02, 0, pen));
      this.q[TORSO].copy(this.rot(-side * 0.05, (al(3) - 0.5) * 0.16, pen * 1.15 + (a === "phone" ? -0.07 : 0)));
      this.q[NECK].copy(this.rot(0, 0, pen * 0.5 - (a === "phone" ? 0.26 : 0.03)));
      this.q[HEAD].copy(
        this.rot(
          -side * 0.03,
          a === "phone" ? 0 : a === "parle" || a === "listening" ? (al(4) - 0.5) * 0.3 : (al(4) - 0.5) * 1.1,
          a === "phone" ? -0.4 : a === "accoude" ? 0.12 : -0.02,
        ),
      );
    }
    const hz = Math.abs(L[13].z);
    for (const k of [0, 1] as const) {
      const s = k ? 1 : -1;
      if (seated)
        this.leg(
          k,
          V3(
            this.thigh * (a === "steeringWheel" ? 1.28 : 0.98) + (al(5 + k) - 0.5) * 0.1,
            a === "steeringWheel" ? 0.02 : 0,
            s * (hz + 0.03 + al(7) * 0.05),
          ),
          V3(0.5, 1, s * 0.12),
          -s * 0.12,
          a === "steeringWheel" ? 0.4 : 0,
        );
      else {
        const door = s === side;
        this.leg(
          k,
          V3((door ? -0.02 : 0.07) + (a === "accoude" ? -0.02 : 0), 0, s * (hz + (door ? 0.015 : 0.055))),
          V3(1, 0.05, s * 0.12),
          -s * (0.1 + (door ? 0 : 0.18)),
        );
      }
    }
    for (const k of [0, 1] as const) {
      const s = k ? 1 : -1;
      const ep = L[6 + k * 4];
      const twist = this.follow(BACK) && this.follow(TORSO);
      const e0 = twist.clone().add(ep.clone().sub(L[TORSO]).applyQuaternion(this.q[TORSO]));
      const bl = L[6].distanceTo(L[7]) + L[7].distanceTo(L[8]);
      const pend = () =>
        this.arm(k, V3(e0.x + 0.045 + al(9 + k) * 0.03, e0.y - bl * 0.975, e0.z + s * 0.055), V3(-1, 0, s * 0.35), V3(0.12, -1, 0), V3(0.1, 0, -s));
      const knee = () =>
        this.arm(k, V3(this.thigh * 0.74, seat + 0.215 * scl, s * (hz + 0.02)), V3(-0.4, -0.5, s), V3(1, -0.22, -s * 0.18), V3(0, -1, 0));
      if (a === "steeringWheel")
        this.arm(k, V3(0.475 * scl, seat + 0.36 * scl, s * 0.165), V3(-0.1, -1, s * 0.7), V3(0.75, 0.62, -s * 0.2), V3(0, 0, -s));
      else if (a === "seatedPhone") {
        if (s === side) this.arm(k, V3(0.3 * scl, seat + 0.36 * scl, s * 0.05), V3(-0.4, -1, s * 0.4), V3(0.62, 0.55, -s * 0.5), V3(-0.55, 0.75, 0));
        else knee();
      } else if (seated) knee();
      else if (a === "phone" && s === side)
        this.arm(k, V3(0.29 * scl, 1.13 * scl, s * 0.055), V3(-0.4, -1, s * 0.45), V3(0.62, 0.55, -s * 0.5), V3(-0.55, 0.75, 0));
      else if (a === "parle" && s === side)
        this.arm(k, V3(0.3 * scl, 1.08 * scl, s * 0.24), V3(-0.4, -1, s * 0.25), V3(0.9, 0.3, s * 0.1), V3(0, 0.7, -s * 0.7));
      else if (a === "parle" || (a === "listening" && s === side) || a === "poches")
        this.arm(k, V3(0.1, 0.9 * scl, s * (hz + 0.115)), V3(-1, -0.1, s * 0.75), V3(0.25, -1, -s * 0.1), V3(0, 0, -s));
      else if (a === "hold" && s === side) this.arm(k, V3(0.2, 1.52 * scl, s * 0.12), V3(0.1, -1, s * 0.6), V3(0.1, 1, 0), V3(0, 0, -s));
      else if (a === "accoude")
        this.arm(k, V3(0.36 * scl, seat + 0.045, s * 0.07 - side * 0.03), V3(-0.3, -1, s * 0.9), V3(0.45, 0, -s * 0.9), V3(0, -1, 0));
      else pend();
    }
    this.atRest();
    this.applied();
  }
  /** Seated at the stern of a boat, one hand on the tiller, given in the frame of the person; the other on the knee. */
  atTiller(seat: number, hand: THREE.Vector3, dt: number) {
    this.t += dt;
    this.hold("seated", seat, 3);
    this.q[TORSO].copy(this.rot(0, 0.22, -0.06));
    this.q[NECK].copy(this.rot(0, -this.turned * 0.4, -0.02));
    this.q[HEAD].copy(this.rot(0, Math.sin(this.t * 0.31) * 0.12 - this.turned, -0.02 + Math.sin(this.t * 0.9) * 0.012));
    this.follow(BACK);
    this.follow(TORSO);
    this.arm(0, hand, V(-0.5, -0.6, -1), V(-0.75, -0.35, -0.3), V(0, -1, 0));
    this.arm(1, V(this.thigh * 0.74, seat + 0.2, 0.13), V(-0.4, -0.5, 1), V(1, -0.22, -0.18), V(0, -1, 0));
    this.atRest();
    this.applied();
  }
  /** Standing at a ship's wheel, both hands on its rim; `turn` in radians. */
  atWheel(center: THREE.Vector3, radius: number, turn: number, dt: number) {
    this.t += dt;
    this.hold("wait", 0, 5);
    this.q[HEAD].copy(this.rot(0, Math.sin(this.t * 0.27) * 0.16, -0.02));
    this.follow(BACK);
    this.follow(TORSO);
    for (const k of [0, 1] as const) {
      const s = k ? 1 : -1;
      // The hands follow the rim, then catch it again further back.
      const a = clamp(turn % 0.9, -0.45, 0.45) + 0.12;
      const at = V(center.x - 0.03, center.y + Math.sin(a * s) * radius, center.z + s * Math.cos(a) * radius);
      this.arm(k, at, V(-0.2, -1, s * 0.6), V(0.7, 0.7, -s * 0.2), V(0.2, 0, -s));
    }
    this.atRest();
    this.applied();
  }
  /**
   * Between standing, at 0, and sitting at the wheel of a car, at 1: one bends under the roof on the way.
   * `grips`: what the left and the right hand hold, in the frame of the person.
   */
  board(k: number, seat: number, grips: { left?: THREE.Vector3; right?: THREE.Vector3 } = {}) {
    this.hold("wait", 0, 5);
    const [up, stands] = [this.q.map((q) => q.clone()), this.p[BASIN].clone()];
    this.hold("steeringWheel", seat, 5);
    const soft = k * k * (3 - 2 * k);
    this.p[BASIN].lerpVectors(stands, this.p[BASIN].clone(), soft);
    const bow = Math.sin(Math.PI * k);
    // Under the edge of the roof, then low in the seat, against its back.
    this.p[BASIN].y -= 0.1 * bow + 0.07 * soft;
    const stoops = this.rot(0, 0, -0.62 * bow + 0.2 * soft);
    this.q.forEach((q, i) => {
      q.copy(up[i].slerp(q, soft));
      if (i !== BASIN && !LEGS.includes(i)) q.premultiply(stoops);
    });
    this.follow(BACK);
    this.follow(TORSO);
    for (const [k, grip] of [grips.left, grips.right].entries()) {
      const s = k ? 1 : -1;
      if (grip) this.arm(k as 0 | 1, grip, V(-0.3, -1, s * 0.6), V(1, 0.1, -s * 0.2), V(0, -0.6, -s));
    }
    this.atRest();
    this.applied();
  }
  /** Fists up and blows, over whatever the legs are doing: called right after `walk`. */
  spar({ guard, blow, reach, recoil, block = 0 }: Sparring) {
    const kicks = blow === "kick" ? reach : 0;
    const punches = blow && blow !== "kick" ? reach : 0;
    const lefts = blow === "left" || blow === "hook";
    const tall = this.L[HEAD].y / 1.68;
    const stands = guard * (this.doing === "gait" ? 0 : 1);
    const feet = [15, 19].map((i) => this.p[i].clone());
    if (stands > 0.05) this.squares(stands, punches * (lefts ? 0.7 : 1), blow === "uppercut" ? punches : 0);
    // The hips and the shoulders give the punch, the back gives way under the ones received.
    const turned = punches * (lefts ? (blow === "hook" ? 0.95 : -0.3) : 0.75) - 0.36 * stands;
    const twist = this.rot(0.12 * punches * (lefts ? 1 : -1), turned + 0.3 * recoil, 0.42 * recoil + 0.3 * kicks - 0.12 * guard - 0.1 * punches);
    const half = new THREE.Quaternion().slerp(twist, 0.5);
    this.q[BACK].premultiply(half);
    this.q[TORSO].premultiply(twist);
    // The eyes stay on the other one, chin down.
    for (const i of [NECK, HEAD]) this.q[i].premultiply(half.setFromEuler(new THREE.Euler(0, 0.2 * recoil, 0.55 * recoil - 0.16 * guard, "YZX")));
    this.follow(BACK);
    this.follow(TORSO);
    if (stands > 0.05 && !kicks) this.plants(stands, punches * (lefts ? 0 : 1), feet);
    if (kicks) {
      // The knee comes up first, then the foot leaves.
      const { x, y, z } = this.p[13 + 4];
      const out = clamp((kicks - 0.35) / 0.65, 0, 1);
      this.leg(
        1,
        V(x + 0.3 * Math.min(1, kicks * 2) + 0.55 * out, (y - 0.3 + 0.22 * out) * Math.min(1, kicks * 1.8), z * (1 - kicks)),
        V(1, 0.6, 0.1),
        0,
        0.5 * kicks,
      );
    }
    const up = Math.max(guard, punches, block);
    if (up > 0.01)
      for (const k of [0, 1] as const) {
        const s = k ? 1 : -1;
        const i = 5 + k * 4;
        const strikes = punches && lefts === !k ? punches : 0;
        this.follow(i);
        this.follow(i + 1);
        this.follow(i + 2);
        const hangs = this.follow(i + 3).clone();
        // One fist ahead of the other, both against the cheeks; higher and tighter to stop a blow.
        const goal = V(k ? 0.25 : 0.37, 1.39 * tall, s * 0.13).lerp(V(0.27, 1.53 * tall, s * 0.075), block);
        const way = strikes ? PATHS[blow as Fist] : null;
        if (way) goal.copy(along(goal, V(way.by[0], way.by[1] * tall, s * way.by[2]), V(way.to[0], way.to[1] * tall, s * way.to[2]), strikes));
        this.arm(
          k,
          hangs.lerp(goal, up),
          way ? V(-0.2, -1 + (way.elbow + 1) * strikes, s * (0.35 + 0.65 * strikes)) : V(-0.2, -1, s * 0.35),
          way
            ? V(0.45 + strikes * way.points[0], 0.9 * (1 - strikes) + strikes * way.points[1], s * (-0.15 + strikes * way.points[2]))
            : V(0.35, 0.95, -s * 0.15),
          V(-0.3 * (1 - strikes), -strikes, -s * (1 - strikes)),
        );
      }
    this.atRest();
    if (up > 0.3) this.fists();
    this.applied();
  }
  /** Boxing stance: hips low and turned, springing a little, and going forward with the blow. */
  private squares(how: number, strikes: number, rises: number) {
    const spring = 0.5 + 0.5 * Math.sin(this.t * 8.5);
    this.p[BASIN].add(V(0.07 * strikes * how, (-0.075 - 0.016 * spring + 0.05 * rises) * how, 0));
    this.q[BASIN].premultiply(this.rot(0, (-0.4 + 0.5 * strikes) * how, 0));
  }
  /** Left foot ahead, right foot behind, whose heel comes up when that side strikes. `was`: where the feet were. */
  private plants(how: number, pushes: number, was: THREE.Vector3[]) {
    for (const k of [0, 1] as const) {
      const rest = V(0, this.L[15 + k * 4].y, 0);
      const goal = k ? V(-0.21, 0.035 * pushes, 0.15) : V(0.23, 0, -0.1);
      this.leg(k, was[k].clone().sub(rest).lerp(goal, how), V(1, 0.1, k ? 0.35 : -0.1), (k ? -0.75 + 0.5 * pushes : -0.15) * how, -0.35 * pushes * k);
    }
  }
  /** Fingers bent into the palms. */
  private fists() {
    FINGERS.forEach((f, k) => {
      const across = this.dir[HANDS[k]].clone().cross(this.palms[k]).normalize();
      this.q[f].copy(this.q[HANDS[k]]).multiply(new THREE.Quaternion().setFromAxisAngle(across, 1.5));
    });
  }
  /** Breaststroke, or treading water: `phase` in strokes, `goes` from 0 on the spot to 1 at full speed. Lying down is up to whoever places the person. */
  swim(phase: number, goes: number, dt: number) {
    this.t += dt;
    const f = ((phase % 1) + 1) % 1;
    const L = this.L;
    const smooth = (a: number, b: number, x: number) => {
      const u = clamp((x - a) / (b - a), 0, 1);
      return u * u * (3 - 2 * u);
    };
    /** Arms: stretched ahead, swept aside, brought back under the chest. */
    const sweep = smooth(0.32, 0.62, f) - smooth(0.62, 0.95, f);
    const tuck = smooth(0.5, 0.7, f) - smooth(0.78, 1, f);
    this.p[BASIN].set(0, L[0].y, 0);
    this.q[BASIN].copy(this.rot(0, 0, 0.06 * goes));
    this.q[BACK].copy(this.rot(0, 0, 0.1 * goes + 0.06 * tuck));
    this.q[TORSO].copy(this.rot(0, 0, (0.16 + 0.14 * tuck) * goes));
    // The face stays out of the water: the neck bends back as much as the body lies down.
    this.q[NECK].copy(this.rot(0, -this.turned * 0.3, 0.16 + 0.44 * goes));
    this.q[HEAD].copy(this.rot(0, -this.turned * 0.6, 0.3 + 0.82 * goes));
    this.follow(BACK);
    this.follow(TORSO);
    const shoulder = L[6].y;
    const legs = this.thigh + this.shinBone;
    for (const k of [0, 1] as const) {
      const s = k ? 1 : -1;
      const lying = V(0.12 + 0.2 * sweep + 0.12 * tuck, shoulder + 0.56 - 0.52 * Math.max(sweep, tuck), s * (0.07 + 0.52 * sweep * (1 - tuck * 0.6)));
      const upright = V(0.34, shoulder - 0.12 + 0.07 * Math.sin(this.t * 3 + k), s * (0.42 + 0.14 * Math.sin(this.t * 3 + k * 0.6)));
      this.arm(k, upright.lerp(lying, goes), V(0.2, -0.6, s), V(0.1, 0.9 * goes + 0.05, s * (1 - goes * 0.8)), V(0.9, -0.2, 0));
      const flutter = Math.sin(this.t * 4.2 + k * Math.PI) * 0.1;
      const kick = V(-0.02 - 0.18 * tuck, L[13].y - legs * (0.97 - 0.34 * tuck), s * (0.08 + 0.2 * tuck));
      const tread = V(0.1 + flutter, L[13].y - legs * (0.88 + flutter * 0.5), s * 0.14);
      this.leg(k, tread.lerp(kick, goes), V(1, 0.1, s * 0.5), -s * 0.2, -0.7 * goes);
    }
    this.atRest();
    this.applied();
  }
  /** On a ladder: hands and feet go up by turns. `phase` in rungs. */
  climb(phase: number) {
    const L = this.L;
    const f = ((phase % 2) + 2) % 2;
    this.p[BASIN].set(-0.02, L[0].y - 0.05, 0.02 * Math.sin(phase * Math.PI));
    this.q[BASIN].copy(this.rot(0.05 * Math.sin(phase * Math.PI), 0, 0));
    this.q[BACK].copy(this.rot(0, 0, 0.03));
    this.q[TORSO].copy(this.rot(-0.05 * Math.sin(phase * Math.PI), 0, 0.03));
    this.q[NECK].copy(this.rot(0, 0, 0.16));
    this.q[HEAD].copy(this.rot(0, 0, 0.28));
    this.follow(BACK);
    this.follow(TORSO);
    /** One limb holds while the body rises, then reaches the next rung. */
    const rung = (late: number) => {
      const u = (f + late) % 2;
      return u < 1 ? 0.3 * (1 - u) : 0.3 * (u - 1);
    };
    for (const k of [0, 1] as const) {
      const s = k ? 1 : -1;
      this.arm(k, V(0.32, L[6].y + 0.02 + rung(k), s * 0.17), V(-0.3, -1, s * 0.6), V(0.25, 0.95, 0), V(1, 0, 0));
      this.leg(k, V(0.2, 0.02 + rung(1 - k), s * 0.11), V(1, 0.2, s * 0.35), -s * 0.1, 0);
    }
    this.atRest();
    this.applied();
  }
  /** Freezes the mesh in its current pose, without a skeleton. */
  baked(level: number) {
    const geometry = this.shape[level];
    const P = geometry.attributes.position;
    const N = geometry.attributes.normal;
    const U = geometry.attributes.uv;
    const I = geometry.attributes.skinIndex;
    const W = geometry.attributes.skinWeight;
    const attr = geometry.index!;
    const map = new Map<number, number>();
    const id: number[] = [];
    const pos: number[] = [];
    const normals: number[] = [];
    const uv: number[] = [];
    const v = V();
    const n = V();
    const a = V();
    const b = V();
    for (let t = 0; t < attr.count; t++) {
      const k = attr.getX(t);
      let m = map.get(k);
      if (m === undefined) {
        m = pos.length / 3;
        map.set(k, m);
        v.set(0, 0, 0);
        n.set(0, 0, 0);
        for (let c = 0; c < 4; c++) {
          const w = W.getComponent(k, c);
          if (w < 0.002) continue;
          const o = I.getComponent(k, c);
          a.fromBufferAttribute(P, k).sub(this.L[o]).applyQuaternion(this.q[o]).add(this.p[o]);
          v.addScaledVector(a, w);
          b.fromBufferAttribute(N, k).applyQuaternion(this.q[o]);
          n.addScaledVector(b, w);
        }
        n.normalize();
        pos.push(v.x, v.y, v.z);
        normals.push(n.x, n.y, n.z);
        uv.push(U.getX(k), U.getY(k));
      }
      id.push(m);
    }
    const geometry2 = new THREE.BufferGeometry();
    geometry2.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geometry2.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geometry2.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry2.setIndex(id);
    geometry2.computeBoundingSphere();
    return geometry2;
  }
  /** On a bike: feet on the pedals, hands on the handlebar. Points given in the frame of the bike. */
  rollOn(o: {
    pedals: [THREE.Vector3, THREE.Vector3];
    hands: [THREE.Vector3, THREE.Vector3];
    saddle: THREE.Vector3;
    handlebar: number;
    tilted: number;
    angle: number;
    speed: number;
    dt: number /** 1 when stopped: the left foot rests on the ground. */;
    halt?: number;
  }) {
    this.t += o.dt;
    const rolling = Math.sin(o.angle) * 0.035;
    const ar = o.halt ?? 0;
    const bust = (-0.45 - Math.min(0.17, o.speed * 0.021)) * (1 - 0.45 * ar);
    const L = this.L;
    this.p[BASIN].copy(o.saddle);
    this.q[BASIN].copy(this.rot(rolling, 0, bust * 0.55));
    this.q[BACK].copy(this.rot(rolling * 0.3, -o.handlebar * 0.1, bust * 0.9));
    this.q[TORSO].copy(this.rot(-rolling * 0.5 - o.tilted * 0.15, -o.handlebar * 0.22, bust * 1.12));
    this.q[NECK].copy(this.rot(-o.tilted * 0.4, -o.handlebar * 0.4, bust * 0.45));
    this.q[HEAD].copy(this.rot(-o.tilted * 0.75, -o.handlebar * 0.7 + Math.sin(this.t * 0.41) * 0.05, 0.02 + Math.sin(this.t * 0.9) * 0.012));
    for (const [k, i] of [
      [0, 13],
      [1, 17],
    ]) {
      const s = k ? 1 : -1;
      const ground = k ? 0 : ar;
      const pe = o.pedals[k].clone().lerp(V(0.02, 0.035, -0.33), ground);
      const h = this.follow(i).clone();
      const pi = (-0.18 + Math.sin(o.angle + (k ? Math.PI : 0) + 0.8) * -0.16) * (1 - ground);
      const rotation = this.rot(0, -s * 0.06, pi);
      const av = V(L[i + 3].x - L[i + 2].x, -L[i + 2].y + 0.012, 0).applyQuaternion(rotation);
      const c = V(pe.x, pe.y + 0.012, pe.z).sub(av);
      const g = bend(h, c, this.thigh, this.shinBone, V(1, 0.1, s * 0.06));
      this.aim(i, this.q[BASIN], g.clone().sub(h));
      this.aim(i + 1, this.q[i], c.clone().sub(g));
      this.q[i + 2].copy(rotation);
      this.q[i + 3].copy(this.rot(0, -s * 0.06, pi * 0.4));
    }
    for (const [k, i] of [
      [0, 5],
      [1, 9],
    ]) {
      const s = k ? 1 : -1;
      this.follow(BACK);
      this.follow(TORSO);
      this.q[i].copy(this.q[TORSO]);
      this.follow(i);
      const e = this.follow(i + 1).clone();
      const av = V(0.93, -0.3, -s * 0.16)
        .normalize()
        .applyAxisAngle(Y, -o.handlebar);
      const bottom = V(0.28, 0.95, 0)
        .negate()
        .addScaledVector(av, V(0.28, 0.95, 0).dot(av))
        .normalize();
      const lm = this.ends[k].distanceTo(L[i + 3]);
      const po = o.hands[k]
        .clone()
        .addScaledVector(av, -lm * 0.92)
        .add(V(0, 0.035));
      const l1 = L[i + 1].distanceTo(L[i + 2]);
      const l2 = L[i + 2].distanceTo(L[i + 3]);
      const c = bend(e, po, l1, l2, V(-0.45, -0.95, s * 0.34));
      this.aim(i + 1, this.q[TORSO], c.clone().sub(e));
      this.aim(i + 2, this.q[i + 1], po.clone().sub(c));
      const localFrame = (d: THREE.Vector3, n: THREE.Vector3) => {
        const x = d.clone().normalize();
        const y = n.clone().addScaledVector(x, -n.dot(x)).normalize();
        return new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y));
      };
      this.q[i + 3].setFromRotationMatrix(localFrame(av, bottom).multiply(localFrame(this.dir[i + 3], this.palms[k]).transpose()));
    }
    this.atRest();
    this.applied();
  }
}
/** Height of the pelvis of the recorded body; speed above which both feet leave the ground, in m/s; moment of a stride when they are the highest. */
const TALL = 0.895;
const RUNNING = 2;
const FLIGHT = 0.36;
const TURN = new THREE.Quaternion();
const ACROSS = V(0, 0, 1);
type Fist = "left" | "right" | "hook" | "uppercut";
export type Blow = Fist | "kick";
/** Way of a fist, from the guard: what it curves by, where it lands (ahead, up, out of the axis), how high the elbow goes, where the fingers point. */
const PATHS: Record<Fist, { by: Triple; to: Triple; elbow: number; points: Triple }> = {
  left: { by: [0.55, 1.44, 0.1], to: [0.78, 1.47, -0.02], elbow: -0.35, points: [1, 0, 0] },
  right: { by: [0.5, 1.45, 0.12], to: [0.8, 1.47, -0.04], elbow: -0.3, points: [1, 0, 0] },
  hook: { by: [0.5, 1.4, 0.72], to: [0.56, 1.5, -0.14], elbow: 0.25, points: [0.35, 0, -1] },
  uppercut: { by: [0.42, 0.78, 0.2], to: [0.5, 1.56, -0.04], elbow: -0.9, points: [0.25, 1, 0] },
};
type Triple = [number, number, number];
/** A point on the curve that goes from `a` to `c`, pulled by `b`. */
const along = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, t: number) => a.clone().lerp(b, t).lerp(b.clone().lerp(c, t), t);
/** Somebody who fights: fists up from 0 to 1, a blow and how far it goes, how much they have just been shaken, and forearms up to stop a blow. */
export interface Sparring {
  block?: number;
  guard: number;
  blow: Blow | null;
  reach: number;
  recoil: number;
}
/** What someone who does not walk is doing. */
export type Attitude = "wait" | "phone" | "parle" | "listening" | "seated" | "seatedPhone" | "steeringWheel" | "accoude" | "hold" | "poches";
