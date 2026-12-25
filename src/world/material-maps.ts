import * as THREE from "three";
import { readImage } from "../data/mesh.ts";

/** Layers of the sheets of public/materials/, in the order of tools/materials/materials.py, with their real size in meters. */
export const WALL = { roughcast: 0, plaster: 1, concrete: 2, formwork: 3, brick: 4, stone: 5, louver: 6, cladding: 7, millstone: 8 } as const;
/** Added to the number of a material: recent facing, without streaks or stains. */
export const SHARP = 0.375;
export const GROUND = { tarmac: 0, asphalt: 1, concrete: 2, cobbles: 3, grass: 4, soil: 5, granite: 6, slabs: 7 } as const;
const WALL_SCALE = [1.05, 1.3, 2.6, 2.5, 0.9, 2, 0.8, 1.9, 2];
const GROUND_SCALE = [1.7, 1.2, 1.05, 2.05, 1.9, 2.2, 1, 1.6, 1];
type U<T> = { value: T };
export const materialMaps = {
  wallsC: { value: null } as U<THREE.Texture | null>,
  wallsR: { value: null } as U<THREE.Texture | null>,
  groundsC: { value: null } as U<THREE.Texture | null>,
  groundsR: { value: null } as U<THREE.Texture | null>,
  wear: { value: null } as U<THREE.Texture | null>,
  barksC: { value: null } as U<THREE.Texture | null>,
  barksR: { value: null } as U<THREE.Texture | null>,
  hedgesC: { value: null } as U<THREE.Texture | null>,
  hedgesR: { value: null } as U<THREE.Texture | null>,
  wallScale: { value: WALL_SCALE },
  groundScale: { value: GROUND_SCALE },
};

/** Stack of square images → layered texture, with its reduced levels. */
async function atlas(url: string, color: boolean, side: number, aniso: number) {
  const im = await readImage(url);
  const n = im.height / im.width;
  const canvas = document.createElement("canvas");
  canvas.width = side;
  canvas.height = side;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  const d = new Uint8Array(side * side * 4 * n);
  context.setTransform(1, 0, 0, -1, 0, side); // first row at the bottom: v goes up
  for (let k = 0; k < n; k++) {
    context.drawImage(im, 0, k * im.width, im.width, im.width, 0, 0, side, side);
    d.set(context.getImageData(0, 0, side, side).data, k * side * side * 4);
  }
  if ("close" in im) im.close();
  const texture = new THREE.DataArrayTexture(d, side, side, n);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.UnsignedByteType;
  texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = aniso;
  texture.needsUpdate = true;
  return texture;
}
export const MATERIAL_FILES = 9;
/** Loads every sheet, in place of the previous ones. `loaded` is called after each file. */
export async function loadMaterialMaps(lite: boolean, loaded: () => Promise<void> | void = () => {}) {
  const c = lite ? 512 : 1024;
  const a = lite ? 4 : 6;
  const u = new THREE.TextureLoader().loadAsync("materials/wear.webp").then((texture) => {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    materialMaps.wear.value = texture;
  });
  await Promise.all([
    u.then(loaded),
    ...(["wallsC", "wallsR", "groundsC", "groundsR", "barksC", "barksR", "hedgesC", "hedgesR"] as const).map(async (k) => {
      const f = k.slice(0, -1);
      const neck = k.endsWith("C");
      const before = materialMaps[k].value;
      materialMaps[k].value = await atlas(
        `materials/${f}-${neck ? "color" : "relief"}.webp`,
        neck,
        f === "barks" ? Math.min(c, 512) : f === "hedges" ? Math.min(c, 768) : c,
        a,
      );
      before?.dispose();
      await loaded();
    }),
  ]);
}

/** GLSL helpers shared by walls and grounds. */
export const GLSL_MATERIAL = `
  precision highp sampler2DArray;
  uniform sampler2DArray planC, planR;
  uniform sampler2D wear;
  uniform float scl[9];
  float ha(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * .1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  vec3 tintS(vec3 c) { return pow(c, vec3(2.2)); }
  /** Reads a material; two shifted samples blended by patches to break the repetition of plain materials. */
  void materialMap(vec2 p, float l, float isFree, float stain, out vec3 c, out vec3 r) {
    float e = scl[int(l + .5)];
    vec2 a = p / e;
    c = texture(planC, vec3(a, l), skew).rgb;
    r = texture(planR, vec3(a, l), skew).rgb;
    if (isFree > .5) {
      vec2 b = vec2(a.y, -a.x) * .83 + .37;
      float m = smoothstep(.42, .58, stain);
      c = mix(c, texture(planC, vec3(b, l), skew).rgb, m);
      vec3 q = texture(planR, vec3(b, l), skew).rgb;
      q.xy = vec2(1. - q.y, q.x);
      r = mix(r, q, m);
    }
  }
  vec3 localFrame(vec3 n, vec2 g) {
    vec3 T = abs(n.y) < .7 ? normalize(vec3(n.z, 0., -n.x)) : vec3(1., 0., 0.), B = cross(n, T);
    return normalize(n + T * g.x + B * g.y);
  }
`;
