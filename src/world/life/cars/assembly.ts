import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { box, cylinder, parts } from "../../helpers3d.ts";
import type { CarDesign, Dimensions } from "./design.ts";
import { PIECE } from "./paint.ts";
import { edgeAt, type Points, skin } from "./skin.ts";

const BLACK = 0x0a0b0c;

/** Slices along the body and the cabin, points between two vertices of a section, and whether small parts are added. */
export interface Fineness {
  body: number;
  cabin: number;
  section: number;
  trim: boolean;
}
export const NEAR: Fineness = { body: 36, cabin: 30, section: 3, trim: true };
export const FAR: Fineness = { body: 14, cabin: 12, section: 1, trim: false };

/** Black lip around a wheel arch, laid on the body. */
function lip({ body, dimensions }: CarDesign, axle: number, side: number, segments: number) {
  const p: THREE.Vector3[] = [];
  for (let k = 0; k <= 30; k++) {
    const a = -0.38 + ((Math.PI + 0.76) * k) / 30;
    const [x, y] = [axle + Math.cos(a) * dimensions.arch, dimensions.radius + Math.sin(a) * dimensions.arch];
    if (y > 0.22) p.push(new THREE.Vector3(x, y, side * (edgeAt(body, x, y) + 0.002)));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), segments, 0.015, 5);
}

/** Keeps only the triangles above the height `y`: nothing hangs below the body. */
function above(shape: THREE.BufferGeometry, y: number) {
  const f = shape.index ? shape.toNonIndexed() : shape;
  const p = f.attributes.position;
  const kept = Array.from({ length: p.count / 3 }, (_, k) => k * 3).filter((k) => Math.max(p.getY(k), p.getY(k + 1), p.getY(k + 2)) > y);
  f.setIndex(kept.flatMap((k) => [k, k + 1, k + 2]));
  return f.toNonIndexed();
}

/** Turns a surface inside out: it is seen from the hollow side. */
function insideOut(shape: THREE.BufferGeometry) {
  const f = shape.index ? shape.toNonIndexed() : shape;
  const { position, normal } = f.attributes;
  for (const a of [position, normal]) {
    for (let k = 0; k < a.count; k += 3) {
      const [x, y, z] = [a.getX(k + 1), a.getY(k + 1), a.getZ(k + 1)];
      a.setXYZ(k + 1, a.getX(k + 2), a.getY(k + 2), a.getZ(k + 2));
      a.setXYZ(k + 2, x, y, z);
    }
  }
  for (let k = 0; k < normal.count; k++) normal.setXYZ(k, -normal.getX(k), -normal.getY(k), -normal.getZ(k));
  return f;
}

/** Everything added to the painted body: underside, wheel arches, mirrors, number plates without a number. */
function trim(design: CarDesign, segments: number): [THREE.BufferGeometry, number][] {
  const { front, rear, radius, arch, track, length } = design.dimensions;
  // Under a truck, the chassis is higher than its axles.
  const under = Math.max(radius * 0.62, design.body(0)[0][1] - 0.1);
  const l: [THREE.BufferGeometry, number][] = [[box(length - 1, 0.05, 1.4, 0, under), BLACK], ...design.parts()];
  for (const side of [-1, 1])
    for (const axle of [front, rear]) {
      const barrel = new THREE.CylinderGeometry(arch + 0.012, arch + 0.012, 0.44, segments, 1, true).rotateX(Math.PI / 2);
      const back = new THREE.CircleGeometry(arch + 0.012, segments).rotateY(side > 0 ? 0 : Math.PI);
      l.push(
        [lip(design, axle, side, segments), BLACK],
        [above(insideOut(barrel.translate(axle, radius, side * (track - 0.12))), 0.2), 0x040404],
        [above(back.translate(axle, radius, side * (track - 0.33)), 0.2), 0x040404],
      );
    }
  for (const [x, y] of design.plates) {
    l.push([box(0.008, 0.11, 0.44, x, y), 0xf1f2ef]);
    for (const side of [-1, 1]) l.push([box(0.008, 0.11, 0.04, x, y, side * 0.24), 0x1d3f9a]);
  }
  return l;
}

