import type { V2 } from "../shared/coordinates.ts";
import { clamp } from "../shared/geometry.ts";
import { type Command, push, type Terrain } from "./riding.ts";
import type { Mobile } from "./state.ts";

/** How a car drives. Forces are per kilogram: they are accelerations. */
export interface Handling {
  /** Power, in W/kg, and pull at low speed, in m/s². */
  power: number;
  pull: number;
  /** Share of the pull sent to the rear wheels. */
  rear: number;
  /** Grip of the tires, in g. */
  grip: number;
  /** What the brakes can do with a foot to the floor, in m/s², if the tires hold. */
  brakes?: number;
  /** In m/s. */
  topSpeed: number;
  /** Speed reached at the redline in each gear, in m/s; none for an electric car. */
  gears: number[] | null;
  /** In kilograms: what it weighs when it hits another car. */
  mass?: number;
}
const USUAL_MASS = 1600;
const USUAL_BRAKES = 19;
/** A wreck keeps this share of its brakes, and pulls to the side that was hit, in radians of steering. */
const WRECK = { brakes: 0.45, pulls: 0.075 };
/** How fast the foot reaches the pedal, then leaves it, per second. */
const FOOT = { presses: 16, lifts: 22 };

/** The player's car. `v` is its speed along its axis, `drift` across it, `spin` around itself. */
export interface Driver extends Mobile {
  drift: number;
  spin: number;
  steering: number;
  throttle: number;
  brake: number;
  /** Engine speed, from 0 (idle) to 1 (redline), and current gear, from 0. */
  rpm: number;
  gear: number;
  /** Time left before the next gear bites, in seconds. */
  shifting: number;
  /** Slip of the front and rear tires, from 0 to 1: marks, smoke and noise. */
  slip: [number, number];
  /** The body leans on its springs: angle and speed. */
  bodyRoll: number;
  rollSpeed: number;
  pitch: number;
  pitchSpeed: number;
  slope: number;
  /** The body bounces on its springs: height and speed. */
  heave: number;
  heaveSpeed: number;
  /** Strength of the last impact, in m/s; it fades within a second. */
  impact: number;
  /** From 0, as new, to 1, a wreck that still limps home. */
  damage: number;
  /** Which way the bent front pulls, from -1, left, to 1. */
  bent: number;
  /** Tires, front left, front right, rear left, rear right: from 0, as new, to 1, flat. Each hard edge wears them. */
  worn: [number, number, number, number];
  /** Blows of the last step, in the frame of the car, for whoever dents it: where, which way it pushes, speed in m/s, and whether a trunk or a post digs in. */
  blows: { x: number; z: number; dx: number; dz: number; speed: number; narrow?: boolean }[];
}
/** A tire is empty from here; an edge met harder than this, in meters times m/s, starts to wear it. */
export const FLAT = 1;
const TOUGH = 1.35;
/** Lowest edge that is felt, height from which it costs its full price, and beyond which the car was simply moved elsewhere; in meters. */
const EDGE = { felt: 0.035, full: 0.22, moved: 0.6 };

/**
 * An axle meets a curb or a platform. Climbing costs speed, more so when it is high and the car fast; the body jumps on its springs, and the tires thud.
 * `rise`: sudden change of height, in meters, under the front or the rear wheels; `tilt`: how much more on the left than on the right.
 */
export function bump(p: Driver, rise: number, front: boolean, tilt: number) {
  const pace = Math.abs(p.v);
  const height = Math.abs(rise);
  if (height < EDGE.felt || height > EDGE.moved || pace < 0.4) return;
  const hard = height * Math.min(pace, 16);
  if (rise > 0) p.v *= 1 - clamp(rise * (0.7 + pace * 0.05) * Math.min(1, rise / EDGE.full), 0, 0.5);
  p.pitchSpeed += clamp(rise * Math.min(pace, 12) * (front ? 1.1 : -1.1), -1.6, 1.6);
  p.rollSpeed += clamp(tilt * Math.min(pace, 12) * 0.9, -1.2, 1.2);
  p.heaveSpeed += clamp(rise * Math.min(pace, 14) * 0.55, -1.4, 1.4);
  p.impact = Math.max(p.impact, Math.min(4, hard * (rise > 0 ? 1.4 : 0.8)));
  if (rise > 0 && hard > TOUGH) {
    const left = tilt >= -0.02;
    const right = tilt <= 0.02;
    wear(p, front ? 0 : 2, (hard - TOUGH) * (left ? 0.3 : 0));
    wear(p, front ? 1 : 3, (hard - TOUGH) * (right ? 0.3 : 0));
  }
}
function wear(p: Driver, wheel: number, how: number) {
  p.worn[wheel] = Math.min(FLAT, p.worn[wheel] + how);
}
/** Flat tires, front then rear, on each side. */
const flats = (p: Driver) => p.worn.map((w) => (w >= FLAT ? 1 : 0));

