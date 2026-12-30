import * as THREE from "three";
import { applyLighting } from "../../rendering/atmosphere.ts";

const MANY = { computer: 260, phone: 110 };
/** Seconds they lie on the ground before they vanish. */
const STAYS = 9;
/** Blocks of a wall: how many, and for how long. */
const BLOCKS = { computer: 90, phone: 44, stay: 100 };
const GRAVITY = 9.81;
/** Colors, size in meters, share of the speed kept at each bounce, and fastest fall in m/s: a leaf floats down. */
const KINDS = {
  glass: { colors: [0xd3e6e8, 0xaccbd0, 0x8fb2b8], size: 0.024, bounces: 0.35, falls: 60 },
  plastic: { colors: [0x15161a, 0x24262b, 0x15161a, 0xa52a1f, 0xc9772a], size: 0.055, bounces: 0.4, falls: 60 },
  metal: { colors: [0x8c9196, 0x5f6468, 0xb4b9bd], size: 0.045, bounces: 0.45, falls: 60 },
  /** Pieces of bumper and wing, large enough to be told apart. */
  panel: { colors: [0x17181b, 0x2a2c30, 0x8f9498], size: 0.17, bounces: 0.32, falls: 60 },
  plaster: { colors: [0xd8cfbe, 0xb9ae9c, 0x8f877a], size: 0.05, bounces: 0.2, falls: 60 },
  bark: { colors: [0x5b4636, 0x43342a, 0x7a604a], size: 0.06, bounces: 0.25, falls: 60 },
  wood: { colors: [0x9a7748, 0xb08a58, 0x7c5d38], size: 0.09, bounces: 0.3, falls: 60 },
  block: { colors: [0xa8634a, 0xb7a88c, 0x9a978f, 0xcfc6b6], size: 0.085, bounces: 0.22, falls: 60 },
  leaf: { colors: [0x5f7f3a, 0x7d9646, 0x4b6a30, 0x92a04c], size: 0.05, bounces: 0, falls: 1.3 },
} as const;
export type Shard = keyof typeof KINDS;

/** A scrap: a small sheet with a crease, that catches the light on one side at a time. */
function scrap() {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, 0, 0, 0.18, -0.6, 1, 0, 0, 0, 0.18, 0.6], 3));
  g.setIndex([0, 3, 1, 1, 3, 2]);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

/** A block, or half of one, that lies on its largest side. */
const block = () => new THREE.BoxGeometry(2, 1, 1.15).translate(0, 0.45, 0);

/** Bits of glass, bark or plaster thrown by a blow, and leaves shaken off a tree. One draw call, none when nothing has just been hit. */
export class Shards {
  readonly mesh: THREE.InstancedMesh;
  private readonly bits: {
    at: THREE.Vector3;
    speed: THREE.Vector3;
    turn: THREE.Quaternion;
    axis: THREE.Vector3;
    spin: number;
    size: number;
    age: number;
    kind: Shard;
    floor: number;
    lies: boolean;
  }[];
  private next = 0;
  private alive = false;
  private readonly matrix = new THREE.Matrix4();
  private readonly step = new THREE.Quaternion();
  private readonly color = new THREE.Color();

  private readonly stay: number;

  /** `blocks`: what is left of a wall, instead of scraps. */
  constructor(
    mobile: boolean,
    private readonly ground: (x: number, z: number) => number,
    blocks = false,
  ) {
    const many = (blocks ? BLOCKS : MANY)[mobile ? "phone" : "computer"];
    this.stay = blocks ? BLOCKS.stay : STAYS;
    this.mesh = new THREE.InstancedMesh(
      blocks ? block() : scrap(),
      applyLighting(new THREE.MeshStandardMaterial(blocks ? { roughness: 0.95 } : { roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide })),
      many,
    );
    this.mesh.name = "shards";
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.setColorAt(0, this.color);
    this.bits = Array.from({ length: many }, () => ({
      at: new THREE.Vector3(),
      speed: new THREE.Vector3(),
      turn: new THREE.Quaternion(),
      axis: new THREE.Vector3(1, 0, 0),
      spin: 0,
      size: 0,
      age: Number.POSITIVE_INFINITY,
      kind: "glass" as Shard,
      floor: 0,
      lies: true,
    }));
  }

