import * as THREE from "three";
import { decode, type MeshData, picture } from "../../data/mesh.ts";
import { bytes, readJSON } from "../../data/reading.ts";
import { bend } from "../../game/bike.ts";
import { applyLighting, shared } from "../../rendering/atmosphere.ts";
import { clamp } from "../../shared/geometry.ts";

/** Realistic people: MakeHuman meshes (CC0) with a reduced skeleton, written by tools/models/people.py. The front faces +x, the left faces -z. */
interface FactSheet extends MeshData {
  i2: string;
  oi: string;
  ow: string;
  bones: number[][];
  ends: number[][];
  palms: number[][];
}
let people: Record<string, FactSheet> = {};
export async function loadPeople() {
  ({ people } = await readJSON<{ people: Record<string, FactSheet> }>("models/people.json"));
}
export const PEDESTRIANS = ["man1", "woman1", "man2", "woman3", "man4", "woman2", "man3", "woman5", "man5", "woman4", "worker"];

const BASIN = 0;
const BACK = 1;
const TORSO = 2;
const NECK = 3;
const HEAD = 4;
const PARENT = [-1, 0, 1, 2, 3, 2, 5, 6, 7, 2, 9, 10, 11, 0, 13, 14, 15, 0, 17, 18, 19];
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const D = Math.PI / 180;
const X = V(1);
const Y = V(0, 1);
const Z = V(0, 0, 1);
/** Angles of a walk cycle then a run cycle, every 10% (degrees): hip, knee, ankle. Phase 0: heel strike. */
const WALK = [25, 22, 14, 5, -4, -10, -6, 12, 24, 28];
const RUN = [38, 32, 18, 3, -9, -6, 12, 34, 46, 44];
const curve = (t: number[], f: number) => {
  const u = (((f % 1) + 1) % 1) * 10;
  const i = Math.floor(u);
  const k = u - i;
  const g = (n: number) => t[(i + n + 10) % 10];
  const [a, b, c, d] = [g(-1), g(0), g(1), g(2)];
  return b + 0.5 * k * (c - a + k * (2 * a - 5 * b + 4 * c - d + k * (3 * (b - c) + d - a)));
};
const mats = new Map<string, THREE.MeshStandardMaterial>();
function material(name: string) {
  const already = mats.get(name);
  if (already) return already;
  const map = picture(`materials/people/${name}.webp`, [122, 104, 92, 255]);
  const rel = picture(`materials/people/${name}-relief.webp`, [128, 128, 255, 128]);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const material2 = new THREE.MeshStandardMaterial({
    map,
    roughness: 0.85,
    metalness: 0,
    side: THREE.DoubleSide,
    shadowSide: THREE.BackSide,
    alphaTest: 0.42,
  });
  const u = { value: 0 };
  material2.userData = { key: "people", wind: u, vanishes: true };
  material2.onBeforeCompile = (s) => {
    s.uniforms.relG = { value: rel };
    s.uniforms.wind = u;
    s.uniforms.tG = shared.time;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nuniform float wind, tG;").replace(
      "#include <skinning_vertex>",
      `
        #include <skinning_vertex>
        #ifndef USE_SKINNING
        {
          float ph = modelMatrix[3].x * 7.1 + modelMatrix[3].z * 3.7, kB = smoothstep(.72, 1.7, position.y);
          transformed.x += kB * .008 * sin(tG * .9 + ph);
          transformed.z += kB * .011 * sin(tG * .57 + ph * 1.7);
        } // a person standing still sways a little
        #endif
        if (wind > .01 && uv.x < .5 && uv.y > .5) {
          float k = smoothstep(.95, 1.1, position.y) * smoothstep(1.52, 1.3, position.y) * smoothstep(.25, -.45, normal.x);
          transformed += objectNormal * wind * k *
                         (.010 + .014 * sin(position.y * 31. + tG * 19.) * sin(position.z * 17. - tG * 13.) +
                          .008 * sin(position.y * 57. - tG * 31. + position.z * 23.));
        }
      `,
    );
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D relG;")
      .replace(
        "#include <normal_fragment_maps>",
        `
          bool fabric = vMapUv.x < .5 && vMapUv.y > .5, cheveu = vMapUv.x > .625 && vMapUv.y < .5 && vMapUv.y > .125;
          if (cheveu) {
            vec2 dx = dFdx(vMapUv), dy = dFdy(vMapUv);
            const vec3 kl = vec3(.3, .6, .1);
            float h0 = dot(texture2D(map, vMapUv, -1.).rgb, kl), hx = dot(texture2D(map, vMapUv + dx, -1.).rgb, kl),
                  hy = dot(texture2D(map, vMapUv + dy, -1.).rgb, kl);
            vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition), R1 = cross(q1, normal), R2 = cross(normal, q0);
            float dt = dot(q0, R1);
            vec3 gr = sign(dt) * ((hx - h0) * R1 + (hy - h0) * R2) / max(h0 + .012, .012);
            normal = normalize(abs(dt) * normal - gr * .0032);
          } else if (!fabric && vMapUv.y > .165) {
            vec2 uP = vMapUv * vec2(16., 16.);
            vec4 g1 = texture2D(grain, uP);
            vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
            vec2 s0 = dFdx(uP), s1 = dFdy(uP);
            vec3 q1p = cross(q1, normal), q0p = cross(normal, q0), Tg = q1p * s0.x + q0p * s1.x, Bg = q1p * s0.y + q0p * s1.y;
            float dt = max(dot(Tg, Tg), dot(Bg, Bg)), sc = dt == 0. ? 0. : inversesqrt(dt);
            normal = normalize(normal + (Tg * (g1.x - .5) + Bg * (g1.y - .5)) * sc * .55);
          }
          if (fabric) {
            vec2 uR = vec2(vMapUv.x * 2., vMapUv.y * 2. - 1.);
            vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
            vec2 s0 = dFdx(uR), s1 = dFdy(uR);
            vec3 q1p = cross(q1, normal), q0p = cross(normal, q0), Tg = q1p * s0.x + q0p * s1.x, Bg = q1p * s0.y + q0p * s1.y;
            float dt = max(dot(Tg, Tg), dot(Bg, Bg)), sc = dt == 0. ? 0. : inversesqrt(dt);
            vec3 mN = texture2D(relG, uR).xyz * 2. - 1.;
            vec2 tr = (texture2D(grain, uR * 26.).xy - .5) * .8;
            normal = normalize(Tg * sc * (mN.x * .8 + tr.x) + Bg * sc * (mN.y * .8 + tr.y) + normal * max(mN.z, .3));
          }
        `,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `
          // Clothes keep their gloss in the transparency of the relief: 1 for cloth, less for nylon.
          float cloth = texture2D(relG, vec2(vMapUv.x * 2., vMapUv.y * 2. - 1.)).a;
          float roughnessFactor = vMapUv.y < .17 && vMapUv.x < .17                         ? .5
                                  : vMapUv.x < .5 && vMapUv.y > .5                         ? mix(.12, .88, cloth)
                                  : (vMapUv.x > .165 && vMapUv.x < .29 && vMapUv.y < .165) ? .08
                                  : vMapUv.x > .625 && vMapUv.y < .5                       ? .46
                                                                                           : .47;
        `,
      )
      .replace(
        "#include <aomap_fragment>",
        `
          {
            float rasant = pow(1. - abs(dot(normal, normalize(vViewPosition))), 3.);
            reflectedLight.indirectDiffuse *= 1. + .3 * rasant;
            if (!fabric) reflectedLight.directDiffuse *= vec3(1.06, .99, .96);
          }
          #include <aomap_fragment>
        `,
      );
  };
  mats.set(name, applyLighting(material2, { mobile: true }));
  return material2;
}
const geos = new Map<string, { near: THREE.BufferGeometry; far: THREE.BufferGeometry }>();
function geometry(name: string) {
  const already = geos.get(name);
  if (already) return already;
  const d = people[name];
  const near = decode(d);
  const oi = new THREE.Uint16BufferAttribute(Uint16Array.from(bytes(d.oi)), 4);
  const attr = new THREE.BufferAttribute(bytes(d.ow), 4, true);
  near.setAttribute("skinIndex", oi);
  near.setAttribute("skinWeight", attr);
  near.boundingSphere = new THREE.Sphere(V(0, 0.95, 0), 1.35);
  const far = new THREE.BufferGeometry();
  for (const k in near.attributes) far.setAttribute(k, near.attributes[k]);
  far.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(d.i2).buffer), 1));
  far.boundingSphere = near.boundingSphere;
  const r = { near, far };
  geos.set(name, r);
  return r;
}