export const newDriver = (): Driver => ({
  x: 0,
  y: 0,
  z: 0,
  heading: 0,
  v: 0,
  h: 0,
  vh: 0,
  drift: 0,
  spin: 0,
  steering: 0,
  throttle: 0,
  brake: 0,
  rpm: 0,
  gear: 0,
  shifting: 0,
  slip: [0, 0],
  bodyRoll: 0,
  rollSpeed: 0,
  pitch: 0,
  pitchSpeed: 0,
  slope: 0,
  heave: 0,
  heaveSpeed: 0,
  impact: 0,
  damage: 0,
  bent: 0,
  worn: [0, 0, 0, 0],
  blows: [],
});

const G = 9.81;
/** Real tires hold about 1 g. The game doubles it: the car goes where the player looks, in a street as on a boulevard. */
const HOLD = 1.75;
/** From the center of gravity to each axle, and its height, in meters. */
const FRONT = 1.36;
const REAR = 1.44;
const HEIGHT = 0.46;
const WHEELBASE = FRONT + REAR;
/** Resistance to rotation, divided by the mass. */
const INERTIA = 1.75;
const HALF_WIDTH = 0.96;
const REVERSE_SPEED = 9;
const SHIFT_TIME = 0.11;
/** How gently a car is slowed down before a street that is not ready, in m/s². */
const SLOWING = 2.2;
/** The physics advances by small steps: a tire reacts faster than an image. */
const STEP = 1 / 180;

/** Side grip used at a slip angle, from -1 to 1: it peaks around 8 degrees, then fades, which lets a slide start and be caught. */
const bite = (angle: number) => Math.sin(1.42 * Math.atan(9.5 * angle));

/** Someone stands on the way, in front or behind when backing up: the car brakes by itself, as recent cars do. */
function emergencyBraking(p: Driver, k: Command, people: Iterable<{ x: number; z: number }>) {
  const way = Math.abs(p.v) > 0.3 ? Math.sign(p.v) : k.brake > k.advance ? -1 : 1;
  const [cx, cz] = [Math.cos(p.heading) * way, Math.sin(p.heading) * way];
  const halt = (p.v * p.v) / 18 + 3.4;
  for (const q of people) {
    const ahead = (q.x - p.x) * cx + (q.z - p.z) * cz;
    const side = Math.abs((q.z - p.z) * cx - (q.x - p.x) * cz);
    if (ahead > 0 && ahead < halt && side < 1.35) return true;
  }
  return false;
}

/** Damage done by a blow, in m/s: nothing at walking pace, a scratch at 30 km/h, half a wreck at 100. */
const hurt = (blow: number) => 0.6 * (Math.max(0, blow - 4) / 26) ** 1.5;

/** A trunk or a post, where all the strength goes to one place, does more harm than a wall. */
const DIGS = 1.8;

/** What is left of the grip on a wet road. */
const WET = 0.62;

