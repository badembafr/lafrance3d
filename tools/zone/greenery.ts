import sharp from "sharp";
import { RASTER_LAYERS } from "./config.ts";
import type { Bounds, P } from "./geo.ts";
import { download } from "./sources/cache.ts";
import { mapUrl } from "./sources/ign.ts";

/** Pixels per meter of the infrared photo, and longest side that the service draws at once. */
const SHARP = 5;
const LARGEST = 4000;
/** How much more infrared than red a plant sends back, compared with the asphalt of the same photo. */
const PLANT = 0.16;

/**
 * Where plants grow, read on the infrared photo of IGN: leaves shine there, even in the shade of a tower where the usual photo is black.
 * Returns, for a point in meters, how sure it is: 0 for asphalt, 0.5 at the limit, 1 and above for grass and leaves. Without that photo, nothing.
 */
export async function plantsOf(bounds: Bounds, roads: P[][]): Promise<((x: number, y: number) => number) | null> {
  const [l, h] = [bounds.xmax - bounds.xmin, bounds.ymax - bounds.ymin];
  const px = Math.min(SHARP, LARGEST / Math.max(l, h));
  const [W, H] = [Math.round(l * px), Math.round(h * px)];
  const photo = await download(mapUrl(RASTER_LAYERS.infrared, bounds, W, H, "image/jpeg"), { source: "infrared", ext: "jpg", type: /jpe?g/ }).catch(
    () => null,
  );
  if (!photo) return null;
  const { data } = await sharp(photo.bytes).removeAlpha().blur(0.8).raw().toBuffer({ resolveWithObject: true });
  const index = new Float32Array(W * H);
  // Infrared is drawn in red, and red in green.
  for (let k = 0; k < index.length; k++) index[k] = (data[k * 3] - data[k * 3 + 1]) / (data[k * 3] + data[k * 3 + 1] + 6);
  const at = (x: number, y: number) => {
    const i = Math.min(W - 1, Math.max(0, Math.floor((x - bounds.xmin) * px)));
    const j = Math.min(H - 1, Math.max(0, Math.floor((bounds.ymax - y) * px)));
    return index[j * W + i];
  };
  // Every flight has its own colors: the streets of the map say what bare ground looks like on this one.
  const bare = roads
    .flat()
    .filter(([x, y]) => x > bounds.xmin && x < bounds.xmax && y > bounds.ymin && y < bounds.ymax)
    .map(([x, y]) => at(x, y))
    .sort((a, b) => a - b);
  if (bare.length < 5) return null;
  const asphalt = bare[bare.length >> 1];
  return (x, y) => (at(x, y) - asphalt) / (2 * PLANT);
}
