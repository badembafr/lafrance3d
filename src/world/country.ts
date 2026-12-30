import * as THREE from "three";
import { joined, type Zone } from "../data/zone.ts";
import { JoinedObstacles } from "../game/obstacles.ts";
import type { Atmosphere, TimeOfDay } from "../rendering/atmosphere.ts";
import { Area, type Frame, inFrame, type V2 } from "../shared/coordinates.ts";
import type { Pace } from "../shared/pacing.ts";
import { Tram } from "./life/tram.ts";
import type { Scenery } from "./scenery.ts";
import type { Light } from "./street/street.ts";
import type { Surroundings } from "./surroundings/surroundings.ts";

/** The player stays this far from an edge that leads nowhere, in meters. */
const EDGE = 8;
/** Trams turn back this far from the end of what is loaded, in meters. */
const MARGIN = 4;
/** Altitude of the plain that goes on past everything else, in meters. */
const HORIZON = 25;
/** Width of the haze that closes what one sees, in meters: over the surroundings, or at the very edge of a district without any. */
const HAZE = { surroundings: 95, edge: 26 };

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
  private y = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly atmosphere: Atmosphere,
    first: Scenery,
    /** What one sees around the open districts. */
    readonly around: Surroundings | null,
  ) {
    this.here = first;
    this.zone = first.zone;
    this.limits = new Area([], 0);
    this.tram = new Tram(this.ground, first.city.destSigns);
    this.horizon = new THREE.Mesh(
      new THREE.CircleGeometry(2400, 48).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x8b877c, roughness: 1 }),
    );
    scene.add(this.horizon, this.tram.group);
    if (around) {
      scene.add(around.group);
      around.changed = () => this.refresh();
    }
    this.open(first);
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
  private readonly holder = (x: number, z: number) => this.at(x, z) ?? this.here;

  readonly ground = (x: number, z: number) => {
    const district = this.at(x, z);
    if (district || !this.around) return (district ?? this.here).ground(x, z);
    // A footbridge goes on to the other bank, past the side of its district.
    const deck = this.districts.map((d) => d.city.carried(x, z)).find((y) => !Number.isNaN(y));
    return deck ?? this.around.level(x, z, this.y);
  };
  /** The same for those who never climb on a footbridge, wherever the player is. */
  readonly street = (x: number, z: number) => this.at(x, z)?.city.street(x, z) ?? this.ground(x, z);
  readonly road = (x: number, z: number) => this.holder(x, z).city.road(x, z);
  readonly leafy = (x: number, y: number, z: number) => this.holder(x, z).leafy(x, y, z);
  /** Height of the speed cushion under this point, in meters, and the middles of all of them. */
  readonly cushion = (x: number, z: number) => this.holder(x, z).city.cushions.rise(x, z);
  cushions() {
    return this.districts.flatMap((d) => d.city.cushions.middles);
  }
  /** 1 on a lawn, 0 elsewhere. */
  readonly grass = (x: number, z: number) => this.holder(x, z).city.grass(x, z);
  /** Floor and ceiling of the room under the street where somebody is, if they are in one. */
  readonly floor = (x: number, z: number, y: number) => this.at(x, z)?.rooms.floor(x, z, y);
  readonly ceiling = (x: number, z: number, y: number) => this.holder(x, z).rooms.ceiling(x, z, y);
  readonly water = (p: V2) => this.at(...p)?.water?.way.levelAt(p) ?? null;
  /** 0: green, 1: orange, 2: red. */
  readonly lightColor = (light: Light, time: number) => (this.owners.get(light) ?? this.here).street.green(light, time);
  private readonly owners = new Map<Light, Scenery>();

  /** Altitude of whoever moves: bridges and rooms under the street depend on it. */
  level(y: number) {
    this.y = y;
    for (const { walls, city } of this.districts) walls.y = city.localFrame.y = y;
    for (const walls of this.around?.walls ?? []) walls.y = y;
  }

  sky(timeOfDay: TimeOfDay) {
    this.around?.sky(timeOfDay);
  }

  /** The horizon follows whoever looks, `p` being where they are. */
  watch(p: V2, dt: number, time: number, pace: Pace) {
    this.horizon.position.set(p[0], HORIZON, p[1]);
    if (this.around?.watch(p, dt, time, pace)) this.haze();
  }
  private haze() {
    const { air } = this.atmosphere;
    const { x0, z0, x1, z1 } = this.around?.seen ?? this.zone.frame;
    air.zone.set(x0, z0, x1, z1);
    air.standoff = this.around ? HAZE.surroundings : HAZE.edge;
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
    const { districts, around } = this;
    const frames: Frame[] = districts.map((d) => d.zone.frame);
    this.zone = joined(districts.map((d) => d.zone));
    this.limits.reset(frames, EDGE);
    around?.clear(
      districts.map(({ zone, city }) => {
        // The map of a district also names buildings that a neighbor draws: the surroundings keep those until it opens.
        const drawn = new Set(city.panels.map(([building]) => building));
        return {
          frame: zone.frame,
          outlines: zone.buildings.filter((_, i) => drawn.has(i)).flatMap((b) => b.polys),
          ground: city.street,
          stairs: city.stairs,
        };
      }),
    );
    this.walls.outside = around?.walls ?? [];
    this.owners.clear();
    for (const d of districts) for (const light of d.street.lights) this.owners.set(light, d);
    this.trafficLights.splice(0, Infinity, ...this.owners.keys());
    this.haze();
    this.tram.serve(
      { zone: this.zone, middles: districts.flatMap((d) => d.tracks.middles), waitings: districts.flatMap((d) => d.tracks.waitings) },
      around ? (p) => inFrame(p, around.bounds, MARGIN) : undefined,
    );
  }
}
