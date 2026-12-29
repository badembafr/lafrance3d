/**
 * How ordinary old houses are usually built, region by region: the starting point when no photo shows a wall.
 * Groups follow building habits, not administrative borders. What IGN declares wins over them, and a photo wins over everything.
 */
export interface Region {
  name: string;
  departments: string[];
  /** Colors of rendered walls. */
  plasters: string[];
  /** Colors of bare stone walls; `cut`: large sawn blocks rather than rubble. */
  stones?: { tints: string[]; cut?: boolean };
  bricks?: string[];
  /** Material of an old house when IGN says nothing. Plaster otherwise. */
  usual?: "stone" | "brick";
  /** Shutters, doors and window frames. */
  shutters: string[];
  /** Beams, where IGN declares wooden walls. */
  timber?: string[];
  /** Covering of a steep roof that is neither red nor brown on the aerial photo. */
  slate?: true;
}

const CREAMS = ["#d9cdb6", "#d3c7b4", "#dcd3c3", "#e0d8ca", "#cfc2ab"];
const WHITES = ["#e8e4da", "#e3ddd0", "#ece8df", "#dcd6c9"];
const OCHRES = ["#d9b98a", "#e0c79c", "#cfa678", "#e3cfae", "#d6ad84", "#dcc09a"];
const BLOND = ["#d6c6a0", "#cdbb95", "#dccfae"];
const GRANITES = ["#9a958b", "#8f8b84", "#a59d8e", "#87837c"];
const RED_BRICKS = ["#9a4a37", "#8d4433", "#a65440", "#7f3f31"];
const PINK_BRICKS = ["#b8735a", "#c08066", "#ad6950"];
const OAK = ["#4a382d", "#3f3028", "#574436"];

