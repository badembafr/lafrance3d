import { type Bounds, type Frame, frameOf, type MapPoint, type Origin, toScene, type V2 } from "../shared/coordinates.ts";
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
type MapZone = Omit<Zone, "frame"> & { bounds: Bounds; origin: Origin };

/** A district in the list of the home page. */
export interface Entry {
  id: string;
  name: string;
  /** "Town (department)". */
  place: string;
  /** Position on the map of France, in Lambert-93 kilometers. */
  x: number;
  y: number;
}

export const loadIndex = async () => (await readOptionalJSON<Entry[]>("zones/index.json")) ?? [];

/** Public folder of a zone: department, town, district. Nothing else can get into the address. */
export const zoneFolder = (id: string) => `zones/${/^[a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9-]+$/.test(id) ? id : "unknown"}/`;

/** Reads a zone and converts its positions, once and for all, into scene coordinates. */
export async function loadZone(id: string): Promise<Zone | null> {
  const map = await readOptionalJSON<MapZone>(`${zoneFolder(id)}zone.json`);
  if (!map) return null;
  const { bounds, origin, ...rest } = map;
  const s = (p: MapPoint): V2 => toScene(origin, p);
  const line = (l: MapPoint[]) => l.map(s);
  const surfaces = (polys: MapPoint[][][]) => polys.map((poly) => poly.map(line));
  return {
    ...rest,
    frame: frameOf(origin, bounds),
    buildings: map.buildings.map((b) => ({ ...b, polys: surfaces(b.polys) })),
    roads: map.roads.map((r) => ({ ...r, pts: line(r.pts) })),
    water: (map.water ?? []).map(surfaces),
    osm: map.osm.map((o) => ({ ...o, pts: line(o.pts) })),
    stations: map.stations.map((q) => ({ ...q, p: s(q.p) })),
    facades: map.facades.map((f) => ({ ...f, a: s(f.a), b: s(f.b), from: f.from && s(f.from) })),
    photos: map.photos.map((q) => ({ ...q, p: s(q.p) })),
  };
}
