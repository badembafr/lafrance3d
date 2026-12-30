import * as THREE from "three";
import type { Zone } from "../../data/zone.ts";
import { shadow } from "../../game/bike.ts";
import type { Disc } from "../../game/obstacles.ts";
import { goneAt } from "../../rendering/vanish.ts";
import { type Box, touch } from "../../shared/boxes.ts";
import { type Frame, inFrame, type V2 } from "../../shared/coordinates.ts";
import { clamp, d2, wrapAngle } from "../../shared/geometry.ts";
import { rand } from "../../shared/random.ts";
import type { Why } from "../../ui/words.ts";
import type { Line } from "../street/network.ts";
import { bumperOf, Fall } from "./falls.ts";
import { Frozen } from "./frozen.ts";
import { type Attitude, Human, present } from "./human.ts";
import { type Exit, type Passage, passages, TRAM_GAP } from "./passages.ts";
import { type Body, LOOK, SQUEEZED, sidestep } from "./sidestep.ts";
import { type Place, sidewalks } from "./sidewalks.ts";
import { lookOf, OUTFITS } from "./wardrobe.ts";

export interface Walker {
  human: Human;
  shadow: THREE.Mesh;
  line: Line;
  /** Distance along the sidewalk, and speed: negative when walking toward the start. */
  s: number;
  v: number;
  /** Way between two sidewalks being followed, if any. */
  passage: Passage | null;
  /** Usual sideways shift, to walk in pairs, then the present one and the one aimed at to pass beside someone. */
  shifted: number;
  side: number;
  aim: number;
  /** From 0, standing, to 1, at their own speed. */
  pace: number;
  heading: number;
  pause: number;
  /** Time spent with nowhere to go. */
  stuck: number;
  /** Getting out of the way: direction, speed, and seconds left. */
  leap: { x: number; z: number; v: number; t: number };
  /** Seconds since they threw themselves aside, onto their hands; below zero when they did not. */
  dive: number;
  /** They have just got out of the way, and stay aside for this many seconds. */
  wary: number;
  /** Somebody has bumped into them: how much they still sway, from 1 to 0, and where it came from. */
  sways: number;
  /** Speed the body really has, in m/s. */
  going: number;
  /** And where it goes, x and z, in m/s. */
  way: V2;
  /** Someone is talking to them. */
  listening: boolean;
  /** They walk faster because they were asked to, for this many seconds. */
  hurry: number;
  /** They limp after a fall, for this many seconds. */
  hurt: number;
  /** Something has just happened there: they stop and look at it. */
  stares: V2 | null;
  /** The person being accompanied. */
  follow: Walker | null;
  /** What their hands do while they walk: on the phone, reading a message. */
  habit: string | null;
  tick: number;
}
/** Someone standing still. `seat`: height of the seat, or of the rail to lean on. */
export interface Spot {
  x: number;
  y: number;
  z: number;
  heading: number;
  a: Attitude;
  seat?: number;
  name?: string;
}
/** What moves in the street, as pedestrians see it. */
export interface Vehicle extends Box {
  v: number;
}
/** Someone the player can talk to. */
export interface Someone {
  at: () => V2;
  /** They stop and look at the player, or go on. */
  listen: (yes: boolean) => void;
  seed: number;
  woman: boolean;
}
/** What rushes at people: a vehicle and how fast it goes. */
export interface Rush extends Box {
  v: number;
}
export interface Surroundings {
  /** The vehicle of the player, or nothing when they are on foot. */
  rush: () => Rush | null;
  /** Someone has something to say to the player. */
  says: (m: Walker, why: Why) => void;
  /** The player's vehicle has knocked somebody down, at this speed in m/s. */
  struck: (m: Walker, speed: number) => void;
  /** The player and everything that moves, as discs. */
  bodies: () => Iterable<Body>;
  vehicles: () => Iterable<Vehicle>;
}
/** Someone who stays there, the disc that stops others, and the shadow under their feet. */
interface Resident {
  frozen: Frozen;
  x: number;
  z: number;
  disc: Disc;
  shadow: THREE.Mesh | null;
}
type Seen = (x: number, z: number) => boolean;

/** One couple among this many people. */
const PAIRS = 5;
/** How many walk around the player: at first, then when the machine has time to spare. */
const WALKERS = { computer: [40, 64], phone: [12, 24] };
/** Smooth measurements in a row before one more person comes. */
const EASE = 4;
const GROUPS = { computer: 6, phone: 2 };
/** Pedestrians live around the player: beyond that, they reappear closer, out of sight. Going fast opens the circle, by this many meters per m/s. */
const FAR = 64;
const FASTER = 6;
/** People leap away from a vehicle this long before it reaches them, in seconds: earlier, they would seem to know what the player is about to do. */
const REFLEX = 0.85;
/** They step aside from a slow one, leap from a fast one, and dive if there is no time left; in m/s. */
const LEAP = { calm: 1.9, usual: 3.4, most: 4.3, slow: 3 };
/** A dive: from which pace somebody needs it, in m/s, how far it goes in meters, and how long until they are back on their feet, in seconds. */
const DIVE = { from: 3.9, far: 2.3, lasts: 1.25 };
/** Nobody walks back to where a car nearly hit them: they wait this long, in seconds, as long as it rolls this close, in meters. */
const WARY = { waits: 2.2, near: 9 };
/** Faster than this, in m/s, whoever runs into somebody makes them stagger, then fall. */
const BUMPS = { staggers: 1.2, falls: 5.2 };
/** Nobody goes farther than this from their path, in meters: beyond, there is a wall, a street or a track. */
const STRAY = 2.4;
/** One pedestrian in three takes the crossing they walk past. */
const CROSSES = 0.34;
/** People answer a horn from this far, and look at the player from that far, in meters. */
const HEARD = 14;
const LOOKS = 7;
/** Share of those who say a word when they wait at a crossing. */
const POLITE = 0.35;
/** How much faster someone in a hurry walks. */
const HURRY = 1.7;
/** Below this speed, in m/s, a vehicle pushes people without knocking them down; what each one costs it, as a share of its speed; and room around a body, in meters. */
const KNOCKS = { from: 2.2, cost: 0.3, body: 0.24 };
/** After a fall, people limp for this long, in seconds, at this share of their pace. */
const LIMPS = { time: 22, pace: 0.62 };
/** Hit faster than this, in m/s, people do not get up while somebody is there: they stay down this long at least, in seconds. */
const OUT = { from: 3.4, least: 40, beaten: 18 };
/** Nobody gets up in front of whoever knocked them down: not while they are this close, in meters. */
const DARES = 16;
/** Height of the seat of a bike above the feet of whoever falls from it, in meters. */
const SADDLE = 0.35;
/** Those who sit or wait near a fight and stand up to run away, at most. */
const RISE = 3;
/** Who sees an accident from this close, in meters, runs away or stops to look; so many of them run. */
const SHOCK = { reach: 18, runs: 0.55, fight: 0.8, beside: 8 };
/** Farther than this from their path, in meters, people walk back to it; farther than that, they belong somewhere else. */
const ASTRAY = { from: 0.45, most: 40 };
/** Nobody moves in the instant they see a car come: this long at least, and at most, in seconds. From behind, half of them notice nothing; on the phone, nobody does. */
const SURPRISE = { least: 0.22, most: 0.6, behind: 0.5 };
/** One in so many talks on the phone while walking, and one in so many reads it. */
const CALLS = 0.1;
const READS = 0.08;
/** What people do when they stop for a while. */
/** Length of the start of a crossing where people slow down and look, in meters. */
const CURB = 2;
const PASTIMES = ["idle", "look", "text", "wait", "leg", "face", "stretch", "yawn", "music", "breathe"];
/** What they do in front of an accident. */
const SHOCKED = ["photo", "angry", "angry2", "afraid", "nervous", "nervous2", "glare", "refuse", "text"];
/** People who wait or sit start living this close to the camera, in meters, and stop a little further; so many at once. */
const LIVES = { from: 15, until: 19, most: 12 };
/** Distances at which people lose details, in meters. */
const DETAILS = [9, 30];
/** Fastest sidestep, in m/s. */
const SIDEWAYS = 0.75;
/** How fast a body turns, in radians per second: around, and when it runs for its life. */
const TURNS = { usual: 2.4, scared: 9 };
/** Slower than this, in m/s, a body stands. */
const CREEP = 0.12;
/** Faster than this, in m/s, a body faces its way. */
const STEADY = 0.45;
/** Time needed to cross a street without hurrying, in seconds. */
const TO_CROSS = 5;
/** Pace of the slowest walker, in m/s: a wide street takes them longer. */
const SLOWEST = 0.98;