export class Human {
  readonly group = new THREE.Group();
  readonly mesh: THREE.SkinnedMesh;
  private bones: THREE.Bone[] = [];
  private L: THREE.Vector3[];
  private ends: THREE.Vector3[];
  private palms: THREE.Vector3[];
  private q = PARENT.map(() => new THREE.Quaternion());
  private p: THREE.Vector3[];
  private dir: THREE.Vector3[];
  private phase = Math.random();
  private steps = 0;
  private geo;
  private t = Math.random() * 9;
  private pose0 = 0;
  /** 0 standing, 1 on the move; height of the pelvis at rest, then now. */
  private moving = 0;
  private readonly rest: number;
  private hip: number;
  constructor(
    readonly name: string,
    scale = 1,
  ) {
    const d = people[name];
    this.L = d.bones.map((o) => V(...(o as [number, number, number])));
    this.ends = d.ends.map((o) => V(...(o as [number, number, number])));
    this.palms = d.palms.map((o) => V(...(o as [number, number, number])).normalize());
    this.p = this.L.map((v) => v.clone());
    const wires: Record<number, THREE.Vector3> = {
      8: this.ends[0],
      12: this.ends[1],
      16: this.ends[2],
      20: this.ends[3],
      4: this.L[4].clone().add(V(0, 0.2)),
    };
    this.dir = this.L.map((v, i) => (wires[i] ?? this.L[PARENT.indexOf(i, i === 0 ? 1 : i)] ?? v.clone().add(Y)).clone().sub(v).normalize());
    this.dir[TORSO] = this.L[NECK].clone().sub(this.L[TORSO]).normalize();
    this.dir[15] = this.L[16].clone().sub(this.L[15]).normalize();
    this.dir[19] = this.L[20].clone().sub(this.L[19]).normalize();
    this.geo = geometry(name);
    this.mesh = new THREE.SkinnedMesh(this.geo.near, material(name));
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    for (const v of this.L) {
      const bone = new THREE.Bone();
      bone.position.copy(v);
      this.bones.push(bone);
      this.group.add(bone);
    }
    this.group.add(this.mesh);
    this.mesh.bind(
      new THREE.Skeleton(
        this.bones,
        this.L.map((v) => new THREE.Matrix4().makeTranslation(-v.x, -v.y, -v.z)),
      ),
      new THREE.Matrix4(),
    );
    this.group.scale.setScalar(scale);
    this.rest = this.L[BASIN].y;
    this.hip = this.rest;
    this.walk(0, 0);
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

  /** Bones of the head and torso, to attach a helmet or a bag. */
  tagline(object: THREE.Object3D, where: "head" | "torso") {
    this.bones[where === "head" ? HEAD : TORSO].add(object);
  }
  articulation(where: "head" | "torso") {
    return this.L[where === "head" ? HEAD : TORSO];
  }
  set wind(v: number) {
    (this.mesh.material as THREE.Material).userData.wind.value = v;
  }
  far(yes: boolean) {
    const geometry = yes ? this.geo.far : this.geo.near;
    if (this.mesh.geometry !== geometry) this.mesh.geometry = geometry;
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
  private applied() {
    for (let i = 0; i < 21; i++) {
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
    const steps = Math.floor(this.phase * 2);
    const yes = steps !== this.steps;
    this.steps = steps;
    return yes;
  }

  /** Walking, running or waiting: v in m/s. `jump`: 1 when the person is in the air. */
  walk(v: number, dt: number, jump = 0) {
    this.t += dt;
    this.turned += (clamp(this.gaze, -1.2, 1.2) - this.turned) * Math.min(1, dt * 5);
    const co = Math.max(0, Math.min(1, (v - 2.2) / 0.9));
    /** From a jog to a sprint: longer strides, body forward, arms pumping. */
    const sprint = Math.max(0, Math.min(1, (v - 3.4) / 3));
    const a = v < 0.05 ? 0 : Math.min(1.12, Math.sqrt(v / 1.35)) * (1 - co) + co * Math.min(1.1, 0.7 + v * 0.08);
    this.pose0 += (a - this.pose0) * Math.min(1, dt * 7 || 1);
    const A = this.pose0;
    this.moving += ((v < 0.05 ? 0 : 1) - this.moving) * Math.min(1, dt * 9 || 1);
    const K = this.moving;
    const legs = this.thigh + this.shinBone;
    /** Meters covered by two steps. */
    const S = (1.22 * Math.sqrt(Math.max(v, 0.12)) * (1 - co) + (0.62 * v + 0.25) * co) * (legs / 0.86);
    if (v > 0.05) this.phase += (v / S) * dt;
    const swing = (f: number) => (curve(WALK, f) * (1 - co) + curve(RUN, f) * co) * A;
    const blow = Math.sin(this.t * 1.6) * (1 - Math.min(1, A));
    const L = this.L;
    // Each foot is planted: while it carries the body, it goes back exactly as fast as the body goes forward, so it never slides.
    const down = 0.62 - 0.26 * co - 0.07 * sprint;
    const feet = [0, 1].map((k) => {
      const i = 13 + k * 4;
      const f = (((this.phase + k * 0.5) % 1) + 1) % 1;
      const ankle = L[i + 2].y;
      const reach = (S * down) / 2;
      let x = 0;
      let lift = 0;
      let tilt = 0;
      if (f < down) {
        const t = f / down;
        x = reach - S * f;
        tilt = (t < 0.16 ? 0.34 * (1 - co) * (1 - t / 0.16) : 0) - (t > 0.6 ? (0.62 + 0.25 * co) * ((t - 0.6) / 0.4) ** 1.6 : 0);
      } else {
        const u = (f - down) / (1 - down);
        const ease = u - Math.sin(2 * Math.PI * u) / (2 * Math.PI);
        x = -reach + 2 * reach * ease + 0.03 * Math.sin(Math.PI * u);
        lift = Math.sin(Math.PI * u) * (0.045 + 0.06 * co) + co * (0.2 + 0.26 * sprint) * Math.sin(Math.PI * Math.min(1, u * 1.35)) ** 2;
        const off = -(0.62 + 0.25 * co);
        tilt = off * (1 - u) ** 1.5 * (1 + 1.1 * co * Math.sin(Math.PI * u)) + 0.34 * (1 - co) * Math.max(0, u - 0.45) * 1.82;
      }
      [x, lift, tilt] = [x * K, lift * K, tilt * K];
      if (jump) [x, lift, tilt] = [k ? 0.22 : -0.12, k ? 0.3 : 0.16, k ? 0.05 : -0.5];
      // It rolls from the heel to the ball: the ankle turns around the part that touches the ground.
      const pivot = tilt > 0 ? -0.05 : 0.13;
      const [c, s] = [Math.cos(tilt), Math.sin(tilt)];
      return { i, k, s: k ? 1 : -1, tilt, x: x + pivot - pivot * c - ankle * s, y: lift + ankle * c - pivot * s };
    });
    const dh = clamp((feet[0].x - feet[1].x) / legs, -1.2, 1.2);
    // The hips drop on the side of the leg in the air.
    const sway = Math.sin(this.phase * Math.PI * 2) * A;
    const base = this.q[BASIN].copy(this.rot(sway * 0.05 * (1 - co * 0.5), -0.13 * dh, -0.03 - 0.1 * co - 0.05 * sprint));
    // Walking, the body passes over the straight leg; running, it sinks into the bent one and takes off.
    const beat = Math.cos(4 * Math.PI * (this.phase - down / 2));
    const stand = this.rest - 0.012;
    const wanted = stand - A * (0.018 * (1 - co) + 0.055 * co) + beat * A * (0.016 * (1 - co) - (0.03 + 0.012 * sprint) * co);
    const side = Math.sin(this.phase * Math.PI * 2 + 0.6) * -0.019 * A * (1 - co * 0.4) + blow * 0.006;
    this.p[BASIN].set(0, 0, side);
    const width = Math.abs(L[13].z) * (0.95 - 0.3 * K - 0.3 * co);
    const hips = feet.map((c) => this.follow(c.i).clone());
    const goals = feet.map((c) => V(c.x, c.y, c.s * width));
    // No leg is ever longer than it is: the hips come down as much as the longest stride needs.
    const highest = Math.min(
      ...feet.map((c, n) =>
        c.y > this.L[c.i + 2].y + 0.12 ? 9 : goals[n].y - hips[n].y + Math.sqrt(Math.max(0.01, (legs * 0.995) ** 2 - (goals[n].x - hips[n].x) ** 2)),
      ),
    );
    const height = Math.min(wanted, highest);
    this.hip += (height - this.hip) * (dt ? Math.min(1, dt * 22) : 1);
    this.p[BASIN].y = this.hip;
    for (const [n, c] of feet.entries()) {
      const h = this.follow(c.i).clone();
      const knee = bend(h, goals[n], this.thigh, this.shinBone, V(1, 0.05, c.s * 0.06));
      this.aim(c.i, base, knee.clone().sub(h));
      this.aim(c.i + 1, this.q[c.i], goals[n].clone().sub(knee));
      this.q[c.i + 2].copy(this.rot(0, -c.s * 0.1, c.tilt));
      this.q[c.i + 3].copy(this.rot(0, -c.s * 0.1, c.tilt < 0 ? Math.max(c.tilt, -0.12 + Math.min(0, c.tilt + 0.75)) : c.tilt));
    }
    const torsion = (0.2 + 0.05 * sprint) * dh;
    const av = -0.03 - 0.16 * co - 0.01 * A - 0.09 * sprint;
    this.q[BACK].copy(this.rot(-sway * 0.02, torsion * 0.4, av * 0.5));
    this.q[TORSO].copy(this.rot(-sway * 0.035, torsion, av + blow * 0.006));
    this.q[NECK].copy(this.rot(0, torsion * 0.3 - this.turned * 0.35, av * 0.35 - 0.04));
    this.q[HEAD].copy(this.rot(0, Math.sin(this.t * 0.37) * 0.1 - this.turned, -0.02 + Math.sin(this.t * 0.23) * 0.03));
    for (const [k, i] of [
      [0, 5],
      [1, 9],
    ]) {
      const s = k ? 1 : -1;
      // Running arms swing more to the back than to the front.
      const h = (swing(this.phase + (k ? 0 : 0.5)) * D - 0.2 * A) * (0.78 + 0.14 * co + 0.1 * sprint) - 0.2 * co;
      const co1 = (0.22 + 0.32 * Math.max(0, h)) * (1 - co) + 1.5 * co + 0.06;
      const rotation = this.q[TORSO];
      this.q[i].copy(rotation);
      this.aim(i + 1, rotation, V(Math.sin(h) - 0.02, -Math.cos(h), s * 0.12));
      this.aim(i + 2, this.q[i + 1], V(Math.sin(h + co1), -Math.cos(h + co1), s * (0.03 - 0.12 * co)));
      this.aim(i + 3, this.q[i + 2], V(Math.sin(h + co1 + 0.1), -Math.cos(h + co1 + 0.1), s * -0.05));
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
  /** Takes a still attitude. */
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
    this.applied();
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
    this.applied();
  }
  /** Freezes the mesh in its current pose, without a skeleton. */
  baked(far: boolean) {
    const geometry = far ? this.geo.far : this.geo.near;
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
    this.applied();
  }
}
void X;
void Z;
/** Held attitudes, baked once and for all: waiting, phone, chatting, sitting, driving, leaning, standing in the tram. */
export type Attitude = "wait" | "phone" | "parle" | "listening" | "seated" | "seatedPhone" | "steeringWheel" | "accoude" | "hold" | "poches";
const bakes = new Map<string, { near: THREE.BufferGeometry; far: THREE.BufferGeometry }>();
/** Still meshes of a person in a given attitude; `seat`: height of the seat or the rail. */
export function frozen(name: string, a: Attitude, seat = 0.45, seed = 0) {
  const k = `${name}|${a}|${seat}|${seed}`;
  const already = bakes.get(k);
  if (already) return already;
  const human = new Human(name);
  human.hold(a, seat, seed);
  const r = { near: human.baked(false), far: human.baked(true) };
  bakes.set(k, r);
  return r;
}
/** A person standing still: two levels of detail by distance, a slight sway computed by the graphics card. */
export class Frozen {
  readonly mesh: THREE.Mesh;
  private g;
  constructor(
    readonly name: string,
    a: Attitude,
    seat = 0.45,
    seed = 0,
  ) {
    this.g = frozen(name, a, seat, seed);
    this.mesh = new THREE.Mesh(this.g.far, material(name));
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.name = "frozen";
  }
  far(yes: boolean) {
    const geometry = yes ? this.g.far : this.g.near;
    if (this.mesh.geometry !== geometry) this.mesh.geometry = geometry;
  }
}
/** City helmet: vented shell, short visor and straps. Frame of the head joint. */
export function helmet(hue = 0xf0efea) {
  const geometry = new THREE.SphereGeometry(1, 72, 44, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const p = geometry.attributes.position;
  const c = new Float32Array(p.count * 3);
  const color = new THREE.Color(hue);
  const color2 = new THREE.Color(0x101214);
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k);
    const y = p.getY(k);
    const z = p.getZ(k);
    const cord = [-0.62, -0.22, 0.22, 0.62].map((l) => Math.abs(z - l * (0.55 + 0.45 * y)) / 0.085);
    const m = Math.min(...cord);
    const slit = Math.max(0, 1 - m) * Math.max(0, 1 - Math.abs(((x + 1.18) % 0.62) - 0.31) / 0.26) > 0.12 && y > 0.32 ? 1 : 0;
    const r = 1 - slit * 0.1 + 0.035 * Math.cos(z * 14) * y - (y < 0.02 ? 0.03 : 0);
    p.setXYZ(k, x * r * (x > 0 ? 1.02 : 1.1), y * r, z * r);
    (slit || y < -0.09 ? color2 : color).toArray(c, k * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(c, 3));
  geometry.computeVertexNormals();
  geometry.scale(0.122, 0.112, 0.096);
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(
    geometry,
    applyLighting(
      new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.18, side: THREE.DoubleSide }),
      { mobile: true },
    ),
  );
  const black = applyLighting(new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.8 }), { mobile: true });
  const vis = new THREE.Mesh(
    new THREE.TorusGeometry(0.103, 0.011, 8, 32, Math.PI * 0.72)
      .rotateX(Math.PI / 2)
      .rotateY(Math.PI * 0.36 + Math.PI)
      .scale(1.18, 0.7, 0.98),
    black,
  );
  vis.position.set(0.012, 0.004, 0);
  void vis;
  group.add(mesh);
  for (const s of [-1, 1])
    for (const x of [0.055, -0.045])
      group.add(
        new THREE.Mesh(
          new THREE.TubeGeometry(
            new THREE.CatmullRomCurve3([V(x, 0.0, s * 0.088), V(x * 0.7 + 0.004, -0.06, s * 0.083), V(0.022, -0.118, s * 0.062)]),
            10,
            0.0042,
            5,
          ),
          black,
        ),
      );
  group.add(
    new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0.022, -0.118, -0.062), V(0.045, -0.148, 0), V(0.022, -0.118, 0.062)]), 12, 0.0045, 5),
      black,
    ),
  );
  group.traverse((object) => {
    object.castShadow = true;
  });
  return group;
}
