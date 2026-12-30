import type { Area, V2 } from "../shared/coordinates.ts";
import { clamp, d2, wrapAngle } from "../shared/geometry.ts";
import type { Grip } from "../world/life/human.ts";
import type { Itinerary } from "./itinerary.ts";
import type { Obstacles } from "./obstacles.ts";
import type { Struck } from "./shoving.ts";
import { type Cyclist, GRAVITY, type Mobile, WHEELBASE } from "./state.ts";

/** What the player asks for, whatever the device. */
export interface Command {
  /** From 0 to 1. */
  advance: number;
  brake: number;
  /** -1 to the left, 1 to the right. */
  turn: number;
  fast: boolean;
  wheelie: boolean;
  handbrake: boolean;
  /** Aerial view: turns around the aimed point, -1 to the left, 1 to the right. */
  pivot: number;
  /** The thumb is on the touch stick. */
  touch: boolean;
}
/** Space taken by a moving object: x, z, radius, and what it is when it can be pushed or pushes back. */
export type Circle = [x: number, z: number, radius: number, struck?: Struck];
export interface Terrain {
  ground: (x: number, z: number) => number;
  walls: Obstacles;
  /** Cars, bikes and trams of the moment. */
  movers: () => Iterable<Circle>;
  /** The player does not leave this ground. */
  limits: Area;
  /** Under this ceiling, the camera stays low. */
  ceiling?: (x: number, z: number) => number;
  /** Water at this point: one falls into it instead of landing. */
  water?: (p: V2) => boolean;
  /** Fastest speed for a car here, in m/s: lower when the street ahead is still being prepared. */
  most?: (p: Mobile) => number;
  /** Breaks what a disc hits at this velocity, if it is weak enough. Returns the speed that it costs, in m/s, or 0. */
  knock?: (at: { x: number; z: number }, radius: number, vx: number, vz: number) => number;
}

/** Pushes a disc out of walls and vehicles. */
export function push({ walls, movers }: Terrain, p: { x: number; z: number }, radius: number, over = 0) {
  const wall = walls.pushOut(p, radius, true, over);
  let { x, z, hit } = wall;
  let met: Struck | undefined;
  // Down in a car park, the traffic passes overhead.
  for (const [cx, cz, r, struck] of walls.cellar(p.x, p.z) ? [] : movers()) {
    const nx = p.x + x - cx;
    const nz = p.z + z - cz;
    const l = Math.hypot(nx, nz);
    if (l >= r + radius || l <= 1e-4) continue;
    x += (nx / l) * (r + radius - l);
    z += (nz / l) * (r + radius - l);
    hit = true;
    met = struck ?? met;
  }
  return { x, z, hit, narrow: wall.narrow, met: wall.hit ? undefined : met };
}

function keepInside(p: { x: number; z: number }, limits: Area) {
  [p.x, p.z] = limits.hold(p.x, p.z);
}

/** Free ride on the bike. Returns true if the cyclist is pedaling. */
export function ride(c: Cyclist, k: Command, dt: number, terrain: Terrain) {
  const { ground, walls, limits } = terrain;
  const before: V2 = [c.x, c.z];
  // An electric bike pushed hard: 32 km/h at ease, 54 km/h when standing on the pedals.
  const vmax = k.fast ? 15 : 9;
  const dx = Math.cos(c.heading) * 1.2;
  const dz = Math.sin(c.heading) * 1.2;
  const slope = (ground(c.x + dx, c.z + dz) - ground(c.x - dx, c.z - dz)) / 2.4;

  const legPower = k.advance * (c.v < vmax ? (k.fast ? 5.2 : 3.6) : 0);
  const braking = k.brake * (c.v > 0.1 ? 7.5 : 1.6);
  const friction = Math.sign(c.v) * (0.25 + c.v * c.v * 0.018);
  const side = Math.abs(c.v) > 0.3 ? clamp(slope, -0.15, 0.15) * 6 : 0;
  c.v += (legPower - braking - friction - side) * dt;
  const coasting = !k.advance && !k.brake && Math.abs(c.v) < 0.12;
  c.v = coasting ? 0 : clamp(c.v, -1.4, 15.5);

  const maxSteering = clamp(0.62 / (1 + c.v * c.v * 0.045), 0.09, 0.62);
  c.steering += (k.turn * maxSteering - c.steering) * Math.min(1, dt * 6);
  c.heading += ((c.v * Math.tan(c.steering)) / WHEELBASE) * dt;
  c.x += Math.cos(c.heading) * c.v * dt;
  c.z += Math.sin(c.heading) * c.v * dt;
  c.wheelie += ((k.wheelie && c.v > 1.5 ? 0.62 : 0) - c.wheelie) * Math.min(1, dt * 5);

  // Three discs cover the bike: front wheel, crankset, rear wheel.
  for (const d of [0.62, 0.06, -0.5]) {
    const p = push(terrain, { x: c.x + Math.cos(c.heading) * d, z: c.z + Math.sin(c.heading) * d }, 0.36);
    if (!p.hit) continue;
    c.x += p.x;
    c.z += p.z;
    const headOn = Math.abs(p.x * Math.cos(c.heading) + p.z * Math.sin(c.heading)) / (Math.hypot(p.x, p.z) || 1);
    c.v *= 1 - Math.min(0.9, headOn) * Math.min(1, dt * 14);
  }
  keepInside(c, limits);
  if (!walls.isFree(before, [c.x, c.z])) {
    [c.x, c.z] = before;
    c.v *= 0.3;
  }
  return k.advance > 0.05;
}

