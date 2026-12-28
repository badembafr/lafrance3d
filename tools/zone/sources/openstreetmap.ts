import { HOSTS } from "../config.ts";
import { type Bounds, boundsWGS, type P, toL93 } from "../geo.ts";
import { downloadJSON } from "./cache.ts";

/** Only these keys are kept: no address, no phone number, no person's name, no operator. */
const KEYS = new Set([
  "shop",
  "amenity",
  "highway",
  "crossing",
  "crossing:markings",
  "public_transport",
  "railway",
  "natural",
  "leaf_type",
  "height",
  "building:levels",
  "building:colour",
  "building:material",
  "roof:shape",
  "roof:colour",
  "barrier",
  "bicycle_parking",
  "capacity",
  "cycleway",
  "cycleway:left",
  "cycleway:right",
  "cycleway:both",
  "oneway",
  "lanes",
  "width",
  "surface",
  "maxspeed",
  "name",
  "ref",
  "tourism",
  "historic",
  "kerb",
  "tactile_paving",
  "lit",
  "backrest",
  "material",
  "colour",
  "advertising",
  "recycling_type",
  "indoor",
  // Only to recognize sensitive places: see ../sensitive.ts.
  "landuse",
  "military",
  "government",
  "office",
  "power",
  "substation",
  "plant:source",
  "generator:source",
  "industrial",
  "hazard",
  "man_made",
  "telecom",
  "aeroway",
  "building",
  "social_facility",
]);
/** The name of a medical practice is often a person's name. */
const PERSONAL_NAME = /doctors|dentist|clinic|social/;

type Outline = ({ lon: number; lat: number } | null)[];
interface Element {
  type: "node" | "way" | "relation";
  id: number;
  lon: number;
  lat: number;
  geometry?: Outline;
  members?: { geometry?: Outline }[];
  tags?: Record<string, string>;
}

export async function osm(e: Bounds) {
  const b = boundsWGS(e);
  const frame = [b.south, b.west, b.north, b.east].map((v) => v.toFixed(6)).join(",");
  const query = `[out:json][timeout:90][bbox:${frame}];(
node[shop];node[amenity];node[highway];node[barrier];node[public_transport];node[natural=tree];node[railway];node[advertising];node[tourism];
nwr[military];nwr[landuse=military];nwr[government];nwr[office=diplomatic];nwr[power~"plant|substation"];nwr["plant:source"];nwr["generator:source"=nuclear];nwr[industrial];nwr[hazard];nwr[man_made~"water_works|reservoir_covered"];nwr[telecom];nwr[aeroway=aerodrome];nwr[amenity=prison];
way[highway];way[building];way[shop];way[amenity];way[barrier];way[railway];way[natural];way[leisure];way[landuse=grass];
);out body geom;`;
  const failures: string[] = [];
  for (const server of HOSTS.overpass) {
    const r = await downloadJSON(server, "osm", `data=${encodeURIComponent(query)}`).catch((e: Error) => failures.push(e.message));
    if (typeof r !== "number") return (r.elements as Element[]).map(read).filter((o) => o.pts.length);
  }
  throw new Error(failures.join("; "));
}

function read(el: Element) {
  const tags: Record<string, string> = {};
  for (const [key, value] of Object.entries(el.tags ?? {})) if (KEYS.has(key)) tags[key] = String(value);
  if (PERSONAL_NAME.test(el.tags?.amenity ?? "")) delete tags.name;
  const outline = el.geometry ?? (el.members ?? []).flatMap((m) => m.geometry ?? []);
  const pts: P[] = el.type === "node" ? [toL93(el.lon, el.lat)] : outline.flatMap((g) => (g ? [toL93(g.lon, g.lat)] : []));
  return { id: `${el.type}/${el.id}`, pts, tags };
}
