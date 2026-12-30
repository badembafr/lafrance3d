import * as THREE from "three";
import { MapControls } from "three/addons/controls/MapControls.js";
import { clamp, wrapAngle } from "../shared/geometry.ts";
import type { Driver } from "./car-driving.ts";
import type { Controls } from "./controls.ts";
import type { Terrain } from "./riding.ts";
import { brokenFields } from "./soundness.ts";
import { type Cyclist, lean, type Mobile, type Mode } from "./state.ts";

/** Animated move between the sky and the street. */
interface Flight {
  t: number;
  duration: number;
  position: THREE.Vector3;
  orientation: THREE.Quaternion;
  fov: number;
  mount: boolean;
  arrival: THREE.Vector3;
}
/** Where to put the camera relative to the player, before the mouse turns it. */
interface Framing {
  /** Turn away from the player's back. */
  aside: number;
  standoff: number;
  height: number;
  /** Aimed point: height above the ground and distance ahead of the player. */
  aimH: number;
  advance: number;
  /** Offset above the right shoulder. */
  shoulder: number;
  fromBehind: boolean;
}

const smooth = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
/** Angles and distances tried when foliage or a car blocks the view. */
const RESCUE = [
  [0, 3],
  [0, 2.3],
  [0.4, 2.6],
  [-0.4, 2.6],
  [0.85, 2.5],
  [-0.85, 2.5],
  [0, 1.6],
];

/** Nearest thing drawn, in meters: a steering wheel is much closer than a street. */
const NEAR = { outside: 0.25, inside: 0.1 };

