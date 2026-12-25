import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { applyLighting } from "../rendering/atmosphere.ts";
import { parts } from "../world/helpers3d.ts";
import { Human, helmet } from "../world/life/human.ts";
import { hood } from "../world/life/player-on-foot.ts";

const V = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
const Y = V(0, 1, 0);
function tube(a: THREE.Vector3, b: THREE.Vector3, r: number, r2 = r) {
  const d = b.clone().sub(a);
  const geometry = new THREE.CylinderGeometry(r2, r, d.length(), 10);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d.normalize()));
  const m = a.clone().add(b).multiplyScalar(0.5);
  return geometry.translate(m.x, m.y, m.z);
}
const meshData = (g: THREE.BufferGeometry | THREE.BufferGeometry[], material: THREE.Material) =>
  new THREE.Mesh(Array.isArray(g) ? mergeGeometries(g.map((geometry) => (geometry.index ? geometry.toNonIndexed() : geometry)))! : g, material);

/** Limb segment that sits between two joints. */
export function limb(r1: number, r2: number, L: number, material: THREE.Material) {
  const geometry = mergeGeometries([
    new THREE.CylinderGeometry(r2, r1, L, 12),
    new THREE.SphereGeometry(r1, 12, 8).translate(0, -L / 2, 0),
    new THREE.SphereGeometry(r2, 12, 8).translate(0, L / 2, 0),
  ])!;
  const mesh = new THREE.Mesh(geometry, material);
  const d = V(0, 0);
  return {
    o: mesh,
    pose(a: THREE.Vector3, b: THREE.Vector3) {
      mesh.position.copy(a).add(b).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(Y, d.copy(b).sub(a).normalize());
    },
  };
}
/** Joint of a two-bone limb, bent toward `toward`. */
export function bend(a: THREE.Vector3, b: THREE.Vector3, l1: number, l2: number, toward: THREE.Vector3) {
  const d = b.clone().sub(a);
  const L = Math.min(d.length(), (l1 + l2) * 0.999);
  const c = (l1 * l1 + L * L - l2 * l2) / (2 * l1 * L);
  const n = d.normalize();
  const p = toward.clone().addScaledVector(n, -toward.dot(n)).normalize();
  return a
    .clone()
    .addScaledVector(n, l1 * c)
    .addScaledVector(p, l1 * Math.sqrt(Math.max(0, 1 - c * c)));
}

/** Bike alone, without a cyclist, merged into one colored geometry: for the stations. */
export function parkedBike() {
  const bike = new Bike(null);
  bike.group.updateMatrixWorld(true);
  const l: [THREE.BufferGeometry, number][] = [];
  bike.group.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    l.push([object.geometry.clone().applyMatrix4(object.matrixWorld), (object.material as THREE.MeshStandardMaterial).color.getHex()]);
  });
  return parts(l);
}

/** Silhouette of the same bike, thirty times lighter: it only carries the shadow of docked bikes. */
export function shadowBike(tinted = false) {
  const [N, C, G] = tinted ? [0x17181a, 0x1f6f5c, 0x8d9294] : [0, 0, 0];
  const bar = (x0: number, y0: number, x1: number, y1: number, e: number) => {
    const L = Math.hypot(x1 - x0, y1 - y0);
    return new THREE.BoxGeometry(L, e, e).rotateZ(Math.atan2(y1 - y0, x1 - x0)).translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
  };
  return parts([
    ...[-0.52, 0.57].flatMap((x): [THREE.BufferGeometry, number][] => [
      [new THREE.TorusGeometry(0.33, 0.022, 4, 20).translate(x, 0.35, 0), N],
      [new THREE.TorusGeometry(0.37, 0.03, 3, 7, 2.4).rotateZ(0.5).translate(x, 0.35, 0), C],
    ]),
    [bar(-0.52, 0.35, -0.08, 0.32, 0.05), C],
    [bar(-0.08, 0.32, 0.42, 0.72, 0.05), C],
    [bar(-0.08, 0.32, -0.2, 0.92, 0.045), C],
    [bar(0.57, 0.35, 0.4, 1.05, 0.045), G],
    [new THREE.BoxGeometry(0.26, 0.06, 0.15).translate(-0.22, 0.95, 0), N],
    [new THREE.BoxGeometry(0.05, 0.05, 0.6).translate(0.36, 1.06, 0), N],
    [new THREE.BoxGeometry(0.34, 0.03, 0.4).translate(0.66, 0.78, 0), G],
    [new THREE.BoxGeometry(0.02, 0.22, 0.4).translate(0.82, 0.88, 0), G],
  ]);
}