  private one(kind: Shard, x: number, y: number, z: number, hue?: number) {
    const k = this.next++ % this.bits.length;
    const b = this.bits[k];
    const { colors, size } = KINDS[kind];
    b.kind = kind;
    b.at.set(x, y, z);
    b.axis.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    b.turn.setFromAxisAngle(b.axis, Math.random() * 6);
    b.spin = (Math.random() - 0.5) * 26;
    b.size = size * (0.5 + Math.random() * 1.1);
    b.age = 0;
    b.floor = this.ground(x, z);
    b.lies = false;
    this.mesh.setColorAt(k, this.color.setHex(hue ?? colors[Math.floor(Math.random() * colors.length)]).multiplyScalar(0.8 + Math.random() * 0.4));
    this.mesh.instanceColor!.needsUpdate = true;
    this.alive = true;
    return b;
  }
  /** `many` bits thrown from a point, mostly toward (`vx`, `vz`), in m/s; of one color if `hue` is given. */
  burst(kind: Shard, many: number, x: number, y: number, z: number, vx: number, vz: number, hue?: number) {
    const fast = Math.hypot(vx, vz);
    for (let k = 0; k < many; k++) {
      const b = this.one(kind, x + (Math.random() - 0.5) * 0.4, y + (Math.random() - 0.5) * 0.35, z + (Math.random() - 0.5) * 0.4, hue);
      const a = Math.random() * Math.PI * 2;
      const out = (0.4 + Math.random()) * (0.6 + fast * 0.22);
      const along = 0.2 + Math.random() * 0.6;
      b.speed.set(vx * along + Math.cos(a) * out, 0.8 + Math.random() * (1.4 + fast * 0.22), vz * along + Math.sin(a) * out);
    }
  }
  /** Leaves that come off a crown. */
  leaves(many: number, x: number, y: number, z: number, radius: number, tall: number) {
    for (let k = 0; k < many; k++) {
      const [a, r] = [Math.random() * Math.PI * 2, Math.sqrt(Math.random()) * radius];
      const b = this.one("leaf", x + Math.cos(a) * r, y + Math.random() * tall, z + Math.sin(a) * r);
      b.speed.set((Math.random() - 0.5) * 1.4, -Math.random(), (Math.random() - 0.5) * 1.4);
      b.spin *= 0.35;
    }
  }

  animate(dt: number) {
    if (!this.alive) return;
    this.alive = false;
    this.bits.forEach((b, i) => {
      b.age += dt;
      const left = b.age > this.stay ? Math.max(0, 1 - (b.age - this.stay) / 0.8) : 1;
      if (left > 0) this.alive = true;
      if (left > 0 && !b.lies) this.fall(b, dt);
      const s = left > 0 ? b.size * left : 0;
      this.mesh.setMatrixAt(i, this.matrix.makeRotationFromQuaternion(b.turn).scale(SCALE.setScalar(s)).setPosition(b.at));
    });
    this.mesh.count = this.alive ? this.bits.length : 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  private fall(b: (typeof this.bits)[number], dt: number) {
    const { falls, bounces } = KINDS[b.kind];
    b.speed.y = Math.max(-falls, b.speed.y - GRAVITY * dt);
    if (b.kind === "leaf") {
      // It slides on the air, one way then the other.
      const sway = Math.sin(b.age * 3.1 + b.size * 900);
      b.speed.x += (sway * 0.9 - b.speed.x) * dt * 1.5;
      b.speed.z += (Math.cos(b.age * 2.3 + b.size * 700) * 0.7 - b.speed.z) * dt * 1.5;
    }
    b.at.addScaledVector(b.speed, dt);
    b.turn.premultiply(this.step.setFromAxisAngle(b.axis, b.spin * dt));
    if (b.at.y > b.floor + 0.01) return;
    b.floor = this.ground(b.at.x, b.at.z);
    if (b.at.y > b.floor + 0.01) return;
    b.at.y = b.floor + 0.012;
    b.speed.multiplyScalar(bounces);
    b.speed.y = Math.abs(b.speed.y);
    b.spin *= 0.5;
    if (b.speed.length() > 0.35) return;
    b.lies = true;
    b.turn.setFromAxisAngle(UP, Math.random() * 6);
  }
}
const UP = new THREE.Vector3(0, 1, 0);
const SCALE = new THREE.Vector3();
