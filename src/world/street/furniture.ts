import * as THREE from "three";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { decode, type MeshData, readTexture } from "../../data/mesh.ts";
import { readJSON } from "../../data/reading.ts";
import type { Zone } from "../../data/zone.ts";
import { applyLighting } from "../../rendering/atmosphere.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { box, cylinder, drawing, type Pose, parts, repeat, text } from "../helpers3d.ts";

type Item = "glass" | "kiosk" | "cabinet" | "fence" | "bench" | "backrestBench" | "stoneBench" | "fountain";
const geo = {} as Record<Item, THREE.BufferGeometry>;
let mat: THREE.MeshStandardMaterial;
/** Free objects converted by tools/materials/furniture.py. */
export async function loadFurniture(lite: boolean) {
  const t = async (n: string, srvb = false) => {
    const texture = await readTexture(`materials/furniture-${n}.webp`, lite ? 1024 : 0);
    texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
    if (srvb) texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
  };
  const [d, texture2, texture3, r] = await Promise.all([
    readJSON<Record<string, MeshData>>("models/furniture.json"),
    t("color", true),
    t("material"),
    t("relief"),
  ]);
  for (const k in d) geo[k as Item] = decode(d[k]);
  mat = applyLighting(
    new THREE.MeshStandardMaterial({
      map: texture2,
      aoMap: texture3,
      roughnessMap: texture3,
      metalnessMap: texture3,
      normalMap: r,
      roughness: 1,
      metalness: 1,
    }),
  );
}
const std = (o: THREE.MeshStandardMaterialParameters = {}) =>
  applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1, ...o }));