/** How fast somebody walks at this moment, in m/s. */
const paceOf = (m: Walker) => Math.abs(m.v) * m.pace * (m.hurt > 0 ? LIMPS.pace : m.hurry > 0 ? (m.hurry > 3 ? HURRY * 1.6 : HURRY) : 1);
const position = (m: Walker): V2 => [m.human.group.position.x, m.human.group.position.z];

/** Street life: pedestrians walking around the player, and people placed where you would expect to see some. */
export class Crowd {
  readonly walkers: Walker[] = [];
  readonly frozen: Resident[] = [];
  readonly lines: Line[];
  readonly passages: Passage[] = [];
  /** Passages that start from each sidewalk. */
  private readonly doors = new Map<Line, { s: number; passage: Passage; way: 1 | -1 }[]>();
  private readonly bodies: Body[] = [];
  private readonly random = rand(77);
  private readonly sphere = new THREE.Sphere();
  private first = true;
  private readonly gone: number;
  private far = FAR;

  constructor(
    zone: Zone,
    private readonly scene: THREE.Scene,
    readonly place: Place,
    spots: Spot[],
    private readonly around: Surroundings,
  ) {
    const bond = place.mobile ? "phone" : "computer";
    this.gone = goneAt(place.mobile);
    this.lines = sidewalks(zone, place);
    this.link(zone);
    if (this.lines.length) for (let i = 0; i < WALKERS[bond][0]; i++) this.addWalker(i);
    for (const p of spots) this.spot(p);
    this.formGroups(GROUPS[bond]);
  }

  /** Smooth measurements in a row, and those who will appear as soon as nobody looks at the place. */
  private ease = 0;
  private readonly arrivals = new Set<Walker>();
  /** A machine that has time to spare gets a livelier street, one person after the other; one that struggles gets a quieter one. */
  fit(easy: boolean, struggles: boolean) {
    const [least, most] = WALKERS[this.place.mobile ? "phone" : "computer"];
    const { walkers } = this;
    this.ease = easy ? this.ease + 1 : 0;
    if (this.ease >= EASE && walkers.length < most && this.lines.length) {
      this.ease = 0;
      this.addWalker(walkers.length);
      const newcomer = walkers[walkers.length - 1];
      // Alone, and nowhere, until there is a place for them out of sight.
      newcomer.follow = null;
      newcomer.human.group.visible = newcomer.shadow.visible = false;
      newcomer.human.group.position.set(1e4, 0, 1e4);
      this.arrivals.add(newcomer);
    }
    this.crowded = struggles && walkers.length > least;
  }
  /** One person too many for the machine: the next one who goes out of sight does not come back. */
  private crowded = false;
  private sendHome(m: Walker) {
    this.crowded = false;
    this.walkers.splice(this.walkers.indexOf(m), 1);
    this.arrivals.delete(m);
    for (const o of this.walkers) if (o.follow === m) o.follow = null;
    m.human.group.removeFromParent();
    m.shadow.removeFromParent();
    m.human.mesh.skeleton.dispose();
  }

  /** Ways from one sidewalk to another. */
  private link(zone: Zone) {
    this.passages.splice(0, Infinity, ...passages(zone, this.place, this.lines));
    this.doors.clear();
    for (const passage of this.passages)
      passage.exits.forEach(({ line, s }, i) => {
        this.doors.set(line, [...(this.doors.get(line) ?? []), { s, passage, way: i ? -1 : 1 }]);
      });
  }

  /** People who will sit and wait in a district that has just arrived: one for each image, so that nothing freezes. */
  private readonly expected: Spot[] = [];
  /** The map has grown: `lines` are the sidewalks of the new district, `zone` is the whole map. */
  grow(zone: Zone, lines: Line[], spots: Spot[]) {
    this.lines.push(...lines);
    this.link(zone);
    this.expected.push(...spots);
  }
  /** A district has left: nobody walks or waits there any more. */
  shrink(zone: Zone, frame: Frame) {
    const gone = (p: V2) => inFrame(p, frame) && !inFrame(p, zone.frame);
    const kept = this.lines.filter((line) => !gone(line.p[line.p.length >> 1]));
    this.lines.splice(0, Infinity, ...kept);
    this.link(zone);
    for (const m of this.walkers) if (!kept.includes(m.line) && !m.passage && kept.length) Object.assign(m, { line: kept[0], s: 1 });
    for (let i = this.frozen.length - 1; i >= 0; i--) {
      const { x, z } = this.frozen[i];
      if (gone([x, z])) this.leave(this.frozen[i]);
    }
    for (let i = this.expected.length - 1; i >= 0; i--) if (gone([this.expected[i].x, this.expected[i].z])) this.expected.splice(i, 1);
  }

  private leave(resident: Resident) {
    this.release(resident.frozen);
    resident.frozen.dispose();
    resident.shadow?.removeFromParent();
    this.frozen.splice(this.frozen.indexOf(resident), 1);
  }

