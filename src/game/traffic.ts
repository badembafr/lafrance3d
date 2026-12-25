import type * as THREE from "three";
import type { Zone } from "../data/zone.ts";
import type { Frame, V2 } from "../shared/coordinates.ts";
import { clamp, wrapAngle } from "../shared/geometry.ts";
import { type Kind, TINTS, type TrafficCar, trafficCar } from "../world/life/cars/traffic-cars.ts";
import type { Tramset } from "../world/life/tram.ts";
import type { Light } from "../world/street/street.ts";
import { Bike, shadow, underside } from "./bike.ts";
import { Itinerary, type Position } from "./itinerary.ts";
import type { Obstacles } from "./obstacles.ts";
import type { Circle } from "./riding.ts";
import { lean, SEEDS } from "./state.ts";

const FLEET: Kind[] = ["sedan", "hatchback", "van", "estate", "sedan", "hatchback", "estate"];
const CYCLISTS: [string, number][] = [
  ["man2", 0x2d4a78],
  ["woman3", 0x8c2f2a],
];
const VAN_WHITE = 0xecedea;

export interface DrivingCar {
  itinerary: Itinerary;
  model: TrafficCar;
  object: THREE.Group;
  shadow: THREE.Object3D;
  /** Distance along the itinerary, in meters. */
  d: number;
  v: number;
  lights: { s: number; light: Light }[];
  /** Time spent behind another vehicle, and until when it forces its way. */
  wait: number;
  force: number;
}
export interface RidingCyclist {
  itinerary: Itinerary;
  bike: Bike;
  shadow: THREE.Object3D;
  d: number;
  v: number;
  steering: number;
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
}

/** Position of a point seen from a vehicle: ahead and to the side, in meters. */
function seenFrom(p: Position, x: number, z: number) {
  const dx = x - p.x;
  const dz = z - p.z;
  const c = Math.cos(p.heading);
  const s = Math.sin(p.heading);
  return { ahead: dx * c + dz * s, side: Math.abs(-dx * s + dz * c) };
}

/** Cars and bikes moving in the real streets, each on its own itinerary. */
export class Traffic {
  readonly cars: DrivingCar[] = [];
  readonly cyclists: RidingCyclist[] = [];

  constructor(
    scene: THREE.Scene,
    private readonly street: Street,
    mobile: boolean,
  ) {
    const { zone, walls } = street;
    const around = (angle: number, part: number): V2 => onEllipse(zone.frame, angle, part);
    FLEET.slice(0, mobile ? 4 : 7).forEach((kind, i) => {
      const options = { seed: SEEDS.cars + i * 31, length: 3000, bike: false, margin: 6, departure: around(i * 2.1, 0.5) };
      const itinerary = new Itinerary(zone, walls, options);
      if (itinerary.length <= 30) return;
      const tint = kind === "van" ? VAN_WHITE : TINTS[(i * 5 + 3) % TINTS.length];
      const model = trafficCar(kind, tint, mobile);
      const underBody = underside(model.design.dimensions.length, 1.8);
      scene.add(model.group, underBody);
      const lights = lightsOn(itinerary, street.lights);
      this.cars.push({ itinerary, model, object: model.group, shadow: underBody, d: 10 + i * 9, v: 6, lights, wait: 0, force: 0 });
    });
    CYCLISTS.slice(0, mobile ? 1 : 2).forEach(([who, color], i) => {
      const options = { seed: SEEDS.cyclists + i * 57, length: 3600, bike: true, margin: 10, departure: around(1 + i * 3, 0.6) };
      const itinerary = new Itinerary(zone, walls, options);
      if (itinerary.length <= 30) return;
      const bike = new Bike(who, color, false);
      const underBike = shadow(2.1, 0.75, 0.55);
      bike.group.rotation.order = "YZX";
      scene.add(bike.group, underBike);
      this.cyclists.push({ itinerary, bike, shadow: underBike, d: 12 + i * 40, v: 4, steering: 0 });
    });
  }

  /** Space taken by vehicles and trams, as circles. */
  *circles(): Generator<Circle> {
    for (const { object } of this.cars) for (const k of [-1.2, 0, 1.2]) yield [...along(object, k), 0.95];
    for (const { bike } of this.cyclists) yield [bike.group.position.x, bike.group.position.z, 0.45];
    for (const tramset of this.street.tramsets()) {
      for (const module of tramset.modules) if (module.visible) for (const k of [-2.2, 0, 2.2]) yield [...along(module, k), 1.45];
    }
  }

  advance(dt: number, time: number, player: V2, camera: THREE.Vector3) {
    for (const v of this.cars) this.rollOn(v, dt, time, player);
    for (const c of this.cyclists) this.pedal(c, dt, player, camera);
  }

