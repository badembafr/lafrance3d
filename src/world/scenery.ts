import * as THREE from "three";
import { readJSON } from "../data/reading.ts";
import { type Zone, zoneFolder } from "../data/zone.ts";
import { dots } from "../game/bike.ts";
import { streetsOutside } from "../game/itinerary.ts";
import { type Disc, JoinedObstacles, Obstacles } from "../game/obstacles.ts";
import { type Atmosphere, applyLighting, type TimeOfDay } from "../rendering/atmosphere.ts";
import { LampMap } from "../rendering/lamps.ts";
import type { PlaceLight } from "../rendering/lighting.ts";
import { type Frame, inFrame, type V2 } from "../shared/coordinates.ts";
import { inPolygon } from "../shared/geometry.ts";
import { type Pace, painted } from "../shared/pacing.ts";
import { type City, loadCity } from "./city.ts";
import type { Pose } from "./helpers3d.ts";
import type { Spot } from "./life/crowd.ts";
import { type Attitude, loadPeople } from "./life/human.ts";
import { buildRailway, type Railway, RailwayLand } from "./life/railway.ts";
import { layTracks, RAILING, type Tracks } from "./life/tracks.ts";
import { loadMaterialMaps, MATERIAL_FILES } from "./material-maps.ts";
import { buildGrass, type Carpet } from "./nature/grass.ts";
import { drawLadders, type Ladder, placeLadders } from "./nature/ladders.ts";
import { Lock } from "./nature/lock.ts";
import { type Plantation, plantTrees } from "./nature/trees.ts";
import type { Waterway } from "./nature/waterway.ts";
import { leafyMask, type Plants, realignTrees, sortBushes } from "./plantings.ts";
import { furnishCarPark } from "./street/car-parks.ts";
import { buildFences, type Panel } from "./street/fences.ts";
import { loadFurniture } from "./street/furniture.ts";
import { Gates } from "./street/gates.ts";
import { segments } from "./street/low-walls.ts";
import { inRamp } from "./street/relief.ts";
import { Rooms } from "./street/rooms.ts";
import { buildStreet, type Scenery as StreetScenery } from "./street/street.ts";
import { platforms, withPlatforms } from "./street/tram-stop.ts";
import { furnishWorkshop } from "./street/workshops.ts";
import { loadSurroundings, type Surroundings } from "./surroundings.ts";

/** Everything that does not move in a district, ready to be explored. */
export interface Scenery {
  zone: Zone;
  /** All of it, except its surroundings: it can be shown, and taken away. */
  stage: THREE.Group;
  light: PlaceLight;
  city: City;
  surroundings: Surroundings | null;
  street: StreetScenery;
  /** Low fences that a fast car flattens. */
  panels: Panel[];
  gates: Gates;
  rooms: Rooms;
  /** The canal, if the district has one. */
  water: Water | null;
  tracks: Tracks;
  railway: Railway;
  wood: Plantation;
  /** Trees of the district where they really stand: [x, ground, z, height, radius, ...]. */
  trees: number[][];
  carpet: Carpet;
  /** What stands in the district: buildings, fences, trunks, parked cars. */
  walls: Obstacles;
  /** Altitude of the ground: in the district, and in the kilometer around it when its surroundings are there. */
  ground: (x: number, z: number) => number;
  /** Foliage would hide the view from this point. */
  leafy: (x: number, y: number, z: number) => boolean;
  /** Places to put people: stops, benches, platforms. */
  spots: Spot[];
}

const QUAY_LIGHT = 0xffdcb8;
/** Calls to `step` below. */
const STEPS = 12 + MATERIAL_FILES;
const rectangle = (c: Frame): [number, number, number, number] => [c.x0, c.z0, c.x1, c.z1];