/** Free driving: weight that shifts, tires that let go little by little, a handbrake that throws the rear out. `rain`: from 0, dry, to 1. */
export function driver(p: Driver, k: Command, dt: number, terrain: Terrain, people: Iterable<{ x: number; z: number }>, asNew: Handling, rain = 0) {
  const before: V2 = [p.x, p.z];
  p.blows.length = 0;
  const [fl, fr, rl, rr] = flats(p);
  const flat = fl + fr + rl + rr;
  const car =
    flat || rain ? { ...asNew, grip: asNew.grip * (1 - (1 - WET) * rain) * (1 - 0.11 * flat), topSpeed: asNew.topSpeed * (flat ? 0.3 : 1) } : asNew;
  const emergency = emergencyBraking(p, k, people);
  const reversing = k.brake > 0.1 && p.v < 0.8 && !k.advance && !emergency;
  const goal = emergency ? 0 : reversing ? k.brake * 0.6 : k.advance;
  p.throttle += (goal - p.throttle) * Math.min(1, dt * (goal > p.throttle ? 9 : 16));
  const pressed = emergency ? 1 : reversing ? 0 : k.brake;
  p.brake += (pressed - p.brake) * Math.min(1, dt * (pressed > p.brake ? FOOT.presses : FOOT.lifts));
  if (p.brake < 0.01) p.brake = 0;

  // Steering: full lock when parking, a few degrees on the highway, and quicker to straighten than to turn. It helps catch a slide.
  const lock = clamp(0.7 / (1 + (Math.abs(p.v) / 19) ** 1.7), 0.07, 0.7);
  const catching = Math.abs(p.v) > 6 ? clamp(Math.atan2(p.drift, Math.abs(p.v)) * 0.75, -0.42, 0.42) : 0;
  // A flat tire drags the car to its side.
  const bent = p.bent * p.damage * (0.25 + p.brake) * WRECK.pulls;
  const drags = ((fr - fl + (rr - rl) * 0.4) * 0.055 + bent) * clamp(p.v / 6, 0, 1);
  const wanted = clamp(k.turn, -1, 1) * lock + catching + drags;
  const quick = Math.sign(wanted - p.steering) === Math.sign(p.steering) ? 9.5 : 15;
  p.steering += (wanted - p.steering) * Math.min(1, dt * quick);

  const most = Math.max(terrain.most?.(p) ?? Infinity, p.v - SLOWING * dt);
  const steps = Math.max(1, Math.ceil(dt / STEP));
  let felt: V2 = [0, 0];
  for (let i = 0; i < steps; i++) felt = roll(p, k.handbrake, reversing, dt / steps, car);
  // Never a sudden brake: it feels like a foot that eases off.
  if (p.v > most) p.v = most;
  shiftGears(p, dt, car);

  collide(p, terrain, dt, car.mass ?? USUAL_MASS);
  const held = terrain.limits.hold(p.x, p.z);
  if (held[0] !== p.x || held[1] !== p.z) p.v *= Math.exp(-dt * 12);
  [p.x, p.z] = held;
  if (!terrain.walls.isFree(before, [p.x, p.z])) {
    [p.x, p.z] = before;
    p.impact = Math.max(p.impact, Math.abs(p.v));
    p.damage = Math.min(1, p.damage + hurt(Math.abs(p.v)));
    p.v *= -0.2;
    p.drift = p.spin = 0;
  }
  p.impact *= Math.exp(-dt * 4);

  // Springs: the body dives, squats and leans, then settles with a slight rebound.
  const spring = (angle: number, speed: number, rest: number) => speed + ((rest - angle) * 95 - speed * 11) * dt;
  p.rollSpeed = spring(p.bodyRoll, p.rollSpeed, clamp(felt[1] * 0.0052, -0.075, 0.075));
  p.bodyRoll += p.rollSpeed * dt;
  p.pitchSpeed = spring(p.pitch, p.pitchSpeed, clamp(felt[0] * (felt[0] < 0 ? 0.0042 : 0.0034), -0.075, 0.045));
  p.pitch = clamp(p.pitch + p.pitchSpeed * dt, -0.16, 0.16);
  p.heaveSpeed = spring(p.heave, p.heaveSpeed, 0);
  p.heave = clamp(p.heave + p.heaveSpeed * dt, -0.07, 0.16);
}

