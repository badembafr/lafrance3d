import * as THREE from "three";
import { OWN_LIMITS, type OwnMaterial, readOwnModel, UnreadableModel } from "../../../data/own-model.ts";
import { applyLighting } from "../../../rendering/atmosphere.ts";
import { storage } from "../../../shared/storage.ts";
import { ownFile } from "./garage.ts";
import { type FittedCar, fitCar, OWN_LENGTH, type OwnFit, type OwnPart } from "./own-car.ts";

/** Largest side of a picture of the bodywork, in pixels. */
const SHARP = { computer: 2048, phone: 1024 };

export interface OwnBody {
  car: FittedCar;
  body: THREE.Mesh[];
  wheels: THREE.Mesh[][];
}
/** How the player's car fits, as they last left it. */
export function ownFit(): OwnFit {
  try {
    const { length, turned } = JSON.parse(storage.read("own-car") ?? "{}");
    const known = typeof length === "number" && length >= OWN_LENGTH.min && length <= OWN_LENGTH.max;
    return { length: known ? length : null, turned: turned === true };
  } catch {
    return { length: null, turned: false };
  }
}

/** Makes a car of the file that the player opened. It never leaves the page. */
export async function loadOwnBody(lite: boolean): Promise<OwnBody> {
  const file = ownFile.bytes;
  if (!file) throw new UnreadableModel("Ta voiture n'est plus là : ajoute-la de nouveau");
  const machine = lite ? "phone" : "computer";
  const model = readOwnModel(file, OWN_LIMITS.triangles[machine]);
  const car = fitCar(model, ownFit());
  const pictures = await Promise.all(model.pictures.map((blob) => picture(blob, SHARP[machine])));
  const known = new Map<string, THREE.Material>();
  const dress = (part: OwnPart) => {
    const key = `${part.material}${part.glass}`;
    if (!known.has(key)) known.set(key, materialOf(model.materials[part.material], part.glass, pictures));
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(part.positions, 3));
    geometry.setAttribute(
      "normal",
      new THREE.BufferAttribute(
        Int8Array.from(part.normals, (v) => Math.round(v * 127)),
        3,
        true,
      ),
    );
    geometry.setAttribute("uv", new THREE.BufferAttribute(part.uvs, 2));
    // The bodywork that takes blows expects to know what each point is made of: here, plain sheet metal.
    geometry.setAttribute("piece", new THREE.BufferAttribute(new Uint8Array((part.positions.length / 3) * 2), 2));
    const mesh = new THREE.Mesh(geometry, known.get(key)!);
    mesh.name = part.glass ? "glass" : "own";
    mesh.castShadow = !part.glass;
    mesh.receiveShadow = true;
    return mesh;
  };
  return { car, body: car.body.map(dress), wheels: car.wheels.map((parts) => parts.map(dress)) };
}

async function picture(blob: Blob, most: number): Promise<THREE.Texture | null> {
  const as = { colorSpaceConversion: "none", premultiplyAlpha: "none" } as const;
  let image = await createImageBitmap(blob, as).catch(() => null);
  if (!image) return null;
  const shrink = most / Math.max(image.width, image.height);
  if (shrink < 1) {
    const [resizeWidth, resizeHeight] = [Math.max(1, Math.round(image.width * shrink)), Math.max(1, Math.round(image.height * shrink))];
    const small = await createImageBitmap(image, { ...as, resizeWidth, resizeHeight, resizeQuality: "high" });
    image.close();
    image = small;
  }
  const texture = new THREE.Texture(image);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function materialOf(m: OwnMaterial | undefined, glass: boolean, pictures: (THREE.Texture | null)[]) {
  if (glass) {
    const tint = new THREE.MeshPhysicalMaterial({
      color: 0x050607,
      roughness: 0.05,
      metalness: 0,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    // It darkens what is behind, and leaves the mark of moving objects as it found it.
    Object.assign(tint, {
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    return applyLighting(tint);
  }
  const [r, g, b] = m?.color ?? [0.5, 0.5, 0.5];
  const paint = /paint|body|carros|lack|peinture|exterior/.test(m?.name ?? "");
  const map = m?.picture === null || m?.picture === undefined ? null : pictures[m.picture];
  return applyLighting(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(r, g, b),
      ...(map && { map }),
      // Files often leave these at 1 by habit: a car all in raw metal would be black.
      metalness: Math.min(0.85, m?.metalness ?? 0) * (map ? 0.4 : 1),
      roughness: Math.max(0.08, Math.min(m?.roughness ?? 0.6, map ? 0.6 : 1)),
      clearcoat: paint ? 1 : 0,
      clearcoatRoughness: 0.04,
      emissive: new THREE.Color(...(m?.emissive ?? [0, 0, 0])),
      side: THREE.DoubleSide,
    }),
  );
}