  /** A vehicle right against the lens would block the view: it fades out. */
  display(camera: THREE.Vector3, everything: boolean) {
    const far = (o: THREE.Object3D, d: number) => everything || Math.hypot(o.position.x - camera.x, o.position.z - camera.z) > d;
    for (const v of this.cars) v.object.visible = v.shadow.visible = far(v.object, 2.9);
    for (const c of this.cyclists) c.bike.group.visible = c.shadow.visible = far(c.bike.group, 2.2);
  }

  private rollOn(v: DrivingCar, dt: number, time: number, player: V2) {
    const p = v.itinerary.en(v.d);
    const aim = this.canDrive(v, p, dt, time, player) ? clamp(8 - Math.abs(wrapAngle(v.itinerary.en(v.d + 6).heading - p.heading)) * 6, 2.5, 8) : 0;
    const front = v.v;
    v.v += (aim - v.v) * Math.min(1, dt * (aim ? 1 : 4));
    v.d += v.v * dt;
    const steering = clamp(wrapAngle(v.itinerary.en(v.d + 2.6).heading - p.heading) * 0.9, -0.55, 0.55);
    const brake = v.v < front - dt * 0.6 || v.v < 0.3;
    v.model.roll(v.v * dt, steering, brake ? 1 : 0);
    if (v.d > v.itinerary.length - 9) v.d = 3;

    const { ground } = this.street;
    const y = ground(p.x, p.z);
    const dx = Math.cos(p.heading) * 1.4;
    const dz = Math.sin(p.heading) * 1.4;
    const slope = Math.atan2(ground(p.x + dx, p.z + dz) - ground(p.x - dx, p.z - dz), 2.8);
    v.object.position.set(p.x, y, p.z);
    v.object.rotation.set(0, -p.heading, slope, "YZX");
    v.shadow.position.set(p.x, y + 0.04, p.z);
    v.shadow.rotation.y = -p.heading;
  }

  /** The way is clear: no player, vehicle, pedestrian, tram or red light right ahead. */
  private canDrive(v: DrivingCar, p: Position, dt: number, time: number, player: V2) {
    const occupied = (x: number, z: number, until: number, wide: number, des = 0.5) => {
      const { ahead, side } = seenFrom(p, x, z);
      return ahead >= des && ahead <= until && side <= wide;
    };
    const blocker = v.force > time ? undefined : this.cars.find((o) => o !== v && occupied(o.object.position.x, o.object.position.z, 10, 1.8));
    if (blocker) {
      v.wait += dt;
      if (v.wait > 5 && blocker.wait > 0) v.force = time + 5;
      return false;
    }
    v.wait = Math.max(0, v.wait - dt);
    if (occupied(player[0], player[1], 13, 1.8, -1.6)) return false;
    for (const q of this.street.pedestrians()) if (occupied(q.x, q.z, 7, 1.3)) return false;
    for (const tramset of this.street.tramsets()) {
      for (const m of tramset.modules) if (m.visible && occupied(m.position.x, m.position.z, 11, 4)) return false;
    }
    return !v.lights.some(({ s, light }) => s - v.d > 3.5 && s - v.d < 11 && this.street.lightColor(light, time) > 0);
  }

  private pedal(c: RidingCyclist, dt: number, player: V2, camera: THREE.Vector3) {
    const p = c.itinerary.en(c.d);
    const occupied = (x: number, z: number, until: number, wide: number) => {
      const { ahead, side } = seenFrom(p, x, z);
      return ahead > 0.4 && ahead < until && side < wide;
    };
    let isFree = !occupied(player[0], player[1], 4.5, 0.9);
    for (const [x, z, r] of this.circles()) {
      if (Math.hypot(x - p.x, z - p.z) > 1 && occupied(x, z, 6, r + 0.3)) isFree = false;
    }
    for (const q of this.street.pedestrians()) if (occupied(q.x, q.z, 4, 0.8)) isFree = false;

    const aim = isFree ? clamp(5 - Math.abs(wrapAngle(c.itinerary.en(c.d + 4).heading - p.heading)) * 3, 2.2, 5) : 0;
    c.v += (aim - c.v) * Math.min(1, dt * (aim ? 1.2 : 3.5));
    c.d += c.v * dt;
    if (c.d > c.itinerary.length - 8) c.d = 3;
    const steering = clamp(wrapAngle(c.itinerary.en(c.d + 1.4).heading - p.heading) * 0.7, -0.5, 0.5);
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

const along = (o: THREE.Object3D, k: number): V2 => [o.position.x + Math.cos(o.rotation.y) * k, o.position.z - Math.sin(o.rotation.y) * k];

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