  /** `focus`: what the player is looking at. */
  animate(dt: number, focus: V2, player: V2, camera: THREE.Vector3, frustum: THREE.Frustum) {
    const seen: Seen = (x, z) => {
      this.sphere.center.set(x, camera.y - 0.6, z);
      this.sphere.radius = 1.3;
      return frustum.intersectsSphere(this.sphere);
    };
    const newcomer = this.expected.shift();
    if (newcomer) this.spot(newcomer);
    this.bodies.length = 0;
    this.bodies.push(...this.around.bodies());
    const rush = this.around.rush();
    this.rush = rush;
    this.far = Math.min(FAR + FASTER * Math.abs(rush?.v ?? 0), this.gone + 10);
    if (rush && Math.abs(rush.v) > 0.4) this.flee(rush, dt);
    else this.alarms.clear();
    for (const m of [...this.walkers]) {
      if (this.held.has(m)) continue;
      const fall = this.falls.get(m);
      if (fall) {
        // Whoever stays on the ground is taken care of once nobody looks: somebody else walks elsewhere.
        if (fall.lies && this.offscreen(m, focus, camera, seen)) {
          this.falls.delete(m);
          this.robbed.delete(m);
          this.beaten.delete(m);
          m.hurt = 0;
          m.human.limps = false;
          if (this.replace(m, focus, camera, seen)) continue;
          this.falls.set(m, fall);
        }
        this.tumble(m, fall, dt);
        continue;
      }
      if (m.follow) {
        const { line, s, v, pause, pace, passage, side, shifted } = m.follow;
        Object.assign(m, { line, s, v, pause, pace, passage, side: m.shifted + side - shifted });
        // Two people side by side walk one behind the other where the sidewalk is too narrow.
        const q = line.en(s);
        const beside: V2 = [q.x - Math.sin(q.heading) * m.side, q.z + Math.cos(q.heading) * m.side];
        const narrow = this.place.road(...beside) > 0.35 || this.place.trams.some((l) => l.chainage(beside).d < TRAM_GAP);
        if (!passage?.road && narrow) Object.assign(m, { side, s: clamp(s - Math.sign(v) * 0.95, 0, line.L) });
      } else {
        const arrives = this.arrivals.has(m);
        if (this.crowded && (arrives || (!m.listening && this.offscreen(m, focus, camera, seen)))) {
          this.sendHome(m);
          continue;
        }
        if (this.first || arrives || (!m.listening && this.offscreen(m, focus, camera, seen))) {
          const found = this.replace(m, focus, camera, seen);
          if (arrives && !found) continue;
          this.arrivals.delete(m);
        }
        this.walk(m, dt);
      }
      this.pose(m, dt, player, camera);
    }
    for (const { frozen, x, z } of this.frozen) {
      const d = Math.hypot(x - camera.x, z - camera.z);
      if (!frozen.living && d < LIVES.from) this.wake(frozen);
      else if (frozen.living && d > LIVES.until) this.release(frozen);
      if (frozen.living) {
        frozen.animate(dt);
        continue;
      }
      frozen.mesh.visible = d < this.gone;
      frozen.far(d > DETAILS[1]);
    }
    this.first = false;
  }

  /** Those who have been knocked down, until they stand again. */
  private readonly falls = new Map<Walker, Fall>();
  /**
   * What a disc of the player's vehicle knocks down, at the velocity (`vx`, `vz`). Returns the speed that it costs, in m/s, or 0.
   * People who sit or wait fall like the others, and do not come back.
   */
  knock(at: { x: number; z: number }, radius: number, vx: number, vz: number) {
    const speed = Math.hypot(vx, vz);
    if (speed < KNOCKS.from) return 0;
    const touched = ([x, z]: V2) => {
      const [dx, dz] = [x - at.x, z - at.z];
      return Math.hypot(dx, dz) < radius + KNOCKS.body && dx * vx + dz * vz > 0;
    };
    const victims = this.walkers.filter((m) => m.human.group.visible && !this.falls.has(m) && touched(position(m)));
    for (const resident of this.frozen.filter(({ x, z }) => touched([x, z]))) {
      const body = this.uproot(resident);
      if (body) victims.push(body);
    }
    for (const m of victims) {
      const pace = (m.follow ?? m).pace * Math.abs(m.v);
      this.falls.set(m, new Fall(m.human, [Math.cos(m.heading) * pace, Math.sin(m.heading) * pace], speed, speed > OUT.from ? OUT.least : 0));
      m.leap.t = 0;
      this.shock(m, speed);
      this.around.struck(m, speed);
    }
    return victims.length ? speed * KNOCKS.cost * Math.sqrt(victims.length) : 0;
  }
  /** People whose body somebody else moves for a while: the driver pulled out of a car. */
  private readonly held = new Set<Walker>();
  /** Somebody of the crowd whom nobody looks at takes the wheel of a car at (`x`, `z`), for the time it takes to lose it. */
  driver(x: number, z: number, trade?: string): Walker | null {
    const spare = this.spare(x, z);
    if (!spare) return null;
    const { name, look } = this.someone(this.walkers.filter((o) => d2(position(o), [x, z]) < 25).map((o) => o.human.name));
    spare.human.become(trade ?? name, trade ? {} : look);
    spare.human.group.visible = true;
    spare.human.detail(0);
    this.held.add(spare);
    return spare;
  }
  /** Somebody falls from a bike that the player's car has just hit. */
  unseated(who: string, at: THREE.Vector3, heading: number, v: number, vx: number, vz: number) {
    const m = this.driver(at.x, at.z, who);
    if (!m) return;
    const { group } = m.human;
    group.position.copy(at);
    group.position.y += SADDLE;
    group.rotation.set(0, -heading, 0);
    this.held.delete(m);
    m.heading = heading;
    m.pace = m.leap.t = 0;
    m.human.board(0.9, SADDLE);
    const speed = Math.hypot(vx, vz);
    this.robbed.delete(m);
    this.beaten.delete(m);
    this.falls.set(
      m,
      new Fall(m.human, [vx * 0.6 + Math.cos(heading) * v * 0.6, vz * 0.6 + Math.sin(heading) * v * 0.6], speed, speed > OUT.from ? OUT.least : 0),
    );
    this.shock(m, speed);
    this.around.struck(m, speed);
  }
  /** They are thrown on the street, at this velocity, and will not be happy about it. */
  throwOut(m: Walker, vx: number, vz: number, from: V2, why: "robbed" | "shoved" = "robbed") {
    this.held.delete(m);
    m.heading = -m.human.group.rotation.y;
    m.pace = m.leap.t = 0;
    this.robbed.set(m, { from, why });
    this.falls.set(m, new Fall(m.human, [vx, vz], Math.hypot(vx, vz)));
    this.shock(m, 1);
  }
  /** Whoever stands in front of somebody, within reach of a hand: a walker, or somebody who sits or waits. */
  private inFront(p: V2, heading: number, reach: number, wide: number): { one: Walker | Resident; at: V2 } | null {
    const near = ([x, z]: V2) => {
      const [dx, dz] = [x - p[0], z - p[1]];
      return Math.abs(wrapAngle(Math.atan2(dz, dx) - heading)) < wide ? Math.hypot(dx, dz) : Number.POSITIVE_INFINITY;
    };
    const walkers = this.walkers.filter((m) => m.human.group.visible && !this.falls.has(m)).map((one) => ({ one, at: position(one) }));
    const residents = this.frozen.map((one): { one: Resident; at: V2 } => ({ one, at: [one.x, one.z] }));
    const found = [...walkers, ...residents].map((o) => ({ ...o, d: near(o.at) })).filter((o) => o.d < reach);
    return found.sort((a, b) => a.d - b.d)[0] ?? null;
  }
  /** Where the one that a blow would aim at is. */
  facing(p: V2, heading: number, reach: number, wide = 1.2): V2 | null {
    return this.inFront(p, heading, reach, wide)?.at ?? null;
  }
  /** The one that a blow reaches. Somebody who sat or waited stands up for it. */
  reached(p: V2, heading: number, reach: number): Walker | null {
    const one = this.inFront(p, heading, reach, 0.8)?.one;
    if (!one) return null;
    return "human" in one ? one : this.uproot(one);
  }
  /** Somebody else decides where this person goes and what they do, until `letGo` or `fell`. */
  hold(m: Walker) {
    this.held.add(m);
    for (const o of this.walkers) if (o.follow === m) o.follow = null;
    Object.assign(m, { follow: null, listening: false, pause: 0, pace: 0 });
    m.leap.t = 0;
    m.human.detail(0);
    m.human.gesturing(null);
    m.human.pastime = "idle";
  }
  stand(m: Walker, [x, z]: V2) {
    const y = this.place.ground(x, z);
    m.human.group.position.set(x, y, z);
    m.human.group.rotation.set(0, -m.heading, 0);
    m.shadow.position.set(x, y + 0.03, z);
  }
  /** They go on with their day, or run away from `from`, or stay there and complain. */
  letGo(m: Walker, from: V2 | null, runs = false) {
    this.held.delete(m);
    this.backOnPath(m, position(m));
    if (runs && from) this.runFrom(m, from);
    else if (from) {
      Object.assign(m, { pause: 4 + this.random() * 4, stares: from });
      m.human.pastime = "angry";
    }
  }
  private runFrom(m: Walker, from: V2) {
    const p = position(m);
    const { heading } = m.line.en(m.s);
    const away = (p[0] - from[0]) * Math.cos(heading) + (p[1] - from[1]) * Math.sin(heading) > 0 ? 1 : -1;
    Object.assign(m, { v: Math.abs(m.v) * away, hurry: 6 + this.random() * 4, pause: 0 });
  }
  /** They fall under a blow that came from there; people around react. */
  fell(m: Walker, vx: number, vz: number, from: V2) {
    this.held.delete(m);
    this.falls.set(m, new Fall(m.human, [vx, vz], 4, OUT.beaten));
    this.beaten.set(m, from);
    this.shock(m, LEAP.slow + 1);
  }
  /** Those who will run as soon as they are back on their feet, and from where. */
  private readonly beaten = new Map<Walker, V2>();
  /** Those who have just lost their car or their place on a truck, and where whoever did it was. */
  private readonly robbed = new Map<Walker, { from: V2; why: "robbed" | "shoved" | "bumped" }>();