/** One small step of physics. Returns the acceleration felt, along the car and across it. */
function roll(p: Driver, handbrake: boolean, reversing: boolean, dt: number, car: Handling): V2 {
  const { v, drift, spin, steering } = p;
  const fast = Math.abs(v);
  const way = v < 0 ? -1 : 1;

  // Along the car: motor, brakes, air, tires, slope. A damaged motor has less breath.
  const biting = (p.shifting > 0 ? 0.25 : 1) * (1 - 0.45 * p.damage);
  let motor = p.throttle * biting * Math.min(car.pull, car.power / Math.max(4, fast));
  if (fast > (reversing ? REVERSE_SPEED : car.topSpeed * (1 - 0.4 * p.damage))) motor = 0;
  if (reversing) motor = -motor;
  const coasting = p.throttle < 0.05 ? (car.gears ? 0.9 : 1.9) : 0;
  const drag = (0.16 + coasting + 0.00042 * v * v) * Math.min(1, fast / 0.6);

  // The weight goes back when pulling and forward when braking: the tires that carry it grip more.
  const lean = clamp((motor - way * p.brake * 9) * (HEIGHT / WHEELBASE), -2.2, 2.2);
  const limitFront = Math.max(1, (G * REAR) / WHEELBASE - lean) * car.grip * HOLD;
  const limitRear = Math.max(1, (G * FRONT) / WHEELBASE + lean) * car.grip * HOLD;

  const brakes = p.brake * (car.brakes ?? USUAL_BRAKES) * (1 - (1 - WRECK.brakes) * p.damage);
  let alongFront = motor * (1 - car.rear) - way * Math.min(brakes * 0.62, limitFront * 0.96) * Math.min(1, fast / 0.4);
  let alongRear = motor * car.rear - way * Math.min(brakes * 0.38, limitRear * 0.9) * Math.min(1, fast / 0.4);
  if (handbrake) alongRear = -way * limitRear * 0.62 * Math.min(1, fast / 0.4);
  alongFront = clamp(alongFront, -limitFront, limitFront);
  const spinning = Math.max(0, Math.abs(alongRear) / limitRear - 1);
  alongRear = clamp(alongRear, -limitRear, limitRear);

  // Across the car: what is left of the grip answers the slip angle.
  const reach = Math.max(2.2, fast);
  const angleFront = Math.atan2(drift + FRONT * spin, reach) - steering * way;
  const angleRear = Math.atan2(drift - REAR * spin, reach);
  const left = (along: number, limit: number) => Math.sqrt(Math.max(0.12, 1 - (along / limit) ** 2));
  const holdRear = handbrake ? 0.42 : left(alongRear, limitRear) * (spinning ? 0.75 : 1);
  const acrossFront = -limitFront * left(alongFront, limitFront) * bite(angleFront);
  const acrossRear = -limitRear * holdRear * bite(angleRear);

  const climb = G * Math.sin(p.slope);
  const along = alongFront * Math.cos(steering) - acrossFront * Math.sin(steering) + alongRear - way * drag - climb;
  const across = acrossFront * Math.cos(steering) + alongFront * Math.sin(steering) + acrossRear;
  const turn = (FRONT * (acrossFront * Math.cos(steering) + alongFront * Math.sin(steering)) - REAR * acrossRear) / INERTIA;

  p.v += (along + drift * spin) * dt;
  p.drift += (across - v * spin) * dt;
  p.spin += (turn - spin * (handbrake ? 0.5 : 1.6)) * dt;

  // At parking speed, tires roll without slipping: the car simply follows its front wheels. A car that slides sideways is not at parking speed.
  const slow = 1 - clamp((Math.hypot(v, drift) - 1.5) / 3, 0, 1);
  if (slow > 0) {
    const k = Math.min(1, slow * dt * 25);
    p.spin += ((v * Math.tan(steering)) / WHEELBASE - p.spin) * k;
    p.drift += clamp((p.spin * REAR - p.drift) * k, -0.6 * G * dt, 0.6 * G * dt);
  }
  // At rest it holds by itself, on a slope too.
  if (Math.hypot(p.v, p.drift) < 0.06 && p.throttle < 0.02) p.v = p.drift = p.spin = 0;

  p.heading += p.spin * dt;
  const [cx, cz] = [Math.cos(p.heading), Math.sin(p.heading)];
  p.x += (cx * p.v - cz * p.drift) * dt;
  p.z += (cz * p.v + cx * p.drift) * dt;

  const scrub = (angle: number) => clamp((Math.abs(angle) - 0.13) / 0.3, 0, 1) * clamp(fast / 6, 0, 1);
  const fade = Math.min(1, dt * 20);
  // Asked for more than they hold, the front tires cry.
  const locks = clamp((brakes * 0.62) / limitFront - 0.9, 0, 0.5) * clamp(fast / 8, 0, 1) * 1.4;
  p.slip[0] += (Math.max(scrub(angleFront), locks) - p.slip[0]) * fade;
  p.slip[1] += (Math.max(scrub(angleRear), handbrake ? clamp(fast / 5, 0, 1) * 0.9 : 0, Math.min(1, spinning * 1.6)) - p.slip[1]) * fade;
  return [along, across];
}

