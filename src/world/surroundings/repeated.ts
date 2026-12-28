import type * as THREE from "three";

/** Shapes repeated in one cell of the surroundings, a tree or a parked car: the ones that an open district replaces are taken out. */
export class Repeated {
  private readonly all: { mesh: THREE.InstancedMesh; matrices: Float32Array; colors: Float32Array | null }[];

  /** `meshes`: drawn together, one instance of each per item. */
  constructor(
    readonly meshes: THREE.InstancedMesh[],
    private readonly items: number[][],
  ) {
    this.all = meshes.map((mesh) => {
      mesh.computeBoundingSphere();
      return {
        mesh,
        matrices: Float32Array.from(mesh.instanceMatrix.array),
        colors: mesh.instanceColor && Float32Array.from(mesh.instanceColor.array),
      };
    });
  }

  /** Draws only these ones. */
  keep(wanted: (item: number[]) => boolean) {
    const kept = this.items.flatMap((item, k) => (wanted(item) ? [k] : []));
    for (const { mesh, matrices, colors } of this.all) {
      if (mesh.count === kept.length && kept.length === this.items.length) continue;
      kept.forEach((from, to) => {
        mesh.instanceMatrix.array.set(matrices.subarray(from * 16, from * 16 + 16), to * 16);
        if (colors) mesh.instanceColor!.array.set(colors.subarray(from * 3, from * 3 + 3), to * 3);
      });
      mesh.count = kept.length;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}

/** Groups items by cells of `side` meters. */
export function inCells(items: number[][], side: number) {
  const cells = new Map<string, number[][]>();
  for (const item of items) {
    const key = `${Math.floor(item[0] / side)},${Math.floor(item[2] / side)}`;
    (cells.get(key) ?? cells.set(key, []).get(key)!).push(item);
  }
  return [...cells.values()];
}
