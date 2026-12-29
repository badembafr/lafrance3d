import * as THREE from "three";
import type { V2 } from "../../shared/coordinates.ts";
import { rand } from "../../shared/random.ts";
import { box, cylinder, drawing, type Pose, parts, repeat, text } from "../helpers3d.ts";
import type { Placing } from "./placing.ts";
import type { Storefront } from "./shopfronts.ts";

type Part = [THREE.BufferGeometry, number];
const WOOD = 0xa9814f;
const DARK = 0x2c2a28;

/** Trays of fruit and vegetables on a slope, facing +x. */
function fruitStand(fine: boolean, seed: number) {
  const l: Part[] = [
    [box(0.62, 0.5, 1.5, 0, 0.25), seed ? 0x8a6238 : 0x3d6b45],
    [box(0.04, 0.3, 1.5, -0.3, 0.75), WOOD],
  ];
  const random = rand(77 + seed);
  const hues = [0xd9731b, 0xb3231c, 0x6e9a2c, 0xe0b02c, 0x5a1f3c, 0x8a5a34, 0xc9432b, 0x3f7a34];
  for (let row = 0; row < 2; row++)
    for (let k = 0; k < 4; k++) {
      const [x, y, z] = [0.16 - row * 0.32, 0.56 + row * 0.16, -0.555 + k * 0.37];
      const tray = box(0.31, 0.09, 0.35).rotateZ(-0.32).translate(x, y, z);
      l.push([tray, WOOD]);
      const hue = new THREE.Color(hues[(k * (seed ? 5 : 3) + row * (seed ? 3 : 5) + seed) % hues.length]);
      const n = fine ? 5 : 3;
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const [a, b] = [((i + 0.5) / n - 0.5) * 0.28, ((j + 0.5) / n - 0.5) * 0.32];
          const fruit = new THREE.IcosahedronGeometry(0.15 / n + 0.008, fine ? 1 : 0).translate(
            x + a * 0.95,
            y + 0.075 - a * 0.32 + random() * 0.012,
            z + b,
          );
          l.push([
            fruit,
            hue
              .clone()
              .multiplyScalar(0.8 + random() * 0.35)
              .getHex(),
          ]);
        }
      l.push([box(0.004, 0.07, 0.11).translate(x + 0.165, y + 0.01, z), 0xf2efe4]);
    }
  return parts(l);
}
/** Round table and two chairs, seats toward the table. */
function bistro() {
  const l: Part[] = [
    [cylinder(0.32, 0.32, 0.025, 0, 0.72, 0, 20), 0x7c2f2a],
    [cylinder(0.025, 0.025, 0.72, 0, 0, 0, 8), DARK],
    [cylinder(0.2, 0.16, 0.03, 0, 0, 0, 14), DARK],
    [cylinder(0.035, 0.04, 0.08, 0.1, 0.745, 0.06, 10), 0xe9e6dc],
  ];
  for (const side of [-1, 1]) {
    const z = side * 0.62;
    l.push([box(0.38, 0.03, 0.38, 0, 0.45, z), 0xb9935a]);
    for (const h of [0.6, 0.72, 0.84]) l.push([box(0.36, 0.06, 0.02, 0, h, z + side * 0.19), 0xb9935a]);
    for (const x of [-0.17, 0.17]) {
      l.push([cylinder(0.011, 0.011, 0.9, x, 0, z + side * 0.19, 6), DARK], [cylinder(0.011, 0.011, 0.45, x, 0, z - side * 0.17, 6), DARK]);
    }
  }
  return parts(l);
}
/** Buckets of flowers on two steps. */
function flowers() {
  const l: Part[] = [
    [box(0.3, 0.02, 1.3, 0.16, 0.22), WOOD],
    [box(0.3, 0.02, 1.3, -0.16, 0.5), WOOD],
    [box(0.02, 0.5, 1.3, -0.3, 0.25), WOOD],
  ];
  const random = rand(31);
  const hues = [0xd23a5a, 0xf0d23c, 0xf3f1ea, 0xc56ad0, 0xe8842c, 0xe9a0b4];
  for (let row = 0; row < 2; row++)
    for (let k = 0; k < 5; k++) {
      const [x, y, z] = [0.16 - row * 0.32, 0.23 + row * 0.28, -0.52 + k * 0.26];
      l.push([cylinder(0.075, 0.095, 0.2, x, y, z, 10), 0x5c6468]);
      for (let i = 0; i < 9; i++) {
        const [a, b, h] = [(random() - 0.5) * 0.2, (random() - 0.5) * 0.2, 0.24 + random() * 0.16];
        l.push([new THREE.IcosahedronGeometry(0.042, 0).translate(x + a, y + h, z + b), hues[(k + row * 2) % hues.length]]);
        l.push([new THREE.IcosahedronGeometry(0.05, 0).translate(x + a * 0.8, y + h - 0.07, z + b * 0.8), 0x3d6a2e]);
      }
    }
  return parts(l);
}
/** Trolleys pushed into one another, along the wall: wire baskets on four wheels. */
function trolleys() {
  const l: Part[] = [];
  const WIRE = 0x9aa0a4;
  for (let i = 0; i < 4; i++) {
    const z = (i - 1.5) * 0.26;
    for (const y of [0.48, 0.62, 0.76, 0.9]) {
      // Wider at the top and at the handle, like a real one.
      const [wide, long] = [0.36 + (y - 0.48) * 0.28, 0.6 + (y - 0.48) * 0.4];
      for (const side of [-1, 1])
        l.push([box(0.01, 0.01, long, (side * wide) / 2, y, z), WIRE], [box(wide, 0.01, 0.01, 0, y, z + (side * long) / 2), WIRE]);
    }
    for (const side of [-1, 1]) {
      for (const k of [-0.24, -0.08, 0.08, 0.24]) l.push([box(0.007, 0.42, 0.007, side * 0.21, 0.69, z + k), WIRE]);
      l.push([box(0.016, 0.98, 0.016, side * 0.22, 0.53, z - 0.36), WIRE], [box(0.016, 0.016, 0.72, side * 0.2, 0.14, z), WIRE]);
      for (const k of [-0.3, 0.3])
        l.push([
          cylinder(0.045, 0.045, 0.025, 0, 0, 0, 8)
            .rotateZ(Math.PI / 2)
            .translate(side * 0.2 + 0.012, 0.05, z + k),
          DARK,
        ]);
    }
    l.push([box(0.46, 0.035, 0.035, 0, 1.02, z - 0.38), 0xb7312b]);
  }
  return parts(l);
}
/** What a slate says, by trade: nothing that belongs to anybody. */
const SLATES: Record<string, string[]> = {
  eat: ["Plat du jour", "Couscous maison  13 €", "Bavette frites  15 €", "Tarte aux pommes  6 €", "Café offert !"],
  bread: ["Formule midi", "Sandwich + boisson", "+ dessert  8,50 €", "Tradition bien cuite", "sur demande"],
  sell: ["Promo", "Clémentines  2,50 €/kg", "Menthe fraîche  1 €", "Dattes  6 €/kg", "Ouvert tard"],
};
function slate(lines: string[], n: number) {
  return drawing(0.55, 0.82, 260, (c, W, H) => {
    c.fillStyle = "#8a6238";
    c.fillRect(0, 0, W, H);
    c.fillStyle = "#1d2321";
    c.fillRect(W * 0.07, H * 0.05, W * 0.86, H * 0.9);
    const chalks = ["#f3f0e4", "#f5d76a", "#f2a7a0"];
    lines.forEach((line, i) => {
      c.fillStyle = chalks[i ? (i === lines.length - 1 ? 2 : 0) : 1];
      const size = H * (i ? 0.075 : 0.13);
      text(
        c,
        line,
        W / 2,
        H * (i ? 0.26 + i * 0.145 : 0.16),
        size,
        W * 0.78,
        `${i ? "" : "italic "}700 {}px 'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive`,
      );
    });
    c.strokeStyle = chalks[n % 3];
    c.lineWidth = H * 0.008;
    c.beginPath();
    c.moveTo(W * 0.24, H * 0.26);
    c.quadraticCurveTo(W * 0.5, H * 0.29, W * 0.77, H * 0.255);
    c.stroke();
  });
}