function texture(url: string) {
  return new THREE.TextureLoader().loadAsync(url).then((t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}
/** Photo seen from above, laid on the terrain. */
const groundPhoto = (t: THREE.Texture) => Object.assign(t, { flipY: false, anisotropy: 8 });

export interface SceneryOptions {
  /** Lighter scenery for a phone. */
  mobile: boolean;
  /** Reduced textures. */
  lite: boolean;
  /** Districts that touch this one: their own ground is theirs, even seen from here. */
  neighbors: Frame[];
  /** It joins a game that is already running: textures and people are there, and the surroundings of another district are shown. */
  joins?: boolean;
  /** How long the work may last between two images. */
  pace: Pace;
}

/** Loads the files of a zone and builds the city, its surroundings, the street, the tracks and the vegetation. */
export async function buildScenery(
  zone: Zone,
  atmosphere: Atmosphere,
  timeOfDay: TimeOfDay,
  { mobile, lite, neighbors, joins, pace }: SceneryOptions,
  progress: (part: number) => void,
): Promise<Scenery> {
  let apexes = 0;
  /** Counts a finished step and lets the page show it. */
  const step = async <T>(work: Promise<T> | T): Promise<T> => {
    const r = await work;
    progress(++apexes / STEPS);
    await painted();
    return r;
  };
  const base = zoneFolder(zone.id);
  const stage = new THREE.Group();
  stage.name = zone.id;
  const light = atmosphere.light(base);
  // Service tracks of a railway are not streets: nobody drives or walks there.
  const land = new RailwayLand(zone, zone.frame);
  zone.roads = zone.roads.filter((r) => r.level !== 0 || land.share(r.pts) < 0.3);
  const rect = rectangle(zone.frame);
  const pendingPlants = readJSON<Plants>(`${base}trees.json`);
  const photo = groundPhoto(new THREE.TextureLoader().load(`${base}ortho.webp`));
  photo.colorSpace = THREE.SRGBColorSpace;
  const bareGround = await step(texture(`${base}ground.webp`).then(groundPhoto, () => photo));
  const [city, plants] = await Promise.all([
    step(loadCity(`${base}city.json`, photo, bareGround, zone, mobile, light, pace, pendingPlants)),
    step(pendingPlants),
    joins ? undefined : loadMaterialMaps(lite, () => step(undefined)),
    step(loadFurniture()),
    step(loadPeople()),
    step(atmosphere.prepare(timeOfDay)),
  ]);
  stage.add(city.group);

  const surroundings = joins ? null : await step(loadSurroundings(base, rect, city.ground, texture("materials/leaves.webp"), mobile, neighbors));

  const lamps = new LampMap(light);
  const walls = obstaclesOf(zone, city);
  for (const l of city.structures?.lamps ?? []) lamps.drop(l.x, l.z, l.r, QUAY_LIGHT, 0.85);

  const outside = (x: number, z: number) => x < rect[0] + 0.6 || x > rect[2] - 0.6 || z < rect[1] + 0.6 || z > rect[3] - 0.6;
  const groundEverywhere = groundOf(city, surroundings, outside);
  if (surroundings) {
    const everywhere = new JoinedObstacles();
    everywhere.join(zone.frame, walls);
    everywhere.outside = wallsAround(surroundings, [zone.frame]);
    surroundings.pave(streetsOutside(zone, everywhere));
  }
  // The rails go on in the surroundings, but stop where another district lays its own.
  const tracks = await step(layTracks(zone, groundEverywhere, city.road, neighbors.length ? undefined : tramLimits(surroundings), city.masts));

  const span = surroundings?.bounds ?? rect;
  const railway = buildRailway(zone, land, groundEverywhere, { x0: span[0], z0: span[1], x1: span[2], z1: span[3] });
  stage.add(railway.group);
  walls.addWalls(railway.walls);
  walls.addWalls(tracks.railings, () => RAILING);
  const fences = buildFences(city.fences, city.ground);
  // The door of a car park is hung once the facade above it lets people through.
  const rooms = new Rooms(city.rooms, walls, mobile, (room) => (room.parking ? furnishCarPark(room, room.parking) : furnishWorkshop(room)));
  const gates = new Gates([...(city.structures?.doors ?? []), ...city.closings], walls, city.ground);
  stage.add(gates.group, rooms.group);
  const water = buildWater(city, walls);
  if (water) stage.add(water.group);
  const offRails = (x: number, z: number) =>
    !land.has(x, z) && !city.ramps.some((r) => inRamp(r, x, z, 1.5) || inRamp({ ...r, length: r.length + 5 }, x, z));
  city.cars = city.cars.filter(([x, z]) => offRails(x, z));
  plants.trees = plants.trees.filter(([x, , z]) => offRails(x, z));
  // A shrub planted by hand, with its own radius, may grow right behind the wall of a ramp.
  plants.bushes = plants.bushes.filter(([x, , z, , r]) => (r ? !city.ramps.some((ramp) => inRamp(ramp, x, z, 0.3)) : offRails(x, z)));
  realignTrees(plants.trees, city.road, city.ground);
  // A tram needs its clearance: no trunk stands next to a track. The laser measures crowns, and puts their trunk under the middle.
  plants.trees = plants.trees.filter((t) => !tracks.lines.some((l) => l.chainage([t[0], t[2]]).d < 3.7));
  const street = await step(
    buildStreet(
      zone,
      city.panels,
      city.cars,
      walls,
      city.ground,
      tracks.lines,
      plants.trees,
      lamps.drop,
      mobile,
      city.road,
      city.supports,
      city.shops,
      city.streetLamps,
      city.bins,
      city.thresholds,
    ),
  );
  street.group.add(fences.group);
  stage.add(tracks.group, street.group);
  const posts = tracks.posts.map((p): Disc => [p[0], p[1], 0.2]);
  walls.addDiscs([...street.discs, ...posts]);
  stage.add(contactShadows([...street.discs, ...(city.structures?.discs ?? []), ...posts], city.ground));

  const stops = platforms(zone, city.ground);
  const slabs = stops.map((o) => o.pts);
  plants.bushes = sortBushes(plants.bushes, city.isFree, street.shelters, tracks.lines, city.road, slabs).concat(city.pots);
  // People walk around a thick bush; the player goes through, and the leaves slow them down.
  walls.addDiscs(
    plants.bushes.filter(([, , , high]) => high > 0.8).map(([x, , z]): Disc => [x, z, 0.4]),
    true,
  );
  const wood = await step(plantTrees({ ...plants, trees: plants.trees.concat(surroundings?.trees ?? []) }, mobile));
  const deck = city.structures?.deck;
  const grass = (x: number, z: number) => (outside(x, z) || (deck && !Number.isNaN(deck(x, z))) ? 0 : city.grass(x, z));
  const carpet = await step(buildGrass(grass, groundEverywhere, plants.trees, mobile, city.grassed));
  stage.add(wood.group, carpet.group);
  lamps.finalize(city.ground);
  illuminate(stage);
  light.settle(stage);
  light.show(timeOfDay);

  const leafy = leafyMask(plants.bushes);
  return {
    zone,
    stage,
    light,
    city,
    surroundings,
    street,
    panels: fences.panels,
    gates,
    rooms,
    water,
    tracks,
    railway,
    wood,
    trees: plants.trees,
    carpet,
    walls,
    ground: withPlatforms(stops, groundEverywhere),
    leafy,
    spots: spotsOf(street, tracks, city),
  };
}

/** How far trams run around the open districts, as [x min, z min, x max, z max]. */
export const tramLimits = (surroundings: Surroundings | null) => surroundings?.bounds.map((v, i) => v + (i < 2 ? 4 : -4));

/** Walls, trunks and parked cars of the surroundings, where no open district has its own. */
export function wallsAround(surroundings: Surroundings, districts: Frame[]) {
  const outside = ([x, z]: V2) => !districts.some((frame) => inFrame([x, z], frame, 0.6));
  const walls = new Obstacles([], { water: [] });
  walls.addWalls(surroundings.walls.filter(([a, b]) => outside(a) || outside(b)));
  walls.addDiscs(surroundings.discs.filter(([x, z]) => outside([x, z])));
  return walls;
}

/** No surface is special: everything receives the same lighting. */
export function illuminate(root: THREE.Object3D) {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of [o.material].flat() as THREE.Material[]) {
      if (!(m instanceof THREE.MeshStandardMaterial)) continue;
      applyLighting(m);
      o.receiveShadow = true;
    }
  });
}

