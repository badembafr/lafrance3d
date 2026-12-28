import * as THREE from "three";
import type { Mobile } from "../../game/state.ts";
import { applyLighting } from "../../rendering/atmosphere.ts";
import { clamp, wrapAngle } from "../../shared/geometry.ts";
import { Human } from "./human.ts";

const cloth = (color: number, roughness: number) =>
  applyLighting(new THREE.MeshStandardMaterial({ color, roughness, side: THREE.DoubleSide }), { mobile: true });

/** Surface drawn point by point: `at(u, v)`, both from 0 to 1. */
function surface(columns: number, rows: number, at: (u: number, v: number) => [number, number, number]) {
  const g = new THREE.PlaneGeometry(1, 1, columns, rows);
  const p = g.attributes.position;
  for (let k = 0; k < p.count; k++) p.setXYZ(k, ...at(p.getX(k) + 0.5, p.getY(k) + 0.5));
  g.computeVertexNormals();
  return g;
}

/** Cap with a curved visor. In the frame of the head joint. */
export function cap() {
  const group = new THREE.Group();
  const black = cloth(0x16171a, 0.82);
  const add = (g: THREE.BufferGeometry) => {
    const mesh = new THREE.Mesh(g, black);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  };
  // Crown: six panels, straighter in front, and wide enough for the hair under it.
  add(
    surface(48, 14, (u, v) => {
      const a = u * Math.PI * 2;
      const up = v * Math.PI * 0.5;
      const seam = 1 - 0.012 * Math.max(0, Math.cos(a * 6)) ** 24 * Math.cos(up);
      const front = Math.max(0, Math.cos(a)) * 0.12 * Math.sin(up);
      const r = Math.cos(up) ** (0.72 - front) * seam;
      return [0.004 + Math.cos(a) * r * 0.125, 0.06 + Math.sin(up) ** 1.05 * 0.153, Math.sin(a) * r * 0.102];
    }),
  );
  add(new THREE.SphereGeometry(0.0065, 10, 8).translate(0.004, 0.213, 0));
  // Visor: longer in the middle, bent down on the sides; two faces a few millimeters apart.
  for (const under of [0, 1])
    add(
      surface(26, 8, (u, v) => {
        const a = (u - 0.5) * 2.05;
        const reach = v * 0.072 * Math.cos(a * 0.86) ** 0.7;
        const z = Math.sin(a) * (0.1025 + reach * 0.25);
        return [0.004 + Math.cos(a) * 0.124 + reach, 0.071 - reach * 0.16 - z * z * 3.1 - under * 0.0045, z];
      }),
    );
  return group;
}

/** What the body does when it does not walk. `on`: the boat that carries it. */
export type Posture =
  | { kind: "tiller"; seat: number; hand: THREE.Vector3; on: THREE.Object3D }
  | { kind: "wheel"; center: THREE.Vector3; radius: number; turn: number; on: THREE.Object3D }
  | { kind: "swim"; strokes: number; goes: number }
  | { kind: "climb"; rung: number };
/** Height of the shoulders, which stay at the surface; how much the body lies down, on the spot then at full speed. */
const SHOULDERS = 1.4;
const LIES = { still: 0.3, going: 1.2 };

/** The player on foot: street clothes, and a body that leans when it starts, stops or turns while running. */
export class PlayerOnFoot {
  private readonly human = new Human("walker");
  readonly group = this.human.group;
  private last = { v: 0, heading: 0 };
  private roll = 0;
  private pitch = 0;

  constructor() {
    this.human.tagline(cap(), "head");
    this.group.rotation.order = "YXZ";
  }

  place(m: Mobile, dt: number, posture: Posture | null = null) {
    const { x, y, z, h, v, heading } = m;
    if (posture) return this.pose(m, dt, posture);
    const { last } = this;
    const t = Math.max(dt, 1e-3);
    const turn = clamp(wrapAngle(heading - last.heading) / t, -4, 4);
    const push = clamp((v - last.v) / t, -12, 9);
    this.last = { v, heading };
    this.roll += (clamp(turn * v * 0.017, -0.2, 0.2) - this.roll) * Math.min(1, dt * 7);
    this.pitch += (clamp(push * 0.02, -0.1, 0.13) - this.pitch) * Math.min(1, dt * 6);
    this.group.position.set(x, y + h, z);
    this.group.rotation.set(this.roll, -heading, -this.pitch);
    this.human.walk(Math.abs(v), dt, h > 0 ? 1 : 0);
  }

  private pose({ x, y, z, v, heading }: Mobile, dt: number, p: Posture) {
    const { group, human } = this;
    this.last = { v, heading };
    this.roll = this.pitch = 0;
    group.position.set(x, y, z);
    if (p.kind === "tiller" || p.kind === "wheel") {
      group.quaternion.copy(p.on.quaternion);
      if (p.kind === "tiller") human.atTiller(p.seat, p.hand, dt);
      else human.atWheel(p.center, p.radius, p.turn, dt);
      return;
    }
    if (p.kind === "climb") {
      group.rotation.set(0, -heading, 0);
      human.climb(p.rung);
      return;
    }
    // The shoulders stay at the surface, and the body hangs below or stretches behind.
    const lies = LIES.still + (LIES.going - LIES.still) * p.goes;
    const back = SHOULDERS * Math.sin(lies) - 0.2;
    const bob = Math.sin(p.strokes * Math.PI * 2) * 0.03 - 0.05;
    group.position.set(x - Math.cos(heading) * back, y - SHOULDERS * Math.cos(lies) + bob, z - Math.sin(heading) * back);
    group.rotation.set(0, -heading, -lies);
    human.swim(p.strokes, p.goes, dt);
  }

  /** A foot touched the ground since the last call. */
  stepped() {
    return this.human.stepped();
  }
}
