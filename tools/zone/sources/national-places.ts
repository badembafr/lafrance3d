import type { Bounds } from "../geo.ts";
import { wfs } from "./ign.ts";

/** What the national map calls a place, and how OpenStreetMap would say it. */
const WORDS: [RegExp, Record<string, string>][] = [
  [/militaire/i, { landuse: "military" }],
  [/pénitentiaire/i, { amenity: "prison" }],
  [/centrale électrique/i, { power: "plant" }],
  [/production d'eau potable|station de pompage/i, { man_made: "water_works" }],
  [/gendarmerie|police/i, { amenity: "police" }],
  [/palais de justice/i, { amenity: "courthouse" }],
  [/ambassade|consulat/i, { office: "diplomatic" }],
];

/** Sensitive places of the national map, in the words of OpenStreetMap: both maps follow the rules of `../sensitive.ts`, and each one may know what the other misses. */
export async function nationalPlaces(e: Bounds): Promise<{ tags: Record<string, string> }[]> {
  const [places, power, airfields] = await Promise.all(
    ["zone_d_activite_ou_d_interet", "poste_de_transformation", "aerodrome"].map((layer) => wfs(`BDTOPO_V3:${layer}`, e)),
  );
  return [
    ...places.flatMap(({ properties: q }) => {
      const words = WORDS.find(([said]) => said.test(`${q.nature} ${q.nature_detaillee ?? ""}`))?.[1];
      return words ? [{ tags: words }] : [];
    }),
    ...power.map(() => ({ tags: { power: "substation", substation: "transmission" } })),
    ...airfields.map(() => ({ tags: { aeroway: "aerodrome" } })),
  ];
}
