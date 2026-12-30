import type * as THREE from "three";
import { Glints, type Source } from "../rendering/glints.ts";
import { shared } from "../rendering/lighting.ts";
import type { CarDesign } from "../world/life/cars/design.ts";
import type { PlayerCar } from "../world/life/cars/player-car.ts";
import type { Tramset } from "../world/life/tram.ts";
import { MODULES } from "../world/life/tramset.ts";
import type { Bike } from "./bike.ts";
import type { Traffic } from "./traffic.ts";

type Color = [number, number, number];
const HEADLIGHT: Color = [3.2, 2.9, 2.4];
const TAIL_LIGHT: Color = [1.5, 0.05, 0.02];
const TRAM_HEADLIGHT: Color = [3.4, 3.1, 2.6];
const TRAM_REAR: Color = [1.6, 0.06, 0.02];
const BIKE_HEADLIGHT: Color = [1.5, 1.4, 1.2];
const BIKE_REAR: Color = [1.7, 0.05, 0.02];

export interface NightSources {
  /** Street lamps, quay lamps and shop signs, which do not move. */
  lamps: () => Source[];
  traffic: Traffic;
  tramsets: Tramset[];
  bike: Bike;
  /** The car picked by the player. */
  car: () => PlayerCar;
  /** Traffic lights that are on at this moment. */
  lights: (time: number) => Source[];
}

/** Glints of the lamps at night: the list follows everything that moves. */
export class NightLights {
  readonly glints: Glints;

  constructor(
    private readonly sources: NightSources,
    mobile: boolean,
  ) {
    this.glints = new Glints(mobile ? 90 : 260);
  }

  animate(time: number, camera: THREE.Vector3) {
    const night = shared.night.value;
    const { glints, sources } = this;
    glints.configure(night, shared.wet.value);
    glints.empty();
    if (night < 0.02) return glints.push();

    const near = (x: number, z: number, d: number) => Math.hypot(x - camera.x, z - camera.z) < d;
    for (const l of sources.lamps()) if (near(l.x, l.z, 260)) glints.add(l);
    for (const f of sources.lights(time)) if (near(f.x, f.z, 160)) glints.add(f);

    for (const { object, model } of sources.traffic.cars) {
      if (!object.visible) continue;
      object.updateWorldMatrix(true, false);
      this.lamps(object, model.design, 0.42, 0.26);
    }
    for (const tramset of sources.tramsets) {
      for (const [i, direction] of [
        [0, 1],
        [4, -1],
      ]) {
        const module = tramset.modules[i];
        if (!module.visible) continue;
        module.updateWorldMatrix(true, false);
        for (const side of [-0.62, 0.62]) {
          const p = [direction * (MODULES[i] / 2 + 0.32), 0.93, side];
          this.pose(module, p, direction > 0 ? 0.5 : 0.3, direction > 0 ? TRAM_HEADLIGHT : TRAM_REAR, direction);
        }
      }
    }
    for (const { group } of [sources.bike, ...sources.traffic.cyclists.map((c) => c.bike)]) {
      if (!group.visible) continue;
      group.updateWorldMatrix(true, false);
      this.pose(group, [0.7, 0.7, 0], 0.2, BIKE_HEADLIGHT, 1);
      this.pose(group, [-0.92, 0.5, 0], 0.2, BIKE_REAR, -1);
    }
    const car = sources.car();
    const { group } = car;
    if (group.visible) {
      group.updateWorldMatrix(true, false);
      this.lamps(group, car, 0.5, 0.3, car.lit);
    }
    glints.push();
  }

  /** Both headlights and both tail lights of a car, with the size of their glints. */
  private lamps(object: THREE.Object3D, { lamps }: Pick<CarDesign, "lamps">, front: number, rear: number, lit = [true, true]) {
    for (const side of [-1, 1]) {
      if (lit[side < 0 ? 0 : 1]) this.pose(object, [lamps.front[0], lamps.front[1], lamps.front[2] * side], front, HEADLIGHT, 1);
      this.pose(object, [lamps.rear[0], lamps.rear[1], lamps.rear[2] * side], rear, TAIL_LIGHT, -1);
    }
  }

  /** Glint attached to an object, at point `p` of its frame; `direction`: to the front or the back. */
  private pose(object: THREE.Object3D, [x, y, z]: number[], r: number, c: Color, direction: number) {
    const e = object.matrixWorld.elements;
    this.glints.add({
      x: e[0] * x + e[4] * y + e[8] * z + e[12],
      y: e[1] * x + e[5] * y + e[9] * z + e[13],
      z: e[2] * x + e[6] * y + e[10] * z + e[14],
      r,
      c,
      dx: e[0] * direction,
      dy: e[1] * direction,
      dz: e[2] * direction,
    });
  }
}
