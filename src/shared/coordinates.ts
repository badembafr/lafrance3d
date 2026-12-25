/** Point on the map, in Lambert-93 (EPSG:2154), in meters: [east, north]. */
export type MapPoint = [number, number];
/** Ground point in the scene, in meters: [x to the east, z to the south]. */
export type V2 = [number, number];
/** Rectangle on the map, in Lambert-93. */
export interface Bounds {
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
}
/** Ground rectangle in the scene. */
export interface Frame {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}
/** Map point placed at the center of the scene. Each zone has its own: coordinates stay short, therefore precise, everywhere in France. */
export interface Origin {
  x: number;
  y: number;
}

export const toScene = (origin: Origin, [east, north]: MapPoint): V2 => [east - origin.x, origin.y - north];
export const toMap = (origin: Origin, [x, z]: V2): MapPoint => [x + origin.x, origin.y - z];

export const frameOf = (origin: Origin, e: Bounds): Frame => ({
  x0: e.xmin - origin.x,
  z0: origin.y - e.ymax,
  x1: e.xmax - origin.x,
  z1: origin.y - e.ymin,
});

/** Positive `margin`: the point must be that far inside the edges. */
export const inFrame = ([x, z]: V2, c: Frame, margin = 0) => x > c.x0 + margin && x < c.x1 - margin && z > c.z0 + margin && z < c.z1 - margin;
