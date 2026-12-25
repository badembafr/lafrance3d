import type { P } from "./geo.ts";

/** "Place de l'Église" becomes "place-de-l-eglise". */
export const slugify = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);

export interface Town {
  town: string;
  /** "93", "2A". */
  department: string;
  departmentName: string;
}

const PART = "[a-z0-9]+(?:-[a-z0-9]+)*";
/** Department, town, district. */
export const ZONE_ID = new RegExp(`^(?:\\d\\d|2[ab])-${PART}/${PART}/${PART}$`);

/**
 * Folder and address of a district, always chosen here and never typed by hand: "93-seine-saint-denis/saint-denis/canal".
 * The town is not repeated in the last part: "Canal Saint-Denis", in Saint-Denis, is just "canal".
 */
export function zoneId({ town, department, departmentName }: Town, name: string) {
  const [folder, own] = [slugify(town), slugify(name)];
  const short = `-${own}-`.replace(`-${folder}-`, "-").replace(/^-+|(-(a|d|de|des|du|en|la|le|les))*-+$/g, "");
  return `${department.toLowerCase()}-${slugify(departmentName)}/${folder}/${short || own}`;
}

type Tags = Record<string, string>;
/** What people name a place after, the most telling first. */
const SIGHTS: ((t: Tags) => boolean)[] = [
  (t) => Boolean(t.historic) || /museum|attraction/.test(t.tourism ?? ""),
  (t) => t.railway === "station" || t.public_transport === "station",
  (t) => /townhall|theatre|marketplace/.test(t.amenity ?? ""),
];
const SQUARE = /^(place|parvis|esplanade|square|cours|quai|port)\b/i;

/** Name of a district nobody named: its monument, its station, its main square, or else its longest street. */
export function suggestName(objects: { tags: Tags; pts: P[] }[], roads: { name: string | null; pts: P[] }[], inside: (p: P) => boolean) {
  for (const sight of SIGHTS) {
    const found = objects.find((o) => o.tags.name && sight(o.tags) && o.pts.some(inside));
    if (found) return found.tags.name;
  }
  const weights = new Map<string, number>();
  for (const { name, pts } of roads)
    if (name) {
      const length = pts.slice(1).reduce((t, p, i) => t + (inside(p) ? Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]) : 0), 0);
      weights.set(name, (weights.get(name) ?? 0) + length * (SQUARE.test(name) ? 3 : 1));
    }
  return [...weights].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
