import * as THREE from "three";
import type { Zone } from "../data/zone.ts";
import { type Box, touch } from "../shared/boxes.ts";
import { type Frame, inFrame, type V2 } from "../shared/coordinates.ts";
import { clamp, d2, wrapAngle } from "../shared/geometry.ts";
import { type Shape, TINTS, type TrafficCar, trafficCar } from "../world/life/cars/traffic-cars.ts";
import type { Tramset } from "../world/life/tram.ts";
import type { Light } from "../world/street/street.ts";
import { Bike, shadow, underside } from "./bike.ts";
import { Itinerary } from "./itinerary.ts";
import type { Obstacles } from "./obstacles.ts";
import type { Circle } from "./riding.ts";
import { lean, SEEDS } from "./state.ts";

/** What drives by, with its color when it matters: no two of them look the same. */
const FLEET: (Shape & { tint?: number })[] = [
  { kind: "sedan" },
  { kind: "hatchback", long: 0.88, tall: 1.03, wide: 0.95, tint: 0x9db7b0 },
  { kind: "van", tint: 0xecedea },
  { kind: "estate", tall: 1.17, wide: 1.05, wheels: 1.1, tint: 0x33373c },
  { kind: "hatchback" },
  { kind: "estate", extra: "taxi", tint: 0x16181b },
  { kind: "van", extra: "truck", tint: 0x2d4a72 },
  { kind: "hatchback", tall: 1.1, wide: 1.04, wheels: 1.12, tint: 0xb5562c },
  { kind: "sedan", long: 1.05, tall: 0.98, tint: 0x5a5f65 },
  { kind: "van", long: 0.86, tall: 0.86, wide: 0.94, wheels: 0.92, tint: 0xd8c25a },
];
const FLEET_SIZE = { phone: 5, computer: FLEET.length };
/** Meters of street per moving car: more of them would only make a traffic jam. */
const METERS_PER_CAR = 140;
const CYCLISTS: [string, number][] = [
  ["man2", 0x2d4a78],
  ["woman3", 0x8c2f2a],
];
/** Cruising speed in town, in m/s, comfortable braking in m/s², and gap kept when stopped, in meters. */
const CRUISE = 9;
const BRAKING = 3;
const GAP = 1.7;
/** Distance checked along the way, in meters, and between two checks. */
const SIGHT = 19;
const CHECK = 1.2;
/** Seconds behind an obstacle before driving around it, backing up, then leaving for another street out of sight. */
const PATIENCE = { around: 1.6, back: 7, leave: 11 };
/** Sideways, in meters: to pass a stopped obstacle, the closest first. */
const DETOURS = [-1.6, 1.6, -2.4, 2.4, -3.1, 3.1];
/** Sideways meters per meter driven. */
const SWERVE = 0.32;

export interface DrivingCar {
  itinerary: Itinerary;
  model: TrafficCar;
  object: THREE.Group;
  shadow: THREE.Object3D;
  /** Distance along the itinerary, in meters. */
  d: number;
  v: number;
  lights: { s: number; light: Light }[];
  /** Distance beside the itinerary, to the right, and the one aimed at to pass an obstacle. */
  side: number;
  aim: number;
  /** Time spent unable to drive, and still to spend backing up. */
  stuck: number;
  back: number;
}
export interface RidingCyclist {
  itinerary: Itinerary;
  bike: Bike;
  shadow: THREE.Object3D;
  d: number;
  v: number;
  steering: number;
  side: number;
  aim: number;
  stuck: number;
}
/** Everything vehicles need to drive without hitting anything. */
export interface Street {
  zone: Zone;
  walls: Obstacles;
  ground: (x: number, z: number) => number;
  lights: Light[];
  /** 0: green, 1: orange, 2: red. */
  lightColor: (light: Light, time: number) => 0 | 1 | 2;
  tramsets: () => Tramset[];
  pedestrians: () => Iterable<THREE.Vector3>;
  /** Space taken by the player, whatever they drive. */
  player: () => Box;
  /** 0 on the sidewalk, 1 on the carriageway. */
  road: (x: number, z: number) => number;
}

