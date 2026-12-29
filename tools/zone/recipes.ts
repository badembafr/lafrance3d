import type { Survey } from "./style.ts";

/**
 * Usual facades of French towns, ready to use: `"recipe": "cut-stone"` in `facades.json` gives a building its material, its rhythm and its colors at once.
 * What was really observed on the building is written next to it, and always wins. Styles: see `Style` in `style.ts`.
 */
export const RECIPES: Record<string, Survey> = {
  /** Public building or barracks of the 19th century: blocks of pale limestone, tall aligned windows, a string course at each floor, no shutter. */
  "cut-stone": { style: 1, materialMap: "stone", wall: "#d9ccb4", accent: "#5f7fae", baySpan: 3.3, balconies: "" },
  /** Parisian building with ironwork, 1850 to 1914. */
  haussmann: { style: 1, materialMap: "stone", wall: "#d6cbb2", accent: "#2b2d2f", baySpan: 2.6, balconies: "" },
  /** Suburban building covered with light plaster, louvered shutters, before 1915. */
  "plaster-and-shutters": { style: 1, wall: "#d9cdb6", accent: "#7c5b48", baySpan: 2.7, balconies: "" },
  /** Plain building of the 1920s and 1930s: smooth light walls, brown window frames. */
  "smooth-plaster": { style: 2, wall: "#dcd4c4", accent: "#6e4636", baySpan: 3.1, balconies: "" },
  /** Brick building of the 1930s: concrete lintels and string courses. */
  "brick-1930": { style: 2, materialMap: "brick", wall: "#96604a", accent: "#e9e6de", baySpan: 3.15, balconies: "" },
  /** Tower or slab of the 1960s: red brick, pale floor lines, windows close to each other. */
  "brick-tower": { style: 3, materialMap: "brick", wall: "#a4553c", accent: "#d9d5cb", baySpan: 2.7, balconies: "" },
  /** Slab of the 1960s: concrete panels, square windows, no balcony. */
  "concrete-slab": { style: 3, wall: "#d8cfbe", accent: "#a9a59c", baySpan: 3, balconies: "" },
  /** The same with a loggia in the middle of each flat. */
  "slab-with-balconies": { style: 3, wall: "#d8cfbe", accent: "#8fa3a8", baySpan: 3, balconies: ".B." },
  /** School, clinic or offices of the 1960s and 1970s: bands of tall windows between thin piers, panels of one color under them. */
  "bands-of-windows": { style: 7, wall: "#e2ddd2", accent: "#7f9aa6", baySpan: 2.7, balconies: "" },
  /** Building of the 2000s: white walls, dark frames, balconies at both ends. */
  "recent-white": { style: 4, wall: "#e6e3dc", accent: "#4c5a63", baySpan: 3.4, balconies: "B..B" },
  /** House of rough millstone with brick details, around Paris, 1890 to 1930. */
  "millstone-house": { style: 5, wall: "#a18c70", accent: "#8d5a44", baySpan: 3.1 },
  /** Breton house: granite rubble, white window frames, blue shutters. */
  "granite-house": { style: 5, materialMap: "rubble", wall: "#9a958b", accent: "#4f7391", baySpan: 3.1 },
  /** Provençal house: ocher plaster and gray-blue shutters. */
  "ocher-house": { style: 5, materialMap: "plaster", wall: "#d9b98a", accent: "#8fa3b8", baySpan: 3 },
  /** Half-timbered house: plaster between oak beams (the accent). Only for a house where beams were really seen. */
  "half-timbered": { style: 1, materialMap: "timber", wall: "#e8dcc0", accent: "#4a382d", baySpan: 2.7, balconies: "" },
  /** Red brick house of the North. */
  "northern-brick": { style: 5, materialMap: "brick", wall: "#9a4a37", accent: "#f0eee8", baySpan: 2.8 },
  /** House of pale limestone blocks, Loire valley or Bordeaux. */
  "limestone-house": { style: 5, materialMap: "blocks", wall: "#dacfb4", accent: "#a9b3b0", baySpan: 3.1 },
  /** Workshop or warehouse with metal cladding. */
  warehouse: { style: 6, wall: "#b9b7b0", accent: "#4c5a63", baySpan: 4.5 },
};

/** Surveys of a district, completed by their recipes. */
export function withRecipes(surveys: Record<string, Survey>): Record<string, Survey> {
  return Object.fromEntries(
    Object.entries(surveys).map(([id, survey]) => {
      if (!survey.recipe) return [id, survey];
      const recipe = RECIPES[survey.recipe];
      if (!recipe) throw new Error(`facades.json: unknown recipe "${survey.recipe}" for ${id}. Known ones: ${Object.keys(RECIPES).join(", ")}.`);
      return [id, { ...recipe, ...survey }];
    }),
  );
}
