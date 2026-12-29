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
    /* unknown options */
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
/**
 * Texture read from an image, reduced to `width` pixels if given (phones), its height following. `flipped`: the first line of the image goes to the top, as three.js does.
 * The reduced copy is given back once the graphics card has its own: a phone closes the page of a game that keeps both.
 */
export async function readTexture(url: string, width = 0, flipped = true): Promise<THREE.Texture> {
  if (width)
    try {
      const b = await readFile(url);
      const image = await createImageBitmap(b, {
        resizeWidth: width,
        resizeQuality: "high",
        imageOrientation: flipped ? "flipY" : "from-image",
        premultiplyAlpha: "none",
        colorSpaceConversion: "none",
      });
      if (image.width === width) {
        const texture = new THREE.Texture(image as unknown as HTMLImageElement);
        texture.flipY = false;
        texture.needsUpdate = true;
        texture.onUpdate = () => image.close();
        return texture;
      }
    } catch {
      /* a browser that does not know these options takes the whole image */
    }
  return new THREE.TextureLoader().loadAsync(url);
}

/** A texture that is never black: a plain color until its file arrives, and the file is asked for again when a weak network drops it. */
export function picture(url: string, color: [number, number, number, number]): THREE.Texture {
  const dot = document.createElement("canvas");
  dot.width = dot.height = 1;
  dot.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(color), 1), 0, 0);
  const texture = new THREE.Texture<HTMLCanvasElement | HTMLImageElement>(dot);
  texture.needsUpdate = true;
  const ask = (attempt: number) => {
    new THREE.ImageLoader().loadAsync(url).then(
      (image) => {
        texture.dispose(); // another size: the graphics card starts it again
        texture.image = image;
        texture.needsUpdate = true;
      },
      () => {
        if (attempt < 6) setTimeout(() => ask(attempt + 1), 1000 * 2 ** attempt);
      },
    );
  };
  ask(0);
  return texture;
}
