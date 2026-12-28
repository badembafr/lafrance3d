import * as THREE from "three";
import type { Disc, Obstacles } from "../../game/obstacles.ts";
import { projected } from "../../shared/geometry.ts";
import type { Panel } from "./fences.ts";

/** Speed at which each kind of street furniture gives way, in m/s: a bin at 12 km/h, a street lamp at 43. */
export const GIVES_WAY = { bin: 3.4, fence: 4.6, letterBox: 5.5, sign: 5.8, bollard: 7.2, signal: 7.5, light: 9.5, lamp: 12 };
/** Hit less hard than that, but at least at this share of that speed, it stays up and leans, a little more at each blow, in radians. */
const BENDS = { from: 0.45, most: 0.3 };
const FLAT = Math.PI / 2 - 0.04;

/** Share of that speed taken from whoever hits it. */
const COST = 0.6;
/** Parts of one object are this close to its foot, in meters. */
const TOGETHER = 0.62;
/** What lies on the ground stands up again once nobody has been near for a while. */
const REPAIRED = { after: 75, beyond: 70 };
const GRAVITY = 9.8;

interface Part {
  mesh: THREE.InstancedMesh;
  index: number;
  upright: THREE.Matrix4;
}
/** A fence panel, and its number among the walls. */
interface Standing extends Panel {
  wall: number;
}
interface Fallen {
  discs: Disc[];
  panel: Standing | null;
  parts: Part[];
  shown: THREE.Group;
  /** Direction of the blow, tilt and its speed, height of the object. */
  axis: THREE.Vector3;
  tilt: number;
  spin: number;
  tall: number;
  slide: THREE.Vector3;
  age: number;
  /** Where it stops: on the ground, or leaning. */
  rest: number;
  /** What it still stops while it leans. */
  leaning: Disc | null;
}
export interface Crash {
  /** How hard, from 0 to 1. */
  strength: number;
  /** Light things sound like plastic, posts ring. */
  metal: boolean;
}

/**
 * Street furniture that falls when it is hit fast enough. Nothing is prepared in advance: at the moment of the blow, every part drawn at the foot of the object
 * leaves its instanced mesh, and a copy of it tips over.
 */
export class Breakables {
  readonly group = new THREE.Group();
  private readonly standing = new Map<string, Disc[]>();
  private readonly fence = new Map<string, Standing[]>();
  private readonly fallen: Fallen[] = [];

  constructor(
    private readonly drawn: THREE.Object3D[],
    discs: Disc[],
    panels: Panel[],
    private readonly walls: Obstacles,
    private readonly ground: (x: number, z: number) => number,
    private readonly broke: (crash: Crash, x: number, z: number) => void,
  ) {
    this.group.name = "fallen";
    for (const disc of discs) if (disc[3]) this.stand(disc);
    for (const p of panels) this.raise({ ...p, wall: walls.addPanel(p.a, p.b, p.top) });
  }

