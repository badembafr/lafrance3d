import { ALLOWED_SIDES, OFF_GRID } from "../zone/config.ts";
import { slugify, ZONE_ID } from "../zone/naming.ts";
import { type Detailed, GOALS, LANDMARK_MINIMUM, progressOf, type Surveys } from "../zone/progress.ts";
import { districtList, progressPage } from "../zone/progress-page.ts";
import { discreetIn, refusedIn } from "../zone/sensitive.ts";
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
}

function checkRecord(z: Zone, id: string): string[] {
  const { xmin, ymin, xmax, ymax } = z.bounds;
  const side = xmax - xmin;
  const town = /^(.+) \((\w{2,3})\)$/.exec(z.place);
  const onGrid = ALLOWED_SIDES.includes(side) && ymax - ymin === side && xmin % side === 0 && ymin % side === 0;
  return [
    z.id !== id && `the id "${z.id}" does not match the folder`,
    !ZONE_ID.test(id) && "expected folder: department/town/district, as chosen by npm run district",
    !(town && id.startsWith(`${town[2].toLowerCase()}-`) && id.split("/")[1] === slugify(town[1])) &&
      `the folder does not match the place "${z.place}": expected "Town (department)", as written by npm run district`,
    !onGrid && !OFF_GRID.has(id) && "bounds off the national grid: run district:download again, without editing them",
    ...refusedIn(z.osm).map((what) => `sensitive place, never rebuilt: ${what} (docs/sensitive-places.md)`),
    ...discreetIn(z.osm).map((what) => `shown with its name or purpose: ${what} (docs/sensitive-places.md)`),
    !z.credits.some((c) => /IGN|BD TOPO/.test(c.source)) && "IGN credit missing",
    !z.credits.some((c) => /OpenStreetMap/.test(c.source)) && "OpenStreetMap credit missing",
  ].filter((m): m is string => Boolean(m));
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
    const record: Zone = JSON.parse(factSheet.bytes.toString("utf8"));
    for (const message of checkRecord(record, id)) defects.push({ filePath: factSheet.filePath, message });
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
    if ((JSON.parse(survey("surroundings")) as { open?: boolean }).open)
      defects.push({
        filePath: `zones/${id}/surroundings.json`,
        message: "surroundings are not beautiful enough from the street: keep them closed (docs/quality.md)",
      });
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
