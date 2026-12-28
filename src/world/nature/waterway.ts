import * as THREE from "three";
import type { V2 } from "../../shared/coordinates.ts";
import { waterMaterial } from "./water.ts";

/** Water whose level moves: a chamber between two lock gates. */
export interface Basin {
  level: number;
  surface: THREE.Mesh;
}
interface Triangle {
  /** Corners x, z; then the box around them. */
  p: [number, number, number, number, number, number];
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  level: () => number;
}

const sheet = (corners: Float32Array) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(corners, 3));
  g.computeVertexNormals();
  return g;
};

/** All the water of a district, seen from above: where it is, and how high. Boats float on it and swimmers too. */
export class Waterway {
  readonly group = new THREE.Group();
  readonly basins: Basin[] = [];
  private readonly triangles: Triangle[] = [];

  /** Corners of triangles x, y, z in meters: the still reaches, then the chambers of a lock. */
  constructor(still: Float32Array, chambers: Float32Array[] = []) {
    const material = waterMaterial();
    const lay = (corners: Float32Array) => {
      const mesh = new THREE.Mesh(sheet(corners), material);
      mesh.name = "water";
      mesh.receiveShadow = true;
      this.group.add(mesh);
      return mesh;
    };
    if (still.length) lay(still);
    this.read(still, (y) => () => y);
    for (const corners of chambers) {
      // Drawn at height zero, then carried by its mesh.
      const level = corners[1] ?? 0;
      const flat = corners.map((v, i) => (i % 3 === 1 ? 0 : v));
      const basin: Basin = { level, surface: lay(flat) };
      basin.surface.position.y = level;
      this.basins.push(basin);
      this.read(corners, () => () => basin.level);
    }
  }

  private read(c: Float32Array, level: (y: number) => () => number) {
    for (let i = 0; i < c.length; i += 9) {
      const p: Triangle["p"] = [c[i], c[i + 2], c[i + 3], c[i + 5], c[i + 6], c[i + 8]];
      const [xs, zs] = [
        [p[0], p[2], p[4]],
        [p[1], p[3], p[5]],
      ];
      this.triangles.push({ p, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), level: level(c[i + 1]) });
    }
  }

  get empty() {
    return !this.triangles.length;
  }

  /** Height of the water at this point, or nothing on land. */
  levelAt([x, z]: V2): number | null {
    for (const { p, x0, x1, z0, z1, level } of this.triangles) {
      if (x < x0 || x > x1 || z < z0 || z > z1) continue;
      const side = (i: number, j: number) => (p[j] - p[i]) * (z - p[i + 1]) - (p[j + 1] - p[i + 1]) * (x - p[i]);
      const [a, b, c] = [side(0, 2), side(2, 4), side(4, 0)];
      if ((a >= 0 && b >= 0 && c >= 0) || (a <= 0 && b <= 0 && c <= 0)) return level();
    }
    return null;
  }

  /** Moves the water of a chamber. */
  fill(basin: Basin, level: number) {
    basin.level = level;
    basin.surface.position.y = level;
  }
}