/** What shops put on the sidewalk: fruit, slates, tables, flowers, trolleys. Only where people can still pass. */
export function stalls(
  storefronts: Storefront[],
  placing: Placing,
  pose: (p: V2, heading?: number) => Pose,
  paint: (o?: THREE.MeshStandardMaterialParameters) => THREE.Material,
  lite: boolean,
) {
  const group = new THREE.Group();
  const [fruit, more, tables, buckets, carts]: Pose[][] = [[], [], [], [], []];
  const slates: Record<string, Pose[]> = { eat: [], bread: [], sell: [] };
  for (const { kind, front } of storefronts) {
    if (!front) continue;
    const [x, , z] = front.at;
    const { heading, width } = front;
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    /** `u` meters along the front, `out` meters ahead of it. */
    const at = (u: number, out: number): V2 => [x + c * out - s * u, z + s * out + c * u];
    // A stroller passes between the stall and the curb.
    const put = (list: Pose[], u: number, out: number, r: number, turn = 0) => {
      const p = at(u, out);
      if (placing.onRoad(at(u, out + 1.5)) || !placing.fits(p, r) || placing.onTram(p, 2.4)) return false;
      placing.take(p, r);
      list.push(pose(p, heading + turn));
      return true;
    };
    const side = Math.max(1.45, width / 2 - 0.75);
    if (/convenience|grocer|supermarket/.test(kind)) {
      const left = put(fruit, -side, 0.52, 0.42);
      if (width > 3.6 || !left) put(more, side, 0.52, 0.42);
      put(slates.sell, width / 2 + 0.45, 0.75, 0.3, 0.3);
      if (/supermarket|convenience/.test(kind) && width > 4.4) put(carts, -width / 2 - 1.1, 0.5, 0.4);
    } else if (/restaurant|cafe|bar|fast_food/.test(kind)) {
      put(slates.eat, width / 2 + 0.3, 0.8, 0.3, -0.35);
      for (const u of [-side, side, -side - 1.9]) put(tables, u, 0.85, 0.5);
    } else if (/bakery|pastry/.test(kind)) put(slates.bread, -width / 2 - 0.2, 0.75, 0.3, 0.3);
    else if (/florist/.test(kind)) for (const u of [-side, side]) put(buckets, u, 0.5, 0.4);
  }
  for (const [list, shape] of [
    [fruit, () => fruitStand(!lite, 0)],
    [more, () => fruitStand(!lite, 2)],
    [tables, bistro],
    [buckets, flowers],
    [carts, trolleys],
  ] as [Pose[], () => THREE.BufferGeometry][])
    if (list.length) group.add(repeat(shape(), paint({ metalness: 0.05, roughness: 0.75 }), list));
  Object.entries(slates).forEach(([what, list], n) => {
    if (!list.length) return;
    // Two boards hinged at the top, the same words on both.
    const leaf = (turn: number) =>
      new THREE.PlaneGeometry(0.55, 0.82)
        .rotateY(Math.PI / 2)
        .translate(0, 0.41, 0)
        .rotateZ(0.2)
        .translate(0.19, 0, 0)
        .rotateY(turn);
    const material = new THREE.MeshStandardMaterial({ map: slate(SLATES[what], n), roughness: 0.9, side: THREE.DoubleSide });
    for (const turn of [0, Math.PI]) group.add(repeat(leaf(turn), material, list));
  });
  return group;
}
