import type { V2 } from "../../shared/coordinates.ts";
import type { Human } from "./human.ts";
import { type Bumper, type Floor, JOINTS, Ragdoll } from "./ragdoll.ts";

/** How long somebody stays on the ground, in seconds: longer after a hard blow. */
const LIES = { least: 0.7, each: 0.11, most: 3.5 };
/** Out cold, they still wait this long once whoever did it has gone, in seconds. */
const DARES = 4;
/** Someone who ends up under a car drags themselves out of it, at this speed in m/s. */
const DRAGS = 0.7;
/** Hood, roof and trunk of a car, then the flat side of a van or a bus, in meters above the ground. */
const CAR = (along: number) => (along > 0.42 ? 0.74 + (1 - along) * 0.42 : along > -0.62 ? 1.42 : 1.02);
const VAN = () => 2.4;
/** Longer than this, in meters from its middle, a vehicle has no hood to roll over. */
const LONG = 2.6;

/** A vehicle, as somebody who falls meets it. `y`: height of the ground under it. */
export const bumperOf = (box: { x: number; z: number; heading: number; half: number; wide: number; v: number }, y: number): Bumper => ({
  ...box,
  y,
  top: box.half > LONG ? VAN : CAR,
});

/** Somebody who has been knocked down: they fly, roll, lie there for a moment, then get up. */
export class Fall {
  private readonly doll: Ragdoll;
  private left: number;
  private rises = false;
  private belly = false;
  /** Out cold: they lie there, and nobody expects them to get up soon. */
  get lies() {
    return this.out && this.doll.still && !this.rises;
  }
  private readonly out: boolean;

  /** `walks`: velocity of the person before the blow, in m/s; `blow`: speed of what hit them; `out`: seconds they stay down at least, for whoever is knocked out. */
  constructor(
    private readonly human: Human,
    walks: V2,
    blow: number,
    out = 0,
  ) {
    this.doll = new Ragdoll(human.joints(), () => [walks[0], 0, walks[1]]);
    this.left = Math.max(out, Math.min(LIES.most, LIES.least + LIES.each * blow));
    this.out = out > 0;
  }
  private joint(k: number): [number, number, number] {
    const { at } = this.doll;
    return [at[k * 3], at[k * 3 + 1], at[k * 3 + 2]];
  }
  /** Where the body is, for the others. */
  get at(): V2 {
    const [x, , z] = this.joint(JOINTS.pelvis);
    return [x, z];
  }

  /** Returns true once the person is back on their feet. `watched`: whoever knocked them out is still there, and they do not dare. */
  animate(dt: number, floor: Floor, bumpers: Bumper[], watched = false): boolean {
    const { human, doll } = this;
    if (this.rises) return human.getUp(dt, this.belly);
    doll.step(dt, floor, bumpers);
    const [x, z] = this.at;
    human.group.position.set(x, floor.ground(x, z), z);
    if (doll.still && !(watched && this.out && this.left < DARES)) this.left -= dt;
    const out = this.left <= 0 ? this.wayOut(bumpers) : null;
    if (out) doll.drag(out[0] * DRAGS * dt, out[1] * DRAGS * dt);
    else if (this.left <= 0) {
      this.rises = true;
      this.belly = doll.front()[1] < 0;
      human.group.rotation.y = -this.facing();
    }
    human.collapse(doll.at);
    return false;
  }
  /** Toward the closest side of the vehicle above, if there is one. */
  private wayOut(bumpers: Bumper[]): V2 | null {
    const [x, z] = this.at;
    for (const b of bumpers) {
      const [c, s] = [Math.cos(b.heading), Math.sin(b.heading)];
      const [along, across] = [(x - b.x) * c + (z - b.z) * s, (z - b.z) * c - (x - b.x) * s];
      if (Math.abs(along) > b.half + 0.3 || Math.abs(across) > b.wide + 0.5) continue;
      const side = Math.sign(across) || 1;
      return [-s * side, c * side];
    }
    return null;
  }
  /** Lying on the belly, one gets up toward the head; on the back, toward the feet. */
  private facing() {
    const [head, left, right] = [JOINTS.head, JOINTS.leftFoot, JOINTS.rightFoot].map((k) => this.joint(k));
    const along = Math.atan2(head[2] - (left[2] + right[2]) / 2, head[0] - (left[0] + right[0]) / 2);
    return this.doll.front()[1] < 0 ? along : along + Math.PI;
  }
}
