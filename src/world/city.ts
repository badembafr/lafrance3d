import * as THREE from "three";
import { readJSON } from "../data/reading.ts";
import type { Zone } from "../data/zone.ts";
import type { LightingInfo, PlaceLight } from "../rendering/lighting.ts";
import type { V2 } from "../shared/coordinates.ts";
import { inRing } from "../shared/geometry.ts";
import { between, type Pace, type Work } from "../shared/pacing.ts";
import { buildBuildings, type Composition, Heap } from "./buildings/buildings.ts";
import { buildDetails, potFoliage } from "./buildings/details.ts";
import { buildPhotoFacades, type PhotoFacade } from "./buildings/photo-facades.ts";
import { type Chimney, roofEdges } from "./buildings/roof-edges.ts";
import { bayMaterial, dirtMaterial, grilleMaterial, roofMaterial, SLATE, wallMaterial } from "./buildings/walls.ts";
import { parts } from "./helpers3d.ts";
import type { Attitude } from "./life/human.ts";
import { WALL } from "./material-maps.ts";
import type { LockSurvey } from "./nature/lock.ts";
import { Waterway } from "./nature/waterway.ts";
import { type Cushions, cushionsOf } from "./street/cushions.ts";
import type { FenceSurvey } from "./street/fences.ts";
import type { Deck, Flight } from "./street/flights.ts";
import type { LampSurvey } from "./street/furniture.ts";
import type { Door } from "./street/gates.ts";
import { buildGraffiti, facingStreet, type PaintingSurvey, scribble } from "./street/graffiti.ts";
import { buildGround } from "./street/ground.ts";
import { groundOf, paintOf, parkInBays } from "./street/lots.ts";
import { buildLowWalls, type DrawnWall } from "./street/low-walls.ts";
import { buildMarkings, grassed, type Paint, type Stroke, strokes, zebrasOf } from "./street/markings.ts";
import { straighten, streets } from "./street/network.ts";
import { inStrip, islandOutline, offTheCurb, outline, type ParkingSurvey, parkIn, parkingStrips, type Strip } from "./street/parking.ts";
import { type PostRow, postsOf } from "./street/posts.ts";
import { rampWalls } from "./street/ramps.ts";
import { headroom, type Ramp, type RampSurvey } from "./street/relief.ts";
import { above, type Room } from "./street/rooms.ts";
import { buildSeparators, type SeparatorSurvey } from "./street/separators.ts";
import { atItsDoor, type Storefront, shopsOf } from "./street/shopfronts.ts";
import { buildStairs } from "./street/stairs.ts";
import { steps } from "./street/steps.ts";
import type { ShelterSurvey } from "./street/tram-stop.ts";
import type { WorkshopSurvey } from "./street/workshops.ts";
import { type Built, buildStructures, type Structures, type Support } from "./structures.ts";

/** Lower than any footbridge: whoever is there walks in the street. */
const UNDER = -50;