  /** A walker who can disappear from their path: alone, and out of sight. */
  private spare(x: number, z: number): Walker | null {
    const alone = this.walkers.filter(
      (m) => !m.follow && !this.falls.has(m) && !this.held.has(m) && !this.walkers.some((o) => o.follow === m) && !m.human.group.visible,
    );
    return alone[0] ?? this.walkers.filter((m) => !m.follow && !this.held.has(m) && d2(position(m), [x, z]) > 25).pop() ?? null;
  }
  /** Someone who sat or waited takes the place of a walker nobody looks at, so that their body can move. */
  private uproot(resident: Resident): Walker | null {
    const { frozen, x, z, disc } = resident;
    const spare = this.spare(x, z);
    if (!spare) return null;
    const { human } = spare;
    human.become(frozen.name, frozen.look);
    frozen.pose(human);
    human.group.position.copy(frozen.mesh.position);
    human.group.quaternion.copy(frozen.mesh.quaternion);
    human.group.visible = true;
    spare.heading = -frozen.mesh.rotation.y;
    spare.pace = 0;
    this.place.walls.removeDisc(disc);
    this.leave(resident);
    return spare;
  }
  /** Falls, lies, gets up, then walks on from the closest path, limping. */
  private tumble(m: Walker, fall: Fall, dt: number) {
    const { walls, ground } = this.place;
    const [x, z] = fall.at;
    const near = [...(this.rush ? [this.rush] : []), ...this.around.vehicles()].filter((o) => Math.hypot(o.x - x, o.z - z) < o.half + 4);
    const up = fall.animate(
      dt,
      { ground, push: (p, radius) => walls.pushOut(p, radius, true) },
      near.map((o) => bumperOf(o, ground(o.x, o.z))),
      this.rush !== null && d2([this.rush.x, this.rush.z], [x, z]) < DARES,
    );
    const { position: p } = m.human.group;
    m.human.detail(0);
    m.shadow.position.set(p.x, p.y + 0.03, p.z);
    if (!up) return;
    this.falls.delete(m);
    m.heading = -m.human.group.rotation.y;
    m.hurt = LIMPS.time;
    m.human.limps = true;
    this.backOnPath(m, [p.x, p.z]);
    const thief = this.robbed.get(m);
    this.robbed.delete(m);
    if (thief) {
      Object.assign(m, { pause: 6 + this.random() * 4, stares: thief.from });
      m.human.pastime = "angry";
    }
    const winner = this.beaten.get(m);
    this.beaten.delete(m);
    if (winner) this.runFrom(m, winner);
    else this.around.says(m, thief?.why ?? "hurt");
  }
  /** The closest path to somebody who left theirs. */
  private backOnPath(m: Walker, p: V2) {
    let best = { line: m.line, s: m.s, d: Number.POSITIVE_INFINITY };
    for (const line of this.lines) {
      const { s, d } = line.chainage(p);
      if (d < best.d) best = { line, s, d };
    }
    const { line } = best;
    const s = clamp(best.s, 0.3, line.L - 0.3);
    const q = line.en(s);
    const side = -Math.sin(q.heading) * (p[0] - q.x) + Math.cos(q.heading) * (p[1] - q.z);
    Object.assign(m, { line, s, passage: null, side: clamp(side, -STRAY, STRAY), aim: m.shifted, pause: 0, stuck: 0, pace: 0, stares: null });
  }
  /** Those around an accident run away from it, or stop and look, some of them through their phone. */
  private shock(victim: Walker, speed: number) {
    const at = position(victim);
    // Whoever walked with them is on their own now.
    for (const m of this.walkers)
      if (m.follow === victim) {
        m.follow = null;
        this.backOnPath(m, position(m));
      }
    this.panic(victim, at, SHOCK.runs);
    this.rouse(at, SHOCK.beside);
    if (speed > LEAP.slow) {
      const witness = this.walkers.find((m) => m !== victim && m.stares && d2(position(m), at) < SHOCK.reach);
      if (witness) this.around.says(witness, "shocked");
    }
  }
  /** Somebody has just been hit: most of those who see it run away from whoever did it, those who sat or waited too. */
  alarm(victim: Walker, from: V2) {
    this.panic(victim, from, SHOCK.fight);
    this.rouse(from, SHOCK.reach);
  }
  /** Metal and glass: a car has just crashed there, `hard` from 0 to 1. Even those who wait for a tram jump up, or turn to look. */
  crash(at: V2, hard: number) {
    this.panic(null, at, SHOCK.runs * hard);
    this.rouse(at, SHOCK.beside + (SHOCK.reach - SHOCK.beside) * hard * 0.6);
    const witness = this.walkers.find((m) => m.stares && d2(position(m), at) < SHOCK.reach);
    if (witness) this.around.says(witness, "shocked");
  }
  /** Those who sat or waited stand up and run away. */
  private rouse(from: V2, reach: number) {
    const near = this.frozen.filter(({ x, z }) => d2([x, z], from) < reach).sort((a, b) => d2([a.x, a.z], from) - d2([b.x, b.z], from));
    for (const resident of near.slice(0, RISE)) {
      const m = this.uproot(resident);
      if (!m) return;
      this.backOnPath(m, position(m));
      this.runFrom(m, from);
    }
  }
  /** `runs`: share of those who run; right beside, everybody does. */
  private panic(victim: Walker | null, at: V2, runs: number) {
    for (const m of this.walkers) {
      if (m === victim || m.follow || this.falls.has(m) || this.held.has(m)) continue;
      const d = d2(position(m), at);
      if (d > SHOCK.reach || !m.human.group.visible) continue;
      if (d < SHOCK.beside || this.random() < runs) this.runFrom(m, at);
      else if (!m.passage?.road) {
        Object.assign(m, { pause: 5 + this.random() * 5, stares: at });
        m.human.pastime = SHOCKED[Math.floor(this.random() * SHOCKED.length)];
      }
    }
  }

