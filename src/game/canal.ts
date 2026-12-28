import * as THREE from "three";
import type { V2 } from "../shared/coordinates.ts";
import type { City } from "../world/city.ts";
import { BARGE, SKIFF } from "../world/life/boats.ts";
import type { Posture } from "../world/life/player-on-foot.ts";
import type { Ladder } from "../world/nature/ladders.ts";
import type { Lock } from "../world/nature/lock.ts";
import type { Waterway } from "../world/nature/waterway.ts";
import { Boat, KINDS } from "./boat.ts";
import type { Offer } from "./encounters.ts";
import type { Command, Terrain } from "./riding.ts";
import type { Mobile } from "./state.ts";
import { type Exit, Swimmer } from "./swimming.ts";

/** What the canal tells the rest of the game. */
interface Told {
  announce: (text: string) => void;
  /** The player takes the helm, or leaves it. */
  helm: (boat: Boat | null) => void;
  splash: (p: Mobile, strength: number) => void;
  /** A hull rubs against something, at this speed in m/s. */
  bump: (at: V2, hard: number) => void;
  /** Water rushes through the valves of the lock; a gate starts to turn. */
  rush: (at: V2, amount: number) => void;
  gate: (at: V2) => void;
}

/** From the bank to the hull, to step aboard; slower than this to step ashore; in meters and m/s. */
const BOARD = 2.3;
const GENTLE = 2.4;
/** From a boat, one steps up or down this much without a ladder. */
const STEP = 1.55;
/** Room between a moored boat and its quay. */
const MOORING = 0.45;

/** Everything on the water: the boats and who steers them, the lock that lets them through, and the player who swims. */
export class Canal {
  readonly group = new THREE.Group();
  readonly boats: Boat[] = [];
  readonly swimmer: Swimmer;
  /** Boat whose helm the player holds. */
  boat: Boat | null = null;
  private readonly at = new THREE.Vector3();
  private readonly hand = new THREE.Vector3();
  private readonly wheel = new THREE.Vector3(BARGE.helm - BARGE.pilot, 1.02, 0);

