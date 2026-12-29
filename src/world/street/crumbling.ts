import * as THREE from "three";
import type { Obstacles } from "../../game/obstacles.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { projected } from "../../shared/geometry.ts";
import { Heap } from "../buildings/buildings.ts";
import { type DrawnWall, drawWall, heartOf, type Look, RUINED } from "./low-walls.ts";

/** A garden wall gives way to a car that comes straight at it at this speed, in m/s: 31 km/h; and what it takes from that car. */
const HOLDS = 8.6;
const COST = 5.2;
/** Half the way through that it leaves, in meters: a car, and a little more. */
const GAP = 1.45;
/** Lower than this, one steps over it; higher, it is a building. In meters. */
const HEIGHTS = [1, 3.2];
/** Earth behind a wall is higher than in front of it by more than this, up to three meters away: that one never falls. In meters. */
const EARTH = 0.5;
/** It is built again once nobody has been near for a while. */
const REPAIRED = { after: 120, beyond: 80 };
const FALLEN = 2;

/** One straight piece of wall that still stands. */
interface Stretch {
  /** Both ends, height, and how each end stops. */
  wall: number[];
  /** Its number among the obstacles. */
  panel: number;
  look: Look;
  whole: Whole;
  /** What a breach has left of it, drawn on its own; `null` as long as the wall is whole. */
  mesh: THREE.Mesh | null;
}
/** A wall as it was built, and how long ago a car went through it. */
interface Whole extends DrawnWall {
  mesh: THREE.Mesh;
  panels: number[];
  /** Where its vertices were before the first breach. */
  was: Float32Array | null;
  age: number;
}
/** How hard, from 0 to 1, both edges of the gap, and the color of what it was built with. */
export interface Breach {
  strength: number;
  tall: number;
  stone: number;
  from: V2;
  to: V2;
}

/** Garden walls that a car goes through: a breach with torn edges, that one can then run through, and that is mended much later. */
export class CrumblingWalls {
  readonly group = new THREE.Group();
  private standing: Stretch[] = [];
  private broken: Whole[] = [];

  constructor(
    drawn: (DrawnWall & { mesh: THREE.Mesh })[],
    private readonly walls: Obstacles,
    private readonly ground: (x: number, z: number) => number,
    private readonly broke: (breach: Breach) => void,
  ) {
    this.group.name = "breaches";
    for (const d of drawn) {
      const panels = d.walls.map(([ax, az, bx, bz]) => walls.between([ax, az], [bx, bz]));
      if (!panels.every((n) => n !== null) || d.look.solid !== d.walls[0][4] || !d.walls.every((w) => this.canFall(w))) continue;
      this.raise({ ...d, panels, was: null, age: 0 });
    }
  }
  private raise(whole: Whole) {
    whole.walls.forEach((wall, i) => {
      this.standing.push({ wall, panel: whole.panels[i], look: whole.look, whole, mesh: null });
    });
  }

  private canFall([ax, az, bx, bz, tall]: number[]) {
    if (tall < HEIGHTS[0] || tall > HEIGHTS[1]) return false;
    const l = Math.hypot(bx - ax, bz - az) || 1;
    const [nx, nz] = [-(bz - az) / l, (bx - ax) / l];
    return [0.2, 0.5, 0.8].every((k) => {
      const [x, z] = [ax + (bx - ax) * k, az + (bz - az) * k];
      return [1, 2, 3].every((d) => Math.abs(this.ground(x + nx * d, z + nz * d) - this.ground(x - nx * d, z - nz * d)) < EARTH);
    });
  }

  /** What a moving disc goes through. Returns the speed that it costs, in m/s, or 0. */
  knock(at: { x: number; z: number }, radius: number, vx: number, vz: number) {
    if (Math.hypot(vx, vz) < HOLDS) return 0;
    const hit = this.standing.find(({ wall: [ax, az, bx, bz], look }) => {
      const { q, d } = projected([at.x, at.z], [ax, az], [bx, bz]);
      if (d > radius + look.half + 0.05) return false;
      const straight = Math.abs(vx * (bz - az) - vz * (bx - ax)) / Math.hypot(bx - ax, bz - az);
      return straight > HOLDS && (q[0] - at.x) * vx + (q[1] - at.z) * vz >= 0 && this.open(q, [ax, az], [bx, bz], vx, vz);
    });
    if (!hit) return 0;
    this.breach(hit, at, Math.hypot(vx, vz));
    return COST;
  }