  /** Bodies lent to those who are close: the others are still, and cost almost nothing. */
  private readonly lent = new Map<Frozen, Human>();
  private readonly idle: Human[] = [];
  private wake(frozen: Frozen) {
    const most = this.place.mobile ? LIVES.most / 3 : LIVES.most;
    if (this.lent.size >= most) return;
    const body = this.idle.pop() ?? new Human(frozen.name);
    this.lent.set(frozen, body);
    frozen.live(body);
  }
  private release(frozen: Frozen) {
    const body = this.lent.get(frozen);
    if (!body) return;
    this.lent.delete(frozen);
    frozen.live(null);
    this.idle.push(body);
  }

  /** Somebody of the cast, dressed at random. */
  private someone(taken: readonly string[] = []) {
    const cast = present();
    const free = cast.filter((name) => !taken.includes(name));
    const choice = free.length ? free : cast;
    const name = choice[Math.floor(this.random() * choice.length)];
    return { name, look: lookOf(name, Math.floor(this.random() * OUTFITS)) };
  }

  private addWalker(i: number) {
    const { random, walkers } = this;
    const { name, look } = this.someone(walkers.slice(-6).map((m) => m.human.name));
    const human = new Human(name, 0.95 + random() * 0.08, look);
    const underFeet = shadow(0.8, 0.8, 0.45);
    const neighbor = walkers[i - 1];
    const inPair = i % PAIRS === 1 && neighbor && !neighbor.follow;
    this.scene.add(human.group, underFeet);
    walkers.push({
      human,
      shadow: underFeet,
      line: this.lines[0],
      s: 0,
      v: (0.98 + random() * 0.5) * (random() < 0.5 ? -1 : 1),
      passage: null,
      shifted: inPair ? 0.34 : (random() - 0.5) * 0.3,
      side: 0,
      aim: 0,
      pace: 1,
      heading: 0,
      pause: 0,
      stuck: 0,
      leap: { x: 0, z: 0, v: 0, t: 0 },
      dive: -1,
      wary: 0,
      sways: 0,
      going: 0,
      way: [0, 0],
      listening: false,
      hurry: 0,
      hurt: 0,
      stares: null,
      follow: inPair ? neighbor : null,
      habit: null,
      tick: i,
    });
    if (inPair) neighbor.shifted = -0.34;
  }

  private spot(p: Spot) {
    const i = this.frozen.length;
    // Never twice the same person within sight of each other.
    const taken = this.frozen.filter((f) => Math.hypot(f.x - p.x, f.z - p.z) < 14).map((f) => f.frozen.name);
    const { name, look } = p.name ? { name: p.name, look: {} } : this.someone(taken);
    const frozen = new Frozen(name, p.a, p.seat ?? 0.45, i, look);
    frozen.mesh.position.set(p.x, p.y, p.z);
    frozen.mesh.rotation.y = -p.heading;
    frozen.mesh.scale.setScalar(0.97 + this.random() * 0.06);
    frozen.mesh.updateMatrixWorld(true);
    this.scene.add(frozen.mesh);
    const underFeet = p.a === "seated" || p.a === "seatedPhone" ? null : shadow(0.8, 0.8, 0.45);
    if (underFeet) {
      underFeet.position.set(p.x, p.y + 0.03, p.z);
      this.scene.add(underFeet);
    }
    const disc: Disc = [p.x, p.z, 0.3];
    this.frozen.push({ frozen, x: p.x, z: p.z, disc, shadow: underFeet });
    this.place.walls.addDiscs([disc]);
  }

  /** People talking or waiting, on the part of the sidewalk where nobody walks. */
  private formGroups(wanted: number) {
    const { random, lines } = this;
    const { walls, road, ground } = this.place;
    const postures: Attitude[] = ["parle", "listening", "poches"];
    if (!lines.length) return;
    for (let attempt = 0, facts = 0; attempt < 200 && facts < wanted; attempt++) {
      const line = lines[Math.floor(random() * lines.length)];
      const a = line.en(2 + random() * (line.L - 4));
      const gap = (1.25 + random() * 0.7) * (random() < 0.5 ? 1 : -1);
      const c: V2 = [a.x - Math.sin(a.heading) * gap, a.z + Math.cos(a.heading) * gap];
      const occupied =
        road(...c) > 0.02 ||
        this.place.trams.some((l) => l.chainage(c).d < TRAM_GAP + 0.6) ||
        walls.pushOut({ x: c[0], z: c[1] }, 0.85).hit ||
        !walls.isFree([a.x, a.z], c) ||
        this.frozen.some((f) => d2([f.x, f.z], c) < 16) ||
        lines.some((l) => l.chainage(c).d < 1.05);
      if (occupied) continue;
      const howMany = [2, 1, 3][facts % 3];
      const departure = random() * Math.PI * 2;
      for (let i = 0; i < howMany; i++) {
        const alone = howMany === 1;
        const angle = departure + (i * Math.PI * 2) / Math.max(2, howMany) + (random() - 0.5) * 0.3;
        const radius = alone ? 0 : 0.46 + 0.06 * howMany;
        const x = c[0] + Math.cos(angle) * radius;
        const z = c[1] + Math.sin(angle) * radius;
        this.spot({ x, y: ground(x, z), z, heading: alone ? departure : angle + Math.PI, a: alone ? "phone" : postures[i] });
      }
      facts++;
    }
  }

  private offscreen(m: Walker, focus: V2, camera: THREE.Vector3, seen: Seen) {
    const p = position(m);
    return d2(p, focus) > this.far && this.hidden(p, camera, seen);
  }

  /** Nobody would see someone appear or disappear there. */
  private hidden(p: V2, camera: THREE.Vector3, seen: Seen) {
    return !seen(...p) || d2(p, [camera.x, camera.z]) > this.gone;
  }

  /** Puts a pedestrian back on a sidewalk near the player: less than 40 m away if possible, never in plain sight. */
  private replace(m: Walker, focus: V2, camera: THREE.Vector3, seen: Seen): boolean {
    const { random } = this;
    let best: { line: Line; s: number; note: number } | null = null;
    for (let attempt = 0; attempt < 24; attempt++) {
      const line = this.atRandom();
      const s = 1 + random() * (line.L - 2);
      const q = line.en(s);
      const d = d2([q.x, q.z], focus);
      if (d > this.far || d < (this.first ? 5 : 16)) continue;
      if (!this.first && !this.hidden([q.x, q.z], camera, seen)) continue;
      if (this.walkers.some((o) => o !== m && o.follow !== m && d2(position(o), [q.x, q.z]) < 3.2)) continue;
      const note = Math.max(0, d - 40) + random() * 12;
      if (!best || note < best.note) best = { line, s, note };
      if (attempt > 7 && best) break;
    }
    if (!best) return false;
    const q = best.line.en(best.s);
    const toFocus = Math.cos(q.heading) * (focus[0] - q.x) + Math.sin(q.heading) * (focus[1] - q.z) > 0 ? 1 : -1;
    m.line = best.line;
    m.s = best.s;
    m.passage = null;
    m.pause = m.stuck = 0;
    m.side = m.aim = m.shifted;
    m.v = Math.abs(m.v) * (random() < 0.68 ? toFocus : -toFocus);
    m.heading = q.heading + (m.v < 0 ? Math.PI : 0);
    // Whoever left the street does not come back: somebody else does.
    for (const one of this.walkers.filter((o) => o === m || o.follow === m)) {
      one.human.group.position.set(q.x, 0, q.z);
      const { name, look } = this.someone(this.walkers.filter((o) => d2(position(o), [q.x, q.z]) < 25).map((o) => o.human.name));
      one.human.become(name, look);
      const dice = random();
      one.habit = dice < CALLS ? "call" : dice < CALLS + READS ? "text" : null;
    }
    return true;
  }

