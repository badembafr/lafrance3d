import sharp from "sharp";
import { RASTER_LAYERS } from "../zone/config.ts";
import type { Bounds } from "../zone/geo.ts";
import { download } from "../zone/sources/cache.ts";
import { mapUrl } from "../zone/sources/ign.ts";

const TILE = 50;
const PER_METER = 20;
/** Where the sharpest photo has nothing, the service answers one flat color. */
const blank = async (picture: Buffer) => (await sharp(picture).stats()).channels.every((c) => c.stdev < 2);

/** The sharpest aerial photo that covers a place, and the size of its pixels. */
export async function aerial(bounds: Bounds, width: number, height: number) {
  const get = (layer: string) => download(mapUrl(layer, bounds, width, height, "image/jpeg"), { source: "overhead", ext: "jpg", type: /jpe?g/ });
  const best = await get(RASTER_LAYERS.sharp);
  if (!(await blank(best.bytes))) return { ...best, grain: "5 to 10 cm", sharp: true };
  return { ...(await get(RASTER_LAYERS.ortho)), grain: "20 cm", sharp: false };
}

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
      const photo = await aerial({ xmin: x * TILE, ymin: y * TILE, xmax: (x + 1) * TILE, ymax: (y + 1) * TILE }, size, size);
      isSharp &&= photo.sharp;
      tiles.set(`${x},${y}`, new Uint8Array(await sharp(photo.bytes).greyscale().raw().toBuffer()));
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
