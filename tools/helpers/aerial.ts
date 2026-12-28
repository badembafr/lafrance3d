import sharp from "sharp";
import { RASTER_LAYERS } from "../zone/config.ts";
import type { Bounds } from "../zone/geo.ts";
import { download } from "../zone/sources/cache.ts";
import { mapUrl, wfs } from "../zone/sources/ign.ts";

const TILE = 50;
const PER_METER = 20;
/** Where the sharpest photo has nothing, the service answers one flat color. */
const blank = async (picture: Buffer) => (await sharp(picture).stats()).channels.every((c) => c.stdev < 2);

const photo = (layer: string, bounds: Bounds, width: number, height: number) =>
  download(mapUrl(layer, bounds, width, height, "image/jpeg"), { source: "overhead", ext: "jpg", type: /jpe?g/ });

/** The sharpest aerial photo that covers a place, and the size of its pixels. Its date is not published, and it is often several years old: see `latest`. */
export async function aerial(bounds: Bounds, width: number, height: number) {
  const best = await photo(RASTER_LAYERS.sharp, bounds, width, height);
  if (!(await blank(best.bytes))) return { ...best, grain: "5 to 10 cm", sharp: true };
  return { ...(await photo(RASTER_LAYERS.ortho, bounds, width, height)), grain: "20 cm", sharp: false };
}

/** A photo of the whole country, 20 cm a pixel: the year of the flight, and its day when IGN gives it, or its days when two flights meet there. */
export interface Flight {
  year: number;
  day: string | null;
  bytes: Buffer;
}
const FLIGHTS = ["GRAPHE-MOSAIQUAGE", "GRAPHE.2021-2023", "GRAPHE.2016-2020"];
const OLDEST = 2012;
async function dayOf(bounds: Bounds, year: number): Promise<string | null> {
  for (const flights of FLIGHTS) {
    const found = await wfs(`ORTHOIMAGERY.ORTHOPHOTOS.${flights}:graphe_bdortho`, bounds).catch(() => []);
    const days = found.map((f) => String(f.properties.date_vol ?? "").slice(0, 10)).filter((day) => day.startsWith(String(year)));
    if (days.length) return [...new Set(days)].sort().join(" ");
  }
  return null;
}
/** Every dated aerial photo of a place, the most recent first. */
export async function* flights(bounds: Bounds, width: number, height: number): AsyncGenerator<Flight> {
  for (let year = new Date().getFullYear(); year >= OLDEST; year--) {
    // A year without a flight over this department has no layer, or a blank one.
    const found = await photo(`ORTHOIMAGERY.ORTHOPHOTOS${year}`, bounds, width, height).catch(() => null);
    if (found && !(await blank(found.bytes))) yield { year, day: await dayOf(bounds, year), bytes: found.bytes };
  }
}
/** The most recent one: where two sources disagree, it decides. */
export const latest = async (bounds: Bounds, width: number, height: number) =>
  (await flights(bounds, width, height).next()).value as Flight | undefined;
export const dated = ({ day, year }: Flight) =>
  day
    ? day
        .split(" ")
        .map((d) => d.split("-").reverse().join("/"))
        .join(" ou ")
    : String(year);

/** Brightness of any point of a district on that photo, from 0 to 255: tiles are fetched once, then kept in the cache. */
export async function brightness(bounds: Bounds, origin: { x: number; y: number }) {
  const tiles = new Map<string, Uint8Array>();
  const jobs: [number, number][] = [];
  for (let x = Math.floor(bounds.xmin / TILE); x * TILE < bounds.xmax; x++)
    for (let y = Math.floor(bounds.ymin / TILE); y * TILE < bounds.ymax; y++) jobs.push([x, y]);
  let isSharp = true;
  const size = TILE * PER_METER;
  const work = async () => {
    for (let job = jobs.pop(); job; job = jobs.pop()) {
      const [x, y] = job;
      const tile = await aerial({ xmin: x * TILE, ymin: y * TILE, xmax: (x + 1) * TILE, ymax: (y + 1) * TILE }, size, size);
      isSharp &&= tile.sharp;
      tiles.set(`${x},${y}`, new Uint8Array(await sharp(tile.bytes).greyscale().raw().toBuffer()));
    }
  };
  await Promise.all(Array.from({ length: 4 }, work));
  const light = (x: number, z: number) => {
    const [X, Y] = [origin.x + x, origin.y - z];
    const [i, j] = [Math.floor(X / TILE), Math.floor(Y / TILE)];
    const tile = tiles.get(`${i},${j}`);
    if (!tile) return 0;
    const px = Math.min(size - 1, Math.floor((X - i * TILE) * PER_METER));
    const py = Math.min(size - 1, Math.floor(((j + 1) * TILE - Y) * PER_METER));
    return tile[py * size + px];
  };
  return { light, sharp: isSharp };
}
