/**
 * How far a district has been detailed, computed wall by wall from its files: nobody types a percentage.
 * Used by the report, which writes it down, and by the checks, which compute it again.
 */
type P = [number, number];
interface Facade {
  bat: string;
  /** Ends of the wall, on the map. */
  a: P;
  b: P;
  length: number;
  /** Seen on a free photo: "good", "partial" or "none". */
  state: string;
}
interface Building {
  id: string;
  polys: P[][][];
  height: number | null;
  lidar: { median: number } | null;
}
export interface Detailed {
  origin: { x: number; y: number };
  roads: { name: string | null; pts: P[] }[];
  facades: Facade[];
  buildings: Building[];
  osm: { pts: P[]; tags: Record<string, string> }[];
}
/** What zones/<id>/facades.json says about a building. */
interface Survey {
  wall?: string;
  /** Windows and balconies of the sides that face this compass heading. `assumed`: copied from another side, never seen. */
  compositions?: { heading: number; length?: number; assumed?: boolean }[];
  photos?: { a: P; b: P }[];
}
export type Surveys = Record<string, Survey | string>;

/** How true a wall is. */
export const LEVELS = { volume: 20, roof: 35, colors: 60, windows: 85, photo: 95 };
/** How far it is worth going: very far for what people come to see, not far for an ordinary wall. */
export const GOALS = { landmark: 95, public: 70, shops: 60, street: 45 };
/** Under this, a monument is not published: see docs/quality.md. */
export const LANDMARK_MINIMUM = LEVELS.windows;

const LANDMARK = (t: Record<string, string>) =>
  t.historic !== undefined ||
  /museum|attraction/.test(t.tourism ?? "") ||
  /church|cathedral|basilica|chapel|castle|palace|stadium/.test(t.building ?? "") ||
  t.amenity === "townhall";
const PUBLIC = (t: Record<string, string>) =>
  /school|college|university|library|theatre|place_of_worship|hospital|marketplace|public_building/.test(t.amenity ?? "");

const middle = ({ a, b }: { a: P; b: P }): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const inside = ([x, y]: P, ring: P[]) => {
  let yes = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    if (ring[i][1] > y !== ring[j][1] > y && x < ((ring[j][0] - ring[i][0]) * (y - ring[i][1])) / (ring[j][1] - ring[i][1]) + ring[i][0]) yes = !yes;
  return yes;
};

/** What is known about one wall, from what is in the files. */
function levelOf(f: Facade, building: Building | undefined, survey: Survey | string | undefined, origin: { x: number; y: number }) {
  const measured = building?.lidar ? LEVELS.roof : LEVELS.volume;
  if (!survey || typeof survey === "string") return measured;
  const [x, y] = middle(f);
  const photographed = survey.photos?.some((p) => {
    const [px, pz] = middle(p);
    return Math.hypot(origin.x + px - x, origin.y - pz - y) < 3;
  });
  if (photographed) return LEVELS.photo;
  // Same rule as the game, in src/world/buildings/buildings.ts.
  const heading = Math.atan2(f.b[1] - f.a[1], f.a[0] - f.b[0]);
  const drawn = survey.compositions?.some(
    (c) => !c.assumed && Math.cos(heading - (c.heading * Math.PI) / 180) > 0.94 && (!c.length || Math.abs(c.length - f.length) < 1.5),
  );
  return drawn ? LEVELS.windows : survey.wall ? LEVELS.colors : measured;
}

export interface Line {
  place: string;
  meters: number;
  done: number;
  goal: number;
}
/** One building to improve. */
export interface Task {
  building: string;
  where: string;
  meters: number;
  height: number | null;
  /** Level it has, and the next one worth reaching. */
  from: number;
  to: number;
  /** What the whole district gains, in percent of what is worth doing. */
  gain: number;
  photo: boolean;
}