/** On foot, in meters per second: a brisk walk, and a sprint. */
const PACE = { walk: 2, run: 6.6 };

/** Highest thing one climbs over, how far it is reached from, and room needed behind it; in meters. */
const CLIMB = { top: 2.6, reach: 1.3, beyond: [0.5, 0.8, 1.1], drop: 1.4 };
/** A wall higher than this, in meters, is climbed by the arms: how far from it the body hangs, how far below the edge the feet are when the arms have done their part. */
const HANGS = { over: 1.2, off: 0.42, below: 1 };

/** Climbs over the wall or the fence right ahead, if there is room behind it. */
export function climb(p: Mobile, { walls, ground, water }: Terrain) {
  if (p.over || p.h > 0) return false;
  const at = (d: number): V2 => [p.x + Math.cos(p.heading) * d, p.z + Math.sin(p.heading) * d];
  const { share, height } = walls.first([p.x, p.z], at(CLIMB.reach));
  if (share === 1 || height > CLIMB.top) return false;
  const wall = share * CLIMB.reach;
  const landing = CLIMB.beyond
    .map((d) => at(wall + d))
    .find((q) => !walls.pushOut({ x: q[0], z: q[1] }, 0.28, true).hit && walls.isFree(at(wall + 0.02), q));
  if (!landing || (!water?.(landing) && Math.abs(ground(...landing) - ground(p.x, p.z)) > CLIMB.drop)) return false;
  p.over = { from: [p.x, p.z], to: landing, wall, top: height, done: 0, lasts: spent(height).arms + spent(height).legs };
  return true;
}

/** Height that the legs save when they are tucked over the edge, in meters. */
const TUCKED = 0.32;
/** Seconds that a wall takes: the arms first, for a high one, then the legs and the fall on the other side. */
const spent = (top: number) => (top > HANGS.over ? { arms: 0.45 + top * 0.25, legs: 0.35 + top * 0.25 } : { arms: 0, legs: 0.42 + top * 0.2 });
/** Of the way over a wall: the share of the arms that is done, then the one of the legs. */
function shares({ top }: { top: number }, done: number) {
  const { arms, legs } = spent(top);
  const t = done * (arms + legs);
  return { pull: arms ? Math.min(1, t / arms) : 1, over: Math.max(0, (t - arms) / legs) };
}
/** Where the hands go, for the body of somebody who climbs. */
export function gripOf(p: Mobile): Grip | null {
  if (!p.over) return null;
  const { from, wall, top, done } = p.over;
  return { ahead: wall - d2(from, [p.x, p.z]), up: top - p.h, ...shares(p.over, done) };
}

