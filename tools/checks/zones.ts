import { inScene, type MapZone } from "../../src/data/zone.ts";
import type { Structures } from "../../src/world/structures.ts";
import { ALLOWED_SIDES, OFF_GRID } from "../zone/config.ts";
import type { P } from "../zone/geo.ts";
import { slugify, ZONE_ID } from "../zone/naming.ts";
import { type Detailed, GOALS, LANDMARK_MINIMUM, progressOf, type Surveys } from "../zone/progress.ts";
import { districtList, progressPage } from "../zone/progress-page.ts";
import { shopBehind, shopsIn } from "../zone/proof.ts";
import { offRoad, FILE as ROAD, readRoad } from "../zone/road.ts";
import { discreetIn, refusedIn } from "../zone/sensitive.ts";
import { touching } from "../zone/zone-index.ts";
import type { Check, Defect, RepoFile } from "./common.ts";

const FILES = ["zone.json", "city.json", "trees.json", "volumes.json", "ortho.webp", "ground.webp", "lighting-day.webp", "lighting-night.webp"];
const MB = 1e6;
const LIMITS = { file: 5 * MB, district: 12 * MB, repo: 800 * MB };

interface Zone extends Detailed {
  id: string;
  name: string;
  place: string;
  bounds: { xmin: number; ymin: number; xmax: number; ymax: number };
  credits: { source: string }[];
  origin: { x: number; y: number };
  /** The first district of the chain this one belongs to. */
  chain?: string;
  /** Prepared without OpenStreetMap. */
  draft?: boolean;
}

/** A district cut along real streets is only right when it touches another one of its chain. */
function offChain(z: Zone, all: Zone[]): string | false {
  if (!z.chain) return "bounds off the national grid: run district:download again, without editing them";
  const others = all.filter((o) => o.id !== z.id && (o.id === z.chain || o.chain === z.chain));
  if (!others.length) return `no other district in its chain "${z.chain}"`;
  if (others.some((o) => o.origin.x !== z.origin.x || o.origin.y !== z.origin.y)) return "the districts of a chain share one origin";
  if (!others.some((o) => touching(z.bounds, o.bounds))) return "touches no other district of its chain";
  return [z.bounds.xmin, z.bounds.ymin, z.bounds.xmax, z.bounds.ymax].some((v) => v % 5) && "the sides of a district are multiples of 5 m";
}

function checkRecord(z: Zone, id: string, all: Zone[]): string[] {
  const { xmin, ymin, xmax, ymax } = z.bounds;
  const side = xmax - xmin;
  const town = /^(.+) \((\w{2,3})\)$/.exec(z.place);
  const onGrid = ALLOWED_SIDES.includes(side) && ymax - ymin === side && xmin % side === 0 && ymin % side === 0;
  return [
    z.id !== id && `the id "${z.id}" does not match the folder`,
    !ZONE_ID.test(id) && "expected folder: department/town/district, as chosen by npm run district",
    !(town && id.startsWith(`${town[2].toLowerCase()}-`) && id.split("/")[1] === slugify(town[1])) &&
      `the folder does not match the place "${z.place}": expected "Town (department)", as written by npm run district`,
    !onGrid && !OFF_GRID.has(id) && offChain(z, all),
    z.draft && "draft without OpenStreetMap: nothing tells whether it holds a sensitive place (docs/access.md)",
    ...refusedIn(z.osm).map((what) => `sensitive place, never rebuilt: ${what} (docs/sensitive-places.md)`),
    ...discreetIn(z.osm).map((what) => `shown with its name or purpose: ${what} (docs/sensitive-places.md)`),
    !z.credits.some((c) => /IGN|BD TOPO/.test(c.source)) && "IGN credit missing",
    !z.credits.some((c) => /OpenStreetMap/.test(c.source)) && "OpenStreetMap credit missing",
  ].filter((m): m is string => Boolean(m));
}

/** A fence as close to a window as this closes the shop; farther, it may be the one of a yard or of a terrace. */
const SHOP_FRONT = 4;
/** Walls, fences and gates that a player would find in front of a shop. */
function closedShops(record: MapZone, city: { panels: number[][]; lowWalls?: number[][]; structures?: Structures }): string[] {
  const { walls = [], grilles = [], gates = [], shops = [] } = city.structures ?? {};
  const lines: [P, P][] = [
    ...(city.lowWalls ?? []).map(([x0, z0, x1, z1]): [P, P] => [
      [x0, z0],
      [x1, z1],
    ]),
    ...[...walls.filter((w) => w.h > 0.5 || w.wireFence), ...grilles].flatMap(({ pts }) => pts.slice(1).map((b, i): [P, P] => [pts[i], b])),
    ...gates.map((g): [P, P] => [g.de, g.a]),
  ];
  const open = shopsIn(inScene(record), city.panels, shops);
  return lines.flatMap(([a, b]) => {
    const shop = shopBehind(a, b, open, SHOP_FRONT);
    return shop
      ? [
          `a wall or a fence closes the shop "${shop.sign.name}", from ${a.join(",")} to ${b.join(",")}: look at the place, then correct structures.json`,
        ]
      : [];
  });
}

