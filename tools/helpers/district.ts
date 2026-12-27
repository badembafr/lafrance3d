/** What every helper needs about a district: its map, its surveys, and its buildings in order of recognition. */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { distSegment, inPolygon, type P } from "../zone/geo.ts";
import { type Detailed, progressOf, type Surveys } from "../zone/progress.ts";
import { findZone } from "../zone/zone-index.ts";
import { inOrder, measure, type Place } from "./landmarks.ts";

export interface StreetPhoto {
  id: string;
  p: P;
  az: number | null;
  fov: number;
  date: string;
  licence: string;
  author: string;
  page: string;
}
export type District = Place &
  Detailed & { id: string; name: string; place: string; photos: StreetPhoto[]; facades: { bat: string; photos?: { id: string; part: number }[] }[] };

const ROOT = "public/zones";
const read = <T>(file: string, otherwise: T): T => (existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as T) : otherwise);

export function openDistrict(asked?: string) {
  const id = findZone(ROOT, asked);
  const zone = read<District>(`${ROOT}/${id}/zone.json`, null as never);
  const surveys = read<Surveys>(`zones/${id}/facades.json`, {});
  const landmarks = inOrder(measure(zone));
  const { levels } = progressOf(zone, surveys);
  return { id, zone, surveys, landmarks, levels, folder: `zones/${id}` };
}
/** From the map to the game: x to the east, z to the south. */
export const inGame = ({ origin }: Pick<Place, "origin">, [x, y]: P): P => [
  Math.round((x - origin.x) * 10) / 10,
  Math.round((origin.y - y) * 10) / 10,
];

export function streetAt(zone: Place, p: P) {
  let best = { name: "unnamed street", d: Number.POSITIVE_INFINITY };
  for (const { name, pts } of zone.roads)
    if (name) for (const q of pts) if (Math.hypot(q[0] - p[0], q[1] - p[1]) < best.d) best = { name, d: Math.hypot(q[0] - p[0], q[1] - p[1]) };
  return best.name;
}

const BUSINESS = /restaurant|cafe|bar|fast_food|pharmacy|bank|post_office|cinema/;
/** Shops of the map that stand in a building, or against it: what people use to find their way. */
export function businessesOf(zone: District, building: string) {
  const own = zone.buildings.find((b) => b.id === building);
  if (!own) return [];
  const closest = (p: P) =>
    zone.buildings
      .map((b) => ({
        id: b.id,
        d: b.polys.some((q) => inPolygon(p, q)) ? 0 : Math.min(...b.polys.flatMap((q) => q[0].slice(1).map((c, i) => distSegment(p, q[0][i], c)))),
      }))
      .sort((a, b) => a.d - b.d)[0];
  return zone.osm
    .filter(({ pts, tags }) => pts.length === 1 && (tags.shop || BUSINESS.test(tags.amenity ?? "")))
    .filter(({ pts }) => closest(pts[0]).id === building)
    .map(({ pts, tags }) => ({ name: tags.name ?? "no name on the map", kind: tags.shop ?? tags.amenity, at: inGame(zone, pts[0]) }));
}

/** Free photos that face a building, the one that shows the most of it first; recent ones win when they are as good. */
export function photosOf(zone: District, building: string) {
  const meters = new Map<string, number>();
  for (const f of zone.facades)
    if (f.bat === building) for (const { id, part } of f.photos ?? []) meters.set(id, (meters.get(id) ?? 0) + part * f.length);
  const byId = new Map(zone.photos.map((p) => [p.id, p]));
  return [...meters]
    .flatMap(([id, m]) => (byId.has(id) ? [{ photo: byId.get(id)!, meters: m }] : []))
    .sort((a, b) => Math.round(b.meters / 4) - Math.round(a.meters / 4) || b.photo.date.localeCompare(a.photo.date))
    .map(({ photo }) => photo);
}
export const photoFile = (folder: string, p: StreetPhoto) =>
  path.join(folder, `${p.date || "undated"}_${p.id.startsWith("commons-") ? p.id : p.id.slice(0, 8)}.jpg`);