export const REGIONS: Region[] = [
  {
    name: "Paris and its suburbs",
    departments: ["75", "77", "78", "91", "92", "93", "94", "95"],
    plasters: ["#d9cdb6", "#d3c7b4", "#dcd3c3", "#cfc2ab", "#e0d8ca", "#c9bca6", "#d8c6ae", "#cbc4b8"],
    bricks: ["#b8694f", "#c98a68", "#a85a42", "#cfae84", "#b97a5e", "#c4745a", "#d9cdb4", "#a9705a"],
    shutters: ["#e9e6de", "#8d9a94", "#6f7f86", "#b7ab98", "#7c5b48", "#54665c"],
  },
  {
    name: "North",
    departments: ["02", "59", "60", "62", "80"],
    plasters: WHITES,
    bricks: RED_BRICKS,
    usual: "brick",
    shutters: ["#f0eee8", "#e9e6de", "#4f6b5a", "#54667a"],
  },
  {
    name: "Normandy",
    departments: ["14", "27", "50", "61", "76"],
    plasters: CREAMS,
    stones: { tints: ["#cdbf9f", "#b9ad96", "#a39c8d"] },
    bricks: ["#9a5a45", "#8d5140", "#a5654f"],
    shutters: ["#f0eee8", "#d8d8d2", "#7d8f94", "#6a4a38"],
    timber: OAK,
    slate: true,
  },
  {
    name: "Brittany",
    departments: ["22", "29", "35", "56"],
    plasters: WHITES,
    stones: { tints: GRANITES },
    usual: "stone",
    shutters: ["#4f7391", "#6d8ea6", "#f0eee8", "#8a9aa0", "#3f5a6b"],
    timber: ["#7a3b30", "#4c372b", "#5b6d63"],
    slate: true,
  },
  {
    name: "Loire",
    departments: ["18", "28", "36", "37", "41", "44", "45", "49", "53", "72"],
    plasters: CREAMS,
    stones: { tints: ["#e2d8bf", "#dacfb4", "#d3c7ab"], cut: true },
    shutters: ["#f0eee8", "#dcdcd4", "#a9b3b0", "#8d9a94"],
    timber: OAK,
    slate: true,
  },
  {
    name: "Atlantic coast",
    departments: ["16", "17", "79", "85", "86"],
    plasters: WHITES,
    stones: { tints: BLOND },
    shutters: ["#5f8f7a", "#6fa0b5", "#a8b8b0", "#f0eee8", "#4f7a68"],
  },
  {
    name: "Bordeaux and Périgord",
    departments: ["24", "33", "46", "47"],
    plasters: CREAMS,
    stones: { tints: BLOND, cut: true },
    usual: "stone",
    shutters: ["#f0eee8", "#b9b3a4", "#7a3b34", "#8d9a94"],
    timber: OAK,
  },
  {
    name: "Toulouse",
    departments: ["31", "32", "81", "82"],
    plasters: ["#e3cfae", "#dcc3a2", "#e6d8bf"],
    stones: { tints: BLOND },
    bricks: PINK_BRICKS,
    usual: "brick",
    shutters: ["#8fa9b8", "#a9b7a8", "#b9ab98", "#7a94a6"],
    timber: OAK,
  },
  {
    name: "Basque country and Landes",
    departments: ["40", "64"],
    plasters: ["#f0ede5", "#ebe7dd", "#f3f0ea"],
    stones: { tints: ["#b5a78f", "#a89b86"] },
    shutters: ["#8a2f2a", "#7a2a26", "#2f5a45", "#8a2f2a"],
    timber: ["#8a2f2a", "#7a2a26", "#2f5a45"],
  },
  {
    name: "Pyrenees",
    departments: ["09", "65"],
    plasters: CREAMS,
    stones: { tints: ["#9d978b", "#8c877d", "#aaa294"] },
    usual: "stone",
    shutters: ["#6b4c38", "#7c5b48", "#8d9a94"],
    slate: true,
  },
  {
    name: "Provence and Languedoc",
    departments: ["04", "06", "11", "13", "30", "34", "66", "83", "84"],
    plasters: OCHRES,
    stones: { tints: ["#cdbb98", "#c2b18f", "#d6c7a6"] },
    shutters: ["#8fa3b8", "#9a93b5", "#7f9a7f", "#a3b5a0", "#6d8a94", "#8a5a44"],
  },
  {
    name: "Corsica",
    departments: ["2A", "2B"],
    plasters: ["#d9b98a", "#e0c79c", "#d8a98c", "#dcd0ba"],
    stones: { tints: ["#a89a85", "#958a79", "#8a8378"] },
    usual: "stone",
    shutters: ["#4f6b5a", "#5f7a68", "#8a9a8a", "#7c5b48"],
  },
  {
    name: "Lyon and the Rhône valley",
    departments: ["01", "07", "26", "38", "42", "69"],
    plasters: ["#d9c19a", "#e0cdab", "#cfae88", "#dcd0ba", "#d3b592"],
    stones: { tints: ["#cda768", "#c2a272", "#b7a688"] },
    shutters: ["#8d9a94", "#7c5b48", "#a9a08f", "#6f7f86"],
  },
  {
    name: "Alps",
    departments: ["05", "73", "74"],
    plasters: CREAMS,
    stones: { tints: ["#9d978b", "#8c877d", "#aaa294"] },
    shutters: ["#6b4630", "#7a5238", "#54665c", "#5a3d2b"],
  },
  {
    name: "Massif central",
    departments: ["03", "12", "15", "19", "23", "43", "48", "63", "87"],
    plasters: CREAMS,
    stones: { tints: ["#7f7a73", "#8f877b", "#9d9484", "#6f6b66"] },
    usual: "stone",
    shutters: ["#7c5b48", "#8d9a94", "#a9a08f", "#6b4c38"],
    slate: true,
  },
  {
    name: "Burgundy",
    departments: ["21", "58", "71", "89"],
    plasters: CREAMS,
    stones: { tints: ["#d0bf9b", "#c4b28f", "#d9caa9"] },
    usual: "stone",
    shutters: ["#a9b3b0", "#8d9a94", "#7a3b34", "#f0eee8"],
    timber: OAK,
  },
  {
    name: "Champagne and Ardennes",
    departments: ["08", "10", "51", "52"],
    plasters: CREAMS,
    stones: { tints: ["#d3c39d", "#c6ae7c", "#d9ceb4"] },
    bricks: ["#9a5a45", "#a5654f", "#8d5140"],
    shutters: ["#f0eee8", "#a9b3b0", "#7c5b48", "#8d9a94"],
    timber: OAK,
  },
  {
    name: "Lorraine",
    departments: ["54", "55", "57", "88"],
    plasters: ["#ddd0b6", "#d6c3a0", "#e0d8ca", "#cfbfa4"],
    stones: { tints: ["#d0b780", "#c9b48c"] },
    shutters: ["#7c5b48", "#8d9a94", "#4f6b5a", "#b7ab98"],
  },
  {
    name: "Alsace",
    departments: ["67", "68"],
    plasters: ["#e8dcc0", "#dcb482", "#cf9c86", "#a9b8bf", "#e6cf9a", "#ece8df"],
    stones: { tints: ["#b5846f", "#a87864"], cut: true },
    shutters: ["#4f6b5a", "#7a3b34", "#6b4c38", "#54667a"],
    timber: OAK,
  },
  {
    name: "Jura",
    departments: ["25", "39", "70", "90"],
    plasters: CREAMS,
    stones: { tints: ["#c9c0ab", "#bdb39d", "#d3cab5"] },
    shutters: ["#8d9a94", "#7c5b48", "#4f6b5a", "#b7ab98"],
  },
];

export const PARIS = REGIONS[0];
/** The region of a district, read at the start of its folder: `29-finistere/...`. */
export const regionOf = (zone: string): Region => {
  const department = zone.split(/[-/]/)[0].toUpperCase();
  return REGIONS.find((r) => r.departments.includes(department)) ?? PARIS;
};
