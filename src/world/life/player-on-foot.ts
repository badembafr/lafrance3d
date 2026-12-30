import type * as THREE from "three";
import { gripOf } from "../../game/riding.ts";
import type { Mobile } from "../../game/state.ts";
import { clamp, wrapAngle } from "../../shared/geometry.ts";
import { Fall } from "./falls.ts";
import { type Grip, Human, PLAYER, type Sparring } from "./human.ts";
import type { Floor } from "./ragdoll.ts";

/** What the body does when it does not walk. `on`: the boat that carries it. */
export type Posture =
  | { kind: "tiller"; seat: number; hand: THREE.Vector3; on: THREE.Object3D }
  | { kind: "wheel"; center: THREE.Vector3; radius: number; turn: number; on: THREE.Object3D }
  | { kind: "swim"; strokes: number; goes: number }
  | { kind: "climb"; rung: number }
  | { kind: "scale"; grip: Grip; feet: number }
  | { kind: "board"; seated: number; seat: number; hand: THREE.Vector3 | null; right?: THREE.Vector3; at: THREE.Vector3; turned: THREE.Quaternion };
/** A jump: seconds of the take already gone when the feet leave the ground, how fast it plays, how long before the ground the body gets ready for it, how fast it stands up again, and until which moment of that take, standing or already leaving. */
const JUMP = { from: 0.12, pace: 0.8, ready: 0.12, rises: 1.6, bends: 0.95, leaves: 0.22 };

/** The player on foot: a cap, a tracksuit, and a body that leans when it starts, stops or turns while running. */
export class PlayerOnFoot {
  private readonly human = new Human(PLAYER);
  readonly group = this.human.group;
  private last = { v: 0, heading: 0 };
  private roll = 0;
  private pitch = 0;
  /** Seconds since the feet left the ground, and since they are about to come back. */
  private air = 0;
  private lands = Number.POSITIVE_INFINITY;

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
    const grip = gripOf(m);
    if (grip) {
      this.human.clamber(grip, dt);
      this.lands = 0.1;
    } else if (!this.jumps(m, dt)) {
      this.human.walk(Math.abs(v), dt);
      if (fights) this.human.spar(fights, dt);
    }
  }
  /** In the air, then knees that bend. Returns false once the legs can walk again. */
  private jumps({ h, vh, v }: Mobile, dt: number) {
    if (h > 0 && (vh > 0 || h > -vh * JUMP.ready)) {
      this.air += dt;
      this.lands = 0;
      this.human.perform("takeoff", JUMP.from + this.air * JUMP.pace, dt);
      return true;
    }
    this.air = 0;
    this.lands += dt * JUMP.rises;
    if (h <= 0 && this.lands > (Math.abs(v) > 0.5 ? JUMP.leaves : JUMP.bends)) return false;
    this.human.perform("landing", this.lands, dt, h <= 0);
    return true;
  }

  private hoisted = false;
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
      human.board(p.seated, p.seat, {
        left: p.hand ? group.worldToLocal(p.hand.clone()) : undefined,
        right: p.right && group.worldToLocal(p.right.clone()),
      });
      return;
    }
    if (p.kind === "climb") {
      group.rotation.set(0, -heading, 0);
      human.climb(p.rung);
      return;
    }
    group.rotation.set(0, -heading, 0);
    this.lands = Number.POSITIVE_INFINITY;
    if (p.kind === "scale") {
      if (!this.hoisted) human.sinks(y - p.feet);
      this.hoisted = true;
      group.position.y = p.feet;
      human.clamber(p.grip, dt);
      return;
    }
    this.hoisted = false;
    group.position.y = y + Math.sin(p.strokes * Math.PI * 2) * 0.03 - 0.03;
    human.swim(p.strokes, p.goes, dt);
  }

  /** A foot touched the ground since the last call. */
  stepped() {
    return this.human.stepped();
  }
}
