import type { Zone } from "../../src/data/zone.ts";
import type { V2 } from "../../src/shared/coordinates.ts";
import { streets } from "../../src/world/street/network.ts";
import { type Shop, shopsOf } from "../../src/world/street/shopfronts.ts";
import type { ShopSurvey } from "../../src/world/street/trades.ts";
import { boundaries, followed } from "../helpers/property-lines.ts";
import { type Bounds, distSegment, inRing, type P, toL93 } from "./geo.ts";
import { wfs } from "./sources/ign.ts";

/** Share of a wall that must run along the edge of somebody's land. */
const ALONG = 0.6;
/** Nothing stands in front of a shop, this far from its window, on half this width, in meters. */
const FREE = { depth: 7, half: 2.6 };
/** Between a facade and a wall that runs along it, in meters: nobody builds a wall in front of their own door. */
const IN_FRONT = 2.4;
/** Difference of level, in meters, that only a wall holds. */
const HELD = 0.6;
/** Smaller than this, in meters, it is a bench, a planter or a row of bikes. */
const SHORTEST = 3;
const LOWEST = 0.9;
const SHORTEST_HEDGE = 6;
/** Share of a line where leaves grow: it is a hedge. */
const GREEN = 0.6;

/** Two segments cut each other. */
const cut = ([ax, az]: P, [bx, bz]: P, [cx, cz]: P, [dx, dz]: P) => {
  const side = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
  return side(ax, az, bx, bz, cx, cz) * side(ax, az, bx, bz, dx, dz) < 0 && side(cx, cz, dx, dz, ax, az) * side(cx, cz, dx, dz, bx, bz) < 0;
};

/** The shop that a wall closes: nobody walks around one to buy bread. `depth`: how much room it needs in front of its window, in meters. */
export const shopBehind = (a: P, b: P, shops: Shop[], depth = FREE.depth) =>
  shops.find(({ q, out }) =>
    [-FREE.half, 0, FREE.half].some((s) => {
      const from: P = [q[0] - out[1] * s + out[0] * 0.3, q[1] + out[0] * s + out[1] * 0.3];
      return cut(from, [from[0] + out[0] * depth, from[1] + out[1] * depth], a, b) || distSegment(from, a, b) < 0.4;
    }),
  );
/** The shops of a district, each on its facade, as the game places them. */
export const shopsIn = (zone: Zone, panels: number[][], surveys: ShopSurvey[] = []) =>
  shopsOf(
    zone,
    panels,
    streets(zone).filter((street) => street.road),
    surveys,
  );

/** Is a point of a line that goes toward `u` right in front of one of these segments, and along it? Beyond the end of a facade, a wall in line with it closes a yard. */
export const alongside = ([px, pz]: P, u: P, segments: number[][], reach = IN_FRONT) =>
  segments.some(([x0, z0, x1, z1]) => {
    const l = Math.hypot(x1 - x0, z1 - z0) || 1;
    const [vx, vz] = [(x1 - x0) / l, (z1 - z0) / l];
    const s = (px - x0) * vx + (pz - z0) * vz;
    return Math.abs(vx * u[1] - vz * u[0]) < 0.35 && s > 0 && s < l && Math.abs((px - x0) * vz - (pz - z0) * vx) < reach;
  });
/** Facades that open on something, in meters: x, z, x, z. */
export const facadesOf = (panels: number[][]) => panels.filter((p) => p[10] < 100).map((p) => p.slice(1, 5).map((v) => v / 100));

export interface Verdict {
  /** Why the wall goes away. */
  no?: string;
  /** Leaves grow all along it: it is drawn as a hedge. */
  hedge?: boolean;
}
export interface Witnesses {
  zone: Zone;
  bounds: Bounds;
  /** Facades of the city: index of the building, then x, z, x, z in centimeters. */
  panels: number[][];
  shops: ShopSurvey[];
  ground: (x: number, z: number) => number;
  /** Above 0.5 where a plant grows. */
  plants: ((x: number, z: number) => number) | null;
}

/**
 * The laser takes a truck, a stall, an awning or a row of cars for a wall, and nothing angers a player more than a wall that stands there for no reason.
 * So a wall must prove itself: it holds the ground, or it follows the edge of a plot of the land registry, and it hides neither a shop nor a facade.
 * A true wall that is lost this way is hardly noticed; somebody who saw it on a photo writes it in the survey.
 */
export async function judge(walls: number[][], { zone, bounds, panels, shops: surveys, ground, plants }: Witnesses): Promise<Verdict[]> {
  const { x, y } = zone.origin;
  const plots = await wfs("CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle", bounds).catch(() => []);
  const lines = boundaries(plots, ([lon, lat]) => {
    const [X, Y] = toL93(lon, lat);
    return [X - x, y - Y];
  });
  const shops = shopsIn(zone, panels, surveys);
  const rings = zone.buildings.flatMap((b) => b.polys.map(([outer]) => outer));
  const facades = facadesOf(panels);
  return walls.map(([ax, az, bx, bz, h]) => {
    const [a, b]: [V2, V2] = [
      [ax, az],
      [bx, bz],
    ];
    const length = Math.hypot(bx - ax, bz - az);
    const [ux, uz] = [(bx - ax) / length, (bz - az) / length];
    const samples = Array.from({ length: Math.max(3, Math.round(length)) }, (_, k, l = Math.max(3, Math.round(length))): P => {
      const s = ((k + 0.5) * length) / l;
      return [ax + ux * s, az + uz * s];
    });
    const share = (test: (p: P) => boolean) => samples.filter(test).length / samples.length;

    if (share((p) => rings.some((r) => inRing(p, r))) > 0.3) return { no: "inside a building" };
    const shop = shopBehind(a, b, shops);
    if (shop) return { no: `in front of a shop (${shop.sign.name})` };
    const hides = share((p) => alongside(p, [ux, uz], facades));
    const holds = share(([x, z]) => Math.abs(ground(x - uz * 1.2, z + ux * 1.2) - ground(x + uz * 1.2, z - ux * 1.2)) > HELD) > 0.4;
    const along = lines.length ? followed([ax, az, bx, bz], lines) : 1;
    // A garden is closed by a hedge, even at the foot of a block of flats. Under a tree, the infrared photo says nothing.
    const green = h < 2.3 && length > SHORTEST_HEDGE && plants && share(([x, z]) => plants(x, z) > 0.5) > GREEN;
    if (green && !holds && (along >= ALONG || hides > 0.5)) return { hedge: true };
    if (hides > 0.5) return { no: `hides a facade (${Math.round(hides * 100)}%)` };
    if (holds) return {};
    if (length < SHORTEST || h < LOWEST) return { no: "too small to close anything" };
    return along >= ALONG ? {} : { no: `follows no property line (${Math.round(along * 100)}%)` };
  });
}