/** Cars and bikes moving in the real streets, each on its own itinerary. */
export class Traffic {
  readonly cars: DrivingCar[] = [];
  readonly cyclists: RidingCyclist[] = [];
  private readonly boxes = new Map<DrivingCar, Box>();
  private readonly others: Box[] = [];
  private readonly gaze = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    private readonly street: Street,
    mobile: boolean,
  ) {
    const { zone, walls } = street;
    const around = (angle: number, part: number): V2 => onEllipse(zone.frame, angle, part);
    const streets = zone.roads.filter((r) => r.level === 0 && r.name).reduce((sum, r) => sum + inside(r.pts, zone.frame), 0);
    const count = clamp(Math.round(streets / METERS_PER_CAR), 3, FLEET_SIZE[mobile ? "phone" : "computer"]);
    FLEET.slice(0, count).forEach((shape, i) => {
      const options = { seed: SEEDS.cars + i * 31, length: 3000, bike: false, margin: 6, departure: around(i * 2.1, 0.5) };
      const itinerary = new Itinerary(zone, walls, options);
      if (itinerary.length <= 30) return;
      const model = trafficCar(shape, shape.tint ?? TINTS[(i * 5 + 3) % TINTS.length], mobile);
      const underBody = underside(model.design.dimensions.length, 1.8);
      scene.add(model.group, underBody);
      const lights = lightsOn(itinerary, street.lights);
      const car = { itinerary, model, object: model.group, shadow: underBody, d: 10, v: 6, lights, side: 0, aim: 0, stuck: 0, back: 0 };
      this.boxes.set(car, this.boxOf(car, 10, 0));
      // Nobody starts inside somebody else.
      for (let d = 10 + i * 9; d < itinerary.length - 12; d += 7) if (this.settle(car, d)) break;
      this.cars.push(car);
    });
    CYCLISTS.slice(0, mobile ? 1 : 2).forEach(([who, color], i) => {
      const options = { seed: SEEDS.cyclists + i * 57, length: 3600, bike: true, margin: 10, departure: around(1 + i * 3, 0.6) };
      const itinerary = new Itinerary(zone, walls, options);
      if (itinerary.length <= 30) return;
      const bike = new Bike(who, color, false);
      const underBike = shadow(2.1, 0.75, 0.55);
      bike.group.rotation.order = "YZX";
      scene.add(bike.group, underBike);
      this.cyclists.push({ itinerary, bike, shadow: underBike, d: 12 + i * 40, v: 4, steering: 0, side: 0, aim: 0, stuck: 0 });
    });
  }

  /** Space taken by vehicles and trams, as circles. */
  *circles(): Generator<Circle> {
    for (const { object, model } of this.cars) {
      const end = model.design.dimensions.length / 2 - 0.95;
      for (const k of [-end, 0, end]) yield [...along(object, k), 0.95];
    }
    for (const { bike } of this.cyclists) yield [bike.group.position.x, bike.group.position.z, 0.45];
    for (const tramset of this.street.tramsets()) {
      for (const module of tramset.modules) if (module.visible) for (const k of [-2.2, 0, 2.2]) yield [...along(module, k), 1.45];
    }
  }

  /** Cars and trams, with their speed. */
  *vehicles(): Generator<Box & { v: number }> {
    for (const [car, box] of this.boxes) yield { ...box, v: car.back > 0 ? 0 : car.v };
    for (const t of this.street.tramsets()) for (const m of t.modules) if (m.visible) yield { ...tramBox(m), v: t.v };
  }

  advance(dt: number, time: number, camera: THREE.Camera) {
    const { others, street } = this;
    others.length = 0;
    others.push(street.player());
    for (const q of street.pedestrians()) others.push({ x: q.x, z: q.z, heading: 0, half: 0.35, wide: 0.35 });
    for (const t of street.tramsets()) for (const m of t.modules) if (m.visible) others.push(tramBox(m));
    for (const c of this.cyclists)
      others.push({ x: c.bike.group.position.x, z: c.bike.group.position.z, heading: -c.bike.group.rotation.y, half: 0.95, wide: 0.35 });
    for (const v of this.cars) this.rollOn(v, dt, time, camera);
    for (const c of this.cyclists) this.pedal(c, dt, camera.position);
  }

  /** A vehicle right against the lens would block the view: it fades out. */
  display(camera: THREE.Vector3, everything: boolean) {
    const far = (o: THREE.Object3D, d: number) => everything || Math.hypot(o.position.x - camera.x, o.position.z - camera.z) > d;
    for (const v of this.cars) v.object.visible = v.shadow.visible = far(v.object, 2.9);
    for (const c of this.cyclists) c.bike.group.visible = c.shadow.visible = far(c.bike.group, 2.2);
  }

  /** Where a car would be at a distance along its itinerary, `side` meters to the right of it. */
  private boxOf(v: DrivingCar, d: number, side: number): Box {
    const p = v.itinerary.en(d);
    return {
      x: p.x - Math.sin(p.heading) * side,
      z: p.z + Math.cos(p.heading) * side,
      heading: p.heading,
      half: v.model.design.dimensions.length / 2,
      wide: v.model.wide,
    };
  }

  /** What a car must not touch, among what is close enough. */
  private around(v: DrivingCar, reach: number) {
    const here = this.boxes.get(v)!;
    const near = (o: Box) => Math.abs(o.x - here.x) < reach + 8 && Math.abs(o.z - here.z) < reach + 8;
    const list = this.others.filter(near);
    for (const [o, box] of this.boxes) if (o !== v && near(box)) list.push(box);
    return list;
  }

  /** Free distance ahead, in meters, while moving sideways toward `aim`. */
  private room(v: DrivingCar, aim: number, list: Box[], sight = SIGHT) {
    // What already touches the car will not be avoided by standing still.
    const here = this.boxOf(v, v.d, v.side);
    const rest = list.filter((o) => !touch(here, o));
    for (let k = CHECK; k < sight; k += CHECK) {
      const box = this.boxOf(v, v.d + k, v.side + clamp(aim - v.side, -SWERVE * k, SWERVE * k));
      if (rest.some((o) => touch(box, o, 0.25))) return k - CHECK;
    }
    return sight;
  }

  /** Cars coming from the right go first: where they are about to be is already taken. */
  private priorities(v: DrivingCar): Box[] {
    const here = this.boxes.get(v)!;
    const [c, s] = [Math.cos(here.heading), Math.sin(here.heading)];
    const list: Box[] = [];
    for (const [o, box] of this.boxes) {
      if (o === v || o.v < 1 || d2([box.x, box.z], [here.x, here.z]) > 26) continue;
      const turn = Math.abs(wrapAngle(box.heading - here.heading));
      const onRight = (box.z - here.z) * c - (box.x - here.x) * s > 0;
      if (turn > 0.6 && turn < 2.5 && onRight) for (const t of [0.7, 1.4]) list.push(this.boxOf(o, o.d + o.v * t, o.side));
    }
    return list;
  }

  private rollOn(v: DrivingCar, dt: number, time: number, camera: THREE.Camera) {
    const list = this.around(v, SIGHT);
    const before = v.v;
    const from = v.d;
    if (v.back > 0) {
      v.back -= dt;
      const behind = this.boxOf(v, v.d - 0.9, v.side);
      v.v = v.d < 8 || list.some((o) => touch(behind, o, 0.4)) ? 0 : 1.2;
      v.d -= v.v * dt;
    } else {
      const free = this.room(v, v.aim, v.stuck > 3 ? list : [...list, ...this.priorities(v)]);
      const bend = Math.abs(wrapAngle(v.itinerary.en(v.d + 7).heading - v.itinerary.en(v.d).heading));
      const cruise = clamp(CRUISE - bend * 6, 2.8, CRUISE) * (Math.abs(v.aim - v.side) > 0.3 ? 0.6 : 1);
      const speed = Math.min(cruise, stopping(free < SIGHT ? free - GAP : Infinity), stopping(this.redLight(v, time)));
      v.v += clamp(speed - v.v, -8 * dt, 2.2 * dt);
      if (v.v < 0.05 && speed < 0.3) v.v = 0;
      v.stuck = free < GAP + 1 && v.v < 0.4 ? v.stuck + dt : Math.max(0, v.stuck - dt * 2);
      this.goAround(v, list);
      const step = v.v * dt;
      const side = v.side + clamp(v.aim - v.side, -SWERVE * step, SWERVE * step);
      const box = this.boxOf(v, v.d + step, side);
      // Whatever happens above, two bodies never overlap.
      if (list.some((o) => touch(box, o) && !touch(this.boxes.get(v)!, o))) v.v = 0;
      else [v.d, v.side] = [v.d + step, side];
      if (v.stuck > PATIENCE.leave && this.unseen(v.object.position, camera)) this.elsewhere(v, camera);
      else if (v.stuck > PATIENCE.back) [v.back, v.stuck] = [2.5, PATIENCE.around];
    }
    if (v.d > v.itinerary.length - 9 && !this.elsewhere(v, camera)) v.d = v.itinerary.length - 9;

    const p = this.boxOf(v, v.d, v.side);
    this.boxes.set(v, p);
    const heading = p.heading + (v.back > 0 || v.v < 0.2 ? 0 : clamp((v.aim - v.side) * 0.4, -SWERVE, SWERVE));
    const steering = clamp(wrapAngle(v.itinerary.en(v.d + 2.6).heading - p.heading) * 0.9 + heading - p.heading, -0.55, 0.55);
    v.model.roll(v.d - from, steering, v.v < before - dt * 0.6 || v.v < 0.3 ? 1 : 0);
    v.model.far(Math.hypot(p.x - camera.position.x, p.z - camera.position.z) > 38);
    const { ground } = this.street;
    const y = ground(p.x, p.z);
    const dx = Math.cos(p.heading) * 1.4;
    const dz = Math.sin(p.heading) * 1.4;
    const slope = Math.atan2(ground(p.x + dx, p.z + dz) - ground(p.x - dx, p.z - dz), 2.8);
    const turned = -v.object.rotation.y + wrapAngle(heading + v.object.rotation.y) * Math.min(1, dt * 6);
    v.object.position.set(p.x, y, p.z);
    v.object.rotation.set(0, -turned, slope, "YZX");
    v.shadow.position.set(p.x, y + 0.04, p.z);
    v.shadow.rotation.y = -turned;
  }

  /** Distance left before the red light, in meters. */
  private redLight(v: DrivingCar, time: number) {
    const front = v.model.design.dimensions.length / 2 + 1.2;
    const red = v.lights.find(({ s, light }) => s - v.d > front - 1 && s - v.d < 26 && this.street.lightColor(light, time) > 0);
    return red ? Math.max(0, red.s - v.d - front) : Infinity;
  }

  /** Passes beside what does not move, then comes back to its lane as soon as there is room. */
  private goAround(v: DrivingCar, list: Box[]) {
    if (v.aim !== 0 && this.room(v, 0, list, 9) >= 9) v.aim = 0;
    if (v.stuck < PATIENCE.around || Math.abs(v.aim - v.side) > 0.3) return;
    const { walls, road } = this.street;
    for (const aim of DETOURS) {
      if (this.room(v, aim, list, 15) < 15) continue;
      let clear = true;
      for (let k = 2; k < 15 && clear; k += 1.5) {
        const { x, z, wide } = this.boxOf(v, v.d + k, v.side + clamp(aim - v.side, -SWERVE * k, SWERVE * k));
        clear = road(x, z) > 0.5 && !walls.pushOut({ x, z }, wide + 0.1).hit;
      }
      if (!clear) continue;
      v.aim = aim;
      v.stuck = 0;
      return;
    }
  }

  private unseen(p: THREE.Vector3, camera: THREE.Camera) {
    const [dx, dz] = [p.x - camera.position.x, p.z - camera.position.z];
    const d = Math.hypot(dx, dz);
    camera.getWorldDirection(this.gaze);
    return d > 90 || (d > 14 && dx * this.gaze.x + dz * this.gaze.z < 0);
  }

  /** Puts a car somewhere else on its itinerary, out of sight. */
  private elsewhere(v: DrivingCar, camera: THREE.Camera) {
    for (let k = 1; k < 24; k++) {
      const d = 4 + ((v.d + k * 97) % Math.max(1, v.itinerary.length - 20));
      const { x, z } = v.itinerary.en(d);
      if (this.unseen(new THREE.Vector3(x, 0, z), camera) && this.settle(v, d)) return true;
    }
    return false;
  }

  private settle(v: DrivingCar, d: number) {
    const box = this.boxOf(v, d, 0);
    for (const [o, other] of this.boxes) if (o !== v && touch(box, other, 3)) return false;
    if (this.others.some((o) => touch(box, o, 3))) return false;
    Object.assign(v, { d, v: 4, side: 0, aim: 0, stuck: 0, back: 0 });
    v.object.rotation.y = -box.heading;
    this.boxes.set(v, box);
    return true;
  }

  private pedal(c: RidingCyclist, dt: number, camera: THREE.Vector3) {
    const { itinerary } = c;
    const at = (d: number, side: number): Box => {
      const q = itinerary.en(d);
      return { x: q.x - Math.sin(q.heading) * side, z: q.z + Math.cos(q.heading) * side, heading: q.heading, half: 0.95, wide: 0.36 };
    };
    const here = at(c.d, c.side);
    const list = [...this.others, ...this.boxes.values()].filter(
      (o) => Math.abs(o.x - here.x) < 14 && Math.abs(o.z - here.z) < 14 && !touch(here, o),
    );
    /** Free distance ahead while drifting toward `aim`. */
    const room = (aim: number) => {
      for (let k = 0.7; k < 7; k += 0.7)
        if (list.some((o) => touch(at(c.d + k, c.side + clamp(aim - c.side, -0.4 * k, 0.4 * k)), o, 0.15))) return k - 0.7;
      return 7;
    };
    const free = room(c.aim);
    c.stuck = free < 1.6 ? c.stuck + dt : 0;
    if (c.aim !== 0 && room(0) >= 7) c.aim = 0;
    else if (c.stuck > 1) {
      // A bike slips past what is stopped, on the side where there is room.
      const { walls } = this.street;
      const passes = (side: number) => room(side) >= 7 && [2, 4, 6].every((k) => !walls.pushOut(at(c.d + k, side), 0.4).hit);
      c.aim = [-1, 1, -1.7, 1.7, -2.4, 2.4].find(passes) ?? c.aim;
    }
    const bend = Math.abs(wrapAngle(itinerary.en(c.d + 4).heading - here.heading));
    const aim = free < 7 ? Math.min(5, stopping(free - 0.8)) : clamp(5 - bend * 3, 2.2, 5);
    c.v += clamp(aim - c.v, -6 * dt, 1.4 * dt);
    if (c.v < 0.05) c.v = 0;
    const step = c.v * dt;
    c.d += step;
    c.side += clamp(c.aim - c.side, -0.4 * step, 0.4 * step);
    if (c.d > itinerary.length - 8) c.d = 3;
    const p = at(c.d, c.side);
    const steering = clamp(wrapAngle(itinerary.en(c.d + 1.4).heading - p.heading) * 0.7 + (c.aim - c.side) * 0.15, -0.5, 0.5);
    c.steering += (steering - c.steering) * Math.min(1, dt * 5);

    const { ground } = this.street;
    const dx = Math.cos(p.heading);
    const dz = Math.sin(p.heading);
    const y = (ground(p.x + dx * 0.57, p.z + dz * 0.57) + ground(p.x - dx * 0.52, p.z - dz * 0.52)) / 2;
    const { group } = c.bike;
    const height = group.position.y ? group.position.y + (y - group.position.y) * Math.min(1, dt * 12) : y;
    group.position.set(p.x, height, p.z);
    group.rotation.set(0, group.rotation.y + wrapAngle(-p.heading - group.rotation.y) * Math.min(1, dt * 7), 0);
    c.shadow.position.set(p.x, y + 0.03, p.z);
    c.shadow.rotation.y = group.rotation.y;

    const distance = Math.hypot(p.x - camera.x, p.z - camera.z);
    c.bike.far(distance > 22);
    if (distance < 90) c.bike.animate(c.v, c.steering, clamp(lean(c.v, c.steering), -0.4, 0.4), dt, c.v > 0.5);
  }
}