/** Four discs cover the body: it slides along a wall, bounces a little, and turns when only one corner hits. */
function collide(p: Driver, terrain: Terrain, dt: number, mass: number) {
  for (const d of [1.45, 0.5, -0.5, -1.45]) {
    const [cx, cz] = [Math.cos(p.heading), Math.sin(p.heading)];
    const at = { x: p.x + cx * d, z: p.z + cz * d };
    // A post or a bin hit fast enough gives way, and takes some speed with it.
    const pace = Math.hypot(p.v, p.drift);
    const spent = terrain.knock?.(at, HALF_WIDTH, cx * p.v - cz * p.drift, cz * p.v + cx * p.drift) ?? 0;
    if (spent) {
      const kept = Math.sqrt(Math.max(0, 1 - (spent / pace) ** 2));
      p.v *= kept;
      p.drift *= kept;
      p.spin += d * 0.02 * spent * (p.spin < 0 ? -1 : 1);
      p.impact = Math.max(p.impact, 1.5 + spent * 0.4);
      p.damage = Math.min(1, p.damage + hurt(spent) * 0.5);
      if (spent > 3) p.blows.push({ x: Math.sign(d) * 2.1, z: 0, dx: -Math.sign(d), dz: 0, speed: spent });
    }
    const impact = push(terrain, at, HALF_WIDTH);
    if (!impact.hit) continue;
    p.x += impact.x;
    p.z += impact.z;
    const l = Math.hypot(impact.x, impact.z);
    if (l < 1e-6) continue;
    const [nx, nz] = [impact.x / l, impact.z / l];
    // Speed of this corner toward the obstacle.
    const { met } = impact;
    const [ox, oz] = met?.velocity ?? [0, 0];
    const vx = cx * p.v - cz * (p.drift + p.spin * d) - ox;
    const vz = cz * p.v + cx * (p.drift + p.spin * d) - oz;
    const closing = -(vx * nx + vz * nz);
    if (closing <= 0) continue;
    // Two cars share the blow: the lighter one takes most of it. A wall keeps nothing for itself.
    const share = met ? met.mass / (mass + met.mass) : 1;
    const toward = closing * Math.min(1, share * 1.5);
    p.impact = Math.max(p.impact, toward);
    p.damage = Math.min(1, p.damage + hurt(toward) * (impact.narrow ? DIGS : 1));
    if (toward > 3) {
      // In the frame of the car: ahead, and to the right.
      const [ahead, right] = [nx * cx + nz * cz, nz * cx - nx * cz];
      if (d > 0) p.bent = clamp(p.bent - Math.sign(right || d) * toward * 0.06, -1, 1);
      p.blows.push({
        x: d - ahead * (Math.abs(d) > 1 ? 0.85 : 0.2),
        z: -right * HALF_WIDTH,
        dx: ahead,
        dz: right,
        speed: toward,
        narrow: impact.narrow,
      });
      if (toward > 9 && Math.abs(d) > 1) wear(p, (d > 0 ? 0 : 2) + (right < 0 ? 1 : 0), (toward - 9) * 0.06);
    }
    const lever = d * (cx * nz - cz * nx);
    const kick = (closing * share * 1.18) / (1 + (lever * lever) / INERTIA);
    if (met) {
      const given = (kick * mass) / met.mass;
      met.shove([-nx * given, -nz * given], [at.x - nx * HALF_WIDTH, at.z - nz * HALF_WIDTH]);
    }
    p.v += (nx * cx + nz * cz) * kick;
    p.drift += (nz * cx - nx * cz) * kick;
    p.spin = clamp(p.spin + (lever * kick) / INERTIA, -3.5, 3.5);
    p.v *= 1 - Math.min(0.06, dt * 0.9);
  }
}

/** Automatic gearbox: up at the redline, down when the engine falls asleep or when the driver floors it. */
function shiftGears(p: Driver, dt: number, { gears, topSpeed }: Handling) {
  const fast = Math.abs(p.v);
  if (!gears) {
    p.rpm = Math.min(1, fast / topSpeed);
    return;
  }
  p.shifting = Math.max(0, p.shifting - dt);
  const change = (gear: number) => {
    p.gear = gear;
    p.shifting = SHIFT_TIME;
  };
  const up = 0.62 + 0.36 * p.throttle;
  if (!p.shifting && fast / gears[p.gear] > up && p.gear < gears.length - 1 && p.slip[1] < 0.8) change(p.gear + 1);
  else if (!p.shifting && p.gear > 0 && fast / gears[p.gear - 1] < 0.42 + 0.34 * p.throttle) change(p.gear - 1);
  // Launch and wheelspin: the engine runs ahead of the wheels.
  const launch = fast < 7 ? p.throttle * 0.42 * (1 - fast / 9) : 0;
  const aim = clamp(Math.max(fast / gears[p.gear], launch) + p.slip[1] * p.throttle * 0.18, 0, 1);
  p.rpm += (aim - p.rpm) * Math.min(1, dt * (aim > p.rpm ? 11 : 8));
}
