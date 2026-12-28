/** The long road that several people build at the same time, from both ends: `zones/road.json`. */
import { readFileSync } from "node:fs";
import type { Bounds } from "./geo.ts";

export interface Piece {
  n: number;
  name: string;
  /** A public place in it, for the geocoder. */
  place: string;
  /** West, north, east, south, in the coordinates of the game. */
  frame: [number, number, number, number];
  /** Day when the project itself started it: nobody else needs to. */
  started?: string;
}
export interface Road {
  name: string;
  /** The first district: all of them share its origin. */
  chain: string;
  origin: { x: number; y: number };
  /** Districts that were there before the road: it joins them. */
  ends: string[];
  pieces: Piece[];
}
export const FILE = "zones/road.json";
export const readRoad = (text = readFileSync(FILE, "utf8")): Road => JSON.parse(text);

export const boundsOf = ({ origin }: Pick<Road, "origin">, [x0, z0, x1, z1]: Piece["frame"]): Bounds => ({
  xmin: origin.x + x0,
  xmax: origin.x + x1,
  ymin: origin.y - z1,
  ymax: origin.y - z0,
});
export const sameBounds = (a: Bounds, b: Bounds) => a.xmin === b.xmin && a.xmax === b.xmax && a.ymin === b.ymin && a.ymax === b.ymax;

/** The two halves meet when everybody keeps the sides of the plan. Says what is wrong with a district of the chain, or null. */
export function offRoad(road: Road, z: { id: string; bounds: Bounds; chain?: string }): string | null {
  if (road.ends.includes(z.id) || z.chain !== road.chain) return null;
  return road.pieces.some((p) => sameBounds(boundsOf(road, p.frame), z.bounds))
    ? null
    : `not a piece of ${FILE}: its neighbors would not touch it. Run npm run road, and take the frame it gives`;
}
