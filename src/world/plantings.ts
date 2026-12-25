import type { V2 } from "../shared/coordinates.ts";
import { inRing } from "../shared/geometry.ts";
import type { Line } from "./street/network.ts";

/** trees.json file: [x, ground, z, height, radius, ...] per tree and [x, ground, z, height, ...] per bush. */
export interface Plants {
  trees: number[][];
  bushes: number[][];
}
type Ground = (x: number, z: number) => number;
/** 0 on the sidewalk, 1 on the carriageway. */
type Road = (x: number, z: number) => number;

const TURN = Math.PI * 2;
const around = (n: number) => Array.from({ length: n }, (_, k) => [Math.cos((k * TURN) / n), Math.sin((k * TURN) / n)]);
const SIXTEEN = around(16);
const TWELVE = around(12);

/** Street widths in BD TOPO are rounded: a trunk surveyed right at the edge of the carriageway is moved behind the curb. */
export function realignTrees(trees: number[][], road: Road, ground: Ground) {
  for (const t of trees) {
    const sidewalk = road(t[0], t[2]) > 0.45 ? nearestSidewalk([t[0], t[2]], road) : null;
    if (sidewalk) placeAt(t, sidewalk, ground);
    // Then the foot moves away from the stone, in nine-centimeter steps.
    for (let attempt = 0; attempt < 9; attempt++) {
      const { vanishing, keysDown } = standoff([t[0], t[2]], 0.6, road, 0.5);
      if (!keysDown || keysDown > 7) break;
      placeAt(t, [t[0] + vanishing[0] * 0.09, t[2] + vanishing[1] * 0.09], ground);
    }
  }
}

function placeAt(t: number[], [x, z]: V2, ground: Ground) {
  t[0] = x;
  t[2] = z;
  t[1] = ground(x, z);
}

function nearestSidewalk([x, z]: V2, road: Road): V2 | null {
  for (let d = 0.2; d < 2.6; d += 0.2) {
    for (const [c, s] of SIXTEEN) if (road(x + c * d, z + s * d) < 0.2) return [x + c * (d + 0.3), z + s * (d + 0.3)];
  }
  return null;
}

/** Direction away from the carriageway, and number of points of the circle that touch it. */
function standoff([x, z]: V2, radius: number, road: Road, threshold: number) {
  let gx = 0;
  let gz = 0;
  let keysDown = 0;
  for (const [c, s] of TWELVE) {
    if (road(x + c * radius, z + s * radius) <= threshold) continue;
    gx -= c;
    gz -= s;
    keysDown++;
  }
  const l = Math.hypot(gx, gz) || 1;
  return { vanishing: [gx / l, gz / l] as V2, keysDown };
}

/** Discards what the LiDAR saw but a survey, a shelter or the tram occupies; a hedge stops at the curb. */
export function sortBushes(
  bushes: number[][],
  isFree: (x: number, z: number) => boolean,
  shelters: V2[],
  trams: Line[],
  road: Road,
  /** Tram platforms: nothing grows there. */
  platforms: V2[][],
) {
  return bushes
    .filter(
      ([x, , z], i) =>
        (bushes[i].length > 4 || isFree(x, z)) &&
        !shelters.some((a) => Math.hypot(a[0] - x, a[1] - z) < 3) &&
        !platforms.some((p) => inRing([x, z], p)) &&
        !trams.some((l) => l.chainage([x, z]).d < 3.5),
    )
    .flatMap((b) => {
      const { vanishing, keysDown } = standoff([b[0], b[2]], Math.max(0.62, b[3] * 0.36) + 0.3, road, 0.55);
      if (!keysDown) return [b];
      if (keysDown > 6 || road(b[0], b[2]) > 0.5) return [];
      const stride = keysDown * 0.09;
      return [[b[0] + vanishing[0] * stride, b[1], b[2] + vanishing[1] * stride, b[3] * 0.92, 0.5]];
    });
}

/** Bushes stored in three-meter cells: the camera keeps away from them. */
export function leafyMask(bushes: number[][]) {
  const cells = new Map<string, number[][]>();
  for (const b of bushes) {
    const key = `${Math.floor(b[0] / 3)},${Math.floor(b[2] / 3)}`;
    cells.set(key, [...(cells.get(key) ?? []), b]);
  }
  return (x: number, y: number, z: number) => {
    for (let a = -1; a < 2; a++) {
      for (let c = -1; c < 2; c++) {
        for (const b of cells.get(`${Math.floor(x / 3) + a},${Math.floor(z / 3) + c}`) ?? []) {
          if (Math.hypot(b[0] - x, b[2] - z) < 1.1 + b[3] * 0.2 && y < b[1] + b[3] + 0.35) return true;
        }
      }
    }
    return false;
  };
}
