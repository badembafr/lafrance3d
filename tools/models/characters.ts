/**
 * People of the street: bodies, clothes and faces of the Microsoft Rocketbox library (MIT).
 * Folds the fingers as at rest, keeps the 24 bones that the game moves, puts skin, clothes and hair on one sheet, tells which pixels belong to the top and to the
 * trousers so that the game can change their color, and writes three levels of detail in one file per person.
 * Usage: npx tsx tools/models/characters.ts [name,name] [--proof cache/people.jpg]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { MeshoptSimplifier } from "meshoptimizer";
import sharp, { type OverlayOptions, type Sharp } from "sharp";
import * as THREE from "three";
import { compress } from "../materials/compress.ts";
import { BONES, base64, direction, file, kept, place, scene, toGame, turnToGame } from "./rocketbox.ts";

interface Person {
  /** Folder of the library. */
  from: string;
  /** Parts of the body, among the arms and the legs, that no cloth covers. */
  bare?: ("arms" | "legs")[];
  /** Top and bottom are one cloth, and change color together. */
  whole?: true;
  /** Side of the sheet, in pixels; the player is seen from closer than anybody. */
  side?: number;
}
/** Name in the game, and where it comes from: adults only, everyday clothes, no uniform of the state and no sign of any religion, whichever it is. */
export const PEOPLE: Record<string, Person> = {
  hoodie: { from: "Adults/Male_Adult_04" },
  denim: { from: "Adults/Male_Adult_12" },
  tracksuit: { from: "Adults/Male_Adult_17", side: 2048 },
  sweatshirt: { from: "Adults/Male_Adult_06" },
  leather: { from: "Adults/Male_Adult_07" },
  shirt: { from: "Adults/Male_Adult_08" },
  tshirt: { from: "Adults/Male_Adult_09", bare: ["arms"] },
  bomber: { from: "Adults/Male_Adult_10" },
  jumper: { from: "Adults/Male_Adult_13" },
  retired: { from: "Adults/Male_Adult_14" },
  blue: { from: "Adults/Male_Adult_16", bare: ["arms"] },
  hood: { from: "Adults/Male_Adult_18" },
  brown: { from: "Adults/Male_Adult_20", bare: ["arms"] },
  shorts: { from: "Adults/Male_Adult_01", bare: ["arms", "legs"] },
  knit: { from: "Adults/Male_Adult_02" },
  elder: { from: "Adults/Male_Adult_03" },
  safari: { from: "Adults/Male_Adult_05" },
  jeans: { from: "Adults/Male_Adult_11" },
  courier: { from: "Professions/Delivery_Male_01" },
  worker: { from: "Professions/Construction_Male_07" },
  office: { from: "Professions/Business_Male_07" },
  pink: { from: "Adults/Female_Adult_01" },
  skirt: { from: "Adults/Female_Adult_02", bare: ["legs"] },
  jacket: { from: "Adults/Female_Adult_07" },
  grey: { from: "Adults/Female_Adult_08", bare: ["arms"] },
  cardigan: { from: "Adults/Female_Adult_09" },
  sporty: { from: "Adults/Female_Adult_12", bare: ["legs"] },
  blonde: { from: "Adults/Female_Adult_13", bare: ["arms"] },
  blazer: { from: "Adults/Female_Adult_14" },
  redhead: { from: "Adults/Female_Adult_15", bare: ["legs"] },
  green: { from: "Adults/Female_Adult_17", bare: ["arms"] },
  purple: { from: "Adults/Female_Adult_03" },
  aviator: { from: "Adults/Female_Adult_04" },
  checked: { from: "Adults/Female_Adult_05" },
  curls: { from: "Adults/Female_Adult_11", whole: true },
  suit: { from: "Professions/Business_Female_02" },
};