/** 240-liter wheeled bin: flared vat, domed lid, wheels and handle. */
function tub() {
  const flare = (geometry: THREE.BufferGeometry, f: (y: number) => [number, number]) => {
    const p = geometry.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const [a, b] = f(p.getY(k));
      p.setX(k, p.getX(k) * a);
      p.setZ(k, p.getZ(k) * b);
    }
    return toCreasedNormals(geometry, 0.5);
  };
  const vat = flare(new THREE.BoxGeometry(0.66, 0.92, 0.56, 6, 6, 6).translate(0, 0.52, 0), (y) => [
    0.72 + 0.28 * ((y - 0.06) / 0.92),
    0.8 + 0.2 * ((y - 0.06) / 0.92),
  ]);
  const ribs = [-0.16, 0, 0.16].map((z): [THREE.BufferGeometry, number] => [box(0.012, 0.62, 0.05, 0.292, 0.55, z).rotateZ(0), 0x33383a]);
  const body = parts([
    [vat, 0x3a4042],
    ...ribs,
    [box(0.71, 0.05, 0.6, 0, 0.96, 0), 0x33383a],
    ...[-0.24, 0.24].map((z): [THREE.BufferGeometry, number] => [
      new THREE.CylinderGeometry(0.1, 0.1, 0.045, 16).rotateX(Math.PI / 2).translate(-0.27, 0.1, z),
      0x141516,
    ]),
    [new THREE.CylinderGeometry(0.014, 0.014, 0.5, 8).rotateX(Math.PI / 2).translate(-0.4, 1, 0), 0x2b2f31],
  ]);
  const geometry2 = new THREE.BoxGeometry(0.74, 0.07, 0.61, 8, 1, 6).translate(0, 1.02, 0);
  const p = geometry2.attributes.position;
  for (let k = 0; k < p.count; k++)
    if (p.getY(k) > 1.03) p.setY(k, p.getY(k) + 0.055 * (1 - (p.getX(k) / 0.37) ** 2) * (1 - (p.getZ(k) / 0.31) ** 4));
  return { body, lid: toCreasedNormals(geometry2, 0.6) };
}
/** Bin with a transparent bag on a mast, the common model in Île-de-France. */
function bin() {
  const pr: THREE.Vector2[] = [];
  for (let k = 0; k <= 12; k++) {
    const t = k / 12;
    pr.push(
      new THREE.Vector2(0.012 + 0.2 * Math.sin(Math.min(1, t * 1.9 + 0.08) * Math.PI * 0.5) * (0.94 + 0.06 * Math.sin(t * 9)), 0.32 + t * 0.62),
    );
  }
  const bag = new THREE.LatheGeometry(pr, 28);
  const q = bag.attributes.position;
  for (let k = 0; k < q.count; k++) {
    const a = Math.atan2(q.getZ(k), q.getX(k));
    const f = 1 + 0.05 * Math.sin(a * 9 + q.getY(k) * 7) + 0.03 * Math.sin(a * 17 - q.getY(k) * 13);
    q.setX(k, q.getX(k) * f + 0.27);
    q.setZ(k, q.getZ(k) * f);
  }
  bag.computeVertexNormals();
  return {
    mat: parts([
      [cylinder(0.038, 0.038, 1.12, 0, 0, 0, 12), 0x2d3335],
      [cylinder(0.042, 0.03, 0.03, 0, 1.12, 0, 12), 0x2d3335],
      [new THREE.TorusGeometry(0.215, 0.016, 8, 28).rotateX(Math.PI / 2).translate(0.27, 0.95, 0), 0x3b4244],
      [box(0.07, 0.05, 0.05, 0.05, 0.95, 0), 0x3b4244],
      [new THREE.CylinderGeometry(0.235, 0.235, 0.02, 28).translate(0.27, 1.12, 0), 0x3b4244],
      [box(0.02, 0.18, 0.02, 0.1, 1.04, 0), 0x3b4244],
      [box(0.02, 0.18, 0.02, 0.44, 1.04, 0), 0x3b4244],
    ]),
    bag,
  };
}
/** A real street lamp read on a photo: its foot, the heading of its arm, and its height when its shadow gives it. */
export interface LampSurvey {
  p: V2;
  heading: number;
  h?: number;
}
/** Height of the usual street lamp, and how far its lantern reaches. */
export const LAMP = { high: 7.77, arm: 1.72 };
/** Street lamp: bolted base, hatch, tapered shaft, one-piece curved arm and flat LED lantern. Returns the metal and the glass. */
export function lampPost(): { mat: THREE.BufferGeometry; pane: THREE.BufferGeometry } {
  const n = 0x232c2c;
  const V = (x: number, y: number) => new THREE.Vector3(x, y, 0);
  const crook = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3([V(0, 7.05), V(0.015, 7.32), V(0.13, 7.58), V(0.42, 7.72), V(0.9, 7.76), V(1.46, 7.77)]),
    22,
    0.034,
    10,
  );
  const head = new THREE.Shape();
  const [a, b, r] = [0.34, 0.125, 0.06];
  head
    .moveTo(-a + r, -b)
    .lineTo(a - r, -b)
    .quadraticCurveTo(a, -b, a, -b + r)
    .lineTo(a, b - r)
    .quadraticCurveTo(a, b, a - r, b)
    .lineTo(-a + r, b)
    .quadraticCurveTo(-a, b, -a, b - r)
    .lineTo(-a, -b + r)
    .quadraticCurveTo(-a, -b, -a + r, -b);
  const lantern = new THREE.ExtrudeGeometry(head, {
    depth: 0.05,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 5,
  })
    .rotateX(-Math.PI / 2)
    .translate(1.72, 7.735, 0);
  return {
    mat: parts([
      [new THREE.CylinderGeometry(0.042, 0.082, 7.1, 16).translate(0, 3.55, 0), n],
      [cylinder(0.165, 0.165, 0.035, 0, 0, 0, 20), 0x3a4242],
      [cylinder(0.108, 0.1, 1.0, 0, 0.03, 0, 16), n],
      [cylinder(0.112, 0.088, 0.05, 0, 1.02, 0, 16), n],
      [box(0.015, 0.34, 0.1, 0.1, 0.52, 0), 0x2f3939],
      ...[0, 1, 2, 3].map((k): [THREE.BufferGeometry, number] => [
        cylinder(0.014, 0.014, 0.05, Math.cos(k * 1.571 + 0.785) * 0.135, 0.03, Math.sin(k * 1.571 + 0.785) * 0.135, 6),
        0x6d7476,
      ]),
      [crook, n],
      [cylinder(0.046, 0.046, 0.16, 0, 6.98, 0, 14), n],
      [new THREE.CylinderGeometry(0.045, 0.045, 0.14, 12).rotateZ(Math.PI / 2).translate(1.42, 7.768, 0), n],
      [lantern, n],
      ...[-0.18, -0.06, 0.06, 0.18].map((x): [THREE.BufferGeometry, number] => [box(0.012, 0.03, 0.2, 1.72 + x, 7.81, 0), 0x1c2424]),
    ]),
    pane: box(0.5, 0.006, 0.17, 1.74, 7.722, 0),
  };
}
/** The steel post of the streets of Saint-Denis: charcoal gray, flat top, a groove under its head. No white ring: photos of 17/07/2022. */
const bollard = () =>
  parts([
    [cylinder(0.045, 0.045, 0.8, 0, 0, 0, 14), 0x2f3538],
    [cylinder(0.036, 0.036, 0.03, 0, 0.8, 0, 14), 0x1d2123],
    [cylinder(0.045, 0.045, 0.13, 0, 0.83, 0, 14), 0x2f3538],
    [new THREE.CylinderGeometry(0.036, 0.045, 0.012, 14).translate(0, 0.966, 0), 0x3a4144],
  ]);
