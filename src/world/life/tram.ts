import * as THREE from "three";
import type { Zone } from "../../data/zone.ts";
import { underside } from "../../game/bike.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { d2 } from "../../shared/geometry.ts";
import type { Line } from "../street/network.ts";
import { tramTracks, type Within } from "../street/network.ts";
import { MODULES, module, tramsetMaterials } from "./tramset.ts";

export interface Tramset {
  modules: THREE.Object3D[];
  l: Line;
  s: number;
  v: number;
  halts: number[];
  waiting: number;
  done: number;
  /** Something is on the track ahead: the driver rings. */
  rings: boolean;
  /** Time spent stopped by it, in seconds. */
  held: number;
}

/** How far the driver sees what is on the track, in meters, and how gently the tram slows down for it, in m/s². */
const AHEAD = 60;
const GENTLE = 1.1;
/** Length of a tram, in meters. */
const TRAIN = MODULES.reduce((sum, l) => sum + l, 0);
/** From the axis of a track to the people who wait beside it, at most. */
const BESIDE = 4.4;
/** From the axis of a track to someone who gets off where there is no platform. */
const STEP_OFF = 2.7;
/** Farthest platform reached by walking through the cars. */
const THROUGH = 45;
/** Two trams, one each way. */
const FLEET = 2;
/** A new track is the same as before if it passes this close to where a tram stands, in meters. */
const SAME = 1.5;

/** What a district tells the trams that cross it: its tracks and stops, and where people wait: [x, y, z, heading]. */
export interface Served {
  zone: Pick<Zone, "osm" | "frame">;
  /** Middle of each platform, on its track. */
  middles: V2[];
  waitings: number[][];
}

/** The trams that run. They belong to no district: their tracks grow with the map. */
export class Tram {
  readonly group = new THREE.Group();
  readonly tramsets: Tramset[] = [];
  /** The same list for ever, filled again when the map grows. */
  readonly lines: Line[] = [];
  private waitings: number[][] = [];

  constructor(
    private readonly ground: (x: number, z: number) => number,
    private readonly destSigns: string[],
  ) {}

  /** `within`: how far the tracks are followed, out of the districts. */
  serve({ zone, middles, waitings }: Served, within?: Within) {
    this.waitings = waitings;
    const lines = tramTracks(zone, within);
    this.lines.splice(0, this.lines.length, ...lines);
    const known = this.tramsets.map((t) => ({ t, at: t.l.en(clampTo(t.l, t.s)) }));
    lines.slice(0, FLEET).forEach((line, k) => {
      const mapped = zone.osm
        .filter((o) => o.tags.railway === "tram_stop")
        .map((o) => line.chainage(o.pts[0]))
        .filter((a) => a.d < 1.6)
        .map((a) => a.s);
      const stops = middles.map((p) => line.chainage(p)).filter((a) => a.d < 1);
      // The middle of the tram stops at the middle of the platform; without a platform on the map, at the mapped stop. The stop of the other direction is on the other track.
      const own = stops.map((a) => a.s);
      const halts = [...own, ...mapped.filter((s) => !own.some((m) => Math.abs(m - s) < 60))]
        .sort((a, b) => a - b)
        .map((middle) => Math.min(line.L - 2, middle + TRAIN / 2));
      const before = known.find(({ at }) => line.chainage([at.x, at.z]).d < SAME);
      if (before) {
        // The tram goes on where it was, on a longer track.
        known.splice(known.indexOf(before), 1);
        const moved = line.chainage([before.at.x, before.at.z]).s - before.t.s;
        const { done } = before.t;
        Object.assign(before.t, {
          l: line,
          s: before.t.s + moved,
          halts,
          done: done < 0 ? -1 : (halts.find((h) => Math.abs(h - done - moved) < 3) ?? -1),
        });
      } else if (this.tramsets.length < FLEET) this.add(line, halts, k);
    });
    for (const t of this.tramsets) this.place(t);
  }

  private add(line: Line, halts: number[], k: number) {
    const materials = tramsetMaterials();
    const modules = MODULES.map((_, i) => {
      const car = module(i, materials, this.destSigns[k] ?? "TRAMWAY");
      const mesh = underside(MODULES[i] * 1.02, 2.5);
      mesh.position.y = 0.03;
      car.add(mesh);
      this.group.add(car);
      return car;
    });
    this.tramsets.push({ modules, l: line, s: k ? 40 : line.L * 0.45, v: 8, halts, waiting: 0, done: -1, rings: false, held: 0 });
  }