/** Usual side of a sheet, and place of its three parts, in shares of it: clothes and hands on top, then the head and the locks of hair. */
const USUAL = 1024;
const PARTS = [
  { part: "body", x: 0, y: 0, w: 1, h: 0.5 },
  { part: "head", x: 0, y: 0.5, w: 0.65, h: 0.5 },
  { part: "opacity|helmet", x: 0.65, y: 0.5, w: 0.35, h: 0.5 },
].map((p) => ({ ...p, part: new RegExp(`_(${p.part})$`) }));
/** Triangles of the three levels: close, in the street, far away. */
const LEVELS = [
  { triangles: 9000, error: 0.002 },
  { triangles: 2600, error: 0.03 },
  { triangles: 700, error: 0.12 },
];
/** Where the relaxed fingers come from. */
const REST = "Animations/all_animations_max_motextr_static/m_idle_neutral_01.max.fbx";
const LUMA = [0.3, 0.6, 0.1];

/** Uncompressed TGA, 24 or 32 bits. */
function tga(b: Buffer): Sharp {
  const [width, height, bits] = [b.readUInt16LE(12), b.readUInt16LE(14), b[16]];
  if (b[2] !== 2) throw new Error("compressed TGA");
  const n = bits / 8;
  const start = 18 + b[0];
  const out = Buffer.alloc(width * height * 4);
  const upright = (b[17] & 32) !== 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const s = start + ((upright ? y : height - 1 - y) * width + x) * n;
      const o = (y * width + x) * 4;
      out[o] = b[s + 2];
      out[o + 1] = b[s + 1];
      out[o + 2] = b[s];
      out[o + 3] = n === 4 ? b[s + 3] : 255;
    }
  return sharp(out, { raw: { width, height, channels: 4 } });
}

interface Vertices {
  position: THREE.Vector3[];
  normal: THREE.Vector3[];
  uv: [number, number][];
  /** Weight of each bone of the game. */
  weights: Float32Array[];
  /** Rank of the material of each triangle, then its three corners. */
  parts: number[];
  corners: number[];
}

/** The body as it stands in the library, with relaxed fingers, attached to the bones of the game. */
function body(
  group: THREE.Group,
  rest: THREE.Group,
): Vertices & { bones: THREE.Vector3[]; bind: THREE.Quaternion[]; tips: THREE.Vector3[]; order: string[] } {
  const mesh = group.getObjectsByProperty("type", "SkinnedMesh")[0] as THREE.SkinnedMesh;
  const { skeleton, geometry } = mesh;
  const bones = BONES.map((name) => group.getObjectByName(name) as THREE.Object3D);
  const positions = bones.map(place);
  const bind = bones.map((b) => turnToGame(direction(b)));
  for (const bone of skeleton.bones) if (/Finger/.test(bone.name)) bone.quaternion.copy(rest.getObjectByName(bone.name)!.quaternion);
  group.updateMatrixWorld(true);
  const tips = ["L_Finger22", "R_Finger22", "L_Toe0", "R_Toe0"].map((n) => place(group.getObjectByName(`Bip01_${n}`)!));
  const moves = skeleton.bones.map((b, k) => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, skeleton.boneInverses[k]).multiply(mesh.bindMatrix));
  const turns = moves.map((m) => new THREE.Matrix3().setFromMatrix4(m));
  const goes = skeleton.bones.map((b) => kept(b.name));
  const { position, normal, uv, skinIndex, skinWeight } = geometry.attributes;
  const out: Vertices = { position: [], normal: [], uv: [], weights: [], parts: [], corners: [] };
  const seen = new Map<string, number>();
  const order = [mesh.material].flat().map((m) => m.name);
  const put = (k: number) => {
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    const weights = new Float32Array(BONES.length);
    for (let c = 0; c < 4; c++) {
      const w = skinWeight.getComponent(k, c);
      if (!w) continue;
      const b = skinIndex.getComponent(k, c);
      p.addScaledVector(new THREE.Vector3().fromBufferAttribute(position, k).applyMatrix4(moves[b]), w);
      n.addScaledVector(new THREE.Vector3().fromBufferAttribute(normal, k).applyMatrix3(turns[b]), w);
      for (const g of goes[b]) weights[g] += w / goes[b].length;
    }
    const [q, m] = [toGame(p), toGame(n).normalize()];
    const t: [number, number] = [uv.getX(k), uv.getY(k)];
    const key = [...q.toArray(), ...t].map((v) => Math.round(v * 2e4)).join() + m.toArray().map((v) => Math.round(v * 40));
    let i = seen.get(key);
    if (i === undefined) {
      i = out.position.length;
      seen.set(key, i);
      out.position.push(q);
      out.normal.push(m);
      out.uv.push(t);
      out.weights.push(weights);
    }
    return i;
  };
  // A pair of glasses is left out: its glass would hide the eyes.
  const drawn = geometry.groups.filter((g) => PARTS.some(({ part }) => part.test(order[g.materialIndex ?? 0])));
  for (const g of drawn)
    for (let k = g.start; k < g.start + g.count; k += 3) {
      const t = [put(k), put(k + 1), put(k + 2)];
      if (t[0] === t[1] || t[1] === t[2] || t[0] === t[2]) continue;
      out.parts.push(g.materialIndex ?? 0);
      out.corners.push(...t);
    }
  return { ...out, bones: positions.map(toGame), bind, tips: tips.map(toGame), order };
}