/** The water of the district, the lock that works on it, and the ladders of its walls. */
interface Water {
  group: THREE.Group;
  way: Waterway;
  lock: Lock | null;
  ladders: Ladder[];
}
function buildWater(city: City, walls: Obstacles): Water | null {
  if (city.waterway.empty) return null;
  const group = new THREE.Group();
  const lock = city.lock ? new Lock(city.lock, city.waterway, walls) : null;
  if (lock) {
    group.add(lock.group);
    city.decks.push(lock.deck);
  }
  const gates = (city.lock?.chambers ?? []).flatMap(({ down, up }) =>
    [down, up].flatMap(({ hinge, closed, open }): [V2, V2][] => [
      [hinge, closed],
      [hinge, open],
    ]),
  );
  const clear = ([x, z]: V2) => !walls.pushOut({ x, z }, 0.35).hit;
  const ladders = placeLadders(city.quays ?? [], city.ground, clear, gates);
  if (ladders.length) group.add(drawLadders(ladders));
  return { group, way: city.waterway, lock, ladders };
}

/** Ground of the detailed district, then of its surroundings; bridges carry whoever is already at their height. */
function groundOf(city: City, surroundings: Surroundings | null, outside: (x: number, z: number) => boolean) {
  return (x: number, z: number) => {
    if (!surroundings || !outside(x, z)) return city.ground(x, z);
    const low = surroundings.ground(x, z);
    for (const { outline, height } of surroundings.decks) {
      if (!inPolygon([x, z], [outline])) continue;
      const deck = height(x, z);
      if (city.localFrame.y > deck - 1.8) return Math.max(low, deck);
    }
    return low;
  };
}

