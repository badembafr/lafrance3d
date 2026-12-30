import * as THREE from "three";
import { OWN_LIMITS, type OwnMaterial, readOwnModel, UnreadableModel } from "../../../data/own-model.ts";
import { applyLighting } from "../../../rendering/atmosphere.ts";
import { storage } from "../../../shared/storage.ts";
import type { Cracks } from "./cracks.ts";
import type { Model } from "./garage.ts";
import { type FittedCar, fitCar, OWN_LENGTH, type OwnFit, type OwnPart, type Role } from "./own-car.ts";

/** Largest side of a picture of the bodywork, in pixels. */
const SHARP = { computer: 2048, phone: 1024 };

export interface OwnBody {
  car: FittedCar;
  /** Named after what they do: see `Role`. */
  body: THREE.Mesh[];
  wheels: THREE.Mesh[][];
}
/** What a lamp shows of its own color, and how bright: a whole headlight shines less than a bare bulb. */
const LAMPS = { head: { color: "vec3(.92, .96, 1.) * bulbs.x", share: 0.3 }, tail: { color: "vec3(1., .03, .012) * bulbs.y", share: 0.5 } };
/** Number of each lamp for `Dents`, which puts it out when it breaks: see SURFACES in player-car.ts. */
const PIECES: Partial<Record<Role, number>> = { head: 10, tail: 11 };
const fits = (): Record<string, Partial<OwnFit>> => {
  try {
    return JSON.parse(storage.read("own-car") ?? "{}") ?? {};
  } catch {
    return {};
  }
};
/** Remembers how a car fits, under its name: the file itself has to be opened again each time. */
export function keepFit({ name }: Model, fit: OwnFit) {
  const known = Object.entries(fits()).filter(([other, v]) => other !== name && typeof v === "object");
  storage.write("own-car", JSON.stringify(Object.fromEntries([...known.slice(-9), [name, fit]])));
}
/** How a car of the player fits, as they last left it. */
export function ownFit({ name }: Model): OwnFit {
  try {
    const { length, turned } = fits()[name] ?? {};
    const known = typeof length === "number" && length >= OWN_LENGTH.min && length <= OWN_LENGTH.max;
    return { length: known ? length : null, turned: turned === true };
  } catch {
    return { length: null, turned: false };
  }
}

/** Makes a car of the file that the player opened. It never leaves the page. `bulbs`: how bright its lamps are, head then tail. */
export async function loadOwnBody(own: Model, lite: boolean, cracks: Cracks, bulbs: { value: THREE.Vector3 }): Promise<OwnBody> {
  const { bytes } = own;
  if (!bytes) throw new UnreadableModel("Ta voiture n'est plus là : ajoute-la de nouveau");
  const machine = lite ? "phone" : "computer";
  const model = readOwnModel(bytes, OWN_LIMITS.triangles[machine]);
  const car = fitCar(model, ownFit(own));
  const pictures = await Promise.all(model.pictures.map((blob) => picture(blob, SHARP[machine])));
  const known = new Map<string, THREE.Material>();
  const dress = (part: OwnPart) => {
    const key = `${part.material}${part.role}`;
    if (!known.has(key)) {
      const material = part.role === "glass" ? pane(cracks) : materialOf(model.materials[part.material], pictures);
      known.set(
        key,
        part.role === "head" || part.role === "tail" ? lamp(material, part.role, bulbs) : part.role === "glass" ? material : applyLighting(material),
      );
    }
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
    // The bodywork that takes blows expects to know what each point is made of: plain sheet metal, or a lamp.
    const surface = PIECES[part.role] ?? 0;
    geometry.setAttribute(
      "piece",
      new THREE.BufferAttribute(
        Uint8Array.from({ length: (part.positions.length / 3) * 2 }, (_, i) => (i % 2 ? 0 : surface)),
        2,
      ),
    );
    const mesh = new THREE.Mesh(geometry, known.get(key)!);
    mesh.name = part.role;
    mesh.castShadow = part.role !== "glass";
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

/** Tinted glass: it darkens what is behind, and leaves the mark of moving objects as it found it. */
function pane(cracks: Cracks) {
  const tint = new THREE.MeshPhysicalMaterial({ color: 0x050607, roughness: 0.05, transparent: true, opacity: 0.42, depthWrite: false });
  Object.assign(tint, {
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  return cracks.on(tint);
}

/** The lamps of the model shine themselves, until a blow puts them out. */
function lamp(material: THREE.MeshPhysicalMaterial, role: keyof typeof LAMPS, bulbs: { value: THREE.Vector3 }) {
  const { color, share } = LAMPS[role];
  material.userData.key = `own-${role}`;
  material.onBeforeCompile = (s) => {
    s.uniforms.bulbs = bulbs;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 piece;\nvarying float vWorks;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWorks = step(9.5, piece.x);");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vWorks;\nuniform vec3 bulbs;")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= mix(.25, 1., vWorks);")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>\ntotalEmissiveRadiance = (totalEmissiveRadiance + (.15 + diffuseColor.rgb) * ${share} * ${color}) * vWorks;`,
      );
  };
  return applyLighting(material);
}

function materialOf(m: OwnMaterial | undefined, pictures: (THREE.Texture | null)[]) {
  const [r, g, b] = m?.color ?? [0.5, 0.5, 0.5];
  const paint = /paint|body|carros|lack|peinture|exterior/.test(m?.name ?? "");
  const map = m?.picture === null || m?.picture === undefined ? null : pictures[m.picture];
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(r, g, b),
    ...(map && { map }),
    // Files often leave these at 1 by habit: a car all in raw metal would be black.
    metalness: Math.min(0.85, m?.metalness ?? 0) * (map ? 0.4 : 1),
    roughness: Math.max(0.08, Math.min(m?.roughness ?? 0.6, map ? 0.6 : 1)),
    clearcoat: paint ? 1 : 0,
    clearcoatRoughness: 0.04,
    emissive: new THREE.Color(...(m?.emissive ?? [0, 0, 0])),
    side: THREE.DoubleSide,
  });
}
