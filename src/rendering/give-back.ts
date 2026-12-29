import * as THREE from "three";

/** Below this size, in bytes, a shape is not worth the trouble. */
const LARGE = 30_000;
const DYNAMIC = 35048;

/**
 * A shape that never changes lives twice: in the page and in the graphics card. Once the card has its copy, the page gives its own back.
 * Phones close a page that takes too much memory: here is where half of ours went. Call it when nothing will read these shapes again.
 */
export function giveBack(root: THREE.Object3D) {
  root.traverse((o) => {
    // What is repeated or alive is often shared with what comes next: it keeps its copy.
    if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh || o instanceof THREE.SkinnedMesh) return;
    const geometry = o.geometry as THREE.BufferGeometry;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    for (const attribute of [geometry.index, ...Object.values(geometry.attributes)]) {
      const a = attribute as THREE.BufferAttribute | null;
      if (!a?.isBufferAttribute || a.usage === DYNAMIC || a.array.byteLength < LARGE) continue;
      const Kind = a.array.constructor as Float32ArrayConstructor;
      a.onUpload(() => {
        a.array = new Kind(0);
      });
    }
  });
}