  private cell = (x: number, z: number) => `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
  private stand(disc: Disc) {
    const key = this.cell(disc[0], disc[1]);
    this.standing.set(key, [...(this.standing.get(key) ?? []), disc]);
  }
  private raise(panel: Standing) {
    const key = this.cell((panel.a[0] + panel.b[0]) / 2, (panel.a[1] + panel.b[1]) / 2);
    this.fence.set(key, [...(this.fence.get(key) ?? []), panel]);
  }
  private *fences(x: number, z: number) {
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) yield* this.fence.get(this.cell(x + a * 4, z + b * 4)) ?? [];
  }
  private *near(x: number, z: number) {
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) yield* this.standing.get(this.cell(x + a * 4, z + b * 4)) ?? [];
  }

  /** What a moving disc knocks down. Returns the speed that it costs, in m/s, or 0. */
  knock(at: { x: number; z: number }, radius: number, vx: number, vz: number) {
    const speed = Math.hypot(vx, vz);
    let spent = 0;
    if (speed < 3) return 0;
    for (const disc of [...this.near(at.x, at.z)]) {
      const [x, z, r, holds = Infinity] = disc;
      const [dx, dz] = [x - at.x, z - at.z];
      if (Math.hypot(dx, dz) > r + radius + 0.06 || dx * vx + dz * vz < 0 || speed < holds * BENDS.from) continue;
      const way = new THREE.Vector3(vx / speed, 0, vz / speed);
      if (speed < holds) {
        this.bend(disc, way, speed);
        continue;
      }
      this.topple(disc, way, speed);
      spent = Math.hypot(spent, holds * COST);
    }
    for (const panel of [...this.fences(at.x, at.z)]) {
      const { q, d } = projected([at.x, at.z], panel.a, panel.b);
      if (d > radius + 0.12 || (q[0] - at.x) * vx + (q[1] - at.z) * vz < 0 || speed < panel.holds) continue;
      this.flatten(panel, vx, vz, speed);
      spent = Math.hypot(spent, panel.holds * COST * 0.6);
    }
    return spent;
  }

  /** A panel lies down on the far side of the blow, around its own foot, and stays there: one sees where the car went through. */
  private flatten(panel: Standing, vx: number, vz: number, speed: number) {
    const { a, b, wall, holds } = panel;
    const [x, z] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    this.walls.lift(wall, false);
    const key = this.cell(x, z);
    this.fence.set(
      key,
      this.fence.get(key)!.filter((p) => p !== panel),
    );
    const along = new THREE.Vector3(b[0] - a[0], 0, b[1] - a[1]).normalize();
    // Across the fence, on the side where the car goes.
    const way = new THREE.Vector3(-along.z, 0, along.x);
    if (way.x * vx + way.z * vz < 0) way.negate();
    this.fell({ discs: [], panel, parts: this.partsAt(x, z, 0.3), x, z, way, speed, holds });
  }

  /** Not hard enough to break it: the post leans, and still stops the car. */
  private bend(hit: Disc, way: THREE.Vector3, speed: number) {
    const holds = hit[3]!;
    const lean = BENDS.most * (speed / holds - BENDS.from + 0.1);
    const already = this.fallen.find((f) => f.leaning === hit);
    if (already) {
      if (already.age < 0.6) return;
      Object.assign(already, { rest: Math.min(BENDS.most * 1.6, already.rest + lean * 0.5), spin: 1, age: 0 });
      return;
    }
    const parts = this.partsAt(hit[0], hit[1]);
    if (parts.length) this.fell({ discs: [], panel: null, parts, x: hit[0], z: hit[1], way, speed, holds, rest: lean, leaning: hit });
  }

  private topple(hit: Disc, way: THREE.Vector3, speed: number) {
    // It was leaning: it stands up again for an instant, and falls for good.
    const leaning = this.fallen.findIndex((f) => f.leaning === hit);
    if (leaning >= 0) this.repair(this.fallen.splice(leaning, 1)[0]);
    const parts = this.partsAt(hit[0], hit[1]);
    const [x, z] = parts.length ? [parts[0].upright.elements[12], parts[0].upright.elements[14]] : hit;
    const discs = [...this.near(x, z)].filter((d) => d === hit || (d[3] === hit[3] && Math.hypot(d[0] - x, d[1] - z) < TOGETHER));
    for (const disc of discs) {
      this.walls.removeDisc(disc);
      const key = this.cell(disc[0], disc[1]);
      this.standing.set(
        key,
        this.standing.get(key)!.filter((d) => d !== disc),
      );
    }
    this.fell({ discs, panel: null, parts, x, z, way, speed, holds: hit[3]! });
  }

  /** Takes the parts out of the scenery and lets a copy of them fall. */
  private fell(
    o: Pick<Fallen, "discs" | "panel" | "parts"> &
      Partial<Pick<Fallen, "rest" | "leaning">> & { x: number; z: number; way: THREE.Vector3; speed: number; holds: number },
  ) {
    const { discs, panel, parts, x, z, way, speed, holds, rest = FLAT, leaning = null } = o;
    const y = this.ground(x, z);
    const shown = new THREE.Group();
    shown.position.set(x, y, z);
    let tall = 0.6;
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    const foot = new THREE.Matrix4().makeTranslation(-x, -y, -z);
    const color = new THREE.Color();
    // One instanced mesh for each mesh of the scenery: the graphics program is already there, nothing stutters.
    for (const mesh of new Set(parts.map((p) => p.mesh))) {
      const mine = parts.filter((p) => p.mesh === mesh);
      const copy = new THREE.InstancedMesh(mesh.geometry, mesh.material, mine.length);
      mine.forEach(({ index, upright }, k) => {
        copy.setMatrixAt(k, foot.clone().multiply(upright));
        if (mesh.instanceColor) {
          mesh.getColorAt(index, color);
          copy.setColorAt(k, color);
        }
        mesh.geometry.boundingBox ?? mesh.geometry.computeBoundingBox();
        tall = Math.max(tall, new THREE.Vector3(0, mesh.geometry.boundingBox!.max.y, 0).applyMatrix4(upright).y - y);
        mesh.setMatrixAt(index, hidden);
      });
      copy.castShadow = mesh.castShadow;
      copy.receiveShadow = true;
      copy.frustumCulled = false;
      shown.add(copy);
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.group.add(shown);
    this.fallen.push({
      discs,
      panel,
      parts,
      shown,
      axis: new THREE.Vector3(way.z, 0, -way.x),
      tilt: leaning ? 0 : 0.05,
      spin: Math.min(leaning ? 1.6 : 7, (0.9 * speed) / tall),
      tall,
      // Hit much faster than needed, it leaves the ground and slides away. A panel is held by its neighbors.
      slide: way.clone().multiplyScalar(panel ? 0 : Math.min(9, Math.max(0, speed - holds * 1.2) * 0.55)),
      age: 0,
      rest,
      leaning,
    });
    this.broke({ strength: Math.min(1, speed / 25), metal: holds > GIVES_WAY.bin }, x, z);
  }

  /** Everything drawn at the foot of an object: post, panels, glass, lid. */
  private partsAt(x: number, z: number, reach = TOGETHER) {
    const parts: (Part & { d: number })[] = [];
    const upright = new THREE.Matrix4();
    const search = (o: THREE.Object3D) => {
      if (!(o instanceof THREE.InstancedMesh)) return;
      const e = o.instanceMatrix.array;
      for (let index = 0; index < o.count; index++) {
        const d = Math.hypot(e[index * 16 + 12] - x, e[index * 16 + 14] - z);
        if (d >= reach || !e[index * 16 + 5]) continue;
        o.getMatrixAt(index, upright);
        parts.push({ mesh: o, index, upright: upright.clone(), d });
      }
    };
    for (const group of this.drawn) group.traverse(search);
    return parts.sort((a, b) => a.d - b.d);
  }

  animate(dt: number, player: { x: number; z: number }) {
    for (let k = this.fallen.length - 1; k >= 0; k--) {
      const f = this.fallen[k];
      f.age += dt;
      const { position } = f.shown;
      if (f.age > REPAIRED.after && Math.hypot(position.x - player.x, position.z - player.z) > REPAIRED.beyond) {
        this.repair(f);
        this.fallen.splice(k, 1);
        continue;
      }
      if (f.age > 6) continue;
      f.spin += ((1.5 * GRAVITY) / f.tall) * Math.sin(f.tilt) * dt;
      f.tilt += f.spin * dt;
      if (f.tilt > f.rest) {
        f.tilt = f.rest;
        f.spin = f.spin > 0.8 && !f.leaning ? -0.28 * f.spin : 0;
      }
      f.slide.multiplyScalar(Math.exp(-dt * 2.6));
      position.addScaledVector(f.slide, dt);
      position.y = this.ground(position.x, position.z) + 0.05 * Math.sin(f.tilt);
      f.shown.quaternion.setFromAxisAngle(f.axis, f.tilt);
    }
  }

  private repair({ discs, panel, parts, shown }: Fallen) {
    for (const { mesh, index, upright } of parts) {
      mesh.setMatrixAt(index, upright);
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.walls.addDiscs(discs);
    for (const disc of discs) this.stand(disc);
    if (panel) {
      this.walls.lift(panel.wall, true);
      this.raise(panel);
    }
    for (const copy of shown.children) (copy as THREE.InstancedMesh).dispose();
    shown.removeFromParent();
  }
}
