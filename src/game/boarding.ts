import * as THREE from "three";
import { clamp, wrapAngle } from "../shared/geometry.ts";
import type { Door } from "../world/life/cars/door.ts";
import type { Posture } from "../world/life/player-on-foot.ts";
import type { Mobile } from "./state.ts";

/** How long each gesture takes, in seconds. */
const LASTS = { open: 0.5, pull: 0.75, sit: 0.8, shut: 0.38, stand: 0.75 };
type Gesture = keyof typeof LASTS;
/** To the door on foot: speed in m/s, and seconds after which one is there whatever happened. */
const WALKS = { pace: 2.8, most: 5 };
/** Beside the open door: this far from the body, in meters. */
const ASIDE = 0.5;

/** What happens around the player's gestures. */
export interface Scene {
  /** The door opens or shuts, with its noise. */
  noise: (shuts: boolean) => void;
  /** The driver is pulled out: from 0, at the wheel, to 1, on the street. None when nobody is inside. */
  driver?: (share: number, seat: THREE.Vector3, aside: THREE.Vector3) => void;
  done: () => void;
}
/** Angle between the front of the car and where the camera looks, in radians. */
const SHOWN = 0.98;
const ease = (k: number) => k * k * (3 - 2 * k);

/** Somebody gets in or out of a car: they walk to the door, open it, sit down and shut it. The car does not move meanwhile. */
export class Boarding {
  private readonly gestures: Gesture[];
  private k = 0;
  private clock = 0;
  private there: boolean;
  private readonly hand = new THREE.Vector3();
  private readonly seat: THREE.Vector3;
  private readonly aside: THREE.Vector3;
  private readonly facesCar = new THREE.Quaternion();
  private readonly facesRoad = new THREE.Quaternion();
  private readonly posture: Extract<Posture, { kind: "board" }>;

  /** `half`: half the length of the car. */
  constructor(
    private readonly car: THREE.Object3D,
    private readonly half: number,
    private readonly door: Door,
    way: "in" | "out",
    private readonly scene: Scene,
    ground: (x: number, z: number) => number,
  ) {
    this.gestures = way === "out" ? ["open", "stand", "shut"] : scene.driver ? ["open", "pull", "sit", "shut"] : ["open", "sit", "shut"];
    this.there = way === "out";
    const { seat, latch } = door.way;
    car.updateWorldMatrix(true, false);
    const inScene = (x: number, y: number, z: number) => car.localToWorld(new THREE.Vector3(x, y, z));
    this.seat = inScene(seat[0], 0, -seat[2]);
    this.aside = inScene(latch - 0.05, 0, -door.edge - ASIDE);
    this.aside.y = ground(this.aside.x, this.aside.z);
    car.getWorldQuaternion(this.facesRoad);
    const { x, z } = new THREE.Vector3(1, 0, 0).applyQuaternion(this.facesRoad);
    this.facesCar.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(z, x) - Math.PI / 2);
    this.posture = { kind: "board", seated: 0, seat: seat[1], hand: null, at: this.aside.clone(), turned: this.facesCar.clone() };
  }

  /** Where the camera looks to show it: from behind and from the side of the door, never through the car. */
  get shownFrom() {
    return SHOWN - this.car.rotation.y;
  }

  /** How the body of the player stands, or nothing while they walk to the car. */
  get pose(): Posture | null {
    return this.there ? this.posture : null;
  }

  /** The player walks to the door by themselves; then `p` follows the gestures. */
  animate(dt: number, p: Mobile, blocked: (x: number, z: number) => [number, number]) {
    if (!this.there) return this.approach(dt, p, blocked);
    const gesture = this.gestures[this.k];
    if (!gesture) return;
    const before = this.clock;
    this.clock += dt / LASTS[gesture];
    const share = clamp(this.clock, 0, 1);
    const { posture, door, scene } = this;
    const taken = this.hand;
    posture.hand = null;
    if (gesture === "open") {
      if (!before) scene.noise(false);
      door.open = ease(share);
      const inside = this.gestures[1] === "stand";
      this.stand(inside ? 1 : 0);
      if (!inside || share < 0.6) posture.hand = door.handle(taken);
    } else if (gesture === "pull") {
      scene.driver?.(share, this.seat, this.aside);
      posture.hand = taken.copy(this.seat).lerp(this.aside, 0.35 + 0.3 * share);
      posture.hand.y += 1.05;
    } else if (gesture === "sit") this.stand(share);
    else if (gesture === "stand") this.stand(1 - share);
    else {
      door.open = 1 - ease(share);
      const seated = this.gestures[1] !== "stand";
      this.stand(seated ? 1 : 0);
      if (share < 0.8) posture.hand = door.handle(taken);
      if (share === 1) scene.noise(true);
    }
    Object.assign(p, { x: posture.at.x, y: posture.at.y, z: posture.at.z, v: 0, h: 0, vh: 0 });
    if (share < 1) return;
    this.clock = 0;
    this.k++;
    if (!this.gestures[this.k]) this.end();
  }

  /** From the street, at 0, to the seat, at 1: one turns one's back to the seat, then the legs follow. */
  private stand(share: number) {
    const { posture } = this;
    posture.seated = share;
    posture.at.lerpVectors(this.aside, this.seat, ease(clamp(share * 1.15, 0, 1)));
    posture.turned.slerpQuaternions(this.facesCar, this.facesRoad, ease(clamp(share * 1.4, 0, 1)));
  }

  private approach(dt: number, p: Mobile, blocked: (x: number, z: number) => [number, number]) {
    this.clock += dt;
    const [dx, dz] = [this.aside.x - p.x, this.aside.z - p.z];
    const left = Math.hypot(dx, dz);
    const step = WALKS.pace * dt;
    if (left <= step || this.clock > WALKS.most) {
      Object.assign(p, { x: this.aside.x, z: this.aside.z, v: 0 });
      this.there = true;
      this.clock = 0;
      return;
    }
    const [gx, gz] = this.around(p);
    const goal = Math.atan2(gz - p.z, gx - p.x);
    p.heading += wrapAngle(goal - p.heading) * Math.min(1, dt * 12);
    const [x, z] = blocked(p.x + Math.cos(goal) * step, p.z + Math.sin(goal) * step);
    Object.assign(p, { x, z, v: WALKS.pace });
  }
  /** Where to walk now: to the door, or first to the closest end of a car that stands in between. */
  private around({ x, y, z }: Mobile): [number, number] {
    const { door, half } = this;
    const at = this.car.worldToLocal(new THREE.Vector3(x, y, z));
    if (at.z < -door.edge - 0.1) return [this.aside.x, this.aside.z];
    const end = (at.x < 0 ? -1 : 1) * (half + 0.5);
    const beyond = Math.abs(at.x) > half + 0.25;
    const goal = this.car.localToWorld(new THREE.Vector3(end, 0, beyond ? -door.edge - 0.6 : Math.max(at.z, door.edge + 0.4)));
    return [goal.x, goal.z];
  }

  private end() {
    this.door.remove();
    this.scene.done();
  }
  /** Something else happens: the car is in one piece again. */
  cancel() {
    if (this.gestures[this.k]) this.door.remove();
    this.k = this.gestures.length;
  }
}