  private place(r: Tramset) {
    const { ground } = this;
    let d = 0;
    r.modules.forEach((object, i) => {
      const L = MODULES[i];
      const s = r.s - d - L / 2;
      const a = r.l.en(clampTo(r.l, s + L * 0.32));
      const b = r.l.en(clampTo(r.l, s - L * 0.32));
      object.visible = s > 1 && s < r.l.L - 1;
      const ya = ground(a.x, a.z);
      const yb = ground(b.x, b.z);
      object.position.set((a.x + b.x) / 2, (ya + yb) / 2 + 0.06, (a.z + b.z) / 2);
      object.rotation.set(0, -Math.atan2(a.z - b.z, a.x - b.x), Math.atan2(ya - yb, d2([a.x, a.z], [b.x, b.z]) || 1), "YZX");
      d += L;
    });
  }

  /** Where to step off a tram of this track, from one of its cars. */
  platform(line: Line, car: V2): V2 {
    const beside = this.waitings.map(([x, , z]): V2 => [x, z]).filter((p) => line.chainage(p).d < BESIDE);
    const [nearest] = beside.sort((a, b) => d2(a, car) - d2(b, car));
    if (nearest && d2(nearest, car) < THROUGH) return nearest;
    // No platform: down on the side where no other track runs.
    const q = line.en(line.chainage(car).s);
    const step = (side: number): V2 => [car[0] - Math.sin(q.heading) * STEP_OFF * side, car[1] + Math.cos(q.heading) * STEP_OFF * side];
    const room = (p: V2) => Math.min(99, ...this.lines.filter((l) => l !== line).map((l) => l.chainage(p).d));
    return room(step(1)) >= room(step(-1)) ? step(1) : step(-1);
  }

  /** Moves the trams: station stops, slowing in curves, braking for whoever is on the track. `inTheWay`: what must not be run over, as [x, z, radius]. */
  advance(dt: number, inTheWay: Iterable<readonly [x: number, z: number, radius: number, ...rest: unknown[]]>) {
    const obstacles = [...inTheWay];
    for (const r of this.tramsets) {
      if (r.waiting > 0) {
        r.waiting -= dt;
        r.v = 0;
        if (r.waiting <= 0 && r.s > r.l.L + 34) {
          r.s = 2;
          r.done = -1;
        }
        this.place(r);
        continue;
      }
      const c1 = r.l.en(Math.min(r.l.L - 1, r.s)).heading;
      const c2 = r.l.en(Math.min(r.l.L - 1, r.s + 14)).heading;
      const curve = Math.abs(Math.atan2(Math.sin(c2 - c1), Math.cos(c2 - c1)));
      let aim = Math.max(4, 11 - curve * 16);
      const a = r.halts.find((x) => x > r.s - 0.3 && r.done !== x);
      if (a !== undefined) aim = Math.min(aim, Math.sqrt(Math.max(0, 2 * 1.0 * (a - r.s))) + 0.15);
      let near = Infinity;
      for (const [x, z, radius] of obstacles) {
        const j = r.l.chainage([x, z]);
        if (j.d < 1.25 + radius && j.s > r.s - 1 && j.s - radius < r.s + AHEAD) near = Math.min(near, j.s - radius - r.s);
      }
      // It slows down from afar, as a driver does, and only brakes hard for somebody who appears at the last moment.
      const room = Math.max(0, near - 3);
      if (near < Infinity) aim = Math.min(aim, Math.sqrt(2 * GENTLE * room));
      r.rings = near < 38;
      r.held = near < Infinity && r.v < 0.3 ? r.held + dt : near < Infinity ? r.held : 0;
      r.v += Math.max(-2.6 * dt, Math.min(1.1 * dt, aim - r.v));
      r.s += r.v * dt;
      if (a !== undefined && a - r.s < 0.35) {
        r.done = a;
        r.waiting = 9;
      }
      if (r.s > r.l.L + 34) r.waiting = 12;
      this.place(r);
    }
  }
}

const clampTo = (line: Line, s: number) => Math.max(0, Math.min(line.L - 0.01, s));