  constructor(
    private readonly water: Waterway,
    private readonly lock: Lock | null,
    ladders: Ladder[],
    city: Pick<City, "quays" | "barge">,
    private readonly terrain: Terrain,
    private readonly tell: Told,
  ) {
    this.group.name = "canal";
    this.swimmer = new Swimmer(water, ladders, terrain.ground, lock?.deck ?? (() => Number.NaN), tell.splash);
    const { barge } = city;
    if (barge) {
      const [a, b] = [barge.stern, barge.bow];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const kind = { ...KINDS.barge, length, half: barge.l / 2, helm: { ...KINDS.barge.helm, along: BARGE.pilot - length / 2 } };
      this.boats.push(new Boat(kind, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], Math.atan2(b[1] - a[1], b[0] - a[0]), water));
    }
    const small = this.mooring(city.quays ?? []);
    if (small) this.boats.push(new Boat(KINDS.skiff, small.at, small.heading, water));
    for (const b of this.boats) this.group.add(b.model.group, b.model.foam);
  }

  /** The small boat waits along the longest straight bank low enough to step aboard. */
  private mooring(quays: number[][]) {
    const { x0, z0, x1, z1 } = this.terrain.limits;
    const banks = quays.flatMap(([ax, az, bx, bz, level, trim, lowest]) => {
      if (lowest !== undefined) return [];
      const length = Math.hypot(bx - ax, bz - az);
      const heading = Math.atan2(bz - az, bx - ax);
      const land: V2 = [Math.sin(heading), -Math.cos(heading)];
      const m: V2 = [ax + (bx - ax) * 0.3, az + (bz - az) * 0.3];
      const out = KINDS.skiff.half + MOORING;
      const at: V2 = [m[0] - land[0] * out, m[1] - land[1] * out];
      const top = trim || this.terrain.ground(m[0] + land[0] * 0.9, m[1] + land[1] * 0.9);
      const inside = at[0] > x0 + 6 && at[0] < x1 - 6 && at[1] > z0 + 6 && at[1] < z1 - 6;
      return inside && length > 8 && this.water.levelAt(at) !== null ? [{ at, heading, length, high: top - level }] : [];
    });
    const easy = banks.filter((b) => b.high < STEP);
    return (easy.length ? easy : banks).sort((a, b) => b.length - a.length)[0] ?? null;
  }

  /** The player is on the water or in it. */
  get wet() {
    return this.boat !== null || this.swimmer.wet || this.swimmer.climbs;
  }
  /** Altitude at which obstacles are met. */
  get level() {
    return this.boat?.level ?? null;
  }

  /** What there is to do with the water from where the player is. */
  offer(p: Mobile): Offer | null {
    const { boat, swimmer } = this;
    if (swimmer.climbs) return null;
    if (boat) {
      const way = boat.speed < GENTLE ? this.landing(boat) : null;
      return way && { text: way.ladder ? "Monter à l'échelle" : "Accoster", act: () => this.land(p, way) };
    }
    const near = this.boats.find((b) => b.gap([p.x, p.z]) < (swimmer.wet ? 1.2 : BOARD));
    if (near) return { text: swimmer.wet ? "Monter à bord" : `Prendre ${near.kind.name}`, act: () => this.sail(p, near) };
    if (!swimmer.wet || p.h > 0) return null;
    const way = swimmer.exit([p.x, p.z], p.y, this.terrain.walls);
    return way && { text: way.ladder ? "Monter à l'échelle" : "Sortir de l'eau", act: () => swimmer.leave(p, way) };
  }

  /** Best way ashore from any point of the hull, the closest to the pilot first. */
  private landing(boat: Boat): Exit | null {
    const y = boat.level + (boat.kind.id === "barge" ? BARGE.deck : SKIFF.floor);
    const pilot = this.at;
    const spots = boat.circles.map(([x, z, r]) => ({ p: [x, z] as V2, r, d: Math.hypot(x - pilot.x, z - pilot.z) })).sort((a, b) => a.d - b.d);
    let ladder: Exit | null = null;
    for (const { p, r } of spots) {
      const way = this.swimmer.exit(p, y, this.terrain.walls, r + 1.5, STEP, r + 1.9);
      if (way && !way.ladder) return way;
      ladder ??= way;
    }
    return ladder;
  }

  private sail(p: Mobile, boat: Boat) {
    this.swimmer.stop();
    p.over = null;
    this.boat = boat;
    this.tell.helm(boat);
    this.tell.announce(boat.kind.id === "barge" ? "À toi la barre : 54 mètres, anticipe" : "À toi la barre");
  }

  private land(p: Mobile, way: Exit) {
    // Stepping ashore, one holds the boat back.
    for (const k of [0, 1]) this.boat!.velocity[k] *= 0.2;
    this.quit();
    this.swimmer.leave(p, way);
  }

  private quit() {
    if (!this.boat) return;
    this.boat = null;
    this.tell.helm(null);
  }

  /** Jumps overboard. */
  dive(p: Mobile) {
    const { boat } = this;
    if (!boat) return false;
    const { half } = boat.kind;
    for (const side of [1, -1]) {
      const out = side * (half + 0.75);
      const at: V2 = [p.x - Math.sin(boat.heading) * out, p.z + Math.cos(boat.heading) * out];
      const level = this.water.levelAt(at);
      if (level === null || this.terrain.walls.pushOut({ x: at[0], z: at[1] }, 0.4).hit) continue;
      this.quit();
      Object.assign(p, { x: at[0], z: at[1], h: 0, vh: 1.8, v: 1.2, heading: boat.heading + (side * Math.PI) / 2 });
      return true;
    }
    return false;
  }

  /** The player does something else: takes the bike, flies away. */
  stop() {
    this.quit();
    this.swimmer.stop();
  }

  /** Closest dry place, for whoever leaves the water without climbing out. */
  shore([x, z]: V2): V2 {
    for (let r = 0.5; r < 70; r += 1.2)
      for (let k = 0; k < 24; k++) {
        const p: V2 = [x + Math.cos((k * Math.PI) / 12) * r, z + Math.sin((k * Math.PI) / 12) * r];
        if (this.water.levelAt(p) === null && !this.terrain.walls.pushOut({ x: p[0], z: p[1] }, 0.6).hit) return p;
      }
    return [x, z];
  }

  /** Boats float, the lock works. `k`: what the pilot asks for. */
  flow(dt: number, time: number, k: Command | null) {
    for (const b of this.boats) {
      const mine = b === this.boat;
      const hard = b.steer(mine ? k : null, dt, this.terrain, this.boats);
      if (hard > 0.35) this.tell.bump(b.position, hard);
    }
    const said = this.lock?.advance(dt, this.boats);
    if (said?.notice) this.tell.announce(said.notice);
    if (said?.starts) this.tell.gate(said.starts);
    if (said?.rush) this.tell.rush(said.rush.at, said.rush.amount);
    for (const b of this.boats) b.place(time, dt);
    if (this.boat) this.boat.helmsman(this.at);
  }

  /** Carries the player when they steer, or moves them when they swim. Returns false on dry land. */
  carry(p: Mobile, k: Command, dt: number, yaw: number) {
    if (!this.boat) return this.swimmer.advance(p, k, dt, this.terrain, yaw);
    const { x, y, z } = this.at;
    Object.assign(p, { x, y, z, heading: this.boat.heading, v: Math.max(0, this.boat.along), h: 0, vh: 0 });
    return true;
  }

  /** How the body is held: at the tiller, at the wheel, swimming, on a ladder; nothing on dry land. */
  posture(p: Mobile): Posture | null {
    const { boat, swimmer } = this;
    if (boat?.kind.id === "skiff") {
      const turned = boat.helm * 0.55;
      const [x, z] = SKIFF.seat;
      this.hand.set(-SKIFF.length / 2 - 0.1 + Math.cos(turned) * 0.6 - x, SKIFF.tiller - SKIFF.floor, -Math.sin(turned) * 0.6 - z);
      return { kind: "tiller", seat: SKIFF.bench - SKIFF.floor + 0.02, hand: this.hand, on: boat.model.group };
    }
    if (boat) return { kind: "wheel", center: this.wheel, radius: BARGE.wheel, turn: boat.helm * 2.4, on: boat.model.group };
    if (swimmer.rung !== null) return { kind: "climb", rung: swimmer.rung };
    return swimmer.wet && !swimmer.climbs && p.h <= 0 ? { kind: "swim", strokes: swimmer.strokes, goes: swimmer.goes } : null;
  }
}
