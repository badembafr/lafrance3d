import * as THREE from "three";
import { joined, type Zone } from "../data/zone.ts";
import { JoinedObstacles } from "../game/obstacles.ts";
import type { Atmosphere, TimeOfDay } from "../rendering/atmosphere.ts";
import { Area, type Frame, inFrame, type V2 } from "../shared/coordinates.ts";
import { Tram } from "./life/tram.ts";
import { type Scenery, tramLimits, wallsAround } from "./scenery.ts";
import type { Light } from "./street/street.ts";
import { cutOut } from "./surroundings.ts";

/** Out of the detailed districts, the haze hides the last meters: the player stops before them. */
const HAZE = 45;
/** Elsewhere, the player stays this far from an edge that leads nowhere, in meters. */
const EDGE = 8;

/** The districts that are open at this moment, as one place: the one where the player is, and those that touch it. */
export class Country {
  readonly districts: Scenery[] = [];
  /** Where the player is. */
  here: Scenery;
  /** All of them, as one. */
  zone: Zone;
  readonly walls = new JoinedObstacles();
  readonly limits: Area;
  readonly tram: Tram;
  readonly horizon: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  /** The same lists for ever, filled again when a district arrives or leaves. */
  readonly trafficLights: Light[] = [];
  /** The district whose surroundings are shown. */
  private center: Scenery;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly atmosphere: Atmosphere,
    first: Scenery,
  ) {
    this.here = this.center = first;
    this.zone = first.zone;
    this.limits = new Area([], 0);
    this.tram = new Tram(this.ground, first.city.destSigns);
    const { x0, z0, x1, z1 } = first.zone.frame;
    this.horizon = new THREE.Mesh(
      new THREE.CircleGeometry(2400, 48).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x8b877c, roughness: 1 }),
    );
    this.horizon.position.set((x0 + x1) / 2, 25, (z0 + z1) / 2);
    scene.add(this.horizon, this.tram.group);
    if (first.surroundings) scene.add(first.surroundings.group);
    this.open(first);
  }

  /** What is shown around the open districts. */
  get around() {
    return this.center.surroundings;
  }
  /** The district that holds this point. */
  at(x: number, z: number): Scenery | null {
    if (inFrame([x, z], this.here.zone.frame)) return this.here;
    return this.districts.find((d) => inFrame([x, z], d.zone.frame)) ?? null;
  }
  /** Those close enough to this point to be worth moving. */
  near(x: number, z: number, reach: number) {
    return this.districts.filter((d) => inFrame([x, z], d.zone.frame, -reach));
  }
  private readonly holder = (x: number, z: number) => this.at(x, z) ?? this.center;

  readonly ground = (x: number, z: number) => this.holder(x, z).ground(x, z);
  readonly road = (x: number, z: number) => this.holder(x, z).city.road(x, z);
  readonly leafy = (x: number, y: number, z: number) => this.holder(x, z).leafy(x, y, z);
  /** Floor and ceiling of the room under the street where somebody is, if they are in one. */
  readonly floor = (x: number, z: number, y: number) => this.at(x, z)?.rooms.floor(x, z, y);
  readonly ceiling = (x: number, z: number, y: number) => this.holder(x, z).rooms.ceiling(x, z, y);
  readonly water = (p: V2) => this.at(...p)?.water?.way.levelAt(p) ?? null;
  /** 0: green, 1: orange, 2: red. */
  readonly lightColor = (light: Light, time: number) => (this.owners.get(light) ?? this.here).street.green(light, time);
  private readonly owners = new Map<Light, Scenery>();

  /** Altitude of whoever moves: bridges and rooms under the street depend on it. */
  level(y: number) {
    for (const { walls, city } of this.districts) walls.y = city.localFrame.y = y;
  }

  sky(timeOfDay: TimeOfDay) {
    this.center.surroundings?.sky(timeOfDay);
  }

  open(district: Scenery) {
    this.districts.push(district);
    this.walls.join(district.zone.frame, district.walls);
    this.scene.add(district.stage);
    this.refresh();
  }

  close(district: Scenery) {
    this.districts.splice(this.districts.indexOf(district), 1);
    this.walls.leave(district.walls);
    this.scene.remove(district.stage);
    this.refresh();
  }

  /** The player has crossed the side of a district. What moves takes its light. */
  enter(district: Scenery) {
    this.here = district;
    this.atmosphere.enter(district.light);
  }

  private refresh() {
    const { districts, center } = this;
    const frames: Frame[] = districts.map((d) => d.zone.frame);
    this.zone = joined(districts.map((d) => d.zone));
    const { surroundings } = center;
    if (surroundings?.open) {
      const [x0, z0, x1, z1] = surroundings.bounds;
      this.limits.reset([{ x0, z0, x1, z1 }], HAZE);
    } else this.limits.reset(frames, EDGE);
    cutOut(districts.filter((d) => d !== center).map((d) => d.zone.frame));
    this.walls.outside = surroundings && wallsAround(surroundings, frames);
    this.owners.clear();
    for (const d of districts) for (const light of d.street.lights) this.owners.set(light, d);
    this.trafficLights.splice(0, Infinity, ...this.owners.keys());
    const { air } = this.atmosphere;
    const { x0, z0, x1, z1 } = this.zone.frame;
    if (surroundings) air.zone.set(...surroundings.bounds);
    else air.zone.set(x0, z0, x1, z1);
    air.standoff = surroundings ? 95 : 26;
    this.tram.serve(
      { zone: this.zone, middles: districts.flatMap((d) => d.tracks.middles), waitings: districts.flatMap((d) => d.tracks.waitings) },
      tramLimits(surroundings),
    );
  }
}