/** Shoulder camera in the street, aerial view handled like a map, and the flight between the two. */
export class GameCamera {
  readonly orbit: MapControls;
  /** On foot, but carried or swimming: the shot that shows the tram, the boat or the water; nothing for the usual one. */
  shot: Partial<Framing> | null = null;
  /** Direction of the look on foot, independent of the body. */
  yaw = 0;
  /** The player looks behind, as long as they ask for it. */
  behind = false;
  /** Driver's eye when the player looks from inside the car. */
  seat: THREE.Object3D | null = null;
  /** Height of the car: the camera looks over it. */
  tall = 1.3;
  private flight: Flight | null = null;
  private placed = false;
  private fov = 52;
  private bodyRoll = 0;
  /** Direction of the camera behind the car: it catches up with a slight delay. */
  private chase = 0;
  private shifted = 0;
  /** Steepest view from above that the ceiling allows, in radians. */
  private highest = Math.PI / 2;
  /** Share of the wanted distance that walls leave free. */
  private room = 1;
  private readonly framing: Framing = { aside: 0, standoff: 5, height: 2, aimH: 1, advance: 3, shoulder: 0, fromBehind: true };
  private readonly center = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly proceed = new THREE.Vector3();
  private readonly flightEnd = new THREE.Vector3();
  private readonly orientation = new THREE.Quaternion();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    canvas: HTMLCanvasElement,
    private readonly terrain: Terrain,
    private readonly controls: () => Controls,
    /** Foliage or a vehicle would hide the view from this point. */
    private readonly hinders: (x: number, y: number, z: number) => boolean,
  ) {
    // As on a map: drag to move, right-click to turn, wheel to zoom toward the cursor.
    const o = new MapControls(camera, canvas);
    this.orbit = Object.assign(o, {
      enableDamping: true,
      dampingFactor: 0.12,
      maxPolarAngle: 1.42,
      minDistance: 14,
      maxDistance: 1100,
      zoomToCursor: true,
    });
  }

  /** Turns slowly around the district until the player touches the view. */
  drift(yes: boolean) {
    this.orbit.autoRotate = yes;
    this.orbit.autoRotateSpeed = 0.45;
    if (yes) this.orbit.addEventListener("start", () => this.drift(false));
  }

  get flying() {
    return this.flight !== null;
  }
  private get flyoverFov() {
    return this.camera.aspect < 1 ? 66 : 50;
  }

  /** Frames the district when it loads. */
  hover(target: THREE.Vector3, standoff: THREE.Vector3) {
    this.orbit.target.copy(target);
    this.camera.position.copy(target).add(standoff);
  }

  /** Changes mode; `animate`: flies from one view to the other instead of jumping. */
  change(previous: Mode, mode: Mode, player: Mobile, animate: boolean) {
    const { camera, orbit } = this;
    const departure = { position: camera.position.clone(), orientation: camera.quaternion.clone(), fov: camera.fov };
    const mount = mode === "flyover";
    orbit.enabled = mount;
    if (previous !== mode) orbit.autoRotate = false;
    if (mount) {
      camera.fov = this.flyoverFov;
      camera.updateProjectionMatrix();
      orbit.target.set(player.x, player.y + 2, player.z);
      camera.position.set(player.x - Math.cos(player.heading) * 60, player.y + 45, player.z - Math.sin(player.heading) * 60);
    }
    this.yaw = player.heading;
    this.flight = null;
    if (!animate || mount === (previous === "flyover")) return;
    this.flight = { t: 0, duration: mount ? 1.9 : 2.7, ...departure, mount, arrival: camera.position.clone() };
    if (mount) orbit.enabled = false;
  }

  /** The player has just been moved: the camera joins them without sliding across the city. */
  hop() {
    this.placed = false;
  }

  reframe(l: number, h: number, mode: Mode) {
    this.camera.aspect = l / h;
    if (mode === "flyover") this.camera.fov = this.flyoverFov;
    this.camera.updateProjectionMatrix();
  }

  advance(dt: number, mode: Mode, player: Mobile, time: number, tourStart: number) {
    this.move(dt, mode, player, time, tourStart);
    if (this.isSound()) return;
    // Whatever broke is forgotten, and the view starts again behind the player: a gray screen must never last.
    console.warn(
      `The camera was lost: ${mode}, seen from ${this.seat ? "the seat" : "behind"}, aspect ${this.camera.aspect}, view ${brokenFields(this)}`,
    );
    const { look } = this.controls();
    look.dx = Number.isFinite(look.dx) ? look.dx : 0;
    look.dy = Number.isFinite(look.dy) ? look.dy : 0;
    if (!Number.isFinite(this.camera.aspect) || !this.camera.aspect) this.camera.aspect = innerWidth / innerHeight || 1;
    this.flight = null;
    this.placed = false;
    Object.assign(this, { fov: 52, bodyRoll: 0, chase: player.heading, shifted: 0, highest: Math.PI / 2, room: 1, shaken: 0 });
    if (mode === "foot" && !Number.isFinite(this.yaw)) this.yaw = player.heading;
    this.camera.fov = 52;
    this.center.set(player.x, player.y, player.z);
    for (const key of ["aside", "standoff", "height", "aimH", "advance", "shoulder"] as const)
      if (!Number.isFinite(this.framing[key])) this.framing[key] = 1;
    this.move(dt, mode, player, time, tourStart);
    this.camera.updateProjectionMatrix();
  }

  private isSound() {
    const { position: p, quaternion: q, fov, aspect, projectionMatrix } = this.camera;
    const [wide, , , , , high] = projectionMatrix.elements;
    return Number.isFinite(wide + high + p.x + p.y + p.z + q.x + q.y + q.z + q.w + fov) && aspect > 0 && Number.isFinite(aspect);
  }

  private move(dt: number, mode: Mode, player: Mobile, time: number, tourStart: number) {
    if (mode !== "flyover") return this.follow(dt, mode, player, time, tourStart);
    this.placed = false;
    if (!this.flight) {
      this.keyboardFlyover(dt);
      this.orbit.update(dt);
      return;
    }
    this.camera.position.copy(this.flight.arrival);
    this.camera.lookAt(this.orbit.target);
    this.fly(dt);
    if (this.flight) return;
    this.camera.position.copy(this.flightEnd);
    this.orbit.enabled = true;
  }

  /** The arrow keys slide the view over the city, faster when it is higher; the turn keys rotate it. */
  private keyboardFlyover(dt: number) {
    const { camera, orbit, terrain } = this;
    const k = this.controls().read();
    if (k.advance || k.brake || k.turn || k.pivot) this.orbit.autoRotate = false;
    const toward = new THREE.Vector3().subVectors(orbit.target, camera.position);
    const pace = (toward.length() * 0.7 + 12) * (k.fast ? 2.2 : 1) * dt;
    toward.setY(0).normalize();
    const ahead = (k.advance - k.brake) * pace;
    const side = k.turn * pace;
    const stride = new THREE.Vector3(toward.x * ahead - toward.z * side, 0, toward.z * ahead + toward.x * side);
    const [x, z] = terrain.limits.hold(orbit.target.x + stride.x, orbit.target.z + stride.z);
    stride.set(x - orbit.target.x, 0, z - orbit.target.z);
    orbit.target.add(stride);
    camera.position.add(stride);
    if (!k.pivot) return;
    const around = camera.position
      .clone()
      .sub(orbit.target)
      .applyAxisAngle(camera.up, k.pivot * dt * 1.3);
    camera.position.copy(orbit.target).add(around);
  }

  /** Leaving a street, the camera goes up first; arriving, it comes straight down: no building is crossed. */
  private fly(dt: number) {
    const { flight, camera } = this;
    if (!flight) return;
    flight.t = Math.min(1, flight.t + dt / flight.duration);
    const early = smooth(clamp(flight.t * 1.3, 0, 1));
    const late = smooth(clamp((flight.t - 0.23) / 0.77, 0, 1));
    const [plan, top] = flight.mount ? [late, early] : [early, late];
    this.flightEnd.copy(camera.position);
    this.orientation.copy(camera.quaternion);
    const { position: p } = flight;
    camera.position.set(p.x + (this.flightEnd.x - p.x) * plan, p.y + (this.flightEnd.y - p.y) * top, p.z + (this.flightEnd.z - p.z) * plan);
    camera.quaternion.slerpQuaternions(flight.orientation, this.orientation, flight.mount ? early : late);
    camera.fov = flight.fov + ((flight.mount ? this.flyoverFov : this.fov) - flight.fov) * late;
    camera.updateProjectionMatrix();
    if (flight.t >= 1) this.flight = null;
  }

  /** The player on foot has just been hit: from 1 to 0. */
  shaken = 0;
  /** Shoulder camera, low and close: it backs off and widens with speed, leans in bends and shakes a little on tarmac. */
  private follow(dt: number, mode: Mode, player: Mobile, time: number, tourStart: number) {
    if (mode === "car" && this.seat && !this.flight) return this.lookFrom(this.seat, dt, player, time);
    this.setNear(NEAR.outside);
    const { camera, terrain } = this;
    const onFoot = mode === "foot";
    const inCar = mode === "car";
    const pace = clamp(player.v / (inCar ? 26 : 8), 0, 1.2);
    const smoothed = (speed: number) => (this.placed ? Math.min(1, dt * speed) : 1);
    if (!onFoot) {
      // Looks where the car goes rather than where it points: a slide shows its flank.
      const { drift = 0 } = player as Partial<Driver>;
      const toward = player.heading + (inCar && player.v > 3 ? clamp(Math.atan2(drift, player.v) * 0.6, -0.7, 0.7) : 0);
      this.chase = wrapAngle(this.chase + wrapAngle(toward - this.chase) * (this.placed ? 1 - Math.exp(-dt * 6.5) : 1));
    }
    this.glide(this.frame(mode, player, pace, time, tourStart, dt), smoothed);
    const c = this.framing;
    const { look } = this.controls();
    const face = onFoot ? this.yaw : player.heading;

    // The view turns around the player at once, in both directions; the player only drags its center along.
    const turned = this.behind ? Math.PI : 0;
    const angle = (onFoot ? this.yaw : this.chase) + Math.PI + c.aside + (onFoot ? 0 : look.dx) + turned;
    const arm = Math.hypot(c.standoff, c.height - c.aimH);
    // Under a ceiling the view does not climb above the player: it stays behind, at a distance.
    const over = (terrain.ceiling?.(player.x, player.z) ?? Infinity) - 0.35 - this.center.y - c.aimH;
    this.highest += (Math.asin(clamp(over / arm, 0, 1)) - this.highest) * smoothed(5);
    const tilt = clamp(Math.atan2(c.height - c.aimH, c.standoff) + look.dy, -0.14, Math.min(1.35, this.highest));
    const wanted = arm * Math.cos(tilt);

    // The shoulder tightens along a wall, then the camera moves closer if a wall is behind.
    const side = [Math.sin(angle), -Math.cos(angle)];
    const wide = c.shoulder + 0.5;
    const place = terrain.walls.distance([player.x, player.z], [player.x + side[0] * wide, player.z + side[1] * wide]) * wide;
    this.shifted += (clamp(place - 0.45, 0, c.shoulder) - this.shifted) * smoothed(3);
    const far = wanted + 0.6;
    const isFree = terrain.walls.distance([player.x, player.z], [player.x + Math.cos(angle) * far, player.z + Math.sin(angle) * far]);
    const room = Math.max(Math.min(1.1, wanted), Math.min(wanted, isFree * far - 0.6)) / wanted;
    this.room += (room - this.room) * smoothed(room < this.room ? 18 : 3.5);

    this.proceed.set(player.x, player.y, player.z);
    this.center.lerp(this.proceed, this.placed ? 1 - Math.exp(-dt * (inCar ? 13 : 9)) : 1);
    const { center } = this;
    const x = center.x + Math.cos(angle) * wanted * this.room + side[0] * this.shifted;
    const z = center.z + Math.sin(angle) * wanted * this.room + side[1] * this.shifted;
    const y = center.y + c.aimH + arm * Math.sin(tilt) * (0.4 + 0.6 * this.room);
    camera.position.set(x, Math.min((terrain.ceiling?.(x, z) ?? Infinity) - 0.2, Math.max(terrain.ground(x, z) + 0.32, y)), z);
    // Straight ahead, the view aims in front of the player; from the side, at the player.
    const advance = this.behind ? 0 : c.advance * Math.max(0, Math.cos(onFoot ? 0 : look.dx + c.aside)) * Math.cos(tilt);
    this.target.set(
      center.x + Math.cos(face) * advance + side[0] * this.shifted * 0.7,
      center.y + c.aimH + player.h * 0.5,
      center.z + Math.sin(face) * advance + side[1] * this.shifted * 0.7,
    );

    const onBike = c.fromBehind && !onFoot && !inCar;
    const fov = (camera.aspect < 1 ? 64 : 54) + (onBike ? 11 * pace : inCar ? 15 * pace : 0);
    const tilted = onBike ? clamp(lean(player.v, (player as Cyclist).steering), -0.45, 0.45) * 0.42 : 0;
    this.fov += (fov - this.fov) * smoothed(2.5);
    this.bodyRoll += (tilted - this.bodyRoll) * smoothed(4);
    this.placed = true;
    if (Math.abs(camera.fov - this.fov) > 0.02) {
      camera.fov = this.fov;
      camera.updateProjectionMatrix();
    }
    this.shaken *= Math.exp(-dt * 6);
    const shake = this.shaken * 0.05 + (onFoot ? 0 : pace * 0.0042 + (inCar ? Math.min(0.09, (player as Driver).impact * 0.008) : 0));
    camera.position.y += shake * (Math.sin(time * 31) + 0.6 * Math.sin(time * 47.3 + 1));
    camera.up.set(-Math.sin(angle + Math.PI) * Math.sin(this.bodyRoll), Math.cos(this.bodyRoll), Math.cos(angle + Math.PI) * Math.sin(this.bodyRoll));
    camera.lookAt(this.target);
    camera.up.set(0, 1, 0);
    this.fly(dt);
  }

  /** Everything but the look changes gradually: a new shot or an obstacle never makes the view jump. */
  private glide(goal: Framing, smoothed: (speed: number) => number) {
    const { framing } = this;
    const k = smoothed(5);
    for (const key of ["aside", "standoff", "height", "aimH", "advance", "shoulder"] as const) framing[key] += (goal[key] - framing[key]) * k;
    framing.fromBehind = goal.fromBehind;
  }

  /** Driver's view: the head is fixed to the car, the mouse or the finger turns it. */
  private lookFrom(seat: THREE.Object3D, dt: number, player: Mobile, time: number) {
    const { camera } = this;
    const { look, lookingManually, lastLook } = this.controls();
    look.dx = clamp(look.dx, -2.6, 2.6);
    if (time - lastLook > 1.6 && !lookingManually && Math.abs(player.v) > 1) {
      look.dx *= Math.exp(-dt * 2.2);
      look.dy *= Math.exp(-dt * 1.6);
    }
    seat.updateWorldMatrix(true, false);
    camera.position.setFromMatrixPosition(seat.matrixWorld);
    camera.quaternion.setFromRotationMatrix(seat.matrixWorld);
    // The head resists what the car does: it leans out of the turn and nods under braking.
    const { bodyRoll, pitch, impact, v } = player as Driver;
    camera.translateX(bodyRoll * 0.5);
    camera.translateY(Math.sin(time * 34) * Math.min(0.012, impact * 0.002));
    camera.rotateY(-look.dx + (this.behind ? Math.PI : 0));
    camera.rotateX(-look.dy * 0.8 - 0.05 + pitch * 0.35);
    camera.rotateZ(-bodyRoll * 0.45);
    camera.fov = this.fov = (camera.aspect < 1 ? 80 : 60) + 7 * clamp(Math.abs(v) / 45, 0, 1);
    this.setNear(NEAR.inside);
    camera.updateProjectionMatrix();
    this.placed = false;
  }

  private setNear(near: number) {
    if (this.camera.near === near) return;
    this.camera.near = near;
    this.camera.updateProjectionMatrix();
  }

  private frame(mode: Mode, player: Mobile, pace: number, time: number, tourStart: number, dt: number): Framing {
    const { look, lookingManually, lastLook } = this.controls();
    const onFoot = mode === "foot";
    if (onFoot) this.lookOnFoot(player, time, dt);
    const back = (onFoot ? this.yaw : player.heading) + Math.PI + (onFoot ? 0 : look.dx);
    let c: Framing = onFoot
      ? { aside: 0, standoff: 3, height: 1.86, aimH: 1.38, advance: 1.4, shoulder: 0.42, fromBehind: true }
      : { aside: 0, standoff: 3.75 + pace * 0.6, height: 2.04, aimH: 1.18, advance: 3.1, shoulder: 0.46, fromBehind: true };
    // Pulling throws the camera back, braking brings it closer.
    if (mode === "car")
      c = {
        ...c,
        standoff: 5.3 + pace * 0.7 + (player as Driver).pitch * 14,
        height: this.tall + 0.46,
        aimH: this.tall - 0.4,
        advance: 4.2,
        shoulder: 0,
      };
    // After a moment without the mouse, the view goes back behind the player.
    if (!onFoot && time - lastLook > 1.8 && !lookingManually && Math.abs(player.v) > 1) {
      look.dx = wrapAngle(look.dx) * Math.exp(-dt * 2.4);
      look.dy *= Math.exp(-dt * 2);
    }
    if (this.shot) c = { ...c, shoulder: 0, ...this.shot };
    if (mode === "tour" && time - lastLook > 4) c = this.tourShot(c, Math.floor((time - tourStart) / 9) % 5);

    const obstructed = (angle: number, standoff: number) =>
      this.hinders(player.x + Math.cos(angle) * standoff, player.y + c.height, player.z + Math.sin(angle) * standoff);
    if (mode !== "car" && !this.shot && obstructed(back + c.aside, c.standoff)) {
      const wayout = RESCUE.find(([gap, standoff]) => !obstructed(back + gap, standoff));
      if (wayout) c = { ...c, aside: wayout[0], standoff: wayout[1], height: wayout[1] > 2.9 ? 1.95 : 1.65, advance: 1.8, shoulder: 0 };
    }
    if (this.camera.aspect < 1) {
      c.standoff *= 1.15;
      c.height += 0.12;
    }
    return c;
  }

  /** On foot, the mouse turns freely around the character. With the keyboard alone, the view slowly moves back behind them. */
  private lookOnFoot(player: Mobile, time: number, dt: number) {
    const { look, lookingManually, lastLook, captured } = this.controls();
    this.yaw += look.dx;
    look.dx = 0;
    const gap = wrapAngle(player.heading - this.yaw);
    const alone = !captured && !lookingManually && time - lastLook > 1.2;
    if (alone && player.v > 0.6 && Math.abs(gap) < 2.3) this.yaw += gap * Math.min(1, dt * 0.6);
  }

  /** The guided tour changes shot every nine seconds. */
  private tourShot(c: Framing, plan: number): Framing {
    if (plan === 2) return { ...c, aside: 1.15, standoff: 4.2, height: 1.05, advance: 0.8, fromBehind: false, shoulder: 0 };
    if (plan === 3) return { ...c, aside: Math.PI - 0.45, standoff: 4.6, height: 1.3, advance: -0.2, fromBehind: false, shoulder: 0 };
    if (plan === 4) return { ...c, standoff: 8, height: 5, advance: 5, aimH: 1, shoulder: 0 };
    return c;
  }
}