/** On foot, keys go in the direction of the look (`yaw`): the character turns toward where they walk. */
export function walk(p: Mobile, k: Command, dt: number, terrain: Terrain, yaw: number) {
  if (p.over) {
    const { from, to, wall, top, lasts } = p.over;
    p.over.done += dt / lasts;
    const done = Math.min(1, p.over.done);
    const { pull, over } = shares(p.over, done);
    const far = d2(from, to);
    const close = (wall - HANGS.off) / far;
    const hangs = top > HANGS.over;
    // By the arms: straight up along the wall, then over it. A low one is passed on the way.
    const way = hangs ? close * Math.min(1, pull * 3) + (1 - close) * over : done;
    [p.x, p.z] = [from[0] + (to[0] - from[0]) * way, from[1] + (to[1] - from[1]) * way];
    const low = hangs ? Math.max(0, top - HANGS.below) : 0;
    const crest = Math.max(0.1, top - TUCKED);
    // Up to the crest, over the wall, then down like anything that falls.
    const passes = hangs ? (wall / far - close) / (1 - close) : wall / far;
    const rise = Math.sin(Math.min(1, over / (passes * 0.85)) * (Math.PI / 2));
    if (hangs && !over) p.h = low * (1 - (1 - pull) ** 1.6);
    else p.h = over < passes ? low + (crest - low) * rise : crest * (1 - ((over - passes) / (1 - passes)) ** 2);
    if (done === 1) p.over = null;
    return;
  }
  const ahead = k.advance - k.brake;
  const force = Math.min(1, Math.hypot(ahead, k.turn));
  const moves = force > 0.1;
  // Legs too feel the slope.
  const [c, s] = [Math.cos(p.heading) * 0.5, Math.sin(p.heading) * 0.5];
  const grade = clamp(terrain.ground(p.x + c, p.z + s) - terrain.ground(p.x - c, p.z - s), -0.3, 0.3);
  const aim = moves ? (k.fast ? PACE.run : PACE.walk) * force * (1 - Math.max(grade * 1.3, grade * 0.3)) : 0;
  // One step to walk, a few to sprint, and heels that brake.
  p.v += clamp(aim - p.v, -13 * dt, (p.v < PACE.walk ? 8 : 5.5) * dt);
  const nimble = 11 - (5 * p.v) / PACE.run;
  if (moves) p.heading += wrapAngle(yaw + Math.atan2(k.turn, ahead) - p.heading) * Math.min(1, dt * nimble);
  p.x += Math.cos(p.heading) * p.v * dt;
  p.z += Math.sin(p.heading) * p.v * dt;
  const gap = push(terrain, p, 0.3, p.h);
  p.x += gap.x;
  p.z += gap.z;
  keepInside(p, terrain.limits);
}

/** Guided tour: the bike follows the circuit, slows down in bends, stops behind an obstacle then goes around it. */
export function followCircuit(c: Cyclist, circuit: Itinerary, dt: number, time: number, terrain: Terrain) {
  const bend = Math.abs(wrapAngle(circuit.en(c.chainage + 5).heading - circuit.en(c.chainage).heading));
  let aim = clamp(6.2 - bend * 4.2, 2.4, 6.2);
  for (const [x, z, r] of terrain.movers()) {
    const dx = x - c.x;
    const dz = z - c.z;
    const ahead = dx * Math.cos(c.heading) + dz * Math.sin(c.heading);
    const lateral = -dx * Math.sin(c.heading) + dz * Math.cos(c.heading);
    if (ahead <= 0.4 || ahead >= 7 || Math.abs(lateral) >= r + (c.detour > time ? 0.2 : 0.35)) continue;
    aim = Math.min(aim, Math.max(0, (ahead - 2.6) * 1.1));
    if (c.detour < time) c.side = lateral > 0.25 ? -1 : 1;
  }
  if (aim >= 0.4) c.blocked = 0;
  else {
    c.blocked += dt;
    if (c.blocked > 2.5 && c.detour < time) c.detour = time + 6;
  }
  const overtaking = c.detour > time;
  if (overtaking) aim = Math.max(aim, 1.4);

  c.gap += ((overtaking ? 1.9 * c.side : 0) - c.gap) * Math.min(1, dt * 1.6);
  c.v += (aim - c.v) * Math.min(1, dt * (aim < c.v ? 3 : 1.2));
  c.chainage += c.v * dt;
  if (c.chainage > circuit.length - 8) c.chainage = 2;

  const p = circuit.en(c.chainage);
  p.x -= Math.sin(p.heading) * c.gap;
  p.z += Math.cos(p.heading) * c.gap;
  const wall = terrain.walls.pushOut(p, 0.5, true);
  p.x += wall.x;
  p.z += wall.z;
  const k = Math.min(1, dt * 3.5);
  c.x += (p.x - c.x) * k + Math.cos(p.heading) * c.v * dt * (1 - k);
  c.z += (p.z - c.z) * k + Math.sin(p.heading) * c.v * dt * (1 - k);
  const steering = clamp(wrapAngle(circuit.en(c.chainage + 1.5).heading - p.heading) * 0.7, -0.5, 0.5);
  c.steering += (steering - c.steering) * Math.min(1, dt * 4);
  c.heading += wrapAngle(p.heading - c.heading) * Math.min(1, dt * 6);
  c.wheelie *= Math.exp(-dt * 5);

  for (const [x, z, r] of terrain.movers()) {
    const dx = c.x - x;
    const dz = c.z - z;
    const l = Math.hypot(dx, dz);
    const overlap = r + 0.5 - l;
    if (overlap <= 0 || l <= 1e-3) continue;
    c.x += (dx / l) * overlap * Math.min(1, dt * 12);
    c.z += (dz / l) * overlap * Math.min(1, dt * 12);
  }
}

export function fall(m: Mobile, dt: number) {
  if (m.over || (!m.vh && m.h <= 0)) return;
  m.vh -= GRAVITY * dt;
  m.h += m.vh * dt;
  if (m.h <= 0) m.h = m.vh = 0;
}