/** The whole car except its wheels, in one mesh: a single draw call per car, or for a whole row of them. */
export function assemble(design: CarDesign, fineness: Fineness) {
  const color = new THREE.Color();
  const piece = (shape: THREE.BufferGeometry, kind: number, hue = 0xffffff) => {
    const f = shape.index ? shape.toNonIndexed() : shape;
    const n = f.attributes.position.count;
    color.set(hue);
    f.setAttribute("piece", new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [color.r, color.g, color.b, kind]).flat(), 4));
    if (!f.attributes.uv) f.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
    return f;
  };
  return mergeGeometries([
    piece(skin(design.body, design.bodyEnds, fineness.body, fineness.section), PIECE.body),
    piece(skin(design.cabin, design.cabinEnds, fineness.cabin, fineness.section), PIECE.cabin),
    ...(fineness.trim ? trim(design, 18).map(([shape, hue]) => piece(shape, PIECE.part, hue)) : []),
  ])!;
}

/** Tire, spoked rim and disc. `segments` around the wheel; below 12 the spokes become a plain hubcap. */
export function wheel({ radius: r }: Dimensions, rim: number, segments = 48) {
  const lathe = (p: Points) =>
    new THREE.LatheGeometry(
      p.map(([a, b]) => new THREE.Vector2(a, b)),
      segments,
    ).rotateX(Math.PI / 2);
  const flat = (g: THREE.BufferGeometry, z: number) => g.rotateX(Math.PI / 2).translate(0, 0, z);
  const hollow = r - 0.097;
  const tire = lathe([
    [hollow, -0.13],
    [r - 0.03, -0.135],
    [r - 0.004, -0.11],
    [r, -0.06],
    [r, 0.06],
    [r - 0.004, 0.11],
    [r - 0.03, 0.135],
    [hollow + 0.007, 0.13],
  ]);
  if (segments < 12)
    return parts([
      [tire, 0x0b0b0c],
      [flat(cylinder(hollow, hollow, 0.02, 0, 0, 0, segments), 0.1), rim],
    ]);
  const barrel = lathe([
    [hollow + 0.007, 0.13],
    [hollow - 0.005, 0.118],
    [hollow - 0.017, 0.06],
    [hollow - 0.02, -0.12],
  ]);
  const spokes = Array.from({ length: 10 }, (_, k): [THREE.BufferGeometry, number] => {
    const a = (k * Math.PI) / 5 + (k % 2 ? 0.13 : -0.13);
    return [
      box(hollow - 0.045, 0.026, 0.03, hollow / 2 + 0.017)
        .rotateY(-0.16)
        .translate(0, 0, 0.068)
        .rotateZ(a),
      rim,
    ];
  });
  return parts([
    [tire, 0x0b0b0c],
    [barrel, 0x2a2d31],
    [flat(cylinder(hollow - 0.07, hollow - 0.07, 0.026, 0, -0.013, 0, segments), 0.02), 0x8d9196],
    [flat(cylinder(0.052, 0.046, 0.05, 0, 0, 0, Math.min(20, segments)), 0.055), 0x1b1d20],
    ...spokes,
  ]);
}

/** Simplified envelope of a car: it is only used to cast shadows. */
export function shadowShell(design: CarDesign) {
  const { body, bodyEnds, cabin, cabinEnds } = design;
  const envelope = (x: number): Points => {
    const low = body(x).filter(([l]) => l > 0);
    const wide = Math.max(...low.map(([l]) => l));
    const top = Math.max(...body(x).map(([, h]) => h));
    if (x < cabinEnds[0] || x > cabinEnds[1])
      return [
        [wide * 0.96, 0.2],
        [wide, Math.min(0.8, top)],
        [wide * 0.8, top - 0.02],
      ];
    const up = cabin(x);
    const roof = Math.max(...up.map(([, h]) => h));
    return [
      [wide * 0.96, 0.2],
      [wide, 0.8],
      [Math.min(wide, up[3][0]), roof - 0.02],
    ];
  };
  const n = 14;
  const pos: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= n; i++) {
    const x = bodyEnds[0] + ((bodyEnds[1] - bodyEnds[0]) * i) / n;
    const [foot, side, top] = envelope(x);
    for (const [z, y] of [foot, side, top]) pos.push(x, y, -z);
    for (const [z, y] of [top, side, foot]) pos.push(x, y, z);
  }
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 6; k++) {
      const [q, r] = [i * 6 + k, i * 6 + ((k + 1) % 6)];
      index.push(q, r, q + 6, r, r + 6, q + 6);
    }
  for (const o of [0, n * 6]) for (let k = 1; k < 5; k++) index.push(o, o + k, o + k + 1);
  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  shape.setIndex(index);
  return shape;
}
