import { Copc } from "copc";
import type { Bounds } from "./geo.ts";

/** LiDAR points stored in 1 m cells, relative to the south-west corner of the bounds. */
export class PointCloud {
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  c: Uint8Array;
  private start: Uint32Array;
  private order: Uint32Array;
  readonly l: number;
  readonly h: number;
  constructor(
    readonly e: Bounds,
    pts: { x: number[]; y: number[]; z: number[]; c: number[] },
  ) {
    this.x = Float32Array.from(pts.x);
    this.y = Float32Array.from(pts.y);
    this.z = Float32Array.from(pts.z);
    this.c = Uint8Array.from(pts.c);
    this.l = e.xmax - e.xmin;
    this.h = e.ymax - e.ymin;
    const n = this.x.length;
    const count = new Uint32Array(this.l * this.h + 1);
    const key = (i: number) => Math.min(this.h - 1, Math.floor(this.y[i])) * this.l + Math.min(this.l - 1, Math.floor(this.x[i]));
    for (let i = 0; i < n; i++) count[key(i) + 1]++;
    for (let k = 1; k < count.length; k++) count[k] += count[k - 1];
    this.start = count.slice();
    this.order = new Uint32Array(n);
    for (let i = 0; i < n; i++) this.order[count[key(i)]++] = i;
  }
  /** Walks through the points of a rectangle, in Lambert-93 coordinates. */
  *inside(x0: number, y0: number, x1: number, y1: number) {
    const a = Math.max(0, Math.floor(x0 - this.e.xmin));
    const b = Math.min(this.l - 1, Math.floor(x1 - this.e.xmin));
    for (let j = Math.max(0, Math.floor(y0 - this.e.ymin)); j <= Math.min(this.h - 1, Math.floor(y1 - this.e.ymin)); j++)
      if (b >= a) for (let k = this.start[j * this.l + a]; k < this.start[j * this.l + b + 1]; k++) yield this.order[k];
  }
}

/** LiDAR HD classes: 2 ground, 3-4-5 low-medium-high vegetation, 6 building, 9 water. */
export async function readPointCloud(slabs: Buffer[], bounds: Bounds, classes: Set<number>): Promise<PointCloud> {
  const pts = { x: [] as number[], y: [] as number[], z: [] as number[], c: [] as number[] };
  for (const d of slabs) {
    const read = async (a: number, b: number) => new Uint8Array(d.subarray(a, b));
    const copc = await Copc.create(read);
    const [cx0, cy0, , cx1] = copc.info.cube;
    const side = cx1 - cx0;
    const pages = [copc.info.rootHierarchyPage];
    while (pages.length) {
      const { nodes, pages: proceed } = await Copc.loadHierarchyPage(read, pages.pop()!);
      for (const p of Object.values(proceed)) if (p) pages.push(p);
      for (const [key, node] of Object.entries(nodes)) {
        if (!node?.pointCount) continue;
        const [n, i, j] = key.split("-").map(Number);
        const t = side / 2 ** n;
        const x0 = cx0 + i * t;
        const y0 = cy0 + j * t;
        if (x0 > bounds.xmax || x0 + t < bounds.xmin || y0 > bounds.ymax || y0 + t < bounds.ymin) continue;
        const v = await Copc.loadPointDataView(read, copc, node);
        const [X, Y, Z, C] = ["X", "Y", "Z", "Classification"].map((k) => v.getter(k));
        for (let k = 0; k < v.pointCount; k++) {
          const c = C(k);
          if (!classes.has(c)) continue;
          const x = X(k);
          const y = Y(k);
          if (x < bounds.xmin || x >= bounds.xmax || y < bounds.ymin || y >= bounds.ymax) continue;
          pts.x.push(x - bounds.xmin);
          pts.y.push(y - bounds.ymin);
          pts.z.push(Z(k));
          pts.c.push(c);
        }
      }
    }
  }
  return new PointCloud(bounds, pts);
}
