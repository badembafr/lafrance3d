import * as THREE from "three";
import type { Zone } from "../data/zone.ts";
import { goneAt } from "../rendering/vanish.ts";
import { type Box, touch } from "../shared/boxes.ts";
import { type Frame, inFrame, type V2 } from "../shared/coordinates.ts";
import { clamp, d2, wrapAngle } from "../shared/geometry.ts";
import { type ParkedCar, type Shape, TINTS, type TrafficCar, trafficCar } from "../world/life/cars/traffic-cars.ts";
import type { Tramset } from "../world/life/tram.ts";
import type { Light } from "../world/street/street.ts";
import { Bike, shadow, underside } from "./bike.ts";
import { type Horn, hornOf } from "./horn.ts";
import { Itinerary, type ItineraryOptions } from "./itinerary.ts";
import type { Obstacles } from "./obstacles.ts";
import type { Circle } from "./riding.ts";
import { resting, type Slide, type Struck, shove, slideOn } from "./shoving.ts";
import { lean, SEEDS } from "./state.ts";

/** What drives by, with its color when it matters: no two of them look the same. On a phone, only the first ones. */
const SUBURB: (Shape & { tint?: number })[] = [
  { kind: "sedan" },
  { kind: "hatchback", long: 0.88, tall: 1.03, wide: 0.95, tint: 0x9db7b0 },
  { kind: "van", tint: 0xecedea },
  { kind: "suv", tint: 0x33373c },
  { kind: "oldtimer", tint: 0x9b2b25 },
  { kind: "estate", extra: "taxi", tint: 0x16181b },
  { kind: "van", extra: "truck", tint: 0x2d4a72 },
  { kind: "hatchback" },
  { kind: "suv", long: 0.94, tall: 0.95, wheels: 0.95, tint: 0xb5562c },
  { kind: "estate" },
  { kind: "van", long: 0.86, tall: 0.86, wide: 0.94, wheels: 0.92, tint: 0xd8c25a },
];
/** In Paris: one taxi in four cars, small cars, delivery trucks. */
const PARIS: typeof SUBURB = [
  { kind: "estate", extra: "taxi", tint: 0x16181b },
  { kind: "hatchback", long: 0.86, tall: 1.05, wide: 0.94, tint: 0xc9d3d6 },
  { kind: "van", extra: "truck", tint: 0xecedea },
  { kind: "suv", tint: 0x0e0f11 },
  { kind: "oldtimer", tint: 0x3f6f8c },
  { kind: "sedan", extra: "taxi", tint: 0x9a9ea2 },
  { kind: "hatchback", long: 0.8, tall: 1.08, wide: 0.92, wheels: 0.94, tint: 0x9b2b25 },
  { kind: "sedan", tint: 0x0e0f11 },
  { kind: "van", long: 0.84, tall: 0.88, wide: 0.94, wheels: 0.92, tint: 0x3c6b52 },
  { kind: "suv", long: 1.05, tall: 1.03, tint: 0x4b5249 },
  { kind: "estate", extra: "taxi", tint: 0xe9eae8 },
];
/** City buses, where the map has a stop: a destination that belongs to nobody, no number of a real line. */
const BUSES: typeof SUBURB = [
  { kind: "bus", tint: 0xf0f1ee, destination: "CENTRE-VILLE" },
  { kind: "bus", tint: 0xf0f1ee, destination: "LES JARDINS" },
];
/** The truck that empties the bins: it halts every so many meters, for so many seconds. */
const ROUND: (typeof SUBURB)[number] = { kind: "refuse", tint: 0xe9ebe6 };
const BINS = { stride: 46, wait: [5, 9] as const };
/** A bus halts this close to a stop on its right, in meters, for this long, in seconds; and it is calm. */
const AT_STOP = { reach: 12, wait: [6, 11] as const };
const CALM = 0.8;
const FLEET_SIZE = { phone: 5, computer: SUBURB.length };
/** Meters of street per moving car: more of them would only make a traffic jam. */
const METERS_PER_CAR = 140;
const CYCLISTS: [string, number][] = [
  ["courier", 0x2d4a78],
  ["jacket", 0x8c2f2a],
];
/** Cruising speed in town, in m/s, comfortable braking in m/s², and gap kept when stopped, in meters. */
const CRUISE = 9;
const BRAKING = 3;
/** Speed on a cushion, in m/s, and how far ahead drivers see one, in meters. */
const OVER_CUSHION = { pace: 4.2, from: 11 };
const GAP = 1.7;
/** Distance checked along the way, in meters, and between two checks. */
const SIGHT = 19;
const CHECK = 1.2;
/** A bike slower than this is overtaken, in m/s; the lane beside it must stay empty this far, in meters. */
const SLOW = 6.5;
const OVERTAKING = 55;
/** Seconds of waiting before a driver loses patience, then between two horns, each picked at random between two values. */
const TEMPER = { first: [1.8, 4.5], again: [3.5, 9] } as const;
/** How a driver honks after so many seconds of waiting: seconds pressed, then released, in turn. */
const MANNERS = {
  taps: (waited) => (waited < 8 ? [0.09] : [0.09, 0.12, 0.09]),
  doubles: () => [0.12, 0.1, 0.24],
  leans: (waited) => [Math.min(2.8, 0.45 + waited * 0.11)],
  insists: (waited) => (waited < 7 ? [0.2] : [0.2, 0.1, 0.2, 0.1, 0.9]),
  /** Says nothing, and drives around sooner. */
  patient: () => [],
} satisfies Record<string, (waited: number) => number[]>;
type Manner = keyof typeof MANNERS;
const DRIVERS: Manner[] = ["taps", "patient", "leans", "doubles", "insists", "patient", "taps", "leans"];
/** Stopped in the middle of the road for this long, a car puts its warning lights on, and keeps them a moment, in seconds. */
const WARNS = { after: 3, keeps: 1.5 };
/** Someone honks only if the player can hear it, and never two at once. */
const EARSHOT = 70;
const SILENCE = 0.7;
/** A car left behind comes back into the streets around the player, about this far, in meters, where its way soon passes near them. */
const LEFT_BEHIND = 230;
const COMES_BACK = 110;
const SOON = [40, 80, 120, 160];
/** Seconds behind an obstacle before driving around it, backing up, then leaving for another street out of sight. */
const PATIENCE = { around: 1.6, back: 7, leave: 11 };
/** When the map changes: seconds between two steps of whoever learns it, and how far from the player their new way starts, in meters. */
const STUDY = 0.35;
const NEARBY = 90;
/** Out of the district, a car stops this far from the end of its road, in meters, until nobody looks. */
const ROAD_END = 9;
/** There it drives on and dissolves, over this many meters. */
const GOES_OVER = 6.5;
const NOWHERE = [1e6, 0, 1e6] as const;
/** Seconds left at the end of the line, where the doors stay open. */
export const TERMINUS = Infinity;
/** From higher than this above the street, in meters, one sees over the roofs. */
const OVER_THE_ROOFS = 3.2;
/** Sideways, in meters: to pass a stopped obstacle, the closest first. */
const DETOURS = [-1.6, 1.6, -2.4, 2.4, -3.1, 3.1];
/** Asked to let somebody pass, a driver moves aside, to the right first; a bus only a little. */
const ASIDE = { car: [1.5, 2.1, 2.7, -1.6, -2.4, -3.1], bus: [2.5, 2, 1.5], facing: [0.8, 1.4, 2, 2.6] };
/** Calls heard within so many seconds add up, to three: asked, asked again, not asked any more. From this speed, in m/s, a chase counts for one. */
const URGES = { memory: 5, most: 3, chase: 16 };
/** How long a driver stays aside, in seconds, how slowly meanwhile, in m/s, and how long they may cross at a red light. */
const GIVES = { lasts: 6, pace: 3.2, crosses: 4 };
/**
 * Nose to nose with the player: how far a driver sees it coming, how close they are when they start to back up, and the room they need to steer aside, in meters; how slow they are by
 * then and how fast they back, in m/s; how long they look at somebody who does not move, and for how long they back each time, in seconds.
 */
