import type * as THREE from "three";
import type { Mobile } from "../../game/state.ts";
import { clamp, wrapAngle } from "../../shared/geometry.ts";
import { Fall } from "./falls.ts";
import { Human, PLAYER, type Sparring } from "./human.ts";
import type { Floor } from "./ragdoll.ts";

/** What the body does when it does not walk. `on`: the boat that carries it. */
export type Posture =
  | { kind: "tiller"; seat: number; hand: THREE.Vector3; on: THREE.Object3D }
  | { kind: "wheel"; center: THREE.Vector3; radius: number; turn: number; on: THREE.Object3D }
  | { kind: "swim"; strokes: number; goes: number }
  | { kind: "climb"; rung: number }
  | { kind: "board"; seated: number; seat: number; hand: THREE.Vector3 | null; at: THREE.Vector3; turned: THREE.Quaternion };
/** Height of the shoulders, which stay at the surface; how much the body lies down, on the spot then at full speed. */
const SHOULDERS = 1.4;
const LIES = { still: 0.3, going: 1.2 };

/** The player on foot: a cap, a tracksuit, and a body that leans when it starts, stops or turns while running. */
export class PlayerOnFoot {
  private readonly human = new Human(PLAYER);
  readonly group = this.human.group;
  private last = { v: 0, heading: 0 };
  private roll = 0;
  private pitch = 0;

  constructor() {
    this.group.rotation.order = "YXZ";
  }

  private down: Fall | null = null;
  /** Knocked down, at this velocity in m/s: nothing else happens until they are back on their feet. */
  fall(vx: number, vz: number) {
    this.group.rotation.set(0, this.group.rotation.y, 0);
    this.down = new Fall(this.human, [vx, vz], 5);
  }
  get fallen() {
    return this.down !== null;
  }
  /** The body rolls, lies there and gets up; the player follows it. */
  tumble(m: Mobile, dt: number, floor: Floor) {
    const up = this.down?.animate(dt, floor, []);
    const { x, y, z } = this.group.position;
    Object.assign(m, { x, y, z, v: 0, h: 0, vh: 0, heading: -this.group.rotation.y });
    if (up !== false) this.stands();
  }
  stands() {
    this.down = null;
  }

  /** `fights`: fists up, over the legs that go on. */
  place(m: Mobile, dt: number, posture: Posture | null = null, fights: Sparring | null = null) {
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
    if (fights) this.human.spar(fights);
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
    if (p.kind === "board") {
      group.position.copy(p.at);
      group.quaternion.copy(p.turned);
      group.updateMatrixWorld(true);
      human.board(p.seated, p.seat, { left: p.hand ? group.worldToLocal(p.hand.clone()) : undefined });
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