function obstaclesOf(zone: Zone, city: City) {
  const walls = new Obstacles(city.panels, zone, city.quays);
  walls.addWalls(segments(city.lowWalls), (i) => city.lowWalls[i][4]);
  walls.addWalls(city.rampWalls);
  const { structures } = city;
  if (!structures) return walls;
  walls.addWalls(structures.obstacles);
  if (structures.bridge.length > 1) {
    walls.open(structures.passage, city.localFrame.threshold, structures.bridge);
  }
  walls.addDiscs(structures.discs);
  return walls;
}

/** Darkens the ground at the foot of everything planted in it. */
function contactShadows(discs: Disc[], ground: City["ground"]) {
  const slope = (a: number, b: number) => a - b;
  return dots(
    discs
      .filter(([, , r]) => r < 0.5)
      .map(([x, z, r]) => [x, ground(x, z), z, r, slope(ground(x + 0.3, z), ground(x - 0.3, z)), slope(ground(x, z + 0.3), ground(x, z - 0.3))]),
  );
}

/** People sitting or standing where you would expect to see some. */
function spotsOf(street: StreetScenery, tracks: Tracks, city: City): Spot[] {
  const spots: Spot[] = [];
  /** Places a person `x` meters in front of and `z` meters beside a piece of furniture. */
  const met = (m: Pose, x: number, z: number, heading: number, a: Attitude, seat?: number) => {
    const angle = m.heading ?? 0;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    spots.push({ x: m.x + c * x - s * z, y: m.y, z: m.z + s * x + c * z, heading: angle + heading, a, seat });
  };
  street.shelterPoses.forEach((shelter, i) => {
    met(shelter, -0.2, 0.15 + (i % 2) * 0.9, 0.05, i % 2 ? "seated" : "seatedPhone", 0.49);
    if (i % 3 !== 1) met(shelter, 0.55, -1.2, i % 2 ? 0.6 : -0.5, i % 2 ? "wait" : "phone");
  });
  street.seats.forEach((bench, i) => {
    if (i % 2 === 0) met(bench, 0.02, -0.4, 0, i % 4 ? "seated" : "seatedPhone", 0.45);
    if (i % 5 === 0) met(bench, 0.02, 0.35, 0.1, "seated", 0.45);
  });
  const standing: Attitude[] = ["wait", "phone", "poches", "wait"];
  tracks.waitings.forEach(([x, y, z, heading], i) => {
    if (i % 3 !== 2) spots.push({ x, y, z, heading: heading + (i % 2 ? 0.35 : -0.5), a: standing[i % 4] });
  });
  for (const p of city.people) spots.push({ ...p, y: city.ground(p.x, p.z) });
  return spots;
}