  /** A random sidewalk: long ones more often than short ones. */
  private atRandom() {
    const { random, lines } = this;
    const a = lines[Math.floor(random() * lines.length)];
    const b = lines[Math.floor(random() * lines.length)];
    return a.L > b.L ? a : b;
  }

  /** Those in the path of the player get out of the way, to the nearest side that is free, or straight ahead when there is none. */
  private flee({ x, z, heading, half, wide, v }: Rush, dt = 0) {
    const way = Math.sign(v) || 1;
    const speed = Math.abs(v);
    const [c, s] = [Math.cos(heading) * way, Math.sin(heading) * way];
    const alarms = new Map<Walker, number>();
    for (const m of this.walkers) {
      if (this.falls.has(m)) continue;
      const [px, pz] = position(m);
      const [dx, dz] = [px - x, pz - z];
      if (m.wary > 0 && Math.hypot(dx, dz) < WARY.near) m.wary = WARY.waits;
      const ahead = dx * c + dz * s;
      const across = dz * c - dx * s;
      if (ahead < -half || ahead > half + 0.6 + speed * REFLEX || Math.abs(across) > wide + 0.55) continue;
      const one = m.follow ?? m;
      if (one.leap.t > 0) continue;
      one.wary = WARY.waits;
      // A fast car surprises them, more so from behind: that is when somebody gets hit.
      if (dt && speed > LEAP.slow) {
        const left = (this.alarms.get(one) ?? this.surprise(one, { x, z })) - dt;
        alarms.set(one, left);
        if (left > 0) continue;
      }
      const missing = wide + 0.75 - Math.abs(across);
      const landing = (side: number): V2 => [px - s * side * missing, pz + c * side * missing];
      const nearest = Math.sign(across) || 1;
      const free = [nearest, -nearest].filter((side) => this.standable([px, pz], landing(side)));
      const side = free.find((k) => this.place.road(...landing(k)) < 0.5) ?? free[0];
      one.pause = 0;
      if (side) {
        const left = Math.max(0.12, (ahead - half) / Math.max(0.5, speed));
        const pace = clamp(missing / left, speed < LEAP.slow ? LEAP.calm : LEAP.usual, LEAP.most);
        one.leap = { x: -s * side, z: c * side, v: pace, t: missing / pace };
        if (speed < LEAP.slow) continue;
        const further: V2 = [px - s * side * DIVE.far, pz + c * side * DIVE.far];
        if (missing / left > DIVE.from && missing < DIVE.far && this.standable([px, pz], further)) {
          one.leap.t = DIVE.far / pace;
          one.dive = 0;
          one.pause = DIVE.lasts;
        }
        // Out of reach, they do not stroll on: they run a few steps more.
        one.hurry = Math.max(one.hurry, 3.2 + this.random());
        this.around.says(one, "scared");
        continue;
      }
      const q = one.line.en(one.s);
      const [qc, qs] = [Math.cos(q.heading), Math.sin(q.heading)];
      const away = qc * c + qs * s < 0 ? -1 : 1;
      one.v = Math.abs(one.v) * away;
      one.leap = { x: qc * away, z: qs * away, v: clamp(speed * 1.1, LEAP.calm, LEAP.usual), t: 0.3 };
    }
    this.alarms = alarms;
  }
  /** Seconds before somebody reacts to a car that comes from (`x`, `z`). */
  private surprise(m: Walker, from: { x: number; z: number }) {
    const { least, most, behind } = SURPRISE;
    if (m.habit || (!this.sees(m, from) && this.random() < behind)) return Number.POSITIVE_INFINITY;
    return least + this.random() * (most - least);
  }
  /** Those who have not moved yet, and in how many seconds they will. */
  private alarms = new Map<Walker, number>();
  /** The vehicle of the player, at this image. */
  private rush: Rush | null = null;

  /** Nothing prevents someone from going there and staying there. */
  private standable(from: V2, to: V2) {
    const { walls, trams } = this.place;
    return !walls.pushOut({ x: to[0], z: to[1] }, 0.25).hit && walls.isFree(from, to) && !trams.some((l) => l.chainage(to).d < TRAM_GAP - 0.6);
  }

  /** Someone has the player in front of them, or right beside them. */
  sees(m: Walker, { x, z }: { x: number; z: number }) {
    const { heading } = m.line.en(m.s);
    const way = m.v < 0 ? -1 : 1;
    const [px, pz] = position(m);
    return ((x - px) * Math.cos(heading) + (z - pz) * Math.sin(heading)) * way > -0.3;
  }

  /**
   * Whoever a player on foot walks into gives way by a step aside; faster, they stagger and turn round; at a sprint, they fall.
   * Returns those who have nowhere to go: they hold.
   */
  *shove({ x, z, v, heading }: { x: number; z: number; v: number; heading: number }, reach: number): Generator<V2> {
    for (const m of this.walkers) {
      const p = position(m);
      const [dx, dz] = [p[0] - x, p[1] - z];
      const d = Math.hypot(dx, dz);
      if (d > reach || !m.human.group.visible || this.falls.has(m)) continue;
      const [ux, uz] = d > 0.05 ? [dx / d, dz / d] : [1, 0];
      const into = v * (ux * Math.cos(heading) + uz * Math.sin(heading));
      if (into > BUMPS.falls) {
        this.bumped.push(m);
        continue;
      }
      const missing = reach - d + 0.12;
      const one = m.follow ?? m;
      if (!this.standable(p, [p[0] + ux * missing, p[1] + uz * missing])) yield p;
      else if (one.leap.t <= 0) {
        const pace = LEAP.calm + Math.abs(v) * 0.35;
        one.leap = { x: ux, z: uz, v: pace, t: missing / pace };
      }
      if (into < BUMPS.staggers || m.sways > 0.2) continue;
      m.sways = Math.min(1, 0.45 + into * 0.14);
      Object.assign(one, { pause: 1.6 + this.random() * 1.6, stares: [x, z], wary: WARY.waits });
      one.human.pastime = "angry";
      this.around.says(m, "bumped");
    }
  }
  /** Those whom the player has just run into: they fall at the next image, not in the middle of a loop. */
  private readonly bumped: Walker[] = [];
  /** Returns whether somebody was run into. */
  topple({ x, z, v, heading }: { x: number; z: number; v: number; heading: number }) {
    const victims = this.bumped.splice(0, Infinity);
    for (const m of victims) {
      if (this.falls.has(m) || this.held.has(m)) continue;
      const push = v * 0.55;
      this.falls.set(m, new Fall(m.human, [Math.cos(heading) * push, Math.sin(heading) * push], v * 0.5));
      m.leap.t = 0;
      this.beaten.delete(m);
      this.robbed.set(m, { from: [x, z], why: "bumped" });
      this.around.struck(m, v * 0.4);
    }
    return victims.length > 0;
  }

  /** People who sit, wait or chat, and stay where they are. */
  get standing(): readonly { x: number; z: number }[] {
    return this.frozen;
  }

  /** The player honks or flashes: those on the way step aside or hurry up, and the closest one answers. */
  warn({ x, z, heading }: { x: number; z: number; heading: number }) {
    this.flee({ x, z, heading, half: 1, wide: 1.1, v: LEAP.slow - 0.1 });
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    let [closest, gap]: [Walker | null, number] = [null, HEARD];
    for (const m of this.walkers) {
      const [px, pz] = position(m);
      const [dx, dz] = [px - x, pz - z];
      const d = Math.hypot(dx, dz);
      if (d > HEARD || dx * c + dz * s < -1) continue;
      if (m.passage?.road && Math.abs(dz * c - dx * s) < 4) (m.follow ?? m).hurry = 3;
      if (d < gap) [closest, gap] = [m, d];
    }
    if (closest) this.around.says(closest, "honked");
  }