const hoop = () =>
  parts([
    [cylinder(0.025, 0.025, 0.62, 0, 0, -0.32, 10), 0x9da2a5],
    [cylinder(0.025, 0.025, 0.62, 0, 0, 0.32, 10), 0x9da2a5],
    [new THREE.TorusGeometry(0.14, 0.025, 8, 12, Math.PI / 2).rotateY(Math.PI / 2).translate(0, 0.62, -0.18), 0x9da2a5],
    [new THREE.TorusGeometry(0.14, 0.025, 8, 12, Math.PI / 2).rotateY(-Math.PI / 2).translate(0, 0.62, 0.18), 0x9da2a5],
    [new THREE.CylinderGeometry(0.025, 0.025, 0.36, 10).rotateX(Math.PI / 2).translate(0, 0.76, 0), 0x9da2a5],
  ]);
/** Yellow mailbox on a stand, without a brand. */
const letters = () =>
  parts([
    [box(0.34, 0.62, 0.42, 0, 0.98, 0), 0xf2b705],
    [
      new THREE.CylinderGeometry(0.17, 0.17, 0.42, 20, 1, false, 0, Math.PI)
        .rotateZ(Math.PI / 2)
        .rotateY(Math.PI / 2)
        .translate(0, 1.29, 0),
      0xf2b705,
    ],
    [box(0.012, 0.035, 0.27, 0.172, 1.18, 0), 0x0c0d0e],
    [box(0.03, 0.02, 0.3, 0.18, 1.21, 0), 0xd49f04],
    [box(0.01, 0.2, 0.3, 0.171, 0.95, 0), 0xf6f4ec],
    [box(0.012, 0.03, 0.26, 0.173, 1.02, 0), 0x1a4b8c],
    ...[0.985, 0.955, 0.925, 0.895].map((y): [THREE.BufferGeometry, number] => [box(0.012, 0.008, 0.22, 0.1725, y, 0), 0x6b7076]),
    [box(0.16, 0.68, 0.2, 0, 0.34, 0), 0x34393c],
    [box(0.3, 0.03, 0.34, 0, 0.015, 0), 0x34393c],
  ]);
const machine = () =>
  parts([
    [box(0.6, 1.72, 0.72, 0, 0.86, 0), 0x2f3d4b],
    [box(0.66, 0.06, 0.78, 0, 1.75, 0), 0x222c36],
    [box(0.03, 0.34, 0.44, 0.3, 1.3, 0.02), 0x0a0d11],
    [box(0.02, 0.29, 0.39, 0.31, 1.3, 0.02), 0x9fd0e8],
    [box(0.03, 0.16, 0.22, 0.3, 0.96, 0.12), 0x15191d],
    [box(0.03, 0.09, 0.1, 0.3, 0.99, -0.16), 0xc8ccd0],
    [box(0.04, 0.16, 0.4, 0.29, 0.6, 0), 0x12161a],
    [box(0.02, 0.1, 0.62, 0.31, 1.62, 0), 0xe7eaec],
  ]);
