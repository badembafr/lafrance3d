/**
 * Places that are never rebuilt, or only from the outside: see docs/sensitive-places.md.
 * They are recognized by their OpenStreetMap tags, when a district is downloaded and again before every merge.
 */
type Tags = Record<string, string>;
interface Rule {
  what: string;
  is: (t: Tags) => boolean;
}
const has = (value: string | undefined, words: RegExp) => value !== undefined && words.test(value);
/** A fort turned into a museum is a monument, not a military site. */
const visited = (t: Tags) => has(t.tourism, /museum|attraction|artwork/) || t.historic !== undefined;

/** A square that touches one of these is refused. */
export const REFUSED: Rule[] = [
  { what: "military site", is: (t) => (t.landuse === "military" || t.military !== undefined) && !visited(t) },
  { what: "defense, interior or intelligence office", is: (t) => has(t.government, /defen[cs]e|military|intelligence|security|interior/) },
  { what: "head of state or government", is: (t) => has(t.government, /presidency|president|prime_minister|cabinet/) },
  { what: "prison", is: (t) => t.amenity === "prison" || t.building === "prison" },
  { what: "nuclear site", is: (t) => has(t["plant:source"] ?? t["generator:source"], /nuclear/) || has(t.industrial, /nuclear/) },
  { what: "power plant or main substation", is: (t) => t.power === "plant" || (t.power === "substation" && has(t.substation, /transmission/)) },
  { what: "dangerous industrial site", is: (t) => t.hazard !== undefined || has(t.industrial, /refinery|explosives|chemical|gas|oil/) },
  { what: "drinking water plant", is: (t) => has(t.man_made, /^(water_works|reservoir_covered)$/) },
  { what: "telecommunication or data center", is: (t) => has(t.telecom, /exchange|data_center/) || t.building === "data_center" },
  { what: "airport or air base", is: (t) => t.aeroway === "aerodrome" },
];

/** These may appear as a plain volume seen from the street: their name and purpose are erased from the data. */
export const DISCREET: Rule[] = [
  { what: "police or gendarmerie", is: (t) => t.amenity === "police" },
  { what: "court", is: (t) => t.amenity === "courthouse" },
  { what: "embassy or consulate", is: (t) => t.office === "diplomatic" || t.amenity === "embassy" },
  { what: "railway control center", is: (t) => t.railway === "signal_box" },
  { what: "shelter", is: (t) => has(t.social_facility, /shelter/) || t.amenity === "refugee_site" },
];

export const refusedIn = (objects: { tags: Tags }[]) => [...new Set(REFUSED.filter((r) => objects.some((o) => r.is(o.tags))).map((r) => r.what))];
export const discreetIn = (objects: { tags: Tags }[]) => [...new Set(DISCREET.filter((r) => objects.some((o) => r.is(o.tags))).map((r) => r.what))];
/** Keeps the shape of a discreet place, and nothing that tells what it is. */
export const erased = <T extends { tags: Tags }>(o: T): T =>
  DISCREET.some((r) => r.is(o.tags)) ? { ...o, tags: o.tags.building ? { building: "yes" } : {} } : o;