  /** Follows the leap, whatever the path was, then walks on from there. */
  private jump(m: Walker, dt: number) {
    const q = m.line.en(m.s);
    const [c, s] = [Math.cos(q.heading), Math.sin(q.heading)];
    const step = m.leap.v * Math.min(dt, m.leap.t);
    m.leap.t -= dt;
    m.s = clamp(m.s + (m.leap.x * c + m.leap.z * s) * step, 0.25, m.line.L - 0.25);
    m.side = clamp(m.side + (m.leap.z * c - m.leap.x * s) * step, -STRAY - 0.8, STRAY + 0.8);
    m.aim = m.side;
    m.pace = 1;
  }

  private walk(m: Walker, dt: number) {
    if (m.leap.t > 0) return this.jump(m, dt);
    if (m.pause > 0 || m.listening) {
      m.pace = 0;
      if (m.listening) return;
      m.pause -= dt;
      if (m.pause <= 0) m.v = -m.v;
      return;
    }
    if (m.passage?.road && m.s < 1.6 !== m.v < 0 && Math.min(m.s, m.line.L - m.s) < 1.6 && !this.canCross(m)) {
      if (m.pace > 0 && this.random() < POLITE) this.around.says(m, "waits");
      m.pace = 0;
      return;
    }
    if (m.passage?.road && !m.pace && this.rush && Math.abs(this.rush.v) < 0.5 && d2(position(m), [this.rush.x, this.rush.z]) < HEARD)
      this.around.says(m, "thanks");
    const halt = this.dodge(m, dt);
    const careful = m.passage?.road && !m.hurry && (m.v > 0 ? m.s : m.line.L - m.s) < CURB;
    m.pace += clamp((halt ? 0 : careful ? 0.55 : 1) - m.pace, -4 * dt, 1.6 * dt);
    const before = m.s;
    m.hurry = Math.max(0, m.hurry - dt);
    m.s += Math.sign(m.v) * paceOf(m) * dt;
    if (!m.passage) this.crossHere(m, before);
    if (m.s >= 0.2 && m.s <= m.line.L - 0.2) return;
    if (m.passage) this.comeOut(m, m.passage.exits[m.v > 0 ? 1 : 0]);
    else if (!this.turnCorner(m)) {
      m.s = clamp(m.s, 0.5, m.line.L - 0.6);
      m.pause = 2.5 + this.random() * 5;
      m.human.pastime = PASTIMES[Math.floor(this.random() * PASTIMES.length)];
    }
  }

  /** Moves sideways to pass beside whatever is in the way. Returns true when there is no room left. */
  private dodge(m: Walker, dt: number) {
    const q = m.line.en(m.s);
    const way = m.v > 0 ? 1 : -1;
    if (m.tick % 6 === 0) {
      const { walls, road, trams } = this.place;
      const [c, s] = [Math.cos(q.heading), Math.sin(q.heading)];
      const spot = (ahead: number, side: number): V2 => [q.x + c * way * ahead - s * side, q.z + s * way * ahead + c * side];
      const room = (side: number, onRoad: boolean) =>
        [0.6, 1.5].every((ahead) => {
          const p = spot(ahead, side);
          return (
            (onRoad || road(...p) < 0.5) && !walls.pushOut({ x: p[0], z: p[1] }, 0.24).hit && !trams.some((l) => l.chainage(p).d < TRAM_GAP - 0.3)
          );
        });
      const step = { ...q, way, now: m.side, wish: m.wary > 0 ? m.side : room(m.shifted, !!m.passage?.road) ? m.shifted : 0 } as const;
      const others = [...this.others(m, [q.x, q.z])];
      // A car across the sidewalk leaves no choice but the edge of the road.
      const crossing = !!m.passage?.road;
      const wide = others.some(([, , r]) => r > 0.6);
      const aim =
        sidestep(step, others, (p) => room(p, crossing)) ??
        sidestep(step, others, (p) => room(p, crossing), SQUEEZED) ??
        (wide ? sidestep(step, others, (p) => room(p, true)) : null);
      m.stuck = aim === null ? m.stuck + dt * 6 : 0;
      if (aim !== null) m.aim = aim;
      if (m.stuck > 1.6) {
        m.v = -m.v;
        m.stuck = 0;
      }
    }
    m.side += clamp(m.aim - m.side, -SIDEWAYS * dt, SIDEWAYS * dt);
    // Never closer than shoulder to shoulder, and never pushed off the sidewalk.
    const x = q.x - Math.sin(q.heading) * m.side;
    const z = q.z + Math.cos(q.heading) * m.side;
    for (const [bx, bz, r] of this.others(m, [x, z])) {
      const [dx, dz] = [x - bx, z - bz];
      const gap = r + 0.26 - Math.hypot(dx, dz);
      if (gap <= 0) continue;
      const across = dz * Math.cos(q.heading) - dx * Math.sin(q.heading);
      const side = m.side + Math.min(gap, 3 * dt) * (across < 0 ? -1 : 1);
      if (Math.abs(side) < STRAY && this.standable([x, z], [q.x - Math.sin(q.heading) * side, q.z + Math.cos(q.heading) * side])) m.side = side;
      if ((dx * Math.cos(q.heading) + dz * Math.sin(q.heading)) * way < 0) return true;
    }
    return m.stuck > 0;
  }

  /** Everybody and everything within reach of someone. */
  private *others(m: Walker, [x, z]: V2): Generator<Body> {
    const near = (bx: number, bz: number, r: number) => Math.abs(bx - x) < LOOK + r + 1 && Math.abs(bz - z) < LOOK + r + 1;
    for (const b of this.bodies) if (near(b[0], b[1], b[2])) yield b;
    for (const o of this.walkers) {
      if (o === m || o.follow === m || m.follow === o) continue;
      const [ox, oz] = position(o);
      if (near(ox, oz, 0.3)) yield [ox, oz, 0.27];
    }
  }

  /** No car and no tram would be on the crossing before the other side is reached. */
  private canCross(m: Walker) {
    const { line } = m;
    const middle = line.en(line.L / 2);
    const crossing: Box = { ...middle, half: line.L / 2, wide: 1.4 };
    for (const o of this.around.vehicles()) {
      if (d2([o.x, o.z], [middle.x, middle.z]) > 60) continue;
      const run = Math.max(0, o.v) * Math.max(TO_CROSS, line.L / SLOWEST);
      const [c, s] = [Math.cos(o.heading), Math.sin(o.heading)];
      if (touch(crossing, { x: o.x + (c * run) / 2, z: o.z + (s * run) / 2, heading: o.heading, half: o.half + run / 2, wide: o.wide })) return false;
    }
    return true;
  }

  /** Some of those who walk past a crossing take it. */
  private crossHere(m: Walker, before: number) {
    for (const { s, passage, way } of this.doors.get(m.line) ?? []) {
      if (!passage.road || before < s === m.s < s || this.random() > CROSSES) continue;
      this.enter(m, passage, way);
      return;
    }
  }