const tramSignal = () =>
  parts([
    [cylinder(0.045, 0.045, 2.6, 0, 0, 0, 12), 0x2b3032],
    [box(0.16, 0.72, 0.26, 0.02, 2.55, 0), 0x0d0f10],
    [new THREE.CylinderGeometry(0.09, 0.09, 0.01, 20).rotateZ(Math.PI / 2).translate(0.105, 2.75, 0), 0x191c1e],
    [box(0.012, 0.13, 0.028, 0.112, 2.75, 0), 0xf4f6f8],
    [new THREE.CylinderGeometry(0.09, 0.09, 0.01, 20).rotateZ(Math.PI / 2).translate(0.105, 2.52, 0), 0x16181a],
    [new THREE.CylinderGeometry(0.09, 0.09, 0.01, 20).rotateZ(Math.PI / 2).translate(0.105, 2.3, 0), 0x16181a],
  ]);
const smoothed = () =>
  parts([
    [box(0.3, 1.05, 0.3, 0, 0.525, 0), 0xe3a21a],
    [box(0.34, 0.05, 0.34, 0, 1.07, 0), 0x2b2f31],
    ...Array.from({ length: 8 }, (_, k): [THREE.BufferGeometry, number] => [
      box(0.045, 0.09, 0.5, 0.18, 0.92, 0.35 + k * 0.5),
      k % 2 ? 0xc3161c : 0xf2f2ee,
    ]),
  ]);

