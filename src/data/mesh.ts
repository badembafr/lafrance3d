import * as THREE from "three";
import { bytes, readFile } from "./reading.ts";

/** Compact mesh written by tools/models/*.ts: 16-bit positions, 8-bit normals, 16-bit textures, in base64. */
export interface MeshData {
  e: number;
  m: number;
  p: string;
  n: string;
  u: string;
  i: string;
  g: boolean;
}
export function decode(d: MeshData) {
  const geometry = new THREE.BufferGeometry();
  const p = new Int16Array(bytes(d.p).buffer);
  const u = new Int16Array(bytes(d.u).buffer);
  const n = new Int8Array(bytes(d.n).buffer);
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(
      Float32Array.from(p, (x) => (x / 32767) * d.e),
      3,
    ),
  );
  geometry.setAttribute("normal", new THREE.BufferAttribute(n, 3, true));
  geometry.setAttribute(
    "uv",
    new THREE.BufferAttribute(
      Float32Array.from(u, (x) => (x / 32767) * d.m),
      2,
    ),
  );
  geometry.setIndex(new THREE.BufferAttribute(d.g ? new Uint32Array(bytes(d.i).buffer) : new Uint16Array(bytes(d.i).buffer), 1));
  return geometry;
}
/** Image read without color correction; fallback for browsers that do not know these options. */
export async function readImage(url: string): Promise<ImageBitmap | HTMLImageElement> {
  const b = await readFile(url);
  try {
    return await createImageBitmap(b, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  } catch {
    /* options inconnues */
  }
  try {
    return await createImageBitmap(b);
  } catch {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  }
}
/** Texture read from an image, reduced to `width` pixels if given (phones). */
export async function readTexture(url: string, width = 0, height = 0): Promise<THREE.Texture> {
  if (width)
    try {
      const b = await readFile(url);
      const image = await createImageBitmap(b, {
        resizeWidth: width,
        resizeHeight: height,
        resizeQuality: "high",
        imageOrientation: "flipY",
        premultiplyAlpha: "none",
        colorSpaceConversion: "none",
      });
      if (image.width === width) {
        const texture = new THREE.Texture(image as unknown as HTMLImageElement);
        texture.flipY = false;
        texture.needsUpdate = true;
        return texture;
      }
    } catch {
      /* options inconnues : image entière */
    }
  return new THREE.TextureLoader().loadAsync(url);
}
