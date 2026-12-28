import * as THREE from "three";
import type { Disc, Obstacles } from "../../game/obstacles.ts";

/** Speed at which each kind of street furniture gives way, in m/s: a bin at 12 km/h, a street lamp at 43. */
export const GIVES_WAY = { bin: 3.4, fence: 4.6, letterBox: 5.5, sign: 5.8, bollard: 7.2, light: 9.5, lamp: 12 };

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
interface Fallen {
  discs: Disc[];
  parts: Part[];
  shown: THREE.Group;
  /** Direction of the blow, tilt and its speed, height of the object. */
  axis: THREE.Vector3;
  tilt: number;
  spin: number;
  tall: number;
  slide: THREE.Vector3;
  age: number;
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
  private readonly fallen: Fallen[] = [];

  constructor(
    private readonly street: THREE.Object3D,
    discs: Disc[],
    private readonly walls: Obstacles,
    private readonly ground: (x: number, z: number) => number,
    private readonly broke: (crash: Crash, x: number, z: number) => void,
  ) {
    this.group.name = "fallen";
    for (const disc of discs) if (disc[3]) this.stand(disc);
  }

  private cell = (x: number, z: number) => `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
  private stand(disc: Disc) {
    const key = this.cell(disc[0], disc[1]);
    this.standing.set(key, [...(this.standing.get(key) ?? []), disc]);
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
      if (Math.hypot(dx, dz) > r + radius + 0.06 || dx * vx + dz * vz < 0 || speed < holds) continue;
      this.topple(disc, new THREE.Vector3(vx / speed, 0, vz / speed), speed);
      spent = Math.hypot(spent, holds * COST);
    }
    return spent;
  }

  private topple(hit: Disc, way: THREE.Vector3, speed: number) {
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
    const y = this.ground(x, z);
    const shown = new THREE.Group();
    shown.position.set(x, y, z);
    let tall = 0.6;
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    const foot = new THREE.Matrix4().makeTranslation(-x, -y, -z);
    for (const { mesh, index, upright } of parts) {
      // An instanced mesh of one: the graphics program is already there, nothing stutters.
      const copy = new THREE.InstancedMesh(mesh.geometry, mesh.material, 1);
      copy.setMatrixAt(0, foot.clone().multiply(upright));
      if (mesh.instanceColor) {
        const color = new THREE.Color();
        mesh.getColorAt(index, color);
        copy.setColorAt(0, color);
      }
      copy.castShadow = mesh.castShadow;
      copy.receiveShadow = true;
      copy.frustumCulled = false;
      shown.add(copy);
      mesh.geometry.boundingBox ?? mesh.geometry.computeBoundingBox();
      tall = Math.max(tall, new THREE.Vector3(0, mesh.geometry.boundingBox!.max.y, 0).applyMatrix4(upright).y - y);
      mesh.setMatrixAt(index, hidden);
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.group.add(shown);
    const holds = hit[3]!;
    this.fallen.push({
      discs,
      parts,
      shown,
      axis: new THREE.Vector3(way.z, 0, -way.x),
      tilt: 0.05,
      spin: Math.min(7, (0.9 * speed) / tall),
      tall,
      // Hit much faster than needed, it leaves the ground and slides away.
      slide: way.clone().multiplyScalar(Math.min(9, Math.max(0, speed - holds * 1.2) * 0.55)),
      age: 0,
    });
    this.broke({ strength: Math.min(1, speed / 25), metal: holds > GIVES_WAY.bin }, x, z);
  }

  /** Everything drawn at the foot of an object: post, panels, glass, lid. */
  private partsAt(x: number, z: number) {
    const parts: (Part & { d: number })[] = [];
    const upright = new THREE.Matrix4();
    this.street.traverse((o) => {
      if (!(o instanceof THREE.InstancedMesh)) return;
      const e = o.instanceMatrix.array;
      for (let index = 0; index < o.count; index++) {
        const d = Math.hypot(e[index * 16 + 12] - x, e[index * 16 + 14] - z);
        if (d >= TOGETHER || !e[index * 16 + 5]) continue;
        o.getMatrixAt(index, upright);
        parts.push({ mesh: o, index, upright: upright.clone(), d });
      }
    });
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
      const flat = Math.PI / 2 - 0.04;
      f.spin += ((1.5 * GRAVITY) / f.tall) * Math.sin(f.tilt) * dt;
      f.tilt += f.spin * dt;
      if (f.tilt > flat) {
        f.tilt = flat;
        f.spin = f.spin > 0.8 ? -0.28 * f.spin : 0;
      }
      f.slide.multiplyScalar(Math.exp(-dt * 2.6));
      position.addScaledVector(f.slide, dt);
      position.y = this.ground(position.x, position.z) + 0.05 * Math.sin(f.tilt);
      f.shown.quaternion.setFromAxisAngle(f.axis, f.tilt);
    }
  }

  private repair({ discs, parts, shown }: Fallen) {
    for (const { mesh, index, upright } of parts) {
      mesh.setMatrixAt(index, upright);
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.walls.addDiscs(discs);
    for (const disc of discs) this.stand(disc);
    for (const copy of shown.children) (copy as THREE.InstancedMesh).dispose();
    shown.removeFromParent();
  }
}