/** Every district is complete, in its place, credited, and light enough for a phone. */
export const zones: Check = (files) => {
  const defects: Defect[] = [];
  const by = new Map<string, RepoFile[]>();
  const squares = new Map<string, Zone["bounds"]>();
  let total = 0;
  for (const f of files) {
    total += f.bytes.length;
    if (f.bytes.length > LIMITS.file)
      defects.push({ filePath: f.filePath, message: `file of ${(f.bytes.length / MB).toFixed(1)} MB, limit ${LIMITS.file / MB} MB` });
    const id = /^public\/zones\/(.+)\/[^/]+$/.exec(f.filePath)?.[1];
    if (id) by.set(id, [...(by.get(id) ?? []), f]);
  }
  if (total > LIMITS.repo) defects.push({ filePath: ".", message: `repository of ${Math.round(total / MB)} MB, limit ${LIMITS.repo / MB} MB` });

  const index = files.find((f) => f.filePath === "public/zones/index.json");
  const listed = new Set(index ? (JSON.parse(index.bytes.toString("utf8")) as { id: string }[]).map((z) => z.id) : []);
  const districts: Parameters<typeof districtList>[0] = [];
  /** Percentages are computed again here: a page written by hand or out of date is refused. */
  const current = (filePath: string, expected: string) => {
    if (files.find((f) => f.filePath === filePath)?.bytes.toString("utf8") !== expected)
      defects.push({ filePath, message: "out of date: run npm run report" });
  };
  const records = [...by.values()].flat().filter((f) => /zone\.json$/.test(f.filePath));
  const all = records.map((f): Zone => JSON.parse(f.bytes.toString("utf8")));
  const plan = files.find((f) => f.filePath === ROAD);
  const road = plan && readRoad(plan.bytes.toString("utf8"));
  for (const [id, list] of [...by].sort(([a], [b]) => a.localeCompare(b))) {
    const path = `public/zones/${id}/`;
    for (const name of FILES)
      if (!list.some((f) => f.filePath === path + name)) defects.push({ filePath: path + name, message: "file missing: run district:build again" });
    const weight = list.reduce((t, f) => t + f.bytes.length, 0);
    if (weight > LIMITS.district)
      defects.push({ filePath: path, message: `district of ${(weight / MB).toFixed(1)} MB, limit ${LIMITS.district / MB} MB` });
    if (!listed.has(id)) defects.push({ filePath: "public/zones/index.json", message: `"${id}" is not listed: run district:build again` });
    if (!files.some((f) => f.filePath === `zones/${id}/FIDELITY.md`))
      defects.push({ filePath: `zones/${id}/FIDELITY.md`, message: "say what is measured, deduced or invented (see docs/add-a-district.md)" });
    const factSheet = list.find((f) => f.filePath === `${path}zone.json`);
    if (!factSheet) continue;
    const record = all[records.indexOf(factSheet)];
    for (const message of [...checkRecord(record, id, all), road && offRoad(road, record)])
      if (message) defects.push({ filePath: factSheet.filePath, message });
    const survey = (name: string) => files.find((f) => f.filePath === `zones/${id}/${name}.json`)?.bytes.toString("utf8") ?? "{}";
    const surveys: Surveys = JSON.parse(survey("facades"));
    districts.push({ id, name: record.name, place: record.place, zone: record, surveys });
    current(`zones/${id}/PROGRESS.md`, progressPage(record, surveys));
    for (const l of progressOf(record, surveys).lines)
      if (l.goal === GOALS.landmark && l.done < LANDMARK_MINIMUM)
        defects.push({
          filePath: factSheet.filePath,
          message: `${l.place}: a monument must be very detailed, ${Math.round(l.done)}% out of ${LANDMARK_MINIMUM}% (docs/quality.md)`,
        });
    const city = list.find((f) => f.filePath === `${path}city.json`);
    if (city)
      for (const message of closedShops(record as unknown as MapZone, JSON.parse(city.bytes.toString("utf8"))))
        defects.push({ filePath: city.filePath, message });
    if (OFF_GRID.has(id)) continue;
    const e = record.bounds;
    for (const [other, o] of squares)
      if (o.xmin < e.xmax && o.xmax > e.xmin && o.ymin < e.ymax && o.ymax > e.ymin)
        defects.push({ filePath: factSheet.filePath, message: `rebuilds the same ground as ${other}` });
    squares.set(id, e);
  }
  current("zones/README.md", districtList(districts));
  return defects;
};