/** Calls `paint` for each pixel of a triangle drawn on a sheet of side `s`; corners in shares of the sheet, y down. */
function draw(c: [number, number][], s: number, paint: (k: number, x: number, y: number) => void) {
  const [[ax, ay], [bx, by], [cx, cy]] = c.map(([x, y]) => [x * s, y * s]);
  const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
  if (Math.abs(area) < 1e-9) return;
  for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y <= Math.min(s - 1, Math.max(ay, by, cy)); y++)
    for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x <= Math.min(s - 1, Math.max(ax, bx, cx)); x++) {
      const [px, py] = [x + 0.5, y + 0.5];
      const u = ((bx - px) * (cy - py) - (cx - px) * (by - py)) / area;
      const v = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) / area;
      if (u >= -0.02 && v >= -0.02 && u + v <= 1.02) paint(y * s + x, x, y);
    }
}

/** Spreads what is painted over the empty parts of a sheet, so that reduced levels never show the background. */
function spread(d: Float32Array, painted: Uint8Array, s: number, channels: number) {
  let edge: number[] = [];
  const done = painted.slice();
  for (let k = 0; k < done.length; k++) if (done[k]) edge.push(k);
  while (edge.length) {
    const next: number[] = [];
    for (const k of edge) {
      const [x, y] = [k % s, (k / s) | 0];
      for (const [a, b] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ]) {
        const q = b * s + a;
        if (a < 0 || b < 0 || a >= s || b >= s || done[q]) continue;
        done[q] = 1;
        for (let c = 0; c < channels; c++) d[q * channels + c] = d[k * channels + c];
        next.push(q);
      }
    }
    edge = next;
  }
}

const linear = (v: number) => (v / 255) ** 2.2;

