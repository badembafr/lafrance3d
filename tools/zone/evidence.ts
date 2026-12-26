import { dist, inPolygon, type P } from "./geo.ts";
import type { Survey } from "./style.ts";

/** Where the look of a wall comes from, the surest first. A program looks everywhere before anyone, human or AI, is allowed to guess. */
export const PROOFS = ["seen", "mapped", "declared", "neighbor", "assumed"] as const;
export type Proof = (typeof PROOFS)[number];

interface Building {
  id: string;
  polys: P[][][];
  walls?: string | null;
  year?: number | null;
  height?: number | null;
}
interface Mapped {
  pts: P[];
  tags: Record<string, string>;
}

/** Colors that mappers write in words, as a real wall shows them: nobody paints a house in pure "yellow". */
const WORDS: Record<string, string> = {
  white: "#e8e4da",
  beige: "#d9ccb4",
  cream: "#e2d8bf",
  lightyellow: "#e3d9b8",
  yellow: "#dcc48c",
  orange: "#cf9a6c",
  pink: "#d9b3a4",
  red: "#9a4a37",
  maroon: "#7f4034",
  brown: "#85604a",
  tan: "#cdb38f",
  grey: "#a9a59c",
  gray: "#a9a59c",
  lightgrey: "#c9c5bc",
  lightgray: "#c9c5bc",
  darkgrey: "#7f7c76",
  darkgray: "#7f7c76",
};
const MATERIALS: [RegExp, string][] = [
  [/brick/, "brick"],
  [/timber/, "timber"],
  [/granite|rubble/, "rubble"],
  [/stone/, "blocks"],
  [/plaster|stucco|render/, "plaster"],
];
/** Colors typed on a map are flat and bright: daylight, dust and age bring them back towards the tint of a street. */
const weathered = (hex: string) =>
  `#${[1, 3, 5]
    .map((i) =>
      Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.5 + [0xcf, 0xc6, 0xb6][(i - 1) / 2] * 0.5)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

export function mappedSurvey(tags: Record<string, string>): Survey | null {
  const said = (tags["building:colour"] ?? "").trim().toLowerCase();
  const wall = /^#[0-9a-f]{6}$/.test(said) ? weathered(said) : WORDS[said.replace(/[ _-]/g, "")];
  const material = MATERIALS.find(([r]) => r.test(tags["building:material"] ?? ""))?.[1];
  if (!wall && !material) return null;
  // Without a material, the color must not turn a painted wall into brick, except for the reds and browns of bricks.
  const guess = wall && !/^(red|maroon|brown)$/.test(said) ? "plaster" : undefined;
  return { ...(wall && { wall }), ...((material ?? guess) && { materialMap: material ?? guess }), note: "OpenStreetMap" };
}

const center = (pts: P[]): P => [pts.reduce((t, p) => t + p[0], 0) / pts.length, pts.reduce((t, p) => t + p[1], 0) / pts.length];
const NEAR = 30;

/** Everything known about each building before a guess: a survey, then the map, then its record, then the record of the closest similar neighbor. */
export function evidence(buildings: Building[], osm: Mapped[], surveys: Record<string, Survey>) {
  const mapped = new Map<string, Survey>();
  for (const { pts, tags } of osm) {
    if (!tags.building || !pts.length) continue;
    const found = mappedSurvey(tags);
    if (!found) continue;
    const c = center(pts);
    const building = buildings.find((b) => b.polys.some((q) => inPolygon(c, q)));
    if (building) mapped.set(building.id, found);
  }
  const known = (b: Building) => Boolean(b.walls && !/^[09]/.test(b.walls));
  const places = buildings.map((b) => ({ b, c: center(b.polys[0][0]) }));
  return new Map(
    places.map(({ b, c }) => {
      const seen = surveys[b.id];
      // Someone who looked at the wall knows better than a color typed on a map.
      const looked = seen?.wall || seen?.recipe;
      const survey = looked || !mapped.has(b.id) ? seen : { ...mapped.get(b.id), ...seen };
      let walls = b.walls ?? null;
      let proof: Proof = looked ? "seen" : mapped.has(b.id) ? "mapped" : known(b) ? "declared" : "assumed";
      if (proof === "assumed") {
        const alike = places
          .filter((o) => o.b !== b && known(o.b) && dist(o.c, c) < NEAR)
          .filter((o) => Math.abs((o.b.height ?? 0) - (b.height ?? 0)) < 3 && (!b.year || !o.b.year || Math.abs(o.b.year - b.year) < 25))
          .sort((o, q) => dist(o.c, c) - dist(q.c, c))[0];
        if (alike) [walls, proof] = [alike.b.walls!, "neighbor"];
      }
      return [b.id, { survey, walls, proof }] as const;
    }),
  );
}

/** Share of the street fronts that rests on each proof, in percent. */
export function proofShares(facades: { bat: string; length: number }[], found: ReturnType<typeof evidence>) {
  const meters = Object.fromEntries(PROOFS.map((p) => [p, 0])) as Record<Proof, number>;
  for (const f of facades) meters[found.get(f.bat)?.proof ?? "assumed"] += f.length;
  const whole = facades.reduce((t, f) => t + f.length, 0) || 1;
  return PROOFS.map((proof) => ({ proof, percent: Math.round((100 * meters[proof]) / whole) }));
}
