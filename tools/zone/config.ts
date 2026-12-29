import path from "node:path";

export const HOSTS = {
  geoplateforme: "https://data.geopf.fr",
  /** The same OpenStreetMap data from two public servers: the second one is asked when the first does not answer. */
  overpass: ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"],
  panoramax: "https://api.panoramax.xyz/api",
  commons: "https://commons.wikimedia.org/w/api.php",
};

/** Where the tool reads and writes. The environment variables serve the tests, and let you reuse an existing cache. */
export const FOLDERS = {
  /** Files read by the browser. */
  output: process.env.LAFRANCE3D_OUTPUT ?? path.resolve("public/zones"),
  /** Hand surveys and scouting photos. */
  surveys: process.env.LAFRANCE3D_SURVEYS ?? path.resolve("zones"),
  /** Raw downloads, kept out of Git. */
  cache: process.env.LAFRANCE3D_CACHE ?? path.resolve("cache"),
};

/**
 * A district is a square of the national grid, not a circle around an address: two neighboring districts touch exactly,
 * and nothing in the files tells where the person who built it started from.
 */
export const TILE_SIDE = 250;
export const ALLOWED_SIDES = [250, 500, 1000];
/** The first district was cut before the grid existed: its neighbors may overlap it. */
export const OFF_GRID = new Set(["93-seine-saint-denis/saint-denis/canal"]);

/** BD TOPO layers. `required`: without it, the district is not built. */
export const BDTOPO_LAYERS = [
  { key: "buildings", layer: "BDTOPO_V3:batiment", required: true },
  { key: "roads", layer: "BDTOPO_V3:troncon_de_route", required: true },
  { key: "water", layer: "BDTOPO_V3:surface_hydrographique", required: false },
  { key: "railways", layer: "BDTOPO_V3:troncon_de_voie_ferree", required: false },
] as const;

export const LIDAR_METADATA_LAYER = "IGNF_LIDAR-HD_METADONNEE:metadata";
export const RASTER_LAYERS = {
  dtm: "IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93",
  dsm: "IGNF_LIDAR-HD_MNS_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93",
  ortho: "HR.ORTHOIMAGERY.ORTHOPHOTOS",
  /** 5 to 10 cm a pixel instead of 20, where a city had it made: most of Greater Paris. Blank elsewhere. */
  sharp: "THR.ORTHOIMAGERY.ORTHOPHOTOS",
  /** Colors of the infrared: it shows every plant, even in the shade. */
  infrared: "ORTHOIMAGERY.ORTHOPHOTOS.IRC",
};

/** Shared bikes, in GBFS format. Add your city's network here, with its license. */
export const BIKE_NETWORKS = [
  {
    name: "Vélib' Métropole",
    departments: ["75", "77", "78", "91", "92", "93", "94", "95"],
    stations: "https://velib-metropole-opendata.smovengo.cloud/opendata/Velib_Metropole/station_information.json",
    author: "Syndicat Autolib' Vélib' Métropole",
    licence: "Licence Ouverte",
    url: "https://www.velib-metropole.fr/donnees-open-data-gbfs-du-service-velib-metropole",
  },
];
export type BikeNetwork = (typeof BIKE_NETWORKS)[number];

export const CREDITS = [
  { source: "BD TOPO, BD ORTHO, LiDAR HD", author: "IGN", licence: "Licence Ouverte 2.0", url: "https://cartes.gouv.fr" },
  { source: "OpenStreetMap", author: "contributeurs d'OpenStreetMap", licence: "ODbL 1.0", url: "https://www.openstreetmap.org/copyright" },
];