async function dress(v: ReturnType<typeof body>, { from, bare = [], whole, side: SIDE = USUAL }: Person, name: string) {
  const textures = `Avatars/${from}/Textures/`;
  const n = v.parts.length;
  const part = v.order.map((m) => PARTS.findIndex(({ part }) => part.test(m)));
  /** Place of a corner on the sheet, y down. */
  const spot = (t: number, c: number): [number, number] => {
    const { x, y, w, h } = PARTS[part[v.parts[t]]];
    const [a, b] = v.uv[v.corners[t * 3 + c]];
    return [x + Math.min(1, Math.max(0, a)) * w, y + (1 - Math.min(1, Math.max(0, b))) * h];
  };

  // Pieces of cloth: triangles that touch each other on the sheet.
  const chain = v.position.map((_, i) => i);
  const root = (i: number): number => {
    let r = i;
    while (chain[r] !== r) r = chain[r];
    chain[i] = r;
    return r;
  };
  const corner = new Map<string, number>();
  v.uv.forEach((t, i) => {
    const key = t.map((q) => Math.round(q * 4096)).join();
    const same = corner.get(key);
    if (same === undefined) corner.set(key, i);
    else chain[root(i)] = root(same);
  });
  for (let t = 0; t < n; t++) for (const c of [1, 2]) chain[root(v.corners[t * 3 + c])] = root(v.corners[t * 3]);
  const LEGS = [13, 14, 17, 18];
  const SKIN = [3, 4, 8, 12, BONES.length - 3, BONES.length - 2, BONES.length - 1];
  const FEET = [15, 16, 19, 20];
  const share = new Map<number, { all: number; legs: number; skin: number; feet: number; hips: number }>();
  for (let t = 0; t < n; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => v.position[v.corners[t * 3 + k]]);
    const area = b.clone().sub(a).cross(c.clone().sub(a)).length();
    const r = root(v.corners[t * 3]);
    const s = share.get(r) ?? share.set(r, { all: 0, legs: 0, skin: 0, feet: 0, hips: 0 }).get(r)!;
    const w = v.weights[v.corners[t * 3]];
    const sum = (l: number[]) => l.reduce((q, k) => q + w[k], 0);
    s.all += area;
    s.legs += area * sum(LEGS);
    s.hips += area * w[0];
    s.skin += area * sum(SKIN);
    s.feet += area * sum(FEET);
  }

  const painted = new Uint8Array(SIDE * SIDE);
  /** 1 on the top, 0 on the trousers or the skirt, 0.5 where the color never changes. */
  const cloth = new Float32Array(SIDE * SIDE).fill(0.5);
  const pictures = await Promise.all(
    PARTS.map(async ({ part: p, w, h }) => {
      const m = v.order.find((o) => p.test(o));
      if (!m) return null;
      const size = { width: Math.round(w * SIDE), height: Math.round(h * SIDE), fit: "fill" as const };
      const read = async (kind: string) => {
        try {
          return await tga(await file(`${textures}${m}_${kind}.tga`))
            .resize(size)
            .raw()
            .toBuffer();
        } catch {
          return null;
        }
      };
      return { color: await read("color"), normal: await read("normal"), specular: await read("specular"), ...size };
    }),
  );
  const color = new Float32Array(SIDE * SIDE * 4);
  const relief = new Float32Array(SIDE * SIDE * 3);
  PARTS.forEach(({ x, y }, k) => {
    const q = pictures[k];
    if (!q?.color) return;
    for (let j = 0; j < q.height; j++)
      for (let i = 0; i < q.width; i++) {
        const s = (j * q.width + i) * 4;
        const o = (Math.round(y * SIDE) + j) * SIDE + Math.round(x * SIDE) + i;
        for (let c = 0; c < 4; c++) color[o * 4 + c] = q.color[s + c];
        relief[o * 3] = q.normal?.[s] ?? 128;
        relief[o * 3 + 1] = q.normal?.[s + 1] ?? 128;
        relief[o * 3 + 2] = q.specular ? (q.specular[s] + q.specular[s + 1] + q.specular[s + 2]) / 3 : 30;
      }
  });
  // Which cloth each piece belongs to: 1 for the top, 0 for the bottom, 0.5 for what is never dyed. The hem of a shirt hangs on the hips: its color decides.
  const cover = new Map<number, number>();
  for (const [r, s] of share) {
    const limbs = (s.legs + s.hips * 0.6) / s.all;
    cover.set(r, s.skin / s.all > 0.4 || s.feet / s.all > 0.5 ? 0.5 : whole ? 1 : limbs > 0.45 ? 0 : 1);
  }
  const middle = new Map<number, number[]>();
  for (let t = 0; t < n; t++) {
    if (part[v.parts[t]] !== 0) continue;
    const r = root(v.corners[t * 3]);
    const [x, y] = [0, 1].map((k) => [0, 1, 2].reduce((q, c) => q + spot(t, c)[k] / 3, 0));
    const k = (Math.floor(y * SIDE) * SIDE + Math.floor(x * SIDE)) * 4;
    const m = middle.get(r) ?? middle.set(r, [0, 0, 0, 0]).get(r)!;
    for (let c = 0; c < 3; c++) m[c] += color[k + c];
    m[3]++;
  }
  const mean = (r: number) =>
    middle
      .get(r)!
      .slice(0, 3)
      .map((c) => c / middle.get(r)![3]);
  const sure = (value: number) => {
    const list = [...share]
      .filter(([r, s]) => middle.has(r) && cover.get(r) === value && s.hips / s.all < 0.35)
      .map(([r, s]) => ({ m: mean(r), w: s.all }));
    const all = list.reduce((q, { w }) => q + w, 0);
    return all ? [0, 1, 2].map((c) => list.reduce((q, { m, w }) => q + (m[c] * w) / all, 0)) : null;
  };
  const [bottoms, tops] = [sure(0), sure(1)];
  if (!whole && bottoms && tops)
    for (const [r, s] of share) {
      if (!middle.has(r) || cover.get(r) === 0.5 || s.hips / s.all < 0.35) continue;
      const m = mean(r);
      const far = (q: number[]) => Math.hypot(...q.map((x, c) => x - m[c]));
      cover.set(r, far(tops) < far(bottoms) ? 1 : 0);
    }
  for (let t = 0; t < n; t++) {
    const c = [0, 1, 2].map((k) => spot(t, k));
    const w = v.weights[v.corners[t * 3]];
    const arm = w[6] + w[7] + w[10] + w[11] > 0.5;
    const leg = LEGS.reduce((q, k) => q + w[k], 0) > 0.5;
    const naked = (arm && bare.includes("arms")) || (leg && bare.includes("legs"));
    const value = part[v.parts[t]] !== 0 || naked ? 0.5 : cover.get(root(v.corners[t * 3]))!;
    draw(c, SIDE, (k) => {
      painted[k] = 1;
      cloth[k] = value;
    });
  }
  // The transparent parts of the hair are painted too: their color must not bleed.
  spread(color, painted, SIDE, 4);
  spread(relief, painted, SIDE, 3);
  spread(cloth, painted, SIDE, 1);
  const shine = [0, 1].map((side) => {
    let [sum, count] = [0, 0];
    for (let k = 0; k < cloth.length; k++)
      if (painted[k] && cloth[k] === side) {
        sum += LUMA.reduce((q, l, c) => q + l * linear(color[k * 4 + c]), 0);
        count++;
      }
    return count > 400 ? sum / count : 0;
  });
  const sheet = Buffer.alloc(SIDE * SIDE * 4);
  const detail = Buffer.alloc(SIDE * SIDE * 4);
  for (let k = 0; k < SIDE * SIDE; k++) {
    for (let c = 0; c < 4; c++) sheet[k * 4 + c] = color[k * 4 + c];
    for (let c = 0; c < 3; c++) detail[k * 4 + c] = relief[k * 3 + c];
    detail[k * 4 + 3] = Math.round(cloth[k] * 255);
  }
  const raw = { raw: { width: SIDE, height: SIDE, channels: 4 as const } };
  mkdirSync("public/materials/people", { recursive: true });
  await compress([sharp(sheet, raw)], `public/materials/people/${name}.ktx2`);
  await compress([sharp(detail, raw).resize(SIDE / 2)], `public/materials/people/${name}-relief.ktx2`, { data: true });
  /** Place of every vertex on the sheet, y up. */
  const uv = v.uv.map(() => [0, 0] as [number, number]);
  for (let t = 0; t < n; t++)
    for (const c of [0, 1, 2]) {
      const [x, y] = spot(t, c);
      uv[v.corners[t * 3 + c]] = [x, 1 - y];
    }
  return {
    uv,
    shine,
    sheet: sharp(sheet, raw),
    mask: sharp(Buffer.from(cloth.map((q) => q * 255)), { raw: { width: SIDE, height: SIDE, channels: 1 } }),
  };
}