export interface Poses {
  bins: Pose[];
  glass: Pose[];
  markers: Pose[];
  tubs: Pose[];
  benches: Pose[];
  stoneBenches: Pose[];
  cabinets: Pose[];
  fences: Pose[];
  bollards: Pose[];
  hoops: Pose[];
  letters: Pose[];
  machines: Pose[];
  plans: Pose[];
  fountains: Pose[];
  signals: Pose[];
  rails: Pose[];
}
export const empties = (): Poses => ({
  bins: [],
  glass: [],
  markers: [],
  tubs: [],
  benches: [],
  stoneBenches: [],
  cabinets: [],
  fences: [],
  bollards: [],
  hoops: [],
  letters: [],
  machines: [],
  plans: [],
  fountains: [],
  signals: [],
  rails: [],
});
/** District plan shown on information panels: drawn from the data of the zone. */
function districtPlan(zone: Zone) {
  const e = zone.frame;
  const L0 = e.x1 - e.x0;
  return drawing(1.1, 1.6, 420, (context, L, H) => {
    context.fillStyle = "#f3f0e6";
    context.fillRect(0, 0, L, H);
    context.fillStyle = "#17395f";
    context.fillRect(0, 0, L, H * 0.11);
    context.fillStyle = "#fff";
    text(context, "PLAN DU QUARTIER", L / 2, H * 0.058, H * 0.042, L * 0.86);
    const k = (L * 0.92) / L0;
    const X = (p: V2): V2 => [L * 0.04 + (p[0] - e.x0) * k, H * 0.14 + (p[1] - e.z0) * k];
    context.save();
    context.beginPath();
    context.rect(L * 0.04, H * 0.14, L * 0.92, L * 0.92);
    context.clip();
    context.fillStyle = "#e4e9d6";
    context.fillRect(0, 0, L, H);
    const poly = (a: V2[]) => {
      context.beginPath();
      a.forEach((p, i) => {
        const q = X(p);
        i ? context.lineTo(...q) : context.moveTo(...q);
      });
    };
    for (const g of zone.water.flat()) {
      poly(g[0]);
      context.fillStyle = "#9cc7de";
      context.fill();
    }
    context.lineCap = context.lineJoin = "round";
    for (const [c, w] of [
      ["#c9c2b2", 3.4],
      ["#ffffff", 0],
    ] as [string, number][])
      for (const r of zone.roads) {
        poly(r.pts as V2[]);
        context.strokeStyle = c;
        context.lineWidth = ((r.width ?? 4) + 3 + w) * k;
        context.stroke();
      }
    for (const building of zone.buildings)
      for (const p of building.polys) {
        poly(p[0] as V2[]);
        context.closePath();
        context.fillStyle = "#cbbfae";
        context.fill();
      }
    context.strokeStyle = "#8d8522";
    context.lineWidth = 2.4 * k;
    for (const o of zone.osm)
      if (o.tags.railway === "tram" && o.pts.length > 1) {
        poly(o.pts as V2[]);
        context.stroke();
      }
    context.fillStyle = "#3b3f44";
    const seenOnes = new Set<string>();
    for (const r of zone.roads)
      if (r.name && !seenOnes.has(r.name) && r.pts.length > 1) {
        const a = X(r.pts[0] as V2);
        const b = X(r.pts[r.pts.length - 1] as V2);
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l < L * 0.16) continue;
        seenOnes.add(r.name);
        context.save();
        context.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        let c = Math.atan2(b[1] - a[1], b[0] - a[0]);
        if (Math.cos(c) < 0) c += Math.PI;
        context.rotate(c);
        text(context, r.name, 0, 0, H * 0.013, l * 0.9);
        context.restore();
      }
    context.restore();
    context.fillStyle = "#4b5055";
    for (let i = 0; i < 9; i++)
      context.fillRect(L * (0.05 + (i % 3) * 0.31), H * (0.82 + Math.floor(i / 3) * 0.045), L * (0.2 + ((i * 37) % 9) * 0.01), H * 0.012);
  });
}
let mPlan: THREE.MeshStandardMaterial | null = null;
/** District plan, shared by panels and shelters. */
export function planMaterial(zone: Zone) {
  if (!mPlan) {
    const texture = districtPlan(zone);
    mPlan = applyLighting(
      new THREE.MeshStandardMaterial({ map: texture, roughness: 0.18, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 0.04 }),
    );
  }
  return mPlan;
}
export function pose(P: Poses, zone: Zone): THREE.Group {
  const group = new THREE.Group();
  const isFree = (g: Item, l: Pose[]) => {
    if (l.length) group.add(repeat(geo[g], mat, l));
  };
  const painted = std();
  const steel = std({ roughness: 0.38, metalness: 0.75 });
  const met = (g: () => THREE.BufferGeometry, l: Pose[], material: THREE.Material = painted) => {
    if (l.length) group.add(repeat(g(), material, l));
  };
  isFree("glass", P.glass);
  isFree("kiosk", P.markers);
  isFree("cabinet", P.cabinets);
  isFree("fence", P.fences);
  isFree("backrestBench", P.benches);
  isFree("stoneBench", P.stoneBenches);
  isFree("fountain", P.fountains);
  if (P.bins.length) {
    const c = bin();
    group.add(
      repeat(c.mat, steel, P.bins),
      repeat(
        c.bag,
        applyLighting(
          new THREE.MeshPhysicalMaterial({
            color: 0x9db3a4,
            roughness: 0.28,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.72,
            depthWrite: true,
          }),
        ),
        P.bins,
      ),
    );
    group.add(
      repeat(
        new THREE.SphereGeometry(0.15, 12, 8).scale(1, 0.9, 1).translate(0.27, 0.5, 0),
        applyLighting(new THREE.MeshStandardMaterial({ color: 0x4a4640, roughness: 1 })),
        P.bins,
        false,
      ),
    );
  }
  if (P.tubs.length) {
    const b = tub();
    group.add(
      repeat(
        b.body,
        std({ roughness: 0.62, metalness: 0 }),
        P.tubs.map(({ tint: _, ...p }) => p),
      ),
      repeat(b.lid, applyLighting(new THREE.MeshStandardMaterial({ roughness: 0.5 })), P.tubs),
    );
  }
  met(bollard, P.bollards, std({ roughness: 0.45, metalness: 0.4 }));
  met(hoop, P.hoops, steel);
  met(letters, P.letters, std({ roughness: 0.4, metalness: 0 }));
  met(machine, P.machines, std({ roughness: 0.4, metalness: 0.2 }));
  met(tramSignal, P.signals);
  met(smoothed, P.rails);
  if (P.plans.length) {
    group.add(
      repeat(
        parts([
          [box(0.12, 2.05, 0.07, 0, 1.02, -0.62), 0x2f3638],
          [box(0.12, 2.05, 0.07, 0, 1.02, 0.62), 0x2f3638],
          [box(0.1, 1.74, 1.18, 0, 1.2, 0), 0x3a4143],
          [box(0.16, 0.05, 1.34, 0, 2.08, 0), 0x2f3638],
        ]),
        steel,
        P.plans,
      ),
    );
    const material = planMaterial(zone);
    for (const s of [0, Math.PI])
      group.add(
        repeat(
          new THREE.PlaneGeometry(1.1, 1.6)
            .rotateY(Math.PI / 2)
            .translate(0.053, 1.2, 0)
            .rotateY(s),
          material,
          P.plans,
          false,
        ),
      );
  }
  return group;
}