/** Highest speed that still allows stopping in `d` meters. */
const stopping = (d: number) => (d <= 0 ? 0 : Math.sqrt(2 * BRAKING * d));
const tramBox = (m: THREE.Object3D): Box => ({ x: m.position.x, z: m.position.z, heading: -m.rotation.y, half: 3.6, wide: 1.35 });

const along = (o: THREE.Object3D, k: number): V2 => [o.position.x + Math.cos(o.rotation.y) * k, o.position.z - Math.sin(o.rotation.y) * k];

/** Length of a street inside the district, in meters. */
const inside = (pts: V2[], frame: Frame) => pts.reduce((sum, p, i) => (i && inFrame(p, frame) ? sum + d2(pts[i - 1], p) : sum), 0);

/** Starting point spread around the center of the zone. */
function onEllipse(c: Frame, angle: number, part: number): V2 {
  const half = [(c.x1 - c.x0) / 2, (c.z1 - c.z0) / 2];
  return [c.x0 + half[0] * (1 + Math.cos(angle) * part), c.z0 + half[1] * (1 + Math.sin(angle) * part)];
}

/** Traffic lights met along an itinerary, at the distance where it passes closest. */
function lightsOn(itinerary: Itinerary, lights: Light[]) {
  return lights.flatMap((light) => {
    const l: { s: number; light: Light }[] = [];
    const d = (i: number) => Math.hypot(itinerary.pts[i][0] - light.p[0], itinerary.pts[i][1] - light.p[1]);
    for (let i = 2; i < itinerary.length; i++) if (d(i) < 3 && d(i) <= d(i - 1) && d(i) < d(i + 1)) l.push({ s: i, light });
    return l;
  });
}
