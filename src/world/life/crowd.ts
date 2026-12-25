import * as THREE from "three";
import type { Zone } from "../../data/zone.ts";
import { shadow } from "../../game/bike.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { clamp, d2, wrapAngle } from "../../shared/geometry.ts";
import { rand } from "../../shared/random.ts";
import type { Line } from "../street/network.ts";
import { type Attitude, Frozen, Human, PEDESTRIANS } from "./human.ts";
import { type Place, sidewalks } from "./sidewalks.ts";

export interface Walker {
  human: Human;
  shadow: THREE.Mesh;
  line: Line;
  /** Distance along the sidewalk, and speed: negative when walking toward the start. */
  s: number;
  v: number;
  /** Sideways shift, to walk in pairs. */
  shifted: number;
  heading: number;
  pause: number;
  /** The person being accompanied. */
  follow: Walker | null;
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
type Seen = (x: number, z: number) => boolean;

const WALKERS = { computer: 28, phone: 9 };
const GROUPS = { computer: 6, phone: 2 };
/** Pedestrians live around the player: beyond that, they reappear closer, out of sight. */
const FAR = 64;
/** At this distance, a silhouette that appears goes unnoticed. */
const INVISIBLE = 58;
/** Two sidewalks whose ends are this close are one. */
const JUNCTION = 5;

const position = (m: Walker): V2 => [m.human.group.position.x, m.human.group.position.z];

/** Street life: pedestrians walking around the player, and people placed where you would expect to see some. */
export class Crowd {
  readonly walkers: Walker[] = [];
  readonly frozen: { frozen: Frozen; x: number; z: number }[] = [];
  readonly lines: Line[];
  private readonly random = rand(77);
  private readonly sphere = new THREE.Sphere();
  private first = true;

  constructor(
    zone: Zone,
    private readonly scene: THREE.Scene,
    private readonly place: Place,
    spots: Spot[],
  ) {
    const bond = place.mobile ? "phone" : "computer";
    this.lines = sidewalks(zone, place);
    if (this.lines.length) for (let i = 0; i < WALKERS[bond]; i++) this.addWalker(i);
    for (const p of spots) this.spot(p);
    this.formGroups(GROUPS[bond]);
  }

  /** `focus`: what the player is looking at. */
  animate(dt: number, focus: V2, player: V2, camera: THREE.Vector3, frustum: THREE.Frustum) {
    const seen: Seen = (x, z) => {
      this.sphere.center.set(x, camera.y - 0.6, z);
      this.sphere.radius = 1.3;
      return frustum.intersectsSphere(this.sphere);
    };
    for (const m of this.walkers) {
      if (m.follow) {
        const { line, s, v, pause } = m.follow;
        Object.assign(m, { line, s, v, pause });
      } else {
        if (this.first || this.offscreen(m, focus, camera, seen)) this.replace(m, focus, seen);
        this.walk(m, dt, player);
      }
      this.pose(m, dt, player, camera);
    }
    for (const { frozen, x, z } of this.frozen) {
      const d = Math.hypot(x - camera.x, z - camera.z);
      frozen.mesh.visible = d < 130;
      frozen.far(d > 15);
    }
    this.first = false;
  }

  private addWalker(i: number) {
    const { random, walkers } = this;
    const names = this.place.mobile ? PEDESTRIANS.slice(0, 5) : PEDESTRIANS;
    const human = new Human(names[i % names.length], 0.96 + random() * 0.08);
    const underFeet = shadow(0.8, 0.8, 0.45);
    const neighbor = walkers[i - 1];
    const inPair = i % 5 === 1 && neighbor && !neighbor.follow;
    this.scene.add(human.group, underFeet);
    walkers.push({
      human,
      shadow: underFeet,
      line: this.lines[0],
      s: 0,
      v: (0.98 + random() * 0.5) * (random() < 0.5 ? -1 : 1),
      shifted: inPair ? 0.34 : (random() - 0.5) * 0.3,
      heading: 0,
      pause: 0,
      follow: inPair ? neighbor : null,
      tick: i,
    });
    if (inPair) neighbor.shifted = -0.34;
  }

  private spot(p: Spot) {
    const i = this.frozen.length;
    const frozen = new Frozen(p.name ?? PEDESTRIANS[(i * 7 + 3) % PEDESTRIANS.length], p.a, p.seat ?? 0.45, i);
    frozen.mesh.position.set(p.x, p.y, p.z);
    frozen.mesh.rotation.y = -p.heading;
    frozen.mesh.scale.setScalar(0.97 + this.random() * 0.06);
    frozen.mesh.updateMatrixWorld(true);
    this.scene.add(frozen.mesh);
    if (p.a !== "seated" && p.a !== "seatedPhone") {
      const underFeet = shadow(0.8, 0.8, 0.45);
      underFeet.position.set(p.x, p.y + 0.03, p.z);
      this.scene.add(underFeet);
    }
    this.frozen.push({ frozen, x: p.x, z: p.z });
    this.place.walls.addDiscs([[p.x, p.z, 0.3]]);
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
    return d2(p, focus) > FAR && (!seen(...p) || d2(p, [camera.x, camera.z]) > 105);
  }