  /** At the end of a sidewalk, continues on one of those that start right after, around the corner or across a side street. */
  private turnCorner(m: Walker) {
    const end = m.v > 0 ? m.line.L : 0;
    const open = (this.doors.get(m.line) ?? []).filter((d) => Math.abs(d.s - end) < 1);
    if (!open.length) return false;
    const { passage, way } = open[Math.floor(this.random() * open.length)];
    this.enter(m, passage, way);
    return true;
  }

  private enter(m: Walker, passage: Passage, way: 1 | -1) {
    m.passage = passage;
    m.line = passage.line;
    m.s = way > 0 ? 0.21 : passage.line.L - 0.21;
    m.v = Math.abs(m.v) * way;
    m.aim = m.shifted;
  }

  private comeOut(m: Walker, { line, s }: Exit) {
    const way = s < 2 ? 1 : s > line.L - 2 ? -1 : this.random() < 0.5 ? 1 : -1;
    Object.assign(m, { passage: null, line, s: clamp(s, 0.3, line.L - 0.3), v: Math.abs(m.v) * way, aim: m.shifted });
  }

  /** The person that someone at `p` can talk to, among those who walk, wait or sit near them. */
  within(p: V2, reach: number): Someone | null {
    let best: Someone | null = null;
    let gap = reach;
    const closer = (at: V2) => {
      const d = d2(at, p);
      if (d >= gap) return false;
      gap = d;
      return true;
    };
    for (const m of this.walkers)
      if (m.human.group.visible && closer(position(m)))
        best = {
          at: () => position(m),
          listen: (yes) => {
            m.listening = yes;
          },
          seed: m.tick,
          woman: m.human.sex === "f",
        };
    this.frozen.forEach(({ x, z, frozen: { woman } }, i) => {
      if (closer([x, z])) best = { at: () => [x, z], listen: () => {}, seed: i, woman };
    });
    return best;
  }

  /** Where someone looks: both ways before crossing, or at the player who comes close. */
  private gaze(m: Walker, player: V2) {
    if (m.passage?.road) {
      // At the curb, left then right, taking the time to see; then a glance at the side the cars of each half come from.
      if (m.pace < 0.1) return 1.15 * Math.tanh(3 * Math.sin(m.tick * 0.03));
      const [L, done] = [m.line.L, m.v > 0 ? m.s : m.line.L - m.s];
      if (done < CURB) return done < CURB * 0.55 ? -1.15 : 1.15;
      return Math.sin((done / L) * Math.PI * 4) > 0.4 ? (done < L / 2 ? -0.7 : 0.7) : 0;
    }
    const [x, z] = position(m);
    const [dx, dz] = [player[0] - x, player[1] - z];
    if (Math.hypot(dx, dz) > LOOKS) return 0;
    const angle = wrapAngle(Math.atan2(dz, dx) - m.heading);
    return Math.abs(angle) < 1.9 ? angle : 0;
  }

  private pose(m: Walker, dt: number, player: V2, camera: THREE.Vector3) {
    const q = m.line.en(m.s);
    const { group } = m.human;
    const [px, pz] = position(m);
    let x = q.x - Math.sin(q.heading) * m.side;
    let z = q.z + Math.cos(q.heading) * m.side;
    m.wary = Math.max(0, m.wary - dt);
    m.sways = m.sways > 0.02 ? m.sways * Math.exp(-dt * 3.2) : 0;
    // Around a corner, people walk to their new path instead of jumping onto it.
    const jump = d2([x, z], [px, pz]);
    const { leap } = m.follow ?? m;
    const astray = leap.t <= 0 && jump > ASTRAY.from && jump < ASTRAY.most;
    const back: V2 = [x - px, z - pz];
    // Pushed far from it, they walk back on their own feet, once they have seen enough.
    const speed = leap.t > 0 ? leap.v : astray ? (m.pause > 0 || m.listening ? 0 : Math.max(paceOf(m), m.hurry > 0 ? 2.6 : 1.3)) : paceOf(m);
    // Whoever still has to turn slows down first, as in life.
    const ahead = jump > 1e-4 ? Math.cos(Math.atan2(back[1], back[0]) - m.heading) : 1;
    const stride = (leap.t > 0 ? leap.v * 1.3 : (speed + (astray ? 0 : SIDEWAYS * 0.4)) * clamp(ahead + 0.25, 0.2, 1)) * dt;
    if (jump > stride && jump < ASTRAY.most) [x, z] = [px + (back[0] * stride) / jump, pz + (back[1] * stride) / jump];
    const y = this.place.ground(x, z);
    group.position.set(x, y, z);
    const dodging = m.pace > 0.2 ? clamp((m.aim - m.side) * 0.9, -0.6, 0.6) : 0;
    if (m.pause <= 0) m.stares = null;
    const looks = m.listening ? player : m.stares;
    // Whoever runs away from a car turns that way and runs: nobody slides sideways.
    const runs = leap.t > 0 && leap.v >= LEAP.usual;
    const blend = Math.min(1, dt * 7);
    m.way = [x - px, z - pz].map((moved, k) => m.way[k] + (clamp(moved / Math.max(dt, 1e-3), -6, 6) - m.way[k]) * blend) as V2;
    const wanted = runs
      ? Math.atan2(leap.z, leap.x)
      : Math.hypot(...m.way) > STEADY
        ? // Shoulders, hips and feet face the way the body really goes, around a corner or around somebody.
          Math.atan2(m.way[1], m.way[0])
        : looks
          ? Math.atan2(looks[1] - z, looks[0] - x)
          : astray
            ? Math.atan2(back[1], back[0])
            : q.heading + (m.v < 0 ? Math.PI - dodging : dodging);
    const turn = wrapAngle(wanted - m.heading) * Math.min(1, dt * (runs ? 14 : 5));
    const most = (runs ? TURNS.scared : TURNS.usual) * dt;
    m.heading += clamp(turn, -most, most);
    group.rotation.y = -m.heading;
    m.shadow.position.set(group.position.x, y + 0.03, group.position.z);

    const distance = Math.hypot(x - camera.x, y + 1 - camera.y, z - camera.z);
    group.visible = m.shadow.visible = distance < this.gone;
    m.tick++;
    // The farther away, the fewer drawings per second: nobody sees the difference, and the processor rests.
    const every = distance < 30 ? 1 : distance < 55 ? 2 : 4;
    if (distance >= 90 || m.tick % every) return;
    m.human.detail(distance < DETAILS[0] ? 0 : distance < DETAILS[1] ? 1 : 2);
    m.human.gaze = distance < 30 ? this.gaze(m, player) : 0;
    if (m.listening) m.human.pastime = "listen";
    m.human.gesturing(m.pace > 0.3 && leap.t <= 0 && !m.listening ? m.habit : null);
    if (m.hurt > 0) {
      m.hurt -= dt * every;
      m.human.limps = m.hurt > 0;
    }
    // The legs go at the speed the body really has: held back or pushed, nobody walks on the spot, and nobody slides.
    m.going += (Math.min(d2([x, z], [px, pz]) / Math.max(dt, 1e-3), speed + SIDEWAYS) - m.going) * Math.min(1, dt * every * 9);
    const lead = m.follow ?? m;
    if (lead.dive >= 0) {
      if (lead === m) m.dive += dt * every;
      m.human.perform("roll", 0.12 + lead.dive * 1.08, dt * every);
      if (lead.dive > DIVE.lasts) lead.dive = -1;
      return;
    }
    m.human.walk(m.going > CREEP ? m.going : 0, dt * every);
    if (m.sways && distance < DETAILS[1]) m.human.spar({ guard: 0, blow: null, done: 0, struck: 9, recoil: m.sways }, dt * every);
  }
}