  /** There is room for a car behind it: nobody breaks a wall to hit the next one. */
  private open([x, z]: V2, a: V2, b: V2, vx: number, vz: number) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [nx, nz] = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    const far = Math.sign(nx * vx + nz * vz) * 1.9;
    return !this.walls.pushOut({ x: x + nx * far, z: z + nz * far }, 0.9).hit;
  }

  private breach(hit: Stretch, at: { x: number; z: number }, speed: number) {
    const [ax, az, bx, bz, tall, endA = 0, endB = 0] = hit.wall;
    const l = Math.hypot(bx - ax, bz - az);
    const [dx, dz] = [(bx - ax) / l, (bz - az) / l];
    const on = (u: number): V2 => [ax + dx * u, az + dz * u];
    const middle = (at.x - ax) * dx + (at.z - az) * dz;
    const [before, after] = [middle - GAP, middle + GAP];
    // Too short to stand, what is left falls too.
    const stands = (length: number, end: number) => length > RUINED * (end === FALLEN ? 2 : 1) + 0.3;

    const { whole } = hit;
    if (!whole.was) this.takeOut(whole);
    whole.age = 0;
    const found = this.standing.find((s) => s.whole === whole && s.wall === hit.wall)!;
    this.clear(found);
    if (stands(before, endA)) this.build([ax, az, ...on(before), tall, endA, FALLEN], whole);
    else this.tear(whole, [ax, az], stands);
    if (stands(l - after, endB)) this.build([...on(after), bx, bz, tall, FALLEN, endB], whole);
    else this.tear(whole, [bx, bz], stands);
    const [, stone] = heartOf(whole.look, whole.walls[0][0] + whole.walls[0][1]);
    this.broke({ strength: Math.min(1, speed / 25), tall, stone, from: on(Math.max(0, before)), to: on(Math.min(l, after)) });
  }

  /** The next piece of the wall loses its corner. */
  private tear(whole: Whole, [x, z]: V2, stands: (length: number, end: number) => boolean) {
    const is = (a: number, b: number) => Math.abs(a - x) + Math.abs(b - z) < 0.02;
    const next = this.standing.find((s) => s.whole === whole && (is(s.wall[0], s.wall[1]) || is(s.wall[2], s.wall[3])));
    if (!next) return;
    const [ax, az, bx, bz, tall, endA = 0, endB = 0] = next.wall;
    const first = is(ax, az);
    if (!stands(Math.hypot(bx - ax, bz - az), first ? endB : endA)) return;
    this.clear(next);
    this.build([ax, az, bx, bz, tall, first ? FALLEN : endA, first ? endB : FALLEN], whole);
  }

  /** A whole wall leaves the scenery, its vertices all meet at one point, and each of its pieces is drawn on its own instead. */
  private takeOut(whole: Whole) {
    const { mesh, first, many, walls, panels } = whole;
    const position = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    whole.was = (position.array as Float32Array).slice(first * 3, (first + many) * 3);
    const point = whole.was.slice(0, 3);
    for (let k = first; k < first + many; k++) position.set(point, k * 3);
    this.send(position, whole);
    for (const n of panels) this.walls.lift(n, false);
    this.standing = this.standing.filter((s) => s.whole !== whole);
    for (const wall of walls) this.build(wall, whole);
    this.broken.push(whole);
  }
  private send(position: THREE.BufferAttribute, { first, many }: Whole) {
    position.clearUpdateRanges();
    position.addUpdateRange(first * 3, many * 3);
    position.needsUpdate = true;
  }

  private build(wall: number[], whole: Whole) {
    const batch = { walls: new Heap(2, 4), grilles: new Heap(4, 4) };
    drawWall(batch, wall, whole.look, this.ground);
    const mesh = new THREE.Mesh(batch.walls.geo([["uvm", 2]], [["tint", 4]]), whole.mesh.material);
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh);
    const panel = this.walls.addPanel([wall[0], wall[1]], [wall[2], wall[3]], wall[4]);
    this.standing.push({ wall, panel, look: whole.look, whole, mesh });
  }
  private clear(stretch: Stretch) {
    this.standing.splice(this.standing.indexOf(stretch), 1);
    this.walls.lift(stretch.panel, false);
    stretch.mesh?.removeFromParent();
    stretch.mesh?.geometry.dispose();
  }

  animate(dt: number, player: { x: number; z: number }) {
    this.broken = this.broken.filter((whole) => {
      whole.age += dt;
      const near = () => whole.walls.some(([ax, az, bx, bz]) => projected([player.x, player.z], [ax, az], [bx, bz]).d < REPAIRED.beyond);
      if (whole.age < REPAIRED.after || near()) return true;
      for (const s of this.standing.filter((s) => s.whole === whole)) this.clear(s);
      const position = whole.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
      position.set(whole.was!, whole.first * 3);
      this.send(position, whole);
      whole.was = null;
      for (const n of whole.panels) this.walls.lift(n, true);
      this.raise(whole);
      return false;
    });
  }
}