/** Written by tools/zone/build.ts: lengths in whole centimeters, stored as successive differences. */
interface Data {
  origin: { x: number; y: number };
  bounds: { xmin: number; ymin: number; xmax: number; ymax: number };
  terrain: { l: number; h: number; cm: number[] };
  lighting?: LightingInfo;
  water: number[];
  /** Water of each lock chamber, whose level moves. */
  chambers?: number[][];
  roofs: number[];
  setbacks: number[];
  batches: [number, number][];
  /** [building, ax, az, bx, bz, ground, hA, hB, start, length, party wall up to, shop] */
  panels: number[][];
  balconies: number[][];
  /** LiDAR surveys: parked cars [x, z, heading, height], walls and fences [ax, az, bx, bz, height]. */
  cars?: number[][];
  lowWalls?: number[][];
  /** The same, where leaves grow all along: x, z, x, z, height. */
  lowHedges?: number[][];
  /** Basin edges [ax, az, bx, bz, water, trim, lowest water if it moves], retaining walls, hand-surveyed structures, roads that became paths. */
  quays?: number[][];
  supports?: Support[];
  /** Staircases and footbridges. */
  flights?: Flight[];
  structures?: Structures &
    Paint & {
      /** Chimneys surveyed on photos. */ chimneys?: Chimney[] /** People seen on photos, without face or identity: silhouettes sitting or leaning in the same places. */;
      people?: { x: number; z: number; heading: number; a: Attitude; seat?: number }[];
      carriageways?: { poly: V2[] }[];
      islands?: { s: string; poly: V2[] }[];
      parking?: ParkingSurvey[];
      separators?: SeparatorSurvey[];
      axes?: { name: string; pts: number[][] }[];
      cars?: number[][];
      cobbleBond?: { west: number; south: number; scale: number };
      tram?: { destSigns: string[]; masts?: V2[] };
      fences?: FenceSurvey[];
      /** Where the curb goes down to let cars in, although nothing closes the way: from one side of the entry to the other. */
      entries?: [V2, V2][];
      /** Ways down to underground car parks, and ground laid by hand where the laser saw something else: corners `[x, z, height]`. */
      carParks?: RampSurvey[];
      slopes?: [number, number, number][][];
      workshops?: WorkshopSurvey[];
      postRows?: PostRow[];
      /** Rubbish bins seen from above: x, z, heading, and the color of the lid. */
      bins?: [number, number, number, string][];
      /** Width of the carriageway of a street, between its two curbs, in meters. */
      widths?: Record<string, number>;
      streetLamps?: LampSurvey[];
      tramStops?: ShelterSurvey[];
      /** Big letters seen on a photo, from left to right, `y` above the ground. */
      graffiti?: PaintingSurvey[];
    };
  pedestrianAreas?: number[];
  marks?: number[][];
  crossings?: Paint["crossings"];
  pits?: number[][];
  /** [style, floor height, bay width, seed, wall, accent] */
  compositions?: Record<string, Composition[]> /** Surveyed roof tints: first vertex, last vertex excluded, color. */;
  roofings?: number[][];
  /** Roofs covered with slates: first and last vertex. */
  slates?: number[][];
  photoFacades?: PhotoFacade[];
  styles: ([number, number, number, number, string, string, string?] | null)[];
}
export interface City {
  people: { x: number; z: number; heading: number; a: Attitude; seat?: number }[];
  group: THREE.Group;
  ground: (x: number, z: number) => number;
  cushions: Cushions;
  panels: number[][];
  cars: number[][];
  /** Where cars park along the streets, between islands planted with trees. */
  parking: Strip[];
  lowWalls: number[][];
  /** Those walls and the surveyed ones, as they are drawn: see `street/crumbling.ts`. */
  standing: (DrawnWall & { mesh: THREE.Mesh })[];
  pots: number[][];
  road: (x: number, z: number) => number;
  grass: (x: number, z: number) => number;
  /** Wasteland: taller and yellower than a lawn, with soil between its tufts. */
  wild: (x: number, z: number) => boolean;
  quays: number[][] | null;
  structures: Built | null;
  /** Altitude of the player: they walk on a bridge, or under it. */
  localFrame: { y: number };
  /** Side walls of the car park ramps. */
  rampWalls: [V2, V2][];
  ramps: Ramp[];
  /** Underground car parks and garages, and what closes them. */
  rooms: Room[];
  closings: Door[];
  /** Stretches of tram track laid in grass. */
  lawns: V2[][];
  isFree: (x: number, z: number) => boolean /** Picks the shadow model of each block by distance. */;
  shadows: (here: THREE.Vector3) => void;
  supports: Support[] /** Slab joints where grass grows. */;
  /** Side of the tram tracks with a wooden fence, if it was seen. */
  /** Low fences seen on a photo, and the feet of the tram masts. */
  fences: FenceSurvey[];
  masts: V2[];
  streetLamps: LampSurvey[];
  tramStops: ShelterSurvey[];
  /** Pedestrian crossings as they are painted: their middle, and half their width along the street. */
  zebras: { p: V2; half: number }[];
  bins: [number, number, number, string][];
  /** Sill of each door and shop window: x, height, z, and the direction it looks to. */
  thresholds: number[][];
  waterway: Waterway;
  /** What carries walkers over the water, added by whoever builds it: a height, or not a number elsewhere. */
  decks: ((x: number, z: number) => number)[];
  /** Staircases and footbridges. */
  stairs: Deck[];
  /** Height of the staircase or the footbridge that carries somebody at the altitude `y`, by default the player, or not a number. */
  carried: (x: number, z: number, y?: number) => number;
  /** Ground of the street, for those who never climb on a footbridge: passers-by, traffic. */
  street: (x: number, z: number) => number;
  lock: LockSurvey | null;
  /** Barge waiting in the lock, from its stern to its bow. */
  barge: Structures["barge"] | null;
  grassed: Stroke[] /** Tram lines and destinations, surveyed by hand. */;
  destSigns: string[];
  /** Shops of the map, under an invented name, and what opens on the street for each: nothing on a wall that cannot open. */
  shops: Storefront[];
}

