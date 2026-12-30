type V3 = [number, number, number];

/** Biggest file, in bytes, and most triangles that fit in memory; `easy`: above that many, the player is warned first. */
export const OWN_LIMITS = {
  bytes: { computer: 250e6, phone: 120e6 },
  triangles: { computer: 6e6, phone: 1.5e6 },
  easy: { computer: 800e3, phone: 250e3 },
};
const GLB = { magic: 0x46546c67, version: 2, json: 0x4e4f534a, binary: 0x004e4942 };
/** Ways of packing a model that would need a decoder. */
const PACKED: Record<string, string> = {
  KHR_draco_mesh_compression: "Draco",
  EXT_meshopt_compression: "Meshopt",
  KHR_texture_basisu: "KTX2",
};
const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array } as const;
const SIZES: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

/** What the player is told: the file is not one we can read. */
export class UnreadableModel extends Error {}

export interface OwnMaterial {
  name: string;
  color: [number, number, number, number];
  metalness: number;
  roughness: number;
  emissive: V3;
  /** Number of its picture, if it has one. */
  picture: number | null;
  /** Seen through, like a window. */
  clear: boolean;
}
/** One piece, already put in its place. */
export interface OwnPiece {
  /** Its name and those of what holds it, in small letters. */
  name: string;
  material: number;
  positions: Float32Array;
  normals: Float32Array | null;
  uvs: Float32Array | null;
  corners: Uint32Array;
}
export interface OwnModel {
  pieces: OwnPiece[];
  materials: OwnMaterial[];
  pictures: Blob[];
}

type Matrix = number[];
const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const times = (a: Matrix, b: Matrix): Matrix =>
  Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((sum, k) => sum + a[k * 4 + (i % 4)] * b[Math.floor(i / 4) * 4 + k], 0));

interface Node {
  name?: string;
  mesh?: number;
  children?: number[];
  matrix?: Matrix;
  translation?: V3;
  rotation?: [number, number, number, number];
  scale?: V3;
}
function placeOf({ matrix, translation: t = [0, 0, 0], rotation: [x, y, z, w] = [0, 0, 0, 1], scale: s = [1, 1, 1] }: Node): Matrix {
  if (matrix?.length === 16) return matrix;
  return [
    (1 - 2 * (y * y + z * z)) * s[0],
    2 * (x * y + z * w) * s[0],
    2 * (x * z - y * w) * s[0],
    0,
    2 * (x * y - z * w) * s[1],
    (1 - 2 * (x * x + z * z)) * s[1],
    2 * (y * z + x * w) * s[1],
    0,
    2 * (x * z + y * w) * s[2],
    2 * (y * z - x * w) * s[2],
    (1 - 2 * (x * x + y * y)) * s[2],
    0,
    ...t,
    1,
  ];
}

/** Separates the description of the model from its numbers. */
function chunks(file: ArrayBuffer) {
  const view = new DataView(file);
  if (file.byteLength < 20 || view.getUint32(0, true) !== GLB.magic) throw new UnreadableModel("Ce fichier n'est pas un .glb");
  if (view.getUint32(4, true) !== GLB.version) throw new UnreadableModel("Ce .glb est d'une version trop ancienne");
  // biome-ignore lint/suspicious/noExplicitAny: written by any program, so every field is checked where it is read
  let description: any = null;
  let numbers = new Uint8Array();
  for (let at = 12; at + 8 <= file.byteLength; ) {
    const [length, kind] = [view.getUint32(at, true), view.getUint32(at + 4, true)];
    if (at + 8 + length > file.byteLength) throw new UnreadableModel("Ce fichier est abîmé ou incomplet");
    const bytes = new Uint8Array(file, at + 8, length);
    if (kind === GLB.json) description = JSON.parse(new TextDecoder().decode(bytes));
    else if (kind === GLB.binary && !numbers.length) numbers = bytes;
    at += 8 + length + ((4 - (length % 4)) % 4);
  }
  if (!description?.meshes?.length) throw new UnreadableModel("Il n'y a aucune forme dans ce fichier");
  return { description, numbers };
}