async function person(name: string, rest: THREE.Group) {
  const p = PEOPLE[name];
  const v = body(await scene(`Avatars/${p.from}/Export/${p.from.split("/")[1]}.fbx`), rest);
  const { uv, shine, sheet, mask } = await dress(v, p, name);
  const count = v.position.length;
  const P = new Float32Array(v.position.flatMap((q) => q.toArray()));
  const looks = new Float32Array(count * 5);
  v.normal.forEach((q, k) => {
    looks.set([...q.toArray(), uv[k][0] * 3, uv[k][1] * 3], k * 5);
  });
  const all = new Uint32Array(v.corners);
  const levels = LEVELS.map(({ triangles, error }) =>
    all.length / 3 <= triangles
      ? all
      : (MeshoptSimplifier.simplifyWithAttributes(all, P, 3, looks, 5, [0.3, 0.3, 0.3, 0.5, 0.5], null, triangles * 3, error, [])[0] as Uint32Array),
  );
  const e = Math.max(...P.map(Math.abs));
  const [skin, weights] = [new Uint8Array(count * 4), new Uint8Array(count * 4)];
  v.weights.forEach((w, k) => {
    const best = [...w.keys()].sort((a, b) => w[b] - w[a]).slice(0, 4);
    const sum = best.reduce((q, b) => q + w[b], 0);
    const parts = best.map((b) => Math.round((w[b] / sum) * 255));
    parts[0] += 255 - parts.reduce((q, b) => q + b, 0);
    skin.set(best, k * 4);
    weights.set(parts, k * 4);
  });
  const hand = (k: number) => {
    // The palm looks across the knuckles: from the first finger to the last, then along the hand.
    const [wrist, tip] = [v.bones[k ? 12 : 8], v.tips[k]];
    const along = tip.clone().sub(wrist).normalize();
    const across = new THREE.Vector3(1, 0, 0);
    const palm = new THREE.Vector3().crossVectors(along, across).normalize();
    return palm.y > 0 ? palm.negate() : palm;
  };
  const round = (q: THREE.Vector3) => q.toArray().map((x) => Math.round(x * 1e4) / 1e4);
  const toe = (k: number) => {
    const t = v.bones[k ? 20 : 16];
    return new THREE.Vector3(t.x + 0.08, t.y, t.z);
  };
  const out = {
    e,
    m: 1,
    p: base64(Int16Array.from(P, (x) => Math.round((x / e) * 32767))),
    n: base64(Int8Array.from(v.normal.flatMap((q) => q.toArray().map((x) => Math.round(x * 127))))),
    u: base64(Int16Array.from(uv.flat(), (x) => Math.round(x * 32767))),
    i: base64(Uint16Array.from(levels[0])),
    i2: base64(Uint16Array.from(levels[1])),
    i3: base64(Uint16Array.from(levels[2])),
    g: false,
    oi: base64(skin),
    ow: base64(weights),
    bones: v.bones.map(round),
    ends: [v.tips[0], v.tips[1], toe(0), toe(1)].map(round),
    palms: [hand(0), hand(1)].map(round),
    bind: v.bind.map((q) => q.toArray().map((x) => Math.round(x * 1e5) / 1e5)),
    shine: shine.map((x) => Math.round(x * 1e4) / 1e4),
    woman: /Female/.test(p.from),
  };
  mkdirSync("public/models/people", { recursive: true });
  const json = JSON.stringify(out);
  writeFileSync(`public/models/people/${name}.json`, json);
  const tall = Math.max(...v.position.map((q) => q.y));
  console.log(
    `${name.padEnd(11)} ${tall.toFixed(2)} m, ${count} vertices, ${levels.map((l) => l.length / 3).join(" / ")} triangles, ${Math.round(json.length / 1024)} KB, cloth ${out.shine.join(" and ")}`,
  );
  return { name, sheet, mask };
}

if (process.argv[1]?.endsWith("characters.ts")) {
  const { values, positionals } = parseArgs({ options: { proof: { type: "string" } }, allowPositionals: true });
  await MeshoptSimplifier.ready;
  const rest = await scene(REST);
  const names = positionals[0]?.split(",") ?? Object.keys(PEOPLE);
  const proofs: OverlayOptions[] = [];
  for (const [k, name] of names.entries()) {
    const { sheet, mask } = await person(name, rest);
    if (!values.proof) continue;
    const [left, top] = [(k % 6) * 300, Math.floor(k / 6) * 600];
    proofs.push({ input: await sheet.resize(300, 300).flatten({ background: "#a0a" }).png().toBuffer(), left, top });
    proofs.push({ input: await mask.resize(300, 300).toColourspace("srgb").png().toBuffer(), left, top: top + 300 });
  }
  if (values.proof)
    await sharp({ create: { width: 1800, height: Math.ceil(names.length / 6) * 600, channels: 3, background: "#000" } })
      .composite(proofs)
      .jpeg({ quality: 85 })
      .toFile(values.proof);
}