/** Shared bike and cyclist, original drawings without a brand. The front faces +x. */
export class Bike {
  readonly group = new THREE.Group();
  private body = new THREE.Group();
  readonly cyclist: Human | null; /** Headlight and aimed point on the ground: the light itself is computed by the materials (shared.beamP, beamD). */
  readonly headlight = new THREE.Object3D();
  readonly aim = new THREE.Object3D();
  private handlebar = new THREE.Group();
  private wheels: THREE.Object3D[] = [];
  private crank = new THREE.Group();
  private pedals: THREE.Mesh[] = [];
  private finals: THREE.Object3D[] = [];
  private turn = 0;
  private angle = 0;
  private tilted = 0;
  private halt = 0;
  /** `who`: person on the saddle; `player`: carries the real headlight, one lamp per scene. */
  constructor(who: string | null = "cyclist", color = 0x1f6f5c, player = true) {
    const std = (c: number, r = 0.5, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
    const frame = std(color, 0.32, 0.25);
    const black = std(0x17181a, 0.75);
    const alu = std(0xb9bdc0, 0.3, 0.85);
    const light = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0c8, emissiveIntensity: 1.5 });
    const red = new THREE.MeshStandardMaterial({ color: 0x880000, emissive: 0xff1a08, emissiveIntensity: 1.2 });
    const wheel = () => {
      const group = new THREE.Group();
      group.add(meshData(new THREE.TorusGeometry(0.325, 0.024, 10, 40), black), meshData(new THREE.TorusGeometry(0.296, 0.011, 6, 40), alu));
      const ray = [];
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * 6.283;
        ray.push(tube(V(0, 0, i % 2 ? 0.03 : -0.03), V(Math.cos(a) * 0.295, Math.sin(a) * 0.295), 0.0016));
      }
      group.add(meshData(ray, alu), meshData(new THREE.CylinderGeometry(0.035, 0.035, 0.09, 12).rotateX(Math.PI / 2), alu));
      return group;
    };
    const group2 = wheel();
    group2.position.set(-0.52, 0.35, 0);
    const group3 = wheel();
    group3.position.set(0.57, 0.35, 0);
    this.wheels = [group2, group3];
    const keep = (x: number) =>
      new THREE.TorusGeometry(0.365, 0.03, 6, 24, 2.5)
        .scale(1, 1, 1.1)
        .rotateZ(x < 0 ? 0.75 : 0.35)
        .translate(x, 0.35, 0);
    this.body.add(
      group2,
      meshData(
        [
          tube(V(-0.04, 0.3), V(-0.21, 0.8), 0.021),
          tube(V(-0.04, 0.3), V(0.36, 0.72), 0.034, 0.03),
          tube(V(-0.1, 0.48), V(0.35, 0.82), 0.022),
          tube(V(-0.52, 0.35, 0.05), V(-0.04, 0.3, 0.03), 0.012),
          tube(V(-0.52, 0.35, -0.05), V(-0.04, 0.3, -0.03), 0.012),
          tube(V(-0.52, 0.35, 0.05), V(-0.2, 0.76, 0.02), 0.01),
          tube(V(-0.52, 0.35, -0.05), V(-0.2, 0.76, -0.02), 0.01),
          tube(V(0.34, 0.66), V(0.385, 0.9), 0.027),
          keep(-0.52),
          new THREE.CapsuleGeometry(0.062, 0.36, 6, 16)
            .rotateZ(Math.PI / 2 - 0.07)
            .scale(1, 1, 0.24)
            .translate(-0.27, 0.325, 0.07),
        ],
        frame,
      ),
      meshData([tube(V(-0.21, 0.8), V(-0.243, 0.92), 0.014)], alu),
      meshData(
        [
          new THREE.SphereGeometry(0.1, 20, 12).scale(1.25, 0.32, 0.88).translate(-0.285, 0.938, 0),
          new THREE.SphereGeometry(0.05, 14, 10).scale(2.1, 0.56, 0.62).translate(-0.165, 0.94, 0),
        ],
        black,
      ),
      meshData(new THREE.BoxGeometry(0.02, 0.05, 0.06).translate(-0.9, 0.5, 0), red),
    );
    // Steering: fork, front wheel, handlebar, basket and headlight turn around the stem axis.
    this.handlebar.position.set(0.37, 0, 0);
    const g = (x: number, y: number, z = 0) => V(x - 0.37, y, z);
    group3.position.x -= 0.37;
    this.handlebar.add(
      group3,
      meshData(
        [
          tube(g(0.385, 0.68, 0.05), g(0.57, 0.35, 0.055), 0.014),
          tube(g(0.385, 0.68, -0.05), g(0.57, 0.35, -0.055), 0.014),
          new THREE.BoxGeometry(0.06, 0.03, 0.13).translate(0.015, 0.68, 0),
          keep(0.57).translate(-0.37, 0, 0),
        ],
        frame,
      ),
      meshData(
        [
          tube(g(0.385, 0.9), g(0.36, 1.06), 0.014),
          tube(g(0.36, 1.06), g(0.4, 1.08, 0.16), 0.011),
          tube(g(0.36, 1.06), g(0.4, 1.08, -0.16), 0.011),
          tube(g(0.4, 1.08, 0.16), g(0.25, 1.05, 0.29), 0.011),
          tube(g(0.4, 1.08, -0.16), g(0.25, 1.05, -0.29), 0.011),
        ],
        alu,
      ),
      meshData([tube(g(0.3, 1.06, 0.255), g(0.2, 1.04, 0.31), 0.018), tube(g(0.3, 1.06, -0.255), g(0.2, 1.04, -0.31), 0.018)], black),
    );
    const facet = [];
    for (const y of [0.76, 0.84, 0.92, 1]) {
      const e = 0.13 + (y - 0.76) * 0.14;
      for (const [a, b] of [
        [-e, -e * 1.25],
        [e, -e * 1.25],
        [e, e * 1.25],
        [-e, e * 1.25],
      ].map((p, i, t) => [p, t[(i + 1) % 4]]))
        facet.push(tube(g(0.63 + a[0], y, a[1]), g(0.63 + b[0], y, b[1]), 0.006));
    }
    for (let i = -3; i <= 3; i++)
      for (const s of [-1, 1]) {
        facet.push(
          tube(g(0.63 + s * 0.13, 0.76, i * 0.05), g(0.63 + s * 0.163, 1, i * 0.067), 0.004),
          tube(g(0.63 + i * 0.043, 0.76, s * 0.16), g(0.63 + i * 0.054, 1, s * 0.204), 0.004),
        );
      }
    facet.push(new THREE.BoxGeometry(0.26, 0.012, 0.32).translate(0.26, 0.76, 0));
    this.handlebar.add(meshData(facet, black), meshData(new THREE.SphereGeometry(0.035, 12, 8).translate(0.3, 0.7, 0), light));
    this.body.add(this.handlebar);
    this.crank.position.set(-0.04, 0.3, 0);
    this.crank.add(
      meshData(
        [
          new THREE.CylinderGeometry(0.075, 0.075, 0.008, 24).rotateX(Math.PI / 2).translate(0, 0, 0.05),
          tube(V(0, 0, 0.07), V(0.17, 0, 0.09), 0.011),
          tube(V(0, 0, -0.07), V(-0.17, 0, -0.09), 0.011),
        ],
        alu,
      ),
    );
    this.body.add(this.crank);
    for (const s of [1, -1]) {
      const mesh = meshData(new THREE.BoxGeometry(0.09, 0.02, 0.09), black);
      mesh.userData.s = s;
      this.pedals.push(mesh);
      this.body.add(mesh);
    }
    // Cyclist: a real person, wearing a helmet, sitting on the saddle.
    this.cyclist = who ? new Human(who) : null;
    if (this.cyclist) {
      const c = helmet(player ? 0x17181b : color ^ 0x303030);
      if (player) this.cyclist.tagline(hood(), "torso");
      c.position.set(0.016, 0.083, 0);
      c.rotation.z = -0.1;
      c.scale.setScalar(0.96);
      this.cyclist.tagline(c, "head");
      this.body.add(this.cyclist.group);
    }
    this.headlight.position.set(0.3, 0.75, 0);
    this.aim.position.set(9, 0, 0);
    if (player) this.handlebar.add(this.headlight, this.aim);
    const seenOnes = new Set<THREE.Material>();
    this.body.traverse((object) => {
      if (object instanceof THREE.Mesh && !seenOnes.has(object.material)) {
        seenOnes.add(object.material);
        applyLighting(object.material, { mobile: true });
      }
    });
    // Only the frame, the tires and the handlebar cast a shadow; spokes, basket and crankset fade out in the distance.
    const thick = new Set<THREE.Material>([frame, black]);
    this.body.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || object.material === undefined) return;
      const n = object.geometry.attributes.position.count;
      object.castShadow = object instanceof THREE.SkinnedMesh || (thick.has(object.material) && n > 300 && object.geometry.type !== "BoxGeometry");
      if (object.material === alu || object.material === light) this.finals.push(object);
    });
    this.group.add(this.body);
    this.animate(0, 0, 0, 0.016);
  }
  far(yes: boolean) {
    for (const object of this.finals) object.visible = !yes;
    this.cyclist?.far(yes);
  }
  mount(yes: boolean) {
    if (this.cyclist) this.cyclist.group.visible = yes;
  }
  /** v in m/s, steering and lean in radians. */
  animate(v: number, steering: number, lean: number, dt: number, pedal = true) {
    this.turn += (v / 0.35) * dt;
    for (const object of this.wheels) object.rotation.z = -this.turn;
    if (pedal) this.angle += Math.min(v / 0.35 / 2.4, 9.5) * dt;
    this.halt += ((Math.abs(v) < 0.25 && pedal !== true ? 1 : 0) - this.halt) * Math.min(1, dt * 3.5);
    this.tilted += (lean - 0.11 * this.halt - this.tilted) * Math.min(1, dt * 7);
    this.body.rotation.x = this.tilted;
    this.handlebar.rotation.y = -steering;
    this.crank.rotation.z = -this.angle;
    const pe = [-1, 1].map((s) => {
      const a = -this.angle + (s > 0 ? 0 : Math.PI);
      return V(-0.04 + Math.cos(a) * 0.17, 0.3 + Math.sin(a) * 0.17, s * 0.145);
    });
    const c = Math.cos(steering);
    const n = Math.sin(steering);
    const hands = [-1, 1].map((s) => {
      const x = -0.125;
      const z = s * 0.285;
      return V(0.37 + x * c - z * n, 1.055, x * n + z * c);
    });
    for (const mesh of this.pedals) mesh.position.copy(pe[mesh.userData.s > 0 ? 1 : 0]);
    if (this.cyclist?.group.visible) {
      this.cyclist.wind = Math.min(1, Math.abs(v) / 7);
      this.cyclist.rollOn({
        pedals: [pe[0], pe[1]],
        hands: [hands[0], hands[1]],
        saddle: V(-0.33 + 0.12 * this.halt, 1.04 - 0.01 * this.halt, -0.03 * this.halt),
        halt: this.halt,
        handlebar: steering,
        tilted: this.tilted,
        angle: this.angle,
        speed: Math.abs(v),
        dt,
      });
    }
  }
}