const FACES = { sees: 26, near: 9, steers: 4.5, slow: 1.2, backs: 2.6, looks: 2, lasts: 0.7 };
/** Whoever comes this close to a crossing, in meters, faster than a walk, keeps the others from going through the red light. */
const CROSSING = { reach: 24, tram: 45 };
/** A cyclist rides on the right of the lane, in meters from its middle, and even closer to the curb when asked. */
const KEEPS_RIGHT = 1.15;
const SQUEEZES = [2.4, 1.9, 1.5];
/** Out of patience, in seconds, they get off, then step aside or back with the bike, in m/s. */
const ON_FOOT = { after: 1.4, pace: 0.8 };
/** Beside a bike that rolls: always on the left, and wide. */
const PASSING = [-2, -2.5, -3];
/** The door of a car slower than this can be opened, in m/s; and an empty car is forgotten this far away, in meters. */
const OPENS = 1.6;
const FORGOTTEN = 70;
/** Hit, a driver stays there for so many seconds, hazard lights on, before going on; beyond this distance from their way, in meters, or that angle, in radians, they wait until nobody looks. */
const SHAKEN = { waits: [4, 9] as const, far: 6, turned: 1.9 };
/** A blow faster than this is remembered, in m/s: below, a car is only pushed. */
const FELT = 1.2;
/** The nose comes back to the road over this many meters. */
const STRAIGHTENS = 2.6;
/** A car faster than this throws a cyclist off, in m/s; and the bike slides to a halt, in m/s². */
const UNSEATS = 2.2;
const SCRAPES = 5.5;
/** How far from the middle of the lane a fallen bike comes to rest, in meters. */
const BESIDE = 2.6;
/** Nobody moves a tram, in kilograms; and it only matters this close, in meters. */
const TRAM = 48000;
const TRAM_NEAR = 60;
/** Sideways meters per meter driven. */
const SWERVE = 0.32;

/** What somebody needs to know to go through the streets of the map as it is now. */
interface Knowledge {
  itinerary: Itinerary;
  lights: { s: number; light: Light }[];
  stops: number[];
}
export interface DrivingCar {
  itinerary: Itinerary;
  /** How this driver chooses a way, when the map changes. */
  habits: ItineraryOptions;
  model: TrafficCar;
  object: THREE.Group;
  shadow: THREE.Object3D;
  /** Distance along the itinerary, in meters. */
  d: number;
  v: number;
  lights: { s: number; light: Light }[];
  /** Where a bus halts along its way, the seconds left there, and the last stop it has served. */
  stops: number[];
  halt: number;
  served: number;
  /** The player rides with it: where its line ends, along its way, before it leaves the map. Without them, nowhere. */
  lineEnd: number;
  /** Distance beside the itinerary, to the right, and the one aimed at to pass an obstacle. */
  side: number;
  aim: number;
  /** Time spent unable to drive, and still to spend backing up. */
  stuck: number;
  back: number;
  /** Time spent face to face with the player, in seconds. */
  faced: number;
  /** Everybody drives in their own way: 1 for the average driver, more for the ones in a hurry. */
  nerve: number;
  horn: Horn;
  manner: Manner;
  /** Seconds during which its warning lights still blink. */
  blinks: number;
  /** Time spent waiting for somebody, and the moment of the next horn on that clock. */
  waiting: number;
  losesTemper: number;
  /** Time spent behind a bike. */
  behind: number;
  /** Still in a hurry because somebody behind asked for it, and headlights that answer, in seconds. */
  hurry: number;
  answer: number;
  /** How hard somebody asks them to move over, from 1 to 3, the seconds left to do it, and those left to go through a red light. */
  urged: number;
  giving: number;
  crosses: number;
  /** Nobody is in it any more: it stays where it was left, until the player is far. */
  empty: boolean;
  /** It was parked: it goes away for good once it is out of sight. */
  parked?: boolean;
  /** It has been hit, and slides or rests out of its way; how long its driver stays there, in seconds. */
  slide: Slide | null;
  shaken: number;
  /** Angle left between its nose and its way, in radians. */
  skew: number;
  /** What whoever hits it meets. */
  body: Struck;
}
export interface RidingCyclist {
  itinerary: Itinerary;
  habits: ItineraryOptions;
  bike: Bike;
  shadow: THREE.Object3D;
  d: number;
  v: number;
  steering: number;
  side: number;
  aim: number;
  stuck: number;
  /** Seconds left close to the curb, because somebody asked. */
  giving: number;
  /** Knocked down: the bike lies there, and slides at first, in m/s. Its rider belongs to the crowd until nobody looks. */
  down: { vx: number; vz: number; way: 1 | -1 } | null;
}
/** Everything vehicles need to drive without hitting anything. */
export interface Street {
  /** The open districts, as one: another one each time the map grows. */
  readonly zone: Zone;
  walls: Obstacles;
  ground: (x: number, z: number) => number;
  /** Middles of the speed cushions of the open districts. */
  cushions: () => V2[];
  lights: Light[];
  /** 0: green, 1: orange, 2: red. */
  lightColor: (light: Light, time: number) => 0 | 1 | 2;
  tramsets: () => Tramset[];
  pedestrians: () => Iterable<THREE.Vector3>;
  /** Space taken by the player, whatever they drive. */
  player: () => Box;
  /** The car that the player has left in the street, if there is one. */
  left: () => Box | null;
  /** Where people may walk: the map without its edges. */
  open: (x: number, z: number) => boolean;
  /** 0 on the sidewalk, 1 on the carriageway. */
  road: (x: number, z: number) => number;
  /** A car has just been hit hard, with somebody inside. */
  crashed: (car: DrivingCar) => void;
  /** A driver honks: `calls` in seconds, pressed then released in turn. `atPlayer`: because of the player. */
  honk: (car: DrivingCar, calls: number[], atPlayer: boolean) => void;
}
const between = ([a, b]: readonly [number, number]) => a + Math.random() * (b - a);

