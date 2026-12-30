import * as THREE from "three";
import { shared } from "./lighting.ts";

const isTexture = (value: unknown): value is THREE.Texture => Boolean((value as THREE.Texture | null)?.isTexture);

/** Pictures that the materials under `root` read, those of our own shaders too. */
function picturesOf(root: THREE.Object3D, renderer: THREE.WebGLRenderer) {
  const found = new Set<THREE.Texture>();
  const seen = new Set<THREE.Material>();
  root.traverse((o) => {
    const { material, customDepthMaterial } = o as THREE.Mesh;
    for (const m of [material, customDepthMaterial].flat()) {
      if (!m || seen.has(m)) continue;
      seen.add(m);
      // What a shader reads is only known once it has been prepared.
      const { uniforms = {} } = renderer.properties.get(m) as { uniforms?: Record<string, THREE.IUniform> };
      for (const value of [...Object.values(m), ...Object.values(uniforms).map((u) => u?.value)]) if (isTexture(value)) found.add(value);
    }
  });
  return found;
}

/** Gives back the memory of a district that has just left the scene: its shapes, and the pictures that nothing else shows. */
export function free(stage: THREE.Object3D, scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  const used = picturesOf(scene, renderer);
  for (const { value } of Object.values(shared) as THREE.IUniform[]) if (isTexture(value)) used.add(value);
  for (const picture of picturesOf(stage, renderer)) if (!used.has(picture) && !picture.isRenderTargetTexture) picture.dispose();
  stage.traverse((o) => {
    (o as THREE.Mesh).geometry?.dispose();
    if (o instanceof THREE.InstancedMesh) o.dispose();
  });
}