function meters(v: number[], n = 3) {
  const r = new Float32Array(v.length);
  const cumulative = new Float64Array(n);
  for (let i = 0; i < v.length; i++) {
    cumulative[i % n] += v[i];
    r[i] = cumulative[i % n] / 100;
  }
  return r;
}

type Greenery = { bushes: number[][]; trees: number[][] };
export async function loadCity(
  url: string,
  photo: THREE.Texture,
  texture: THREE.Texture,
  zone: Zone,
  lite: boolean,
  light: PlaceLight,
  pace: Pace,
  plants?: Promise<Greenery>,
): Promise<City> {
  const [data, planted] = [await readJSON<Data>(url), await plants?.catch(() => null)];
  return between(assemble(data, url, photo, texture, zone, lite, light, planted), pace);
}

/** Streets, ground, buildings and structures. It yields often: a game that is running builds them little by little. */
function* assemble(
  v: Data,
  url: string,
  photo: THREE.Texture,
  texture: THREE.Texture,
  zone: Zone,
  lite: boolean,
  light: PlaceLight,
  planted: Greenery | null | undefined,
): Work<City> {
  const { xmin, ymin, xmax, ymax } = v.bounds;
  const L = xmax - xmin;
  const H = ymax - ymin;
  const X0 = xmin - v.origin.x;
  const Z0 = v.origin.y - ymax;
  for (const i of v.pedestrianAreas ?? []) if (zone.roads[i]) zone.roads[i].nature = "Sentier";
  for (const a of v.structures?.axes ?? []) straighten(zone, a.name, a.pts);
  // Carriageways measured on the aerial photo: the national map often gives a narrow street the room of its sidewalks.
  for (const r of zone.roads) {
    const real = v.structures?.widths?.[r.name ?? ""];
    if (real) r.carriageway = real;
  }
  const relF = v.structures?.fountains ?? [];
  if (relF.length)
    zone.osm = zone.osm.filter(
      (o) => o.tags.amenity !== "drinking_water" || !relF.some((f) => Math.hypot(o.pts[0][0] - f.p[0], o.pts[0][1] - f.p[1]) < 3),
    ); // fountains surveyed on photos
  // Surveyed posts join those of the map.
  for (const p of postsOf(v.structures?.postRows ?? [], streets(zone))) zone.osm.push({ id: "", tags: { barrier: "bollard" }, pts: [p] });
  // Where a hand survey exists, it replaces what the LiDAR suggested.
  const off = (l: V2[], d: number) => (x: number, y: number) =>
    l.every((b, i) => {
      if (!i) return true;
      const a = l[i - 1];
      const ex = b[0] - a[0];
      const ey = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey || 1)));
      return Math.hypot(x - a[0] - t * ex, y - a[1] - t * ey) > d;
    });
  const inPoly = (p: V2[], x: number, y: number) => {
    let r = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++)
      if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) r = !r;
    return r;
  };
  const lots = v.structures?.lots ?? [];
  let O = lots.length
    ? {
        ...v.structures,
        surfaces: [...(v.structures?.surfaces ?? []), ...lots.map(groundOf)],
        lines: [...(v.structures?.lines ?? []), ...lots.flatMap(paintOf)],
      }
    : v.structures;
  const traces = [...(O?.walls ?? []), ...(O?.hedges ?? []), ...(O?.grilles ?? [])]
    .map((q) => off(q.pts, 1.7))
    .concat(
      (v.supports ?? []).map((s) =>
        off(
          s.p.map((p) => [p[0], p[1]] as V2),
          1.9,
        ),
      ),
    )
    .concat((v.flights ?? []).map(({ quad }) => off([...quad, quad[0]], 1.2)));
  const surf = (O?.surfaces ?? []).map((s) => s.poly).concat(O?.lock ? [O.lock.pier] : []);
  const isFree = (x: number, y: number) => traces.every((f) => f(x, y)) && !surf.some((p) => inPoly(p, x, y));
  const laser = (v.lowHedges ?? []).filter(([ax, az, bx, bz]) => [0.2, 0.5, 0.8].every((k) => isFree(ax + (bx - ax) * k, az + (bz - az) * k)));
  if (laser.length)
    O = {
      ...O,
      hedges: [
        ...(O?.hedges ?? []),
        ...laser.map(([ax, az, bx, bz, h]) => ({ pts: [[ax, az] as V2, [bx, bz] as V2], l: 0.8, h, bottom: 0, type: h > 1.5 ? "thuja" : "boxwood" })),
      ],
    };
  yield;
  const shops = shopsOf(
    zone,
    v.panels,
    streets(zone).filter((street) => street.road),
    v.structures?.shops ?? [],
  );
  // What the laser saw at the door of a shop is its terrace or its stall, not a hedge. A shrub planted by hand has its own radius.
  if (planted) planted.bushes = planted.bushes.filter((b) => b.length > 4 || !shops.some((shop) => atItsDoor(shop, [b[0], b[2]])));
  // A car on a flower bed is a bush that the laser took for one.
  const beds = (O?.surfaces ?? []).filter(({ s }) => /grass|soil|friche/.test(s));
  const seen = (v.cars ?? []).filter(([x, z]) => !beds.some(({ poly }) => inRing([x, z], poly)));
  const parked = parkInBays(lots, [...seen, ...(O?.cars ?? [])]);
  const outlines = zone.buildings.flatMap((b) => b.polys.map((rings) => rings[0]));
  const byHand = (p: V2) => (O?.carriageways ?? []).some((c) => inRing(p, c.poly));
  const strips = parkingStrips(O?.parking ?? [], streets(zone), parked, planted?.trees ?? [], outlines, byHand);
  const rel = {
    cobbleBond: v.structures?.cobbleBond,
    carParks: v.structures?.carParks,
    slopes: v.structures?.slopes,
    workshops: v.structures?.workshops,
    gateways: [
      ...(v.structures?.doors ?? []).filter((d) => Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) > 2.2).map((d): [V2, V2] => [d.a, d.b]),
      ...(v.structures?.entries ?? []),
    ],
    surfaces: O?.surfaces ?? [],
    lots: lots.map(({ poly }) => poly),
    supports: v.supports ?? [],
    flights: v.flights ?? [],
    drawn: (v.structures?.walls ?? []).map((m) => m.pts as V2[]),
    carriageways: v.structures?.carriageways ?? [],
    parking: strips.map((s) => ({ poly: outline(s, 0, s.edge.L, -0.3, s.depth), cobbles: s.cobbles })),
    islands: [...(O?.islands ?? []), ...strips.flatMap((s) => s.islands.map((i) => ({ s: "grass", poly: islandOutline(s, i) })))],
    pits: (v.pits ?? []).filter(([x, z]) => !inStrip(strips, [x, z])),
    feet: [
      ...(v.structures?.walls ?? []).map((m) => m.pts as V2[]),
      ...(v.lowWalls ?? []).map((m): V2[] => [
        [m[0], m[1]],
        [m[2], m[3]],
      ]),
    ],
    flowerBeds: (planted?.bushes ?? [])
      .filter((b) => b.length > 4 || isFree(b[0], b[2]))
      .map((b) => [b[0], b[2], b[4] ? b[4] * 0.9 : Math.max(0.62, b[3] * 0.34) + 0.22]),
  };
  const uvPhoto = (pos: Float32Array) => {
    const uv = new Float32Array((pos.length / 3) * 2);
    for (let i = 0, j = 0; i < pos.length; i += 3) {
      uv[j++] = (pos[i] - X0) / L;
      uv[j++] = (pos[i + 2] - Z0) / H;
    }
    return new THREE.BufferAttribute(uv, 2);
  };
  const geo = (pos: Float32Array) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    return geometry;
  };
  const meshData = (geometry: THREE.BufferGeometry, material: THREE.Material, shadow: boolean, name: string) => {
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    return mesh;
  };

  const { l, h } = v.terrain;
  const alt = meters(v.terrain.cm, 1);
  yield;
  const grounds = yield* buildGround(zone, { X0, Z0, L, H, l, h, alt }, texture, lite ? 5 : Math.min(10, 4096 / Math.max(L, H)), rel);
  yield;
  const roofs0 = meters(v.roofs);
  const overhang = roofEdges(roofs0, v.structures?.chimneys);
  const roofs = new Float32Array(roofs0.length + overhang.roof.length);
  roofs.set(roofs0);
  roofs.set(overhang.roof, roofs0.length);
  yield;
  const gRoofs = geo(roofs);
  gRoofs.setAttribute("uv", uvPhoto(roofs));
  {
    const c = new Uint8Array((roofs.length / 3) * 4);
    for (const [a, b] of v.slates ?? []) for (let k = a; k < b; k++) c[k * 4 + 3] = SLATE;
    for (const [a, b, t] of v.roofings ?? []) for (let k = a; k < b; k++) c.set([(t >> 16) & 255, (t >> 8) & 255, t & 255, 255], k * 4);
    overhang.src.forEach((s, i) => {
      const o = (roofs0.length / 3 + i) * 4;
      c.set(c.subarray(s * 4, s * 4 + 4), o);
    });
    gRoofs.setAttribute("ton", new THREE.BufferAttribute(c, 4, true));
  }
  yield;
  gRoofs.computeVertexNormals();
  {
    const n = gRoofs.attributes.normal;
    for (let k = 0; k < n.count; k++) if (n.getY(k) > 0.955) n.setXYZ(k, 0, 1, 0);
  }

  yield;
  // Facades: see buildings.ts
  const built = yield* buildBuildings({
    panels: v.panels,
    styles: v.styles,
    balconies: v.balconies,
    compositions: v.compositions,
    setbacks: meters(v.setbacks),
    batches: v.batches,
    street: grounds.ground,
    touching: [
      ...(v.lowWalls ?? []).map((m): [V2, V2] => [
        [m[0], m[1]],
        [m[2], m[3]],
      ]),
      ...[...(O?.walls ?? []), ...(O?.grilles ?? [])].flatMap(({ pts }) => pts.slice(1).map((b, i): [V2, V2] => [pts[i], b])),
      ...(O?.gates ?? []).map((g): [V2, V2] => [g.de, g.a]),
    ],
    shops,
    cellars: (a, b) =>
      grounds.rooms.flatMap((room) => {
        const part = room.parking && above(room, a, b);
        return part ? [{ part, top: room.ceiling + 0.06 }] : [];
      }),
    openings: [
      ...grounds.ramps.map((r) => ({ ...r, top: r.floor + headroom(r) })),
      ...grounds.rooms
        .filter((room) => !room.parking)
        .map(({ q, a, door, ceiling }) => ({ q, out: [-a[0], -a[1]] as V2, width: door * 2 + 0.3, top: ceiling - 0.38 })),
    ],
  });
  light.info = v.lighting ?? null;

  light.uniforms.frame.value.set(X0, Z0, L, H);
  const group = new THREE.Group();
  grounds.group.name = "ground";
  group.add(grounds.group);
  const waterway = new Waterway(
    meters(v.water),
    (v.chambers ?? []).map((c) => meters(c)),
  );
  group.add(waterway.group, meshData(gRoofs, roofMaterial(photo), true, "roofs"));
  if (overhang.parts)
    group.add(
      meshData(overhang.parts, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide }), true, "roofEdges"),
    );

  // Cast shadows: the exact facade up close, a simplified wall beyond.
  const mShadow = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const wallBatches: { box: THREE.Box3; detailed: THREE.Mesh; simple: THREE.Mesh }[] = [];
  const shadows = (here: THREE.Vector3) => {
    for (const m of wallBatches) {
      const p = m.box.distanceToPoint(here) < 24;
      m.detailed.castShadow = p;
      m.simple.visible = !p;
    }
  };
  const mWall = wallMaterial();
  const mBay = bayMaterial();
  const mGrille = grilleMaterial();
  const mDirty = dirtMaterial();
  for (const l of built.batches) {
    yield;
    for (const [heap, material, name, g, o] of [
      [l.walls, mWall, "walls", [["uvm", 2]], [["tint", 4]]],
      [
        l.bays,
        mBay,
        "bays",
        [["what", 4]],
        [
          ["para", 4],
          ["tint", 4],
        ],
      ],
      [l.grilles, mGrille, "grilles", [["what", 4]], [["tint", 4]]],
      [l.dirt, mDirty, "dirt", [["what", 3]], [["para", 4]]],
    ] as [Heap, THREE.Material, string, [string, number][], [string, number][]][])
      if (heap.nb) {
        const mesh = meshData(heap.geo(g, o), material, name !== "dirt", name);
        if (name === "dirt") mesh.renderOrder = 1;
        group.add(mesh);
        if (name === "walls" && l.shadow.nb) {
          const mesh2 = new THREE.Mesh(l.shadow.geo([], []), mShadow);
          mesh2.layers.set(3);
          mesh2.castShadow = true;
          mesh2.name = "walls-shadow";
          mesh.geometry.computeBoundingBox();
          group.add(mesh2);
          wallBatches.push({ box: mesh.geometry.boundingBox!, detailed: mesh, simple: mesh2 });
        }
      }
  }
  const lowWalls = (v.lowWalls ?? []).filter(
    (m) =>
      ![0.1, 0.5, 0.9].some((k) => {
        const x = m[0] + (m[2] - m[0]) * k;
        const y = m[1] + (m[3] - m[1]) * k;
        return [
          [0, 0],
          [0.9, 0],
          [-0.9, 0],
          [0, 0.9],
          [0, -0.9],
        ].some(([a, b]) => grounds.road(x + a, y + b) > 0.6);
      }) && [0.2, 0.5, 0.8].every((k) => isFree(m[0] + (m[2] - m[0]) * k, m[1] + (m[3] - m[1]) * k)),
  );
  yield;
  const opening = O || v.supports ? buildStructures(O ?? {}, v.supports ?? [], grounds.ground) : null;
  const stairs = buildStairs(v.flights ?? [], grounds.ground);
  if (opening?.deck) stairs.decks.push(opening.deck);
  /** What carries walkers over the water; each one says its height, or not a number elsewhere. */
  const decks: ((x: number, z: number) => number)[] = [];
  const localFrame = { y: 99 };
  const raised = steps(opening?.steps ?? []);
  const cushions = cushionsOf(O?.aplats ?? []);
  const low = (x: number, y: number) => grounds.ground(x, y) + raised(x, y) + cushions.rise(x, y);
  const carried = (x: number, z: number, y = localFrame.y) => {
    let found = Number.NaN;
    for (const { height, bar } of stairs.decks) {
      if (y < bar) continue;
      const t = height(x, z);
      // Where two flights meet, a foot reaches the lower one first.
      if (!Number.isNaN(t) && !(t >= found)) found = t;
    }
    return found;
  };
  const street = (x: number, z: number) => {
    const t = carried(x, z, UNDER);
    return Number.isNaN(t) ? low(x, z) : t;
  };
  const groundHeight = (x: number, y: number) => {
    for (const d of decks) {
      const t = d(x, y);
      if (!Number.isNaN(t)) return t;
    }
    const t = carried(x, y);
    return Number.isNaN(t) ? low(x, y) : t;
  };
  /** A car can go through one of these walls: the page keeps its own copy of where they stand. */
  const keepsShape = (mesh: THREE.Mesh) => {
    (mesh.geometry.getAttribute("position") as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    return mesh;
  };
  const surveyed: City["standing"] = [];
  const standing = buildLowWalls(lowWalls, groundHeight);
  const wallMeshes = standing.batches.map((l) => {
    const mesh = keepsShape(meshData(l.walls.geo([["uvm", 2]], [["tint", 4]]), mWall, true, "lowWalls"));
    group.add(mesh);
    return mesh;
  });
  for (const l of standing.batches) {
    if (l.grilles.nb) group.add(meshData(l.grilles.geo([["what", 4]], [["tint", 4]]), mGrille, true, "lowWalls"));
  }
  // Quays: facing at the exact edge of the water and granite coping at ground level.
  const lvl0 = meters(v.water.slice(0, 3))[1];
  const quay = new Heap(2, 4);
  const arches = new Heap(2, 4);
  const granite = [0xa4, 0xa0, 0x98, WALL.concrete * 16 + 8];
  const aval = O?.lock?.aval ?? -99;
  let long = 0;
  const edges: number[][] =
    v.quays ??
    zone.water.flat().flatMap((poly) =>
      poly.flatMap((an) => {
        const pts = an;
        const s =
          pts.reduce((s, p, i) => {
            const q = pts[(i + 1) % pts.length];
            return s + p[0] * q[1] - q[0] * p[1];
          }, 0) > 0;
        return pts.slice(1).map((b, i) => (s ? [...pts[i], ...b, lvl0, 0] : [...b, ...pts[i], lvl0, 0]));
      }),
    );
  for (const [ax, az, bx, bz, level, trim, lowest = level] of edges) {
    const L0 = Math.hypot(bx - ax, bz - az);
    const m = Math.max(1, Math.ceil(L0 / 1.5));
    if (L0 < 0.05) continue;
    const ux = (bx - ax) / L0;
    const uz = (bz - az) / L0;
    const nx = uz;
    const nz = -ux;
    const bottom = lowest === level && Math.abs(level - aval) < 0.01;
    const roofEdge = bottom && !trim && nx < 0; // toward the land; left bank of the lower reach: rubble wall with low arches
    const stone =
      trim && nx < 0
        ? [0x9a, 0x8c, 0x76, WALL.millstone * 16 + 8]
        : trim
          ? [0x93, 0x8b, 0x7c, WALL.formwork * 16 + 8]
          : roofEdge
            ? [0xa8, 0x9a, 0x82, WALL.millstone * 16 + 8]
            : [0xa9, 0xa0, 0x90, WALL.stone * 16 + 8];
    for (let k = 0; k < m; k++) {
      const P = [k / m, (k + 1) / m].map((s) => [ax + (bx - ax) * s, az + (bz - az) * s]);
      if (P.some(([x, y]) => x < X0 + 0.5 || y < Z0 + 0.5 || x > X0 + L - 0.5 || y > Z0 + H - 0.5)) continue;
      const [y1, y2] = P.map(
        ([x, y]) => trim || Math.max(level + 0.35, ...[0.5, 1.1, 1.9].map((e) => grounds.ground(x + nx * e, y + nz * e))) + 0.03,
      );
      const l0 = long + (k * L0) / m;
      const l1 = long + ((k + 1) * L0) / m;
      const A = P[0];
      const B = P[1];
      const q4 = (p: number[][], N: number[], g: number[][], o: number[]) => quay.quad([p[1], p[0], p[3], p[2]], N, [g[1], g[0], g[3], g[2]], o);
      q4(
        [
          [B[0], lowest - 1, B[1]],
          [A[0], lowest - 1, A[1]],
          [A[0], y1 - 0.22, A[1]],
          [B[0], y2 - 0.22, B[1]],
        ],
        [-nx, 0, -nz],
        [
          [l1, 0.6],
          [l0, 0.6],
          [l0, y1 - lowest + 1.4],
          [l1, y2 - lowest + 1.4],
        ],
        stone,
      );
      const d = -0.05;
      const w = 0.5;
      const S = (p: number[], e: number, y: number) => [p[0] + nx * e, y, p[1] + nz * e];
      q4(
        [S(B, d, y2 - 0.22), S(A, d, y1 - 0.22), S(A, d, y1), S(B, d, y2)],
        [-nx, 0, -nz],
        [
          [l1, 1],
          [l0, 1],
          [l0, 1.22],
          [l1, 1.22],
        ],
        granite,
      );
      q4(
        [S(B, d, y2), S(A, d, y1), S(A, w, y1 - 0.012), S(B, w, y2 - 0.012)],
        [0, 1, 0],
        [
          [l1, 0],
          [l0, 0],
          [l0, 0.55],
          [l1, 0.55],
        ],
        granite,
      );
    }
    // Flattened arches at water level, every 8.9 m
    if (roofEdge)
      for (let s = 4.6; s < L0 - 4; s += 8.9) {
        const X = ax + ux * s;
        const Z1 = az + uz * s;
        if (X < X0 + 4 || Z1 < Z0 + 4) continue;
        const n = 14;
        const pt = (t: number, r: number, e: number) => [
          X + ux * Math.cos(t) * 2.8 * r - nx * e,
          level + 0.02 + Math.sin(t) * 1.3 * r,
          Z1 + uz * Math.cos(t) * 2.8 * r - nz * e,
        ];
        for (let i = 0; i < n; i++) {
          const a = (Math.PI * i) / n;
          const b = (Math.PI * (i + 1)) / n;
          const c = [X - nx * 0.015, level, Z1 - nz * 0.015];
          const u = [pt(a, 1, 0.015), pt(b, 1, 0.015)];
          const v2 = [pt(a, 1.13, 0.03), pt(b, 1.13, 0.03)];
          const f = (p: number[][], o: number[], g: number[][]) => {
            const [p0, p1, p2] = p;
            const e1 = p1.map((x, i) => x - p0[i]);
            const e2 = p2.map((x, i) => x - p0[i]);
            const sg = -(e1[1] * e2[2] - e1[2] * e2[1]) * nx - (e1[0] * e2[1] - e1[1] * e2[0]) * nz;
            arches.quad(sg > 0 ? p : [p[1], p[0], p[3], p[2]], [-nx, 0, -nz], sg > 0 ? g : [g[1], g[0], g[3], g[2]], o);
          };
          f(
            [c, u[0], u[1], c],
            [0x16, 0x17, 0x14, WALL.concrete * 16 + 8],
            [
              [0, 9],
              [0, 9],
              [0, 9],
              [0, 9],
            ],
          );
          f(
            [u[0], v2[0], v2[1], u[1]],
            [0xb9, 0xad, 0x96, WALL.stone * 16 + 8],
            [
              [i * 0.6, 3],
              [i * 0.6, 3.4],
              [i * 0.6 + 0.6, 3.4],
              [i * 0.6 + 0.6, 3],
            ],
          );
        }
      }
    long += L0;
  }
  if (arches.nb) group.add(meshData(arches.geo([["uvm", 2]], [["tint", 4]]), mWall, false, "quays"));
  if (opening) {
    group.add(opening.group);
    if (opening.walls.nb) {
      const mesh = keepsShape(meshData(opening.walls.geo([["uvm", 2]], [["tint", 4]]), mWall, true, "structures-walls"));
      group.add(mesh);
      surveyed.push(...opening.standing.map((d) => ({ ...d, mesh })));
    }
    if (opening.grilles.nb) group.add(meshData(opening.grilles.geo([["what", 4]], [["tint", 4]]), mGrille, true, "structures-grilles"));
    if (opening.dirt.nb) {
      const mesh = meshData(opening.dirt.geo([["what", 3]], [["para", 4]]), mDirty, false, "structures-dirt");
      mesh.renderOrder = 1;
      group.add(mesh);
    }
  }
  if (grounds.rampWork.nb) group.add(meshData(grounds.rampWork.geo([["uvm", 2]], [["tint", 4]]), mWall, true, "ramps"));
  if (stairs.walls.nb) group.add(meshData(stairs.walls.geo([["uvm", 2]], [["tint", 4]]), mWall, true, "stairs"));
  if (stairs.grilles.nb) group.add(meshData(stairs.grilles.geo([["what", 4]], [["tint", 4]]), mGrille, true, "stairs-rails"));
  if (stairs.metal.length)
    group.add(
      meshData(parts(stairs.metal), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25 }), true, "stairs-rails"),
    );
  if (quay.nb) {
    const geometry = quay.geo([["uvm", 2]], [["tint", 4]]);
    group.add(meshData(geometry, mWall, false, "quays"));
  }
  yield;
  const paintings = scribble(
    facingStreet(
      [
        ...lowWalls.map((m) => ({ pts: [[m[0], m[1]] as V2, [m[2], m[3]] as V2], h: m[4], thick: 0.22 })),
        ...(O?.walls ?? []).map((m) => ({ pts: m.pts, h: m.h, thick: m.ep })),
      ],
      v.supports ?? [],
      grounds.ground,
      grounds.road,
    ),
    (v.structures?.graffiti ?? []).map((g) => ({ ...g, y: g.y + grounds.ground((g.a[0] + g.b[0]) / 2, (g.a[1] + g.b[1]) / 2) })),
  );
  const graffiti = buildGraffiti(paintings, lite);
  if (graffiti) group.add(graffiti);
  const separators = buildSeparators(O?.separators ?? [], grounds.ground);
  if (separators) group.add(separators);
  {
    const inLot = ([ax, az, bx, bz]: number[]) => lots.some(({ poly }) => inRing([(ax + bx) / 2, (az + bz) / 2], poly));
    const p: Paint = { ...O, marks: v.marks?.filter((mark) => !inLot(mark)), crossings: v.crossings };
    group.add(
      buildMarkings(
        strokes(
          zone,
          p,
          streets(zone).filter((street) => street.road),
          grounds.road,
        ),
        p,
        grounds.ground,
      ),
    );
  }
  yield;
  if (v.photoFacades?.length) group.add(buildPhotoFacades(v.photoFacades, url.replace(/[^/]*$/, "")));
  group.add(buildDetails(built));
  return {
    destSigns: v.structures?.tram?.destSigns ?? [],
    shops: shops.map((shop, i) => ({ ...shop, front: built.fronts[i] })),
    fences: v.structures?.fences ?? [],
    masts: v.structures?.tram?.masts ?? [],
    streetLamps: v.structures?.streetLamps ?? [],
    tramStops: v.structures?.tramStops ?? [],
    zebras: zebrasOf(v.crossings ?? [], v.structures?.passages ?? []),
    bins: v.structures?.bins ?? [],
    waterway,
    decks,
    stairs: stairs.decks,
    carried,
    cushions,
    street,
    lock: O?.lock ?? null,
    barge: O?.barge ?? null,
    people: v.structures?.people ?? [],
    group,
    ground: groundHeight,
    pots: potFoliage(built),
    thresholds: built.thresholds,
    road: grounds.road,
    ramps: grounds.ramps,
    rooms: grounds.rooms,
    closings: grounds.closings,
    lawns: grounds.lawns,
    rampWalls: grounds.ramps.flatMap(rampWalls),
    grass: grounds.grass,
    wild: grounds.wild,
    panels: v.panels,
    cars: offTheCurb(parkIn(strips, parked), grounds.road),
    parking: strips,
    lowWalls,
    standing: [...standing.drawn.map((d) => ({ ...d, mesh: wallMeshes[d.batch] })), ...surveyed],
    quays: v.quays ?? null,
    structures: opening,
    localFrame,
    isFree: O ? isFree : () => true,
    shadows,
    supports: v.supports ?? [],
    grassed: grassed(v.structures ?? {}),
  };
}