  /** Puts a pedestrian back on a sidewalk near the player: less than 40 m away if possible, never in plain sight. */
  private replace(m: Walker, focus: V2, seen: Seen) {
    const { random } = this;
    let best: { line: Line; s: number; note: number } | null = null;
    for (let attempt = 0; attempt < 24; attempt++) {
      const line = this.atRandom();
      const s = 1 + random() * (line.L - 2);
      const q = line.en(s);
      const d = d2([q.x, q.z], focus);
      if (d > FAR || d < (this.first ? 5 : 16)) continue;
      if (!this.first && d < INVISIBLE && seen(q.x, q.z)) continue;
      if (this.walkers.some((o) => o !== m && o.follow !== m && d2(position(o), [q.x, q.z]) < 3.2)) continue;
      const note = Math.max(0, d - 40) + random() * 12;
      if (!best || note < best.note) best = { line, s, note };
      if (attempt > 7 && best) break;
    }
    if (!best) return;
    const q = best.line.en(best.s);
    const toFocus = Math.cos(q.heading) * (focus[0] - q.x) + Math.sin(q.heading) * (focus[1] - q.z) > 0 ? 1 : -1;
    m.line = best.line;
    m.s = best.s;
    m.pause = 0;
    m.v = Math.abs(m.v) * (random() < 0.68 ? toFocus : -toFocus);
    m.heading = q.heading + (m.v < 0 ? Math.PI : 0);
    m.human.group.position.set(q.x, 0, q.z);
  }

  /** A random sidewalk: long ones more often than short ones. */
  private atRandom() {
    const { random, lines } = this;
    const a = lines[Math.floor(random() * lines.length)];
    const b = lines[Math.floor(random() * lines.length)];
    return a.L > b.L ? a : b;
  }

  private walk(m: Walker, dt: number, player: V2) {
    if (m.pause > 0) {
      m.pause -= dt;
      if (m.pause <= 0) m.v = -m.v;
      return;
    }
    const q = m.line.en(m.s);
    if (d2([q.x, q.z], player) < 1.35) return; // let the bike go by
    m.s += m.v * dt;
    const end = m.line.L - 0.6;
    if (m.s >= 0.4 && m.s <= end) return;
    if (this.link(m)) return;
    m.s = clamp(m.s, 0.5, end - 0.1);
    m.pause = 2.5 + this.random() * 5;
  }

  /** At the end of a sidewalk, continues on the one that starts right after. */
  private link(m: Walker) {
    const end = m.line.p[m.v > 0 ? m.line.p.length - 1 : 0];
    for (const line of this.lines) {
      if (line === m.line) continue;
      const start = d2(line.p[0], end) < JUNCTION;
      if (!start && d2(line.p[line.p.length - 1], end) >= JUNCTION) continue;
      m.line = line;
      m.s = start ? 0.5 : line.L - 0.7;
      m.v = Math.abs(m.v) * (start ? 1 : -1);
      return true;
    }
    return false;
  }

  private pose(m: Walker, dt: number, player: V2, camera: THREE.Vector3) {
    const q = m.line.en(m.s);
    const x = q.x - Math.sin(q.heading) * m.shifted;
    const z = q.z + Math.cos(q.heading) * m.shifted;
    const y = this.place.ground(x, z);
    const { group } = m.human;
    // From one sidewalk to the next, the pedestrian slides instead of jumping.
    const jump = d2([x, z], position(m));
    const k = jump > 0.2 && jump < JUNCTION * 1.5 ? Math.min(1, dt * 2.4) : 1;
    group.position.set(group.position.x + (x - group.position.x) * k, y, group.position.z + (z - group.position.z) * k);
    m.heading += wrapAngle(q.heading + (m.v < 0 ? Math.PI : 0) - m.heading) * Math.min(1, dt * 4.5);
    group.rotation.y = -m.heading;
    m.shadow.position.set(group.position.x, y + 0.03, group.position.z);

    const distance = Math.hypot(x - camera.x, y + 1 - camera.y, z - camera.z);
    group.visible = m.shadow.visible = distance < 170;
    const near = distance < 38;
    if (distance >= 90 || (!near && !(m.tick++ & 1))) return; // far away, every other frame is enough
    const halt = m.pause > 0 || d2([q.x, q.z], player) < 1.35;
    m.human.far(distance > 17);
    m.human.walk(halt ? 0 : Math.abs(m.v), near ? dt : dt * 2);
  }
}
