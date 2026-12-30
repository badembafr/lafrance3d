import { type Bounds, type Frame, frameOf, inFrame, type MapPoint, type Origin, together, toScene, type V2 } from "../shared/coordinates.ts";
import { readOptionalJSON } from "./reading.ts";

/** Heights measured by LiDAR inside a building footprint, in meters. */
export interface Measure {
  ground: number;
  median: number;
  top: number;
}
export interface Building {
  id: string;
  polys: V2[][][];
  nature: string;
  usage: string;
  usage2: string | null;
  storeys: number | null;
  height: number | null;
  year: number | null;
  lite: boolean;
  lidar: Measure | null;
}
export type Coverage = "good" | "partial" | "none";
export interface Facade {
  id: string;
  bat: string;
  a: V2;
  b: V2;
  length: number;
  street: number;
  state: Coverage;
  part: number;
  photos: { id: string; part: number }[];
  from: V2 | null;
}
export interface Photo {
  id: string;
  p: V2;
  az: number | null;
  fov: number;
  fovKnown: boolean;
  date: string;
  licence: string;
  author: string;
  page: string;
}
export interface Road {
  pts: V2[];
  name: string | null;
  width: number | null;
  nature: string;
  direction: string;
  level: number;
  /** Width of the carriageway between its curbs, once measured on a photo. */
  carriageway?: number;
  /** Same street in the files of two districts that touch: its points as they were on the map, before any survey. */
  key: string;
  /** Hand survey: offsets from the axis of cars (south, north) then bikes (south, north), at each point. */
  offsets?: number[][];
}
export interface OsmObject {
  id: string;
  pts: V2[];
  tags: Record<string, string>;
}
export interface Credit {
  source: string;
  author: string;
  licence: string;
  url: string;
}
/** A zone as the browser uses it: every position is in scene coordinates. */
export interface Zone {
  id: string;
  name: string;
  place: string;
  image: boolean;
  /** Where the scene starts, on the national grid. */
  origin: Origin;
  frame: Frame;
  lidar: { slab: string; flight: string }[];
  gaps: string[];
  summary: {
    buildings: number;
    withoutHeight: number;
    gapsOver1m: number;
    comparedHeights: number;
    photos: number;
    meters: Record<Coverage, number>;
    facades: Record<Coverage, number>;
  };
  credits: Credit[];
  buildings: Building[];
  roads: Road[];
  water: V2[][][][];
  osm: OsmObject[];
  stations: { name: string; places: number; p: V2 }[];
  facades: Facade[];
  photos: Photo[];
}
/** The zone.json file: same fields, positions in Lambert-93. */
export type MapZone = Omit<Zone, "frame"> & { bounds: Bounds };

/** A district in the list of the home page. */
export interface Entry {
  id: string;
  name: string;
  /** "Town (department)". */
  place: string;
  /** Position on the map of France, in Lambert-93 kilometers. */
  x: number;
  y: number;
  /** Districts of a chain touch: the player goes from one to the other. They share one origin, and each gives its rectangle: west, north, east, south. */
  chain?: string;
  frame?: [number, number, number, number];
}

export const loadIndex = async () => (await readOptionalJSON<Entry[]>("zones/index.json")) ?? [];

/** Public folder of a zone: department, town, district. Nothing else can get into the address. */
export const zoneFolder = (id: string) => `zones/${/^[a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9-]+$/.test(id) ? id : "unknown"}/`;

/** What a district needs to open, whatever the time of day. */
export const zoneFiles = (id: string) => ["zone.json", "city.json", "trees.json", "ground.webp", "ortho.webp"].map((file) => zoneFolder(id) + file);

/** The same zone, with every position in scene coordinates. */
export function inScene(map: MapZone): Zone {
  const { bounds, ...rest } = map;
  const { origin } = rest;
  const s = (p: MapPoint): V2 => toScene(origin, p);
  const line = (l: MapPoint[]) => l.map(s);
  const surfaces = (polys: MapPoint[][][]) => polys.map((poly) => poly.map(line));
  return {
    ...rest,
    frame: frameOf(origin, bounds),
    buildings: map.buildings.map((b) => ({ ...b, polys: surfaces(b.polys) })),
    roads: map.roads.map((r) => ({ ...r, pts: line(r.pts), key: r.pts.map((p) => p.map(Math.round).join()).join(" ") })),
    water: (map.water ?? []).map(surfaces),
    osm: map.osm.map((o) => ({ ...o, pts: line(o.pts) })),
    stations: map.stations.map((q) => ({ ...q, p: s(q.p) })),
    facades: map.facades.map((f) => ({ ...f, a: s(f.a), b: s(f.b), from: f.from && s(f.from) })),
    photos: map.photos.map((q) => ({ ...q, p: s(q.p) })),
  };
}
/** Reads a zone and converts its positions, once and for all. */
export async function loadZone(id: string): Promise<Zone | null> {
  const map = await readOptionalJSON<MapZone>(`${zoneFolder(id)}zone.json`);
  return map && inScene(map);
}

/** Rectangle of a district of a chain, as the list of the home page gives it. */
export const frameOfEntry = ({ frame }: Entry): Frame | null => (frame ? { x0: frame[0], z0: frame[1], x1: frame[2], z1: frame[3] } : null);

/** The districts of the same chain, this one too: the player leaves it and comes back. */
export const linked = (entries: Entry[], id: string) => {
  const chain = entries.find((e) => e.id === id)?.chain;
  return chain ? entries.filter((e) => e.chain === chain) : [];
};

/** Several districts that touch, as one. What crosses their common side is in the files of both: the one that holds its middle is right. */
export function joined(zones: Zone[]): Zone {
  if (zones.length === 1) return zones[0];
  /** Each thing once. */
  function once<T>(list: (zone: Zone) => T[], key: (thing: T) => string, middle: (thing: T) => V2 | undefined) {
    const kept = new Map<string, T>();
    for (const zone of zones)
      for (const thing of list(zone)) {
        const p = middle(thing);
        if (!kept.has(key(thing)) || (p && inFrame(p, zone.frame))) kept.set(key(thing), thing);
      }
    return [...kept.values()];
  }
  const half = (pts: V2[]) => pts[pts.length >> 1];
  return {
    ...zones[0],
    frame: together(zones.map((z) => z.frame)),
    credits: once((z) => z.credits, (c) => c.source + c.author, () => undefined),
    buildings: once((z) => z.buildings, (b) => b.id, (b) => b.polys[0]?.[0]?.[0]),
    roads: once((z) => z.roads, (r) => r.key, (r) => half(r.pts)),
    water: once((z) => z.water, (w) => w[0]?.[0]?.slice(0, 3).map((p) => p.map(Math.round)).join() ?? "", () => undefined),
    osm: once((z) => z.osm, (o) => o.id, (o) => half(o.pts)),
    stations: once((z) => z.stations, (s) => s.name, () => undefined),
    facades: zones.flatMap((z) => z.facades),
    photos: once((z) => z.photos, (p) => p.id, () => undefined),
  }; // biome-ignore format: one line for each kind of thing
}
