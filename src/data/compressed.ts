import * as THREE from "three";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { readFile } from "./reading.ts";

/**
 * Pictures that stay compressed in the graphics card, written by tools/materials/compress.ts: eight times less memory than any other format, for the same look.
 * Phones no longer close the page, and strong computers get sharper pictures.
 */
class Translator extends KTX2Loader {
  override init() {
    // Asked for only when a picture needs it: tests that read a street never do.
    this.transcoderPending ??= import("three/examples/jsm/libs/basis/basis_transcoder.wasm?url")
      .then(({ default: translator }) => new THREE.FileLoader().setResponseType("arraybuffer").loadAsync(translator))
      .then((program) => {
        this.workerPool.setWorkerCreator(() => {
          const worker = new Worker(new URL("./texture-worker.ts", import.meta.url), { type: "module" });
          const transcoderBinary = (program as ArrayBuffer).slice(0);
          worker.postMessage({ type: "init", config: this.workerConfig, transcoderBinary }, [transcoderBinary]);
          return worker;
        });
      });
    return this.transcoderPending;
  }
}

let loader: Translator | null = null;
/** The graphics card says which of its own formats it reads; the files are translated into it in the background. */
export function openCompressed(renderer: THREE.WebGLRenderer, mobile: boolean) {
  loader ??= new Translator().setWorkerLimit(mobile ? 1 : 3);
  loader.detectSupport(renderer);
}

/** `color`: false for reliefs, gloss and masks. `skip`: number of large sizes left out, to save memory. */
export async function compressed(url: string, { color = true, repeat = false, anisotropy = 4, skip = 0 } = {}): Promise<THREE.CompressedTexture> {
  const reader = loader;
  if (!reader) throw new Error("openCompressed first");
  const file = await (await readFile(url)).arrayBuffer();
  const texture = await new Promise<THREE.CompressedTexture>((done, failed) => reader.parse(file, done, failed));
  texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = anisotropy;
  const sizes = texture.mipmaps as { width: number; height: number }[];
  if (skip && sizes.length > skip + 1) {
    sizes.splice(0, skip);
    Object.assign(texture.image, { width: sizes[0].width, height: sizes[0].height });
  }
  // The graphics card has its copy: ours would only fill the memory of the page.
  texture.onUpdate = () => {
    texture.mipmaps = [];
  };
  return texture;
}