/** How many triangles a file announces, without reading them. */
export function trianglesIn(file: ArrayBuffer): number {
  const { description: d } = chunks(file);
  let [sum, seen] = [0, 0];
  const visit = (index: number, depth: number) => {
    const node: Node | undefined = d.nodes?.[index];
    if (!node || depth > 60 || ++seen > 1e5) return;
    for (const p of node.mesh === undefined ? [] : (d.meshes[node.mesh]?.primitives ?? []))
      sum += Number(d.accessors?.[p.indices ?? p.attributes?.POSITION]?.count ?? 0) / 3;
    for (const child of node.children ?? []) visit(child, depth + 1);
  };
  for (const root of d.scenes?.[d.scene ?? 0]?.nodes ?? (d.nodes ?? []).map((_: unknown, i: number) => i)) visit(root, 0);
  return Math.round(sum);
}

/**
 * Reads a .glb that the player owns. Only shapes, colors and pictures are taken, by numbers and never by name: no script, no link, nothing to
 * download. A file that points outside itself is refused.
 */
export function readOwnModel(file: ArrayBuffer, most: number): OwnModel {
  if (file.byteLength > OWN_LIMITS.bytes.computer) throw new UnreadableModel(`Fichier trop lourd : ${OWN_LIMITS.bytes.computer / 1e6} Mo au plus`);
  const { description: d, numbers } = chunks(file);
  for (const needed of d.extensionsRequired ?? [])
    if (PACKED[needed])
      throw new UnreadableModel(`Ce modèle est compressé (${PACKED[needed]}) : enregistre-le sans compression, dans Blender par exemple`);
  for (const { uri } of [...(d.buffers ?? []), ...(d.images ?? [])])
    if (uri !== undefined) throw new UnreadableModel("Ce modèle va chercher des fichiers ailleurs : il faut un .glb complet");

  const slice = (view: number, offset = 0) => {
    const v = d.bufferViews?.[view];
    const from = (v?.byteOffset ?? 0) + offset;
    if (!v || from + v.byteLength - offset > numbers.length) throw new UnreadableModel("Ce fichier est abîmé ou incomplet");
    return { from, stride: v.byteStride as number | undefined, bytes: numbers.subarray(from, (v.byteOffset ?? 0) + v.byteLength) };
  };
  /** The numbers of an accessor, as floats between their real bounds. */
  const read = (index: number, size: number): Float32Array => {
    const a = d.accessors?.[index];
    const Type = TYPES[a?.componentType as keyof typeof TYPES];
    const width = SIZES[a?.type];
    if (!a || !Type || !width || a.bufferView === undefined || a.count > most * 3)
      throw new UnreadableModel("Ce modèle est rangé d'une façon que le jeu ne lit pas");
    const { bytes, stride = Type.BYTES_PER_ELEMENT * width } = slice(a.bufferView, a.byteOffset ?? 0);
    if ((a.count - 1) * stride + Type.BYTES_PER_ELEMENT * width > bytes.length) throw new UnreadableModel("Ce fichier est abîmé ou incomplet");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const one = {
      5120: (at: number) => view.getInt8(at) / (a.normalized ? 127 : 1),
      5121: (at: number) => view.getUint8(at) / (a.normalized ? 255 : 1),
      5122: (at: number) => view.getInt16(at, true) / (a.normalized ? 32767 : 1),
      5123: (at: number) => view.getUint16(at, true) / (a.normalized ? 65535 : 1),
      5125: (at: number) => view.getUint32(at, true),
      5126: (at: number) => view.getFloat32(at, true),
    }[a.componentType as keyof typeof TYPES];
    const out = new Float32Array(a.count * size);
    for (let i = 0; i < a.count; i++)
      for (let k = 0; k < Math.min(size, width); k++) {
        const v = one(i * stride + k * Type.BYTES_PER_ELEMENT);
        if (!Number.isFinite(v)) throw new UnreadableModel("Ce fichier contient des nombres impossibles");
        out[i * size + k] = v;
      }
    return out;
  };

  const pieces: OwnPiece[] = [];
  let triangles = 0;
  const visit = (index: number, above: Matrix, path: string, depth: number) => {
    const node: Node | undefined = d.nodes?.[index];
    if (!node || depth > 60) return;
    const place = times(above, placeOf(node));
    const name = `${path} ${node.name ?? ""}`.slice(-400).toLowerCase();
    const mesh = node.mesh === undefined ? null : d.meshes[node.mesh];
    for (const p of mesh?.primitives ?? []) {
      if ((p.mode ?? 4) !== 4 || p.attributes?.POSITION === undefined) continue;
      if (p.extensions?.KHR_draco_mesh_compression)
        throw new UnreadableModel("Ce modèle est compressé (Draco) : enregistre-le sans compression, dans Blender par exemple");
      const positions = read(p.attributes.POSITION, 3);
      const count = positions.length / 3;
      const corners = p.indices === undefined ? Uint32Array.from({ length: count }, (_, i) => i) : Uint32Array.from(read(p.indices, 1));
      if (corners.some((c) => c >= count)) throw new UnreadableModel("Ce fichier est abîmé ou incomplet");
      triangles += corners.length / 3;
      if (triangles > most)
        throw new UnreadableModel(
          `Modèle trop détaillé pour la mémoire de cet appareil : ${most / 1e6} million${most < 2e6 ? "" : "s"} de triangles au plus`.replace(
            ".",
            ",",
          ),
        );
      const normals = p.attributes.NORMAL === undefined ? null : read(p.attributes.NORMAL, 3);
      const m = place;
      for (let i = 0; i < positions.length; i += 3) {
        const [x, y, z] = [positions[i], positions[i + 1], positions[i + 2]];
        for (let k = 0; k < 3; k++) positions[i + k] = m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k];
        if (!normals) continue;
        const [a, b, c] = [normals[i], normals[i + 1], normals[i + 2]];
        for (let k = 0; k < 3; k++) normals[i + k] = m[k] * a + m[4 + k] * b + m[8 + k] * c;
      }
      const turned = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]) < 0;
      // Seen in a mirror, the triangles show their other face.
      if (turned) for (let i = 0; i + 2 < corners.length; i += 3) [corners[i], corners[i + 1]] = [corners[i + 1], corners[i]];
      const material = d.materials?.[p.material];
      pieces.push({
        name: `${name} ${mesh.name ?? ""} ${material?.name ?? ""}`.toLowerCase(),
        material: material ? p.material : -1,
        positions,
        normals,
        uvs: p.attributes.TEXCOORD_0 === undefined ? null : read(p.attributes.TEXCOORD_0, 2),
        corners,
      });
    }
    for (const child of node.children ?? []) visit(child, place, name, depth + 1);
  };
  const roots: number[] = d.scenes?.[d.scene ?? 0]?.nodes ?? (d.nodes ?? []).map((_: unknown, i: number) => i);
  for (const root of roots) visit(root, IDENTITY, "", 0);
  if (!pieces.length) throw new UnreadableModel("Il n'y a aucune forme dans ce fichier");

  const pictures: Blob[] = [];
  const kept = new Map<number, number>();
  // biome-ignore lint/suspicious/noExplicitAny: the same
  const materials = (d.materials ?? []).map((m: any): OwnMaterial => {
    const pbr = m.pbrMetallicRoughness ?? {};
    const [r, g, b, a] = pbr.baseColorFactor ?? [1, 1, 1, 1];
    const source = d.textures?.[pbr.baseColorTexture?.index]?.source;
    const image = d.images?.[source];
    let picture: number | null = null;
    if (image?.bufferView !== undefined && /^image\/(png|jpeg|webp)$/.test(image.mimeType ?? "")) {
      if (!kept.has(source)) kept.set(source, pictures.push(new Blob([slice(image.bufferView).bytes.slice()], { type: image.mimeType })) - 1);
      picture = kept.get(source)!;
    }
    const through = m.extensions?.KHR_materials_transmission?.transmissionFactor ?? 0;
    return {
      name: String(m.name ?? "").toLowerCase(),
      color: [r, g, b, a],
      metalness: pbr.metallicFactor ?? 1,
      roughness: pbr.roughnessFactor ?? 1,
      emissive: m.emissiveFactor ?? [0, 0, 0],
      picture,
      clear: through > 0.3 || (m.alphaMode === "BLEND" && a < 0.95),
    };
  });
  return { pieces, materials, pictures };
}