export function progressOf(zone: Detailed, surveys: Surveys) {
  const buildings = new Map(zone.buildings.map((b) => [b.id, b]));
  /** Named streets, the closest first. */
  const streetsNear = ([x, y]: P) => {
    const near = new Map<string, number>();
    for (const r of zone.roads)
      if (r.name) for (const [px, py] of r.pts) near.set(r.name, Math.min(near.get(r.name) ?? Number.POSITIVE_INFINITY, Math.hypot(px - x, py - y)));
    return [...near].sort((a, b) => a[1] - b[1]).map(([name]) => name);
  };
  const buildingAt = (p: P) => zone.buildings.find((b) => b.polys.some((poly) => inside(p, poly[0])))?.id;

  /** Monuments and public buildings count on their own, the other walls with their street. */
  const places = new Map<string, { place: string; goal: number }>();
  for (const { tags, pts } of zone.osm) {
    const goal = LANDMARK(tags) ? GOALS.landmark : PUBLIC(tags) ? GOALS.public : 0;
    if (!goal || !pts.length || !tags.name) continue;
    const building = buildingAt([pts.reduce((t, p) => t + p[0], 0) / pts.length, pts.reduce((t, p) => t + p[1], 0) / pts.length]);
    if (building && !((places.get(building)?.goal ?? 0) >= goal)) places.set(building, { place: tags.name, goal });
  }
  const shops = zone.osm.filter((o) => o.tags.shop && o.pts.length).map((o) => streetsNear(o.pts[0])[0]);
  const walls = zone.facades.map((f) => {
    const [street = "unnamed street", crossing] = streetsNear(middle(f));
    const own = places.get(f.bat);
    const goal = own?.goal ?? (shops.filter((s) => s === street).length > 1 ? GOALS.shops : GOALS.street);
    return { f, place: own?.place ?? street, street, crossing, goal, level: levelOf(f, buildings.get(f.bat), surveys[f.bat], zone.origin) };
  });
  const whole = walls.reduce((t, w) => t + w.f.length, 0) || 1;
  /** Part of what is worth doing that is done, in percent. */
  const share = (level: number, goal: number) => Math.min(100, (100 * level) / goal);

  const byPlace = new Map<string, Line>();
  const byBuilding = new Map<string, Task>();
  for (const { f, place, street, crossing, goal, level } of walls) {
    const line = byPlace.get(place) ?? { place, meters: 0, done: 0, goal };
    line.done = (line.done * line.meters + level * f.length) / (line.meters + f.length);
    line.meters += f.length;
    byPlace.set(place, line);
    if (level >= goal) continue;
    const to = Object.values(LEVELS).find((l) => l >= goal)!;
    const task = byBuilding.get(f.bat) ?? {
      building: f.bat,
      where: place === street ? `${street}${crossing ? `, near ${crossing}` : ""}` : `${place}, ${street}`,
      meters: 0,
      height: buildings.get(f.bat)?.lidar?.median ?? buildings.get(f.bat)?.height ?? null,
      from: level,
      to,
      gain: 0,
      photo: false,
    };
    task.meters += f.length;
    task.from = Math.min(task.from, level);
    task.gain += ((share(to, goal) - share(level, goal)) * f.length) / whole;
    task.photo ||= f.state !== "none";
    byBuilding.set(f.bat, task);
  }
  /** Level of each building: the average of its street walls. */
  const levels = new Map<string, number>();
  const measured = new Map<string, number>();
  for (const { f, level } of walls) {
    const before = measured.get(f.bat) ?? 0;
    levels.set(f.bat, ((levels.get(f.bat) ?? 0) * before + level * f.length) / (before + f.length));
    measured.set(f.bat, before + f.length);
  }
  const urgent = (goal: number, done: number) => (goal === GOALS.landmark && done < goal ? 1 : 0);
  const missing = (l: Line) => Math.max(0, l.goal - l.done) * l.meters;
  return {
    levels,
    lines: [...byPlace.values()].sort((a, b) => urgent(b.goal, b.done) - urgent(a.goal, a.done) || missing(b) - missing(a) || b.meters - a.meters),
    tasks: [...byBuilding.values()].sort((a, b) => Number(b.to === LEVELS.photo) - Number(a.to === LEVELS.photo) || b.gain - a.gain),
    done: Math.round(walls.reduce((t, w) => t + w.level * w.f.length, 0) / whole),
    toGoal: Math.round(walls.reduce((t, w) => t + share(w.level, w.goal) * w.f.length, 0) / whole),
  };
}