/** Soft shadow under a moving object (the shadows of the scenery are computed only once). */
let underBody: THREE.MeshBasicMaterial | null = null;
/** Underside of a car: almost black under the body, fading over 60 cm around. Sky light does not get in, which screen occlusion cannot see. */
export function underside(L: number, W: number, n = 0) {
  if (!underBody) {
    const w = 160;
    const h = 96;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const context = canvas.getContext("2d")!;
    const pixels = context.createImageData(w, h);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const px = Math.abs((i + 0.5) / w - 0.5) * 5.5;
        const py = Math.abs((j + 0.5) / h - 0.5) * 3;
        const dx = px - 2.15;
        const dy = py - 0.9;
        const r = 0.35;
        const d = Math.hypot(Math.max(dx + r, 0), Math.max(dy + r, 0)) + Math.min(Math.max(dx, dy) + r, 0) - r;
        const a = d < 0 ? 0.93 - 0.43 * Math.exp(d * 6) : 0.5 * Math.exp(-d * 5.2) * Math.max(0, 1 - d / 0.6);
        pixels.data[(j * w + i) * 4 + 3] = a * 255;
      }
    context.putImageData(pixels, 0, 0);
    underBody = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
  }
  const geometry = new THREE.PlaneGeometry(L * (5.5 / 4.3), W * (3 / 1.8)).rotateX(-Math.PI / 2);
  const mesh = n ? new THREE.InstancedMesh(geometry, underBody, n) : new THREE.Mesh(geometry, underBody);
  mesh.renderOrder = 2;
  return mesh;
}
/** Foot of the objects planted in the ground: sky light no longer gets in, whatever the time of day. [x, y, z, radius, slope in x, slope in z over 60 cm]. */
export function dots(l: number[][]) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d")!;
  const g = context.createRadialGradient(32, 32, 6, 32, 32, 32);
  g.addColorStop(0, "rgba(0,0,0,.80)");
  g.addColorStop(0.36, "rgba(0,0,0,.62)");
  g.addColorStop(0.58, "rgba(0,0,0,.26)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  context.fillStyle = g;
  context.fillRect(0, 0, 64, 64);
  const instances = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
    Math.max(1, l.length),
  );
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const n = V(0, 1);
  instances.renderOrder = 2;
  instances.count = l.length;
  l.forEach(([a, b, d, r, px, pz], i) => {
    const t = r * 4.6 + 0.16;
    n.set(-px / 0.6, 1, -pz / 0.6).normalize();
    instances.setMatrixAt(i, matrix.compose(V(a, b + 0.012, d), rotation.setFromUnitVectors(Y, n), V(t, 1, t)));
  });
  return instances;
}
export function shadow(l: number, w: number, force: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const context = canvas.getContext("2d")!;
  const g = context.createRadialGradient(64, 64, 8, 64, 64, 64);
  g.addColorStop(0, `rgba(0,0,0,${force})`);
  g.addColorStop(0.55, `rgba(0,0,0,${force * 0.6})`);
  g.addColorStop(1, "rgba(0,0,0,0)");
  context.fillStyle = g;
  context.fillRect(0, 0, 128, 128);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(l, w).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
  );
  mesh.renderOrder = 2;
  return mesh;
}