/** Cars and bikes moving in the real streets, each on its own itinerary. */
export class Traffic {
  readonly cars: DrivingCar[] = [];
  readonly cyclists: RidingCyclist[] = [];
  private readonly boxes = new Map<DrivingCar, Box>();
  private readonly others: Box[] = [];
  /** Those of `others` that are bikes. */
  private readonly bikes = new Set<Box>();
  private readonly sphere = new THREE.Sphere();
  private readonly gone: number;
  private frustum = new THREE.Frustum();
  /** What stopped the last look ahead. */
  private blocker: Box | null = null;
  private quiet = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly street: Street,
    private readonly mobile: boolean,
  ) {
    const { zone, walls } = street;
    this.gone = goneAt(mobile);
    const fleet = zone.id.startsWith("75-") ? PARIS : SUBURB;
    const around = (angle: number, part: number): V2 => onEllipse(zone.frame, angle, part);
    const streets = zone.roads.filter((r) => r.level === 0 && r.name).reduce((sum, r) => sum + inside(r.pts, zone.frame), 0);
    const count = clamp(Math.round(streets / METERS_PER_CAR), 3, FLEET_SIZE[mobile ? "phone" : "computer"]);
    const stops = busStops(zone);
    const buses = stops.length ? BUSES.slice(0, mobile ? 1 : 2) : [];
    [...buses, ROUND, ...fleet.slice(0, count)].forEach((shape, i) => {
      const bus = shape.kind === "bus";
      const heavy = bus || shape.kind === "refuse";
      const habits = { seed: SEEDS.cars + i * 31, length: 3000, bike: false, margin: 6, departure: around(i * 2.1, 0.5), through: true };
      if (bus) Object.assign(habits, { stops, line: i });
      const itinerary = new Itinerary(zone, walls, habits);
      if (itinerary.length <= (bus ? 200 : 30)) return;
      const model = trafficCar(shape, shape.tint ?? TINTS[(i * 5 + 3) % TINTS.length], mobile);
      const underBody = underside(model.design.dimensions.length, heavy ? 2.5 : 1.8);
      scene.add(model.group, underBody);
      const lights = lightsOn(itinerary, street.lights);
      const car: DrivingCar = {
        itinerary,
        habits,
        model,
        object: model.group,
        shadow: underBody,
        d: 10,
        v: 6,
        lights,
        stops: bus ? stopsOn(itinerary, stops, model.design.dimensions.length / 2 - 2) : heavy ? binsOn(itinerary) : [],
        halt: 0,
        served: -1,
        lineEnd: Infinity,
        side: 0,
        aim: 0,
        stuck: 0,
        back: 0,
        faced: 0,
        nerve: heavy ? CALM : 0.86 + ((i * 0.618) % 1) * 0.32 + (shape.extra === "taxi" ? 0.1 : 0),
        horn: hornOf(shape.extra === "truck" || heavy ? "truck" : shape.kind === "hatchback" ? "small" : "big", ((i + 1) * 0.7548) % 1),
        manner: DRIVERS[(i * 5) % DRIVERS.length],
        blinks: 0,
        waiting: 0,
        losesTemper: between(TEMPER.first),
        behind: 0,
        hurry: 0,
        answer: 0,
        urged: 0,
        giving: 0,
        crosses: 0,
        empty: false,
        slide: null,
        shaken: 0,
        skew: 0,
        body: null!,
      };
      car.body = this.bodyOf(car);
      this.boxes.set(car, this.boxOf(car, 10, 0));
      // Nobody starts inside somebody else.
      for (let d = 10 + i * 9; d < itinerary.length - 12; d += 7) if (this.settle(car, d)) break;
      this.cars.push(car);
    });
    CYCLISTS.slice(0, mobile ? 1 : 2).forEach(([who, color], i) => {
      const habits = { seed: SEEDS.cyclists + i * 57, length: 3600, bike: true, margin: 10, departure: around(1 + i * 3, 0.6) };
      const itinerary = new Itinerary(zone, walls, habits);
      if (itinerary.length <= 30) return;
      const bike = new Bike(who, color, false);
      const underBike = shadow(2.1, 0.75, 0.55);
      bike.group.rotation.order = "YZX";
      scene.add(bike.group, underBike);
      this.cyclists.push({
        itinerary,
        habits,
        bike,
        shadow: underBike,
        d: 12 + i * 40,
        v: 4,
        steering: 0,
        side: 0,
        aim: 0,
        stuck: 0,
        giving: 0,
        down: null,
      });
    });
  }

  /** Those who do not know the streets of the map as it is now, and what the first one is about to know. */
  private readonly lost: (DrivingCar | RidingCyclist)[] = [];
  private knowledge: Knowledge | null = null;
  private study = 0;
  /** The map has grown or shrunk: everybody learns the new streets, one after the other. */
  spread() {
    this.lost.splice(0, Infinity, ...this.cars, ...this.cyclists);
    this.knowledge = null;
  }
  /** One of them changes way: right where they are if the new way passes there, otherwise when nobody looks. */
  private learn(dt: number, camera: THREE.Vector3, around: V2) {
    this.study -= dt;
    const [who] = this.lost;
    if (!who || this.study > 0) return;
    this.study = STUDY;
    const { zone, walls, lights } = this.street;
    const isCar = "model" in who;
    if (!this.knowledge) {
      const stops = who.habits.stops && busStops(zone);
      const { seed } = who.habits;
      const departure: V2 = [around[0] + Math.cos(seed) * NEARBY, around[1] + Math.sin(seed) * NEARBY];
      const itinerary = new Itinerary(zone, walls, { ...who.habits, departure, ...(stops && { stops }) });
      const ahead = isCar ? who.model.design.dimensions.length / 2 - 2 : 0;
      this.knowledge = {
        itinerary,
        lights: isCar ? lightsOn(itinerary, lights) : [],
        stops: stops ? stopsOn(itinerary, stops, ahead) : isCar && who.model.refuse ? binsOn(itinerary) : [],
      };
      return; // enough for one image
    }
    const { itinerary } = this.knowledge;
    const known = itinerary.length > 60;
    const object = isCar ? who.object : who.bike.group;
    const { x, z } = object.position;
    const d = known ? itinerary.joins([x, z], -object.rotation.y) : null;
    if (d !== null) {
      const q = itinerary.en(d);
      Object.assign(who, isCar ? this.knowledge : { itinerary }, { d, side: (z - q.z) * Math.cos(q.heading) - (x - q.x) * Math.sin(q.heading) });
      if (isCar) who.served = -1;
    } else if (known && this.unseen(object.position, camera)) {
      Object.assign(who, isCar ? this.knowledge : { itinerary }, { d: 12, side: 0, aim: 0 });
      if (isCar) this.elsewhere(who, camera, around);
    } else if (known) {
      // Not now: the next one first.
      this.lost.push(this.lost.shift()!);
      this.knowledge = null;
      return;
    }
    this.lost.shift();
    this.knowledge = null;
  }

  /** Space taken by vehicles and trams, as circles. */
  *circles(): Generator<Circle> {
    for (const { object, model, body } of this.cars) {
      const { wide } = model;
      const end = model.design.dimensions.length / 2 - wide;
      const n = Math.max(2, Math.round((end * 2) / 1.7));
      for (let i = 0; i <= n; i++) yield [...along(object, -end + (end * 2 * i) / n), wide, body];
    }
    for (const { bike, down } of this.cyclists) if (!down) yield [bike.group.position.x, bike.group.position.z, 0.45];
    for (const tramset of this.street.tramsets()) {
      for (const module of tramset.modules) {
        if (!module.visible) continue;
        const { x, z } = module.position;
        const pushes: Struck = {
          mass: TRAM,
          velocity: [Math.cos(module.rotation.y) * tramset.v, -Math.sin(module.rotation.y) * tramset.v],
          shove: () => {},
        };
        if (d2([x, z], this.watched) < TRAM_NEAR) for (const k of [-2.2, 0, 2.2]) yield [...along(module, k), 1.45, pushes];
      }
    }
  }

  /** Cars and trams, with their speed. */
  *vehicles(): Generator<Box & { v: number }> {
    for (const [car, box] of this.boxes) yield { ...box, v: car.back > 0 ? 0 : car.v };
    for (const t of this.street.tramsets()) for (const m of t.modules) if (m.visible) yield { ...tramBox(m), v: t.v };
  }

  /** Where the player was at the last image: nobody meets a tram from the other end of the street. */
  private watched: V2 = [0, 0];
  /** `around`: where the player is or looks; the cars live in the streets nearby. */
  advance(dt: number, time: number, camera: THREE.Vector3, frustum: THREE.Frustum, around: V2) {
    this.watched = around;
    const { others, street } = this;
    this.frustum = frustum;
    this.quiet = Math.max(0, this.quiet - dt);
    others.length = 0;
    others.push(street.player());
    this.approach(dt);
    const left = street.left();
    if (left) others.push(left);
    for (const q of street.pedestrians()) others.push({ x: q.x, z: q.z, heading: 0, half: 0.35, wide: 0.35 });
    for (const t of street.tramsets()) for (const m of t.modules) if (m.visible) others.push(tramBox(m));
    this.bikes.clear();
    for (const c of this.cyclists) {
      const box = { x: c.bike.group.position.x, z: c.bike.group.position.z, heading: -c.bike.group.rotation.y, half: 0.95, wide: 0.35 };
      others.push(box);
      this.bikes.add(box);
    }
    if (this.lost.length) this.learn(dt, camera, around);
    for (const v of this.cars) {
      v.model.seen(v.object.position.distanceTo(camera));
      if (v.slide) this.slides(v, v.slide, dt, camera, around);
      else if (!v.empty) this.rollOn(v, dt, time, camera, around);
    }
    this.reclaim(camera, around);
    for (const c of this.cyclists) this.pedal(c, dt, camera);
    const near = (o: THREE.Object3D) => o.position.distanceTo(camera) < this.gone + 4;
    for (const v of this.cars) v.object.visible = v.shadow.visible = near(v.object);
    for (const c of this.cyclists) c.bike.group.visible = c.shadow.visible = near(c.bike.group);
  }

  /** The player honks or flashes: those ahead hurry up or find a way around, those who come the other way answer. */
  warn({ x, z, heading, v: pace = 0 }: { x: number; z: number; heading: number; v?: number }, time = 0) {
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    this.calls = [...this.calls.filter((t) => time - t < URGES.memory), time];
    const urged = Math.min(URGES.most, this.calls.length + Number(pace > URGES.chase));
    const where = (o: { x: number; z: number }) => {
      const [dx, dz] = [o.x - x, o.z - z];
      return { ahead: dx * c + dz * s, aside: Math.abs(dz * c - dx * s) };
    };
    for (const [v, box] of this.boxes) {
      const { ahead, aside } = where(box);
      if (ahead < 0 || ahead > 45 || aside > 5) continue;
      const turn = Math.abs(wrapAngle(box.heading - heading));
      if (turn > 2.4) v.answer = 0.5;
      else if (turn > 0.7 || ahead > 32) continue;
      v.hurry = 5;
      Object.assign(v, { urged, giving: GIVES.lasts });
    }
    for (const rider of this.cyclists) {
      const { ahead, aside } = where(rider.bike.group.position);
      if (ahead > 0 && ahead < 32 && aside < 4) rider.giving = GIVES.lasts;
    }
  }
  /** When the player last called, in seconds of play. */
  private calls: number[] = [];

  /**
   * Somebody behind, or face to face, wants to pass. In turn: move over where there is room, over the curb if they insist and nobody walks there;
   * go through the red light if the crossing is empty; back up when nose to nose. Failing that, drive on faster.
   */
  private giveWay(v: DrivingCar, list: Box[], time: number) {
    const here = this.boxes.get(v)!;
    const player = this.others[0];
    const [c, s] = [Math.cos(here.heading), Math.sin(here.heading)];
    const [dx, dz] = [player.x - here.x, player.z - here.z];
    const [ahead, line] = [dx * c + dz * s, dz * c - dx * s + v.side];
    const facing = Math.abs(wrapAngle(player.heading - here.heading)) > 2.4;
    // Behind them, or already past: over.
    if (facing ? ahead < -2 : ahead > 5) {
      v.giving = 0;
      return;
    }
    // Whoever drives a bus does what they can.
    const apart = v.model.wide + player.wide + (v.stops.length ? -0.7 : 0.3);
    if (Math.abs(v.aim - line) >= apart && Math.abs(v.aim) > 0.5) return;
    const over = v.urged > 1;
    const rests = list.filter((o) => o !== player);
    const fits = (aim: number) => {
      if (Math.abs(aim - line) < apart || this.room(v, aim, rests, 9) < 5) return false;
      for (let k = 1.5; k < 9; k += 1.5) {
        const box = this.boxAhead(v, k, v.side + clamp(aim - v.side, -SWERVE * k, SWERVE * k));
        if (over ? this.street.walls.pushOut(box, box.wide + 0.1).hit : !this.drivable(box)) return false;
      }
      return true;
    };
    const aim = ASIDE[facing ? "facing" : v.stops.length ? "bus" : "car"].find(fits);
    if (aim !== undefined) {
      [v.aim, v.stuck] = [aim, 0];
      return;
    }
    if (!facing && over && this.redLight(v, time) < 16 && this.crossingIsFree(v)) v.crosses = GIVES.crosses;
    else if (facing && v.urged > 2 && ahead < 10 && v.v < 0.6 && !v.back) v.back = 2.5;
  }

  /** How fast the player goes, forward, in m/s, from one image to the next. */
  private approach(dt: number) {
    const { x, z, heading } = this.others[0];
    const [dx, dz] = [x - this.last[0], z - this.last[1]];
    this.last = [x, z];
    const ahead = dx * Math.cos(heading) + dz * Math.sin(heading);
    // Put down elsewhere, the player has not driven there.
    if (dt > 0) this.coming = Math.hypot(dx, dz) > 6 ? 0 : ahead / dt;
  }
  private last: V2 = [0, 0];
  private coming = 0;

  /**
   * The player drives toward this car, in its own lane: against the traffic, or in a street too narrow for two. Nobody needs a horn for that:
   * the driver moves over; where there is no room, they back up as long as the player comes on, and those behind them do the same.
   */
  private face(v: DrivingCar, list: Box[], dt: number, time: number) {
    const here = this.boxes.get(v);
    const player = this.others[0];
    if (!here || player.half < 0.8) return;
    const [c, s] = [Math.cos(here.heading), Math.sin(here.heading)];
    const [dx, dz] = [player.x - here.x, player.z - here.z];
    const [ahead, across] = [dx * c + dz * s, dz * c - dx * s];
    const gap = ahead - here.half - player.half;
    const against = Math.abs(wrapAngle(player.heading - here.heading)) > 2.3;
    if (!against || ahead < 0 || gap > FACES.sees || Math.abs(across) > here.wide + player.wide + 0.2) {
      v.faced = 0;
      return;
    }
    v.faced += dt;
    if (this.coming > 0.5 || v.faced > FACES.looks) v.giving = Math.max(v.giving, 1);
    if (gap > FACES.near || v.v > FACES.slow || (this.coming < 0.4 && v.faced < FACES.looks)) return;
    // Far enough again to steer: they tuck in as soon as there is a place beside.
    if (v.back > 0 && gap > FACES.steers) {
      this.giveWay(v, list, time);
      if (Math.abs(v.aim) > 0.5) v.back = 0;
    }
    // Already on their way aside: they finish that first.
    if (Math.abs(v.aim) > 0.5 && Math.abs(v.aim - v.side) > 0.3 && v.stuck < 1 && gap > 3) return;
    v.back = Math.max(v.back, FACES.lasts);
    this.passesOn(v, list);
  }
  /** Whoever waits right behind a car that backs up backs up too, and so on. */
  private passesOn(v: DrivingCar, list: Box[]) {
    const behind = this.boxOf(v, v.d - 3, v.side);
    for (const [o, box] of this.boxes)
      if (
        o !== v &&
        !o.back &&
        o.v < FACES.slow &&
        list.includes(box) &&
        touch(behind, box, 0.3) &&
        Math.abs(wrapAngle(box.heading - behind.heading)) < 0.8
      )
        o.back = FACES.lasts * 1.5;
  }

  /** Nobody drives, rides or rolls toward the crossing ahead of this car. */
  private crossingIsFree(v: DrivingCar) {
    const middle = this.boxAhead(v, 12, 0);
    const comes = (o: Box, reach: number) => {
      const [dx, dz] = [middle.x - o.x, middle.z - o.z];
      const turn = Math.abs(wrapAngle(o.heading - middle.heading));
      return Math.hypot(dx, dz) < reach && turn > 0.5 && turn < 2.7 && dx * Math.cos(o.heading) + dz * Math.sin(o.heading) > -3;
    };
    for (const [o, box] of this.boxes) if (o !== v && o.v > 1 && comes(box, CROSSING.reach)) return false;
    for (const t of this.street.tramsets())
      if (Math.abs(t.v) > 0.5) for (const m of t.modules) if (m.visible && comes(tramBox(m), CROSSING.tram)) return false;
    return true;
  }

  /** The car whose driver's door is the closest to somebody on foot, slow enough to be opened. */
  within([x, z]: V2, reach: number): DrivingCar | null {
    const door = ({ object, model }: DrivingCar) => {
      const [c, s] = [Math.cos(object.rotation.y), Math.sin(object.rotation.y)];
      const { wide } = model;
      return d2([x, z], [object.position.x - s * wide, object.position.z - c * wide]);
    };
    const open = this.cars.filter((v) => v.model.design.door && v.v < OPENS && door(v) < reach);
    return open.sort((a, b) => door(a) - door(b))[0] ?? null;
  }
  /** A bus with its doors open, within reach of somebody on the sidewalk. */
  busWithin([x, z]: V2, reach: number): DrivingCar | null {
    const beside = ({ object, model }: DrivingCar) => {
      const [c, s] = [Math.cos(object.rotation.y), -Math.sin(object.rotation.y)];
      const [dx, dz] = [x - object.position.x, z - object.position.z];
      const [along, aside] = [dx * c + dz * s, dz * c - dx * s];
      return Math.abs(along) < 5.6 && aside > 0 && aside < model.wide + reach;
    };
    return this.cars.find((v) => (v.model.doors?.opening.value ?? 0) > 0.6 && v.halt !== TERMINUS && beside(v)) ?? null;
  }
  /** The player gets on: the line ends where nobody may walk any further. */
  carry(v: DrivingCar) {
    const end = v.itinerary.end(v.d) - ROAD_END;
    v.lineEnd = v.d;
    const inside = (s: number) => {
      const { x, z } = v.itinerary.en(s);
      return this.street.open(x, z);
    };
    while (v.lineEnd < end && inside(v.lineEnd + ROAD_END)) v.lineEnd++;
  }
  /** Whoever rides behind a refuse truck, within reach of somebody on foot, when it is slow enough; or the empty step they left. */
  crewWithin([x, z]: V2, reach: number): { truck: DrivingCar; who: THREE.Object3D } | null {
    for (const truck of this.cars) {
      const who = truck.model.refuse && truck.v < OPENS && truck.model.refuse.closest(x, z, reach);
      if (who) return { truck, who };
    }
    return null;
  }
  /** A car parked along the street is about to be driven: it becomes one of those that move, with nobody inside. */
  wake({ x, y, z, heading, tint, slope: _, discs: __, ...shape }: ParkedCar): DrivingCar | null {
    const other = this.cars.find((v) => v.model.design.door);
    if (!other) return null;
    const model = trafficCar(shape, tint, this.mobile);
    const underBody = underside(model.design.dimensions.length, 1.8);
    this.scene.add(model.group, underBody);
    const v: DrivingCar = { ...other, model, object: model.group, shadow: underBody, horn: hornOf("small", 0.5), parked: true, slide: null, skew: 0 };
    v.body = this.bodyOf(v);
    this.leave(v, { x, y, z, heading });
    return v;
  }
  /** The player takes this car: it leaves the traffic, with its shadow. */
  take(v: DrivingCar) {
    this.cars.splice(this.cars.indexOf(v), 1);
    this.boxes.delete(v);
    const lost = this.lost.indexOf(v);
    if (lost >= 0) this.lost.splice(lost, 1);
    v.shadow.visible = false;
    v.model.seen(0);
    v.model.going.value = v.v = v.skew = 0;
    v.slide = null;
    v.model.warns(false);
  }
  /** The player is done with a car: it stays there, empty. */
  leave(v: DrivingCar, { x, y, z, heading }: { x: number; y: number; z: number; heading: number }) {
    v.object.position.set(x, y, z);
    v.object.rotation.set(0, -heading, 0, "YZX");
    v.shadow.position.set(x, y + 0.04, z);
    v.shadow.rotation.y = -heading;
    v.model.occupied(false);
    Object.assign(v, { v: 0, empty: true });
    this.cars.push(v);
    this.boxes.set(v, { x, z, heading, half: v.model.design.dimensions.length / 2, wide: v.model.wide });
  }
  /** Out of sight, an empty car finds a driver again, on its way. */
  private reclaim(camera: THREE.Vector3, around: V2) {
    const v = this.cars.find((c) => c.empty && !c.slide);
    if (!v || d2([v.object.position.x, v.object.position.z], around) < FORGOTTEN || !this.unseen(v.object.position, camera)) return;
    if (v.parked) {
      this.take(v);
      for (const o of [v.object, v.shadow]) o.removeFromParent();
      v.object.traverse((o) => o instanceof THREE.Mesh && (o.material as THREE.Material).dispose());
      return;
    }
    if (!this.elsewhere(v, camera, around)) return;
    v.empty = false;
    v.model.occupied(true);
  }

  /** What a car opposes to whoever hits it: its weight, its speed, and a driver who does not like it. */
  private bodyOf(v: DrivingCar): Struck {
    const speed = (): V2 => {
      if (v.slide) return [v.slide.vx, v.slide.vz];
      const way = v.back > 0 ? -v.v : v.v;
      return [Math.cos(v.object.rotation.y) * way, -Math.sin(v.object.rotation.y) * way];
    };
    return {
      mass: v.model.mass,
      get velocity() {
        return speed();
      },
      shove: (by, at) => {
        const box = this.boxes.get(v);
        if (!box) return;
        if (!v.slide) {
          const [vx, vz] = speed();
          v.slide = Object.assign(resting(), { vx, vz });
          v.v = 0;
        }
        shove(v.slide, box, by, at);
        if (v.empty || Math.hypot(...by) < FELT) return;
        if (!v.shaken) this.street.crashed(v);
        v.shaken = between(SHAKEN.waits);
      },
    };
  }

  /** A car that has been hit slides, then its driver collects themselves and goes back to the road. */
  private slides(v: DrivingCar, slide: Slide, dt: number, camera: THREE.Vector3, around: V2) {
    const { walls, ground } = this.street;
    const box = slideOn(slide, this.boxes.get(v)!, dt, walls);
    // It pushes the next one in its turn.
    if (!slide.rests)
      for (const [o, other] of this.boxes) {
        if (o === v || !touch(box, other)) continue;
        const share = v.model.mass / (v.model.mass + o.model.mass);
        const [vx, vz] = o.body.velocity;
        const by: V2 = [(slide.vx - vx) * share, (slide.vz - vz) * share];
        const middle: V2 = [(box.x + other.x) / 2, (box.z + other.z) / 2];
        if (by[0] * (other.x - box.x) + by[1] * (other.z - box.z) <= 0) continue;
        o.body.shove(by, middle);
        slide.vx -= (slide.vx - vx) * (1 - share);
        slide.vz -= (slide.vz - vz) * (1 - share);
      }
    this.boxes.set(v, box);
    const moved = Math.hypot(box.x - v.object.position.x, box.z - v.object.position.z);
    v.model.roll(moved * 0.4, 0, 1, false);
    v.model.warns(!v.empty && v.shaken > 0);
    const y = ground(box.x, box.z);
    v.object.position.set(box.x, y, box.z);
    v.object.rotation.set(0, -box.heading, v.object.rotation.z, "YZX");
    v.shadow.position.set(box.x, y + 0.04, box.z);
    v.shadow.rotation.y = -box.heading;
    if (slide.rests < 0.3) return;
    if (v.empty) {
      v.slide = null;
      return;
    }
    v.shaken = Math.max(0, v.shaken - dt);
    if (v.shaken) return;
    const { itinerary } = v;
    let best = { d: v.d, gap: Infinity };
    for (let d = Math.max(2, v.d - 14); d < Math.min(itinerary.end(v.d) - ROAD_END, v.d + 14); d += 0.5) {
      const q = itinerary.en(d);
      const gap = d2([q.x, q.z], [box.x, box.z]);
      if (gap < best.gap) best = { d, gap };
    }
    const q = itinerary.en(best.d);
    const skew = wrapAngle(box.heading - q.heading);
    if (best.gap > SHAKEN.far || Math.abs(skew) > SHAKEN.turned) {
      if (!this.unseen(v.object.position, camera) || !this.elsewhere(v, camera, around)) return;
    } else {
      const side = (box.z - q.z) * Math.cos(q.heading) - (box.x - q.x) * Math.sin(q.heading);
      Object.assign(v, { slide: null, d: best.d, side, aim: 0, skew, v: 0, stuck: 0, back: 0 });
    }
    v.model.warns(false);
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

  /** The same, `ahead` meters further on the way it drives. */
  private boxAhead(v: DrivingCar, ahead: number, side: number) {
    return this.boxOf(v, Math.min(v.d + ahead, v.itinerary.end(v.d)), side);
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
    // What already touches the car will not be avoided by standing still. Side by side, whoever is ahead goes first.
    const here = this.boxOf(v, v.d, v.side);
    const rest = list.filter((o) => !touch(here, o) && !follows(o, here));
    for (let k = CHECK; k < sight; k += CHECK) {
      const box = this.boxAhead(v, k, v.side + clamp(aim - v.side, -SWERVE * k, SWERVE * k));
      const hit = rest.find((o) => touch(box, o, 0.25));
      if (!hit) continue;
      this.blocker = hit;
      return k - CHECK;
    }
    this.blocker = null;
    return sight;
  }

  /** Nobody comes the other way on the lane that overtaking would take. */
  private oncoming(v: DrivingCar) {
    const here = this.boxes.get(v)!;
    const [c, s] = [Math.cos(here.heading), Math.sin(here.heading)];
    const comes = (o: Box) => {
      const [dx, dz] = [o.x - here.x, o.z - here.z];
      const ahead = dx * c + dz * s;
      return ahead > 0 && ahead < OVERTAKING && Math.abs(dz * c - dx * s) < 6 && Math.abs(wrapAngle(o.heading - here.heading)) > 1.9;
    };
    for (const [o, box] of this.boxes) if (o !== v && comes(box)) return true;
    const player = this.others[0];
    return player.half > 0.5 && comes(player);
  }

  /** Waiting for somebody ends with the horn: a short one, then longer and longer. */
  private loseTemper(v: DrivingCar, blocker: Box | null, dt: number, camera: THREE.Vector3) {
    if (!blocker || v.v > 0.5) {
      v.waiting = Math.max(0, v.waiting - dt * 3);
      if (!v.waiting) v.losesTemper = between(TEMPER.first) / v.nerve;
      return;
    }
    v.waiting += dt;
    if (v.waiting < v.losesTemper || this.quiet > 0) return;
    v.losesTemper = v.waiting + between(TEMPER.again) / v.nerve;
    if (v.manner === "patient") v.stuck = Math.max(v.stuck, PATIENCE.around);
    const calls = MANNERS[v.manner](v.waiting);
    if (!calls.length || v.object.position.distanceTo(camera) > EARSHOT) return;
    this.quiet = SILENCE + calls.reduce((t, s) => t + s, 0);
    const atPlayer = blocker === this.others[0];
    // Nobody honks at someone who crosses the street, or for long at a car that waits too.
    if (!atPlayer && blocker.half < 0.5) return;
    v.answer = atPlayer ? 0.5 : 0;
    this.street.honk(v, atPlayer ? calls : [0.12], atPlayer);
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
      if (turn > 0.6 && turn < 2.5 && onRight) for (const t of [0.7, 1.4]) list.push(this.boxAhead(o, o.v * t, o.side));
    }
    return list;
  }

  private rollOn(v: DrivingCar, dt: number, time: number, camera: THREE.Vector3, around: V2) {
    const { going } = v.model;
    if (going.value === 1) {
      if (Math.random() < dt * 4) this.elsewhere(v, camera, around);
      return;
    }
    const list = this.around(v, SIGHT);
    const before = v.v;
    let from = v.d;
    v.hurry = Math.max(0, v.hurry - dt);
    v.answer = Math.max(0, v.answer - dt);
    v.giving = Math.max(0, v.giving - dt);
    v.crosses = Math.max(0, v.crosses - dt);
    this.face(v, list, dt, time);
    if (v.back > 0) {
      v.back -= dt;
      if (v.faced) this.passesOn(v, list);
      const behind = this.boxOf(v, v.d - 0.9, v.side);
      const fastest = v.faced ? clamp(this.coming + 0.4, 1.2, FACES.backs) : 1.2;
      v.v = v.d < 8 || list.some((o) => touch(behind, o, 0.4)) ? 0 : Math.min(fastest, v.v + 3 * dt);
      v.d -= v.v * dt;
    } else {
      const free = this.room(v, v.aim, v.stuck > 3 ? list : [...list, ...this.priorities(v)]);
      const { blocker } = this;
      const slowed = this.bikes.has(blocker!) && v.v < SLOW;
      v.behind = slowed ? v.behind + dt : Math.max(0, v.behind - dt);
      const bend = Math.abs(wrapAngle(this.boxAhead(v, 7, 0).heading - v.itinerary.en(v.d).heading));
      if (v.giving) this.giveWay(v, list, time);
      const pace = CRUISE * v.nerve * (v.hurry > 0 ? 1.2 + 0.15 * v.urged : 1);
      // Once aside, they let the other one go first.
      const waits = v.giving > 0 && Math.abs(v.aim) > 0.5 && Math.abs(v.aim - v.side) < 0.5 ? GIVES.pace : Infinity;
      const cruise = clamp(pace - bend * 6, 2.8, pace) * (Math.abs(v.aim - v.side) > 0.3 && v.v < 3 ? 0.6 : 1);
      const speed = Math.min(
        cruise,
        stopping(free < SIGHT ? free - GAP : Infinity),
        waits,
        v.crosses ? GIVES.pace + 1 : stopping(this.redLight(v, time)),
        this.nextStop(v, dt),
        this.cushionAhead(v),
        Math.max(0.5, stopping(v.lineEnd - v.d)),
      );
      v.v += clamp(speed - v.v, -8 * dt, 2.2 * dt);
      if (v.v < 0.05 && speed < 0.3) v.v = 0;
      v.stuck = free < GAP + 1 && v.v < 0.4 ? v.stuck + dt : Math.max(0, v.stuck - dt * 2);
      // The others of the queue only wait: the first one says why.
      const holds = v.v < 0.2 && ((v.stuck > WARNS.after && ![...this.boxes.values()].includes(blocker!)) || (v.halt > 0 && v.model.refuse));
      v.blinks = holds ? WARNS.keeps : Math.max(0, v.blinks - dt);
      v.model.warns(v.blinks > 0);
      this.goAround(v, list);
      this.loseTemper(v, free < GAP + 1 ? blocker : null, dt, camera);
      const step = v.v * dt;
      const here = this.boxes.get(v)!;
      const clear = (side: number) => {
        const box = this.boxOf(v, v.d + step, side);
        // Side by side for too long, two bodies may brush past each other.
        const slack = v.stuck > 5 ? -0.18 : 0;
        return !list.some((o) => touch(box, o, slack) && !touch(here, o, slack)) && (side === toward || this.drivable(box));
      };
      // Whatever happens above, two bodies never overlap: beside somebody, straight on, or a little further away, until there is room.
      const toward = v.side + clamp(v.aim - v.side, -SWERVE * step, SWERVE * step);
      const side = [toward, v.side, v.side - SWERVE * step, v.side + SWERVE * step].find(clear);
      if (side !== undefined) [v.d, v.side] = [v.d + step, side];
      else [v.v, v.stuck] = [0, v.stuck + dt * 3];
      if (v.stuck > PATIENCE.leave && this.unseen(v.object.position, camera)) this.elsewhere(v, camera, around);
      // Not everybody at the same time: two cars nose to nose would start again together.
      else if (v.stuck > PATIENCE.back / v.nerve) [v.back, v.stuck] = [2.5, PATIENCE.around];
    }
    if (v.d > v.lineEnd) [v.d, v.v, v.halt] = [v.lineEnd, 0, TERMINUS];
    going.value = clamp((v.d - v.itinerary.end(v.d) + ROAD_END) / GOES_OVER, 0, 1);
    if (going.value === 1) {
      this.boxes.delete(v);
      v.object.position.set(...NOWHERE);
      return;
    }
    // Checked now and then: a car far behind is worth more in the next street.
    if (Math.random() < dt * 0.6 && d2([v.object.position.x, v.object.position.z], around) > LEFT_BEHIND) this.elsewhere(v, camera, around);
    if (Math.abs(v.d - from) > 3) from = v.d;

    v.skew *= Math.exp(-Math.abs(v.d - from) / STRAIGHTENS);
    const p = this.boxOf(v, v.d, v.side);
    p.heading += v.skew;
    this.boxes.set(v, p);
    const heading = p.heading + (v.back > 0 || v.v < 0.2 ? 0 : clamp((v.aim - v.side) * 0.4, -SWERVE, SWERVE));
    const steering = clamp(wrapAngle(v.itinerary.en(v.d + 2.6).heading - p.heading) * 0.9 + heading - p.heading, -0.55, 0.55);
    v.model.doors?.move(v.halt > 1.4 && v.v < 0.05, dt);
    v.model.roll(v.d - from, steering, v.v < before - dt * 0.6 || v.v < 0.3 ? 1 : 0, v.answer > 0.32 || (v.answer > 0 && v.answer < 0.18));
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

  /** Speed allowed by the next stop of a bus: people get on and off, then it goes on. */
  private nextStop(v: DrivingCar, dt: number) {
    const s = v.stops.find((s) => s !== v.served && s > v.d - 0.5 && s < v.d + 40);
    if (s === undefined) return Infinity;
    if (s - v.d > 0.4) return Math.max(0.5, stopping(s - v.d - 0.2));
    v.halt ||= between(v.model.refuse ? BINS.wait : AT_STOP.wait);
    // Asked to leave, a bus closes its doors.
    v.halt = Math.max(0, v.halt - dt * (v.giving && v.halt !== TERMINUS ? 4 : 1));
    if (!v.halt) v.served = s;
    return 0;
  }

  /** Listed again only when a district opens or closes. */
  private listed: { zone: Zone | null; cushions: V2[] } = { zone: null, cushions: [] };
  /** Everybody slows down for a speed cushion, and drives on once over it. */
  private cushionAhead(v: DrivingCar) {
    const { x, z } = v.object.position;
    const { heading } = this.boxes.get(v)!;
    const { zone } = this.street;
    if (this.listed.zone !== zone) this.listed = { zone, cushions: this.street.cushions() };
    const ahead = this.listed.cushions.some(([a, b]) => {
      const [dx, dz] = [a - x, b - z];
      const along = dx * Math.cos(heading) + dz * Math.sin(heading);
      return along > -2 && along < OVER_CUSHION.from && Math.abs(dz * Math.cos(heading) - dx * Math.sin(heading)) < 2.5;
    });
    return ahead ? OVER_CUSHION.pace : Infinity;
  }

  /** Distance left before the red light, in meters. */
  private redLight(v: DrivingCar, time: number) {
    const front = v.model.design.dimensions.length / 2 + 1.2;
    const end = v.itinerary.end(v.d);
    const red = v.lights.find(({ s, light }) => s - v.d > front - 1 && s - v.d < 26 && s < end && this.street.lightColor(light, time) > 0);
    return red ? Math.max(0, red.s - v.d - front) : Infinity;
  }

  /** On the carriageway, clear of walls and posts. */
  private drivable({ x, z, wide }: Box) {
    return this.street.road(x, z) > 0.5 && !this.street.walls.pushOut({ x, z }, wide + 0.1).hit;
  }

  /** Passes beside what does not move, then comes back to its lane as soon as there is room. */
  private goAround(v: DrivingCar, list: Box[]) {
    if (v.aim !== 0 && !v.giving && this.room(v, 0, list, 12) >= 12) v.aim = 0;
    // Twelve meters do not slip past anything: a bus waits.
    if (v.stops.length || (v.giving && v.aim !== 0)) return;
    const overtakes = v.behind > 1 && v.aim === 0;
    if ((v.stuck < PATIENCE.around / v.nerve && !overtakes) || Math.abs(v.aim - v.side) > 0.3) return;
    if (overtakes && this.oncoming(v)) return;
    for (const aim of overtakes ? PASSING : DETOURS) {
      if (this.room(v, aim, list, 15) < 15) continue;
      let clear = true;
      for (let k = 2; k < 15 && clear; k += 1.5) clear = this.drivable(this.boxAhead(v, k, v.side + clamp(aim - v.side, -SWERVE * k, SWERVE * k)));
      if (!clear) continue;
      v.aim = aim;
      v.stuck = v.behind = 0;
      return;
    }
  }

  private unseen(p: THREE.Vector3, camera: THREE.Vector3) {
    const d = Math.hypot(p.x - camera.x, p.z - camera.z);
    if (d > this.gone + 4) return true;
    if (d < 14) return false;
    this.sphere.set(p, 6.5);
    return !this.frustum.intersectsSphere(this.sphere) || this.behindBuildings(p, camera);
  }

  /** From the street, buildings hide everything around this point. */
  private behindBuildings({ x, z }: THREE.Vector3, camera: THREE.Vector3) {
    const { ground, walls } = this.street;
    if (camera.y - ground(camera.x, camera.z) > OVER_THE_ROOFS) return false;
    const [w, d] = [4 / Math.hypot(x - camera.x, z - camera.z), [x - camera.x, z - camera.z]];
    return [-1, -0.5, 0, 0.5, 1].every((k) => walls.hides([camera.x, camera.z], [x - d[1] * w * k, z + d[0] * w * k]));
  }

  /** Puts a car somewhere else on its itinerary, out of sight, in the streets around the player if it goes there. */
  private elsewhere(v: DrivingCar, camera: THREE.Vector3, around: V2) {
    if (v.lineEnd < Infinity) return false;
    const { itinerary } = v;
    const spots: { d: number; note: number; p: THREE.Vector3 }[] = [];
    const away = ({ x, z }: { x: number; z: number }) => d2([x, z], around);
    for (let k = 1; k < 48; k++) {
      const d = 4 + ((v.d + k * 67) % Math.max(1, itinerary.length - 20));
      const here = itinerary.en(d);
      const passes = Math.min(...SOON.map((m) => away(itinerary.en(Math.min(d + m, itinerary.end(d))))));
      spots.push({ d, note: Math.abs(away(here) - COMES_BACK) + passes, p: new THREE.Vector3(here.x, camera.y - 1, here.z) });
    }
    return spots.sort((a, b) => a.note - b.note).some(({ d, p }) => this.unseen(p, camera) && this.settle(v, d));
  }

  private settle(v: DrivingCar, d: number) {
    if (v.itinerary.end(d) - d < ROAD_END + 20) return false;
    const box = this.boxOf(v, d, 0);
    for (const [o, other] of this.boxes) if (o !== v && touch(box, other, 3)) return false;
    if (this.others.some((o) => touch(box, o, 3))) return false;
    Object.assign(v, {
      slide: null,
      skew: 0,
      d,
      v: 4,
      side: 0,
      aim: 0,
      stuck: 0,
      back: 0,
      faced: 0,
      waiting: 0,
      behind: 0,
      halt: 0,
      served: -1,
      giving: 0,
      crosses: 0,
    });
    v.model.going.value = 0;
    v.object.rotation.y = -box.heading;
    v.model.refuse?.back();
    this.boxes.set(v, box);
    return true;
  }

  /** The player's car hits a cyclist at the velocity (`vx`, `vz`): the bike falls, and whoever was on it is given back, where they were. */
  unseat(
    { x, z }: { x: number; z: number },
    radius: number,
    vx: number,
    vz: number,
  ): { at: THREE.Vector3; heading: number; v: number; who: string } | null {
    const speed = Math.hypot(vx, vz);
    if (speed < UNSEATS) return null;
    for (const c of this.cyclists) {
      const { group } = c.bike;
      const [dx, dz] = [group.position.x - x, group.position.z - z];
      if (c.down || !group.visible || Math.hypot(dx, dz) > radius + 0.6 || dx * vx + dz * vz <= 0) continue;
      const heading = -group.rotation.y;
      const v = c.v;
      // Even a gentle knock sends it a few meters away.
      const thrown = Math.max(0.55, 4.5 / speed);
      c.down = { vx: vx * thrown, vz: vz * thrown, way: Math.sin(heading) * vx - Math.cos(heading) * vz > 0 ? -1 : 1 };
      c.v = 0;
      c.bike.mount(false);
      return { at: group.position.clone(), heading, v, who: c.bike.cyclist!.name };
    }
    return null;
  }
  /** The bike slides on its side, then lies there until nobody looks. */
  private lies(c: RidingCyclist, down: NonNullable<RidingCyclist["down"]>, dt: number, camera: THREE.Vector3) {
    const { group } = c.bike;
    const speed = Math.hypot(down.vx, down.vz);
    const kept = speed > 0 ? Math.max(0, 1 - (SCRAPES * dt) / speed) : 0;
    [down.vx, down.vz] = [down.vx * kept, down.vz * kept];
    const p = { x: group.position.x + down.vx * dt, z: group.position.z + down.vz * dt };
    // It ends up beside the lane: left in the middle, it would hold the whole street.
    const q = c.itinerary.en(c.d);
    const aside = (p.z - q.z) * Math.cos(q.heading) - (p.x - q.x) * Math.sin(q.heading);
    const off = Math.abs(aside) < BESIDE ? Math.sign(aside || 1) * Math.min(1.6, BESIDE - Math.abs(aside)) * dt * (speed > 0.1 ? 1 : 0) : 0;
    p.x -= Math.sin(q.heading) * off;
    p.z += Math.cos(q.heading) * off;
    const out = this.street.walls.pushOut(p, 0.5, true);
    group.position.set(p.x + out.x, this.street.ground(p.x, p.z) + 0.06, p.z + out.z);
    group.rotation.x += (down.way * 1.42 - group.rotation.x) * Math.min(1, dt * 7);
    group.rotation.y += speed * 0.35 * dt * down.way;
    c.shadow.position.set(group.position.x, group.position.y - 0.03, group.position.z);
    if (speed > 0.1 || !this.unseen(group.position, camera)) return;
    c.down = null;
    group.rotation.x = 0;
    c.bike.mount(true);
    Object.assign(c, { d: (c.d + 140) % (c.itinerary.length - 10), stuck: 0, side: 0, aim: 0 });
  }

  private pedal(c: RidingCyclist, dt: number, camera: THREE.Vector3) {
    if (c.down) return this.lies(c, c.down, dt, camera);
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
    const { walls } = this.street;
    const passes = (side: number) => room(side) >= 7 && [0, 2, 4, 6].every((k) => !walls.pushOut(at(c.d + k, side), 0.4).hit);
    const onRoad = (side: number) => passes(side) && [0, 3, 6].every((k) => this.street.road(...middle(at(c.d + k, side))) > 0.5);
    const free = room(c.aim);
    c.stuck = free < 1.6 ? c.stuck + dt : 0;
    c.giving = Math.max(0, c.giving - dt);
    // Against the traffic, the player comes straight at them: they squeeze to the right, then get off and back away.
    const player = this.others[0];
    const [ex, ez] = [player.x - here.x, player.z - here.z];
    const [cos, sin] = [Math.cos(here.heading), Math.sin(here.heading)];
    const [ahead, across] = [ex * cos + ez * sin, ez * cos - ex * sin];
    const faced = player.half > 0.8 && ahead > 0 && ahead < 16 && Math.abs(across) < 1.6 && Math.abs(wrapAngle(player.heading - here.heading)) > 2.3;
    if (faced) c.giving = Math.max(c.giving, 1);
    // Now and then only: the place to ride does not change at each image.
    if (Math.random() < dt * 4 || c.stuck > 1) {
      const aim = c.giving ? SQUEEZES.find(passes) : [KEEPS_RIGHT, KEEPS_RIGHT * 0.5].find(onRoad);
      // A bike slips past what is stopped, on the side where there is room.
      if (aim !== undefined) c.aim = aim;
      else if (c.stuck > 1) c.aim = [0, -1, 1, -1.7, 1.7, -2.4, 2.4].find(passes) ?? c.aim;
      else if (room(0) >= 7) c.aim = 0;
    }
    // Too close to what blocks the way to steer around it: off the saddle, aside with the bike, or back.
    if (c.stuck > (faced ? 0.5 : ON_FOOT.after)) {
      const step = (faced ? 1.4 : ON_FOOT.pace) * dt;
      const fits = (d: number, side: number) => !list.some((o) => touch(at(d, side), o, 0.1)) && !walls.pushOut(at(d, side), 0.4).hit;
      const goal = [1, -1, 1.6, -1.6, 2.2, -2.2].find((way) => fits(c.d, c.side + Math.sign(way) * 0.3) && fits(c.d + 1.6, c.side + way));
      if (goal) c.side += Math.sign(goal) * step;
      else if (c.d > 3 && fits(c.d - 0.6, c.side)) c.d -= step;
    }
    const bend = Math.abs(wrapAngle(itinerary.en(c.d + 4).heading - here.heading));
    const aim = free < 7 ? Math.min(5, stopping(free - 0.8)) : clamp(5 - bend * 3, 2.2, 5);
    c.v += clamp(aim - c.v, -6 * dt, 1.4 * dt);
    // Only when stopping: the first push on the pedals is smaller than that, and it would be lost at each image.
    if (c.v < 0.05 && aim < 0.3) c.v = 0;
    const step = c.v * dt;
    c.d += step;
    c.side += clamp(c.aim - c.side, -0.4 * step, 0.4 * step);
    if (c.d > itinerary.length - 8) c.d = 3;
    // Caught between two cars for good: the next street, once nobody looks.
    if (c.stuck > 9 && this.unseen(c.bike.group.position, camera))
      Object.assign(c, { d: (c.d + 70) % (itinerary.length - 10), stuck: 0, side: 0, aim: 0 });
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

const middle = ({ x, z }: Box): V2 => [x, z];
const busStops = (zone: Zone) => zone.osm.filter((o) => o.tags.highway === "bus_stop" && o.pts.length === 1).map((o) => o.pts[0]);

/** A vehicle that goes the same way, beside or behind. */
function follows(o: Box, me: Box) {
  const [c, s] = [Math.cos(me.heading), Math.sin(me.heading)];
  return o.half > 1 && Math.abs(wrapAngle(o.heading - me.heading)) < 0.7 && (o.x - me.x) * c + (o.z - me.z) * s < 0;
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

/** Where a bus halts: beside each stop on its right, its front door in front of the sign. `ahead`: from its middle to that door. */
function stopsOn(itinerary: Itinerary, stops: V2[], ahead: number) {
  const halts: number[] = [];
  for (let from = 0; from < itinerary.length; from = itinerary.end(from) + 3)
    for (const stop of stops) {
      let best = { d: AT_STOP.reach, s: -1 };
      for (let s = from + 20; s < itinerary.end(from) - 25; s++) {
        const d = d2(itinerary.pts[s], stop);
        if (d < best.d) best = { d, s };
      }
      if (best.s < 0) continue;
      const { x, z, heading } = itinerary.en(best.s);
      if ((stop[1] - z) * Math.cos(heading) - (stop[0] - x) * Math.sin(heading) > 0) halts.push(best.s - ahead);
    }
  return halts.sort((a, b) => a - b);
}

/** Where the truck that empties the bins halts, all along its way. */
const binsOn = (itinerary: Itinerary) =>
  Array.from({ length: Math.floor(itinerary.length / BINS.stride) }, (_, i) => (i + 0.7 + ((i * 0.618) % 1) * 0.5) * BINS.stride);

/** Traffic lights met along an itinerary, at the distance where it passes closest. */
function lightsOn(itinerary: Itinerary, lights: Light[]) {
  return lights.flatMap((light) => {
    const l: { s: number; light: Light }[] = [];
    const d = (i: number) => Math.hypot(itinerary.pts[i][0] - light.p[0], itinerary.pts[i][1] - light.p[1]);
    for (let i = 2; i < itinerary.length; i++) if (d(i) < 3 && d(i) <= d(i - 1) && d(i) < d(i + 1)) l.push({ s: i, light });
    return l;
  });
}
