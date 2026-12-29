import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { V2 } from "../../shared/coordinates.ts";
import { box, drawing, type Pose, parts, repeat, text } from "../helpers3d.ts";
import type { Storefront } from "./shopfronts.ts";
import type { Sign } from "./trades.ts";

/** Letters, from the painter of the street to the printer of vinyl: whatever the device has, in this order. Size in place of {}. */
const LETTERS = [
  "700 {}px Georgia, 'Times New Roman', serif",
  "800 {}px 'Helvetica Neue', Helvetica, Arial, sans-serif",
  "700 {}px 'Avenir Next Condensed', 'Roboto Condensed', 'Arial Narrow', Impact, sans-serif",
  "italic 700 {}px 'Snell Roundhand', 'Brush Script MT', 'Segoe Script', 'Dancing Script', cursive",
  "700 {}px Didot, 'Bodoni MT', 'Noto Serif Display', Georgia, serif",
  "800 {}px 'Arial Rounded MT Bold', 'Trebuchet MS', Nunito, sans-serif",
  "700 {}px 'American Typewriter', Rockwell, 'Courier New', serif",
  "900 {}px Futura, 'Century Gothic', 'Gill Sans', Verdana, sans-serif",
];
const SCRIPT = 3;
/** What a shop writes under its name. */
const TAGLINES: Record<string, string[]> = {
  bakery: ["Boulangerie · Pâtisserie", "Pain au levain · Viennoiseries", "Artisan boulanger"],
  convenience: ["Alimentation générale", "Fruits · Légumes · Boissons", "Ouvert tard, 7 jours sur 7"],
  grocery: ["Fruits et légumes", "Du marché à la caisse"],
  greengrocer: ["Fruits et légumes", "Primeur"],
  supermarket: ["Supermarché", "Ouvert le dimanche"],
  hairdresser: ["Coiffure femme · homme · enfant", "Coupe · Barbe · Couleur", "Sans rendez-vous"],
  butcher: ["Boucherie · Volailles", "Viandes au détail"],
  restaurant: ["Sur place ou à emporter", "Cuisine maison", "Plat du jour"],
  fast_food: ["Grillades · Frites · Boissons", "Sur place ou à emporter"],
  cafe: ["Café · Brasserie", "Petits déjeuners"],
  bar: ["Bar · Tapas", "Bières pression"],
  car_repair: ["Mécanique · Pneus · Vidange", "Toutes marques"],
  laundry: ["Laverie libre-service", "Pressing · Retouches"],
  clothes: ["Prêt-à-porter", "Mode femme · homme"],
  mobile_phone: ["Réparation · Accessoires", "Écrans · Batteries"],
  beauty: ["Institut", "Ongles · Soins"],
  optician: ["Opticien", "Lunettes · Lentilles"],
  tobacco: ["Tabac · Presse · Jeux"],
  florist: ["Fleuriste", "Bouquets · Plantes"],
  bank: ["Agence du quartier"],
};
const SEAL = 0xfbf4e6;
/** One shop in so many has nothing that sticks out of its wall. */
const BARE = 4;
const hex = (v: number) => `#${v.toString(16).padStart(6, "0")}`;

/** The same shop always looks the same: a number drawn from its name. */
function drawn(name: string) {
  let h = 2166136261;
  for (const letter of name) h = Math.imul(h ^ letter.charCodeAt(0), 16777619);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  return (h ^ (h >>> 15)) >>> 0;
}
/** Capitals where a French sign has them: "Le Panier du Canal". */
const capital = (words: string) =>
  words
    .toLowerCase()
    .replace(/(^|[\s'-])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase())
    .replace(/ (Du|De|Des|La|Le|Les|Et|D|À|Au|Aux)(?=[ '])/g, (word) => word.toLowerCase());

interface Look {
  letters: string;
  name: string;
  line: string | undefined;
  layout: number;
}
function lookOf(me: Sign, kind: string): Look {
  const n = drawn(me.name);
  const font = n % LETTERS.length;
  const lines = TAGLINES[kind] ?? [];
  return {
    letters: LETTERS[font],
    // A handwritten name in capitals cannot be read.
    name: font === SCRIPT || (n >>> 4) % 3 === 0 ? capital(me.name) : me.name,
    line: lines[(n >>> 7) % Math.max(1, lines.length)],
    layout: (n >>> 11) % 6,
  };
}

type Brush = CanvasRenderingContext2D;
/** The board above the window. `lit`: only what shines at night. */
function board(c: Brush, W: number, H: number, me: Sign, { letters, name, line, layout }: Look, lit: boolean) {
  const [paint, ink] = [hex(me.board), lit ? hex(me.glow) : hex(SEAL)];
  const fill = (color: string, x = 0, y = 0, w = W, h = H) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };
  const write = (words: string, x: number, y: number, size: number, max: number, color: string, font = letters) => {
    c.fillStyle = color;
    if (lit) Object.assign(c, { shadowColor: color, shadowBlur: H * 0.18 });
    text(c, words, x, y, size, max, font);
    c.shadowBlur = 0;
  };
  const small = LETTERS[1].replace("800", "600");
  fill(lit ? "#000" : paint);
  if (layout === 0) return write(name, W / 2, H * 0.54, H * 0.62, W * 0.86, ink);
  if (layout === 1) {
    // A thread around, as sign painters do.
    c.strokeStyle = ink;
    c.lineWidth = H * 0.025;
    if (!lit) c.strokeRect(H * 0.09, H * 0.09, W - H * 0.18, H * 0.82);
    write(name, W / 2, H * (line ? 0.44 : 0.54), H * 0.46, W * 0.8, ink);
    if (line) write(line, W / 2, H * 0.77, H * 0.17, W * 0.8, ink, small);
  } else if (layout === 2) {
    // Colored letters on a pale panel, and a band of the color under it.
    fill(lit ? "#2c2b28" : "#f1ede4");
    fill(paint, 0, H * 0.84, W, H * 0.16);
    write(name, W / 2, H * 0.46, H * 0.6, W * 0.9, paint);
  } else if (layout === 3) {
    // The name on the left, what it sells on the right.
    write(name, W * 0.34, H * 0.54, H * 0.56, W * 0.6, ink);
    if (!lit) fill(ink, W * 0.68, H * 0.22, H * 0.02, H * 0.56);
    for (const [k, part] of (line ?? me.name).split(" · ").slice(0, 3).entries()) {
      const n = Math.min(3, (line ?? me.name).split(" · ").length);
      write(part, W * 0.84, H * (0.5 + (k - (n - 1) / 2) * 0.27), H * 0.2, W * 0.27, ink, small);
    }
  } else if (layout === 4) {
    // Stripes at both ends, like an old awning.
    if (!lit) for (const end of [0, W - H * 0.9]) for (let k = 0; k < 3; k++) fill("#f1e6d2", end + k * H * 0.3, 0, H * 0.15, H);
    write(name, W / 2, H * 0.54, H * 0.6, W - H * 2.2, ink);
  } else {
    write(name, W / 2, H * 0.4, H * 0.54, W * 0.88, ink);
    if (!lit) fill("rgb(0 0 0 / 0.28)", 0, H * 0.72, W, H * 0.28);
    if (line) write(line, W / 2, H * 0.87, H * 0.19, W * 0.86, ink, small);
  }
}

/** The sign that sticks out of the wall: the name in a frame, or the cross of a chemist. */
function blade(c: Brush, W: number, H: number, me: Sign, look: Look, cross: boolean, round: boolean) {
  c.fillStyle = cross || !round ? "#08090b" : hex(me.board);
  c.fillRect(0, 0, W, H);
  c.fillStyle = c.strokeStyle = cross || !round ? hex(me.glow) : hex(SEAL);
  if (cross || !round) Object.assign(c, { shadowColor: hex(me.glow), shadowBlur: 16 });
  if (cross) {
    c.fillRect(W * 0.36, H * 0.12, W * 0.28, H * 0.76);
    c.fillRect(W * 0.12, H * 0.36, W * 0.76, H * 0.28);
    return;
  }
  c.lineWidth = W * 0.035;
  if (round) {
    c.beginPath();
    c.arc(W / 2, H / 2, W * 0.42, 0, Math.PI * 2);
    c.stroke();
  } else c.strokeRect(W * 0.09, H * 0.09, W * 0.82, H * 0.82);
  // Whole words, one under the other.
  const words = look.name
    .split(" ")
    .filter((w) => w.length > 2 || me.name.length < 8)
    .slice(0, 3);
  for (const [i, word] of words.entries())
    text(c, word, W / 2, H * (0.5 + (i - (words.length - 1) / 2) * 0.24), H * 0.2, W * (round ? 0.62 : 0.72), look.letters);
}

export interface Signs {
  group: THREE.Group;
  shops: { p: V2; heading: number; name: string }[];
  /** `t` in seconds; `night` from 0 to 1. */
  night: (t: number, night: number) => void;
}

/** Round sign, read the right way up from both sides; its edge has the color of its border. */
function disc() {
  const edge = new THREE.CylinderGeometry(0.38, 0.38, 0.08, 28, 1, true).rotateX(Math.PI / 2);
  const { uv } = edge.attributes;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, 0.985);
  const face = () => new THREE.CircleGeometry(0.38, 28).translate(0, 0, 0.04);
  return mergeGeometries([edge, face(), face().rotateY(Math.PI)]);
}

/** Signs and awnings of the shops, each with its own letters, its own board and its own colors. They hang above the door and the windows of the shop, never above a blank wall. */
export function shopSigns(storefronts: Storefront[], lightSpots: (x: number, z: number, r: number, hue: number, force: number) => void): Signs {
  const group = new THREE.Group();
  const shops: Signs["shops"] = [];
  const awnings: Pose[][] = [[], []];
  /** What shines, and how much it does by day. */
  const neons: { material: THREE.MeshStandardMaterial; day: number }[] = [];
  const shining = (map: THREE.Texture, emissiveMap: THREE.Texture, day: number, roughness: number) => {
    const material = new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap, emissiveIntensity: day, roughness });
    neons.push({ material, day });
    return material;
  };
  for (const { sign: me, kind, front } of storefronts) {
    if (!front) continue;
    const { heading, awning } = front;
    const { wide, tall, y, out } = front.board;
    const [x, foot, z] = front.at;
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    const above = foot + y;
    const look = lookOf(me, kind);
    const n = drawn(me.name);
    shops.push({ p: [x, z], heading, name: me.name });
    const [day, lit] = [false, true].map((yes) => drawing(wide, tall, 160, (brush, W, H) => board(brush, W, H, me, look, yes)));
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.1, tall, wide), new THREE.MeshStandardMaterial({ color: me.board, roughness: 0.9 }));
    panel.add(new THREE.Mesh(new THREE.PlaneGeometry(wide, tall).rotateY(Math.PI / 2).translate(0.0506, 0, 0), shining(day, lit, 0, 0.9)));
    panel.position.set(x + c * (out + 0.04), above, z + s * (out + 0.04));
    panel.rotation.y = -heading;
    group.add(panel);
    // What falls on the sidewalk comes from the room more than from the letters.
    lightSpots(x + c * 1.8, z + s * 1.8, 8, new THREE.Color(me.glow).lerp(new THREE.Color(0xffe6c4), 0.65).getHex(), 1);

    const cross = kind === "pharmacy";
    if (cross || (n >>> 14) % BARE) {
      const round = !cross && (n >>> 17) % 3 === 0;
      const face = drawing(0.8, 0.8, 200, (brush, W, H) => blade(brush, W, H, me, look, cross, round));
      const shape = round ? disc() : new THREE.BoxGeometry(0.75, 0.75, 0.09);
      const mesh = new THREE.Mesh(shape, shining(face, face, 0.35, 0.4));
      const along = (n >>> 20) % 2 ? 1 : -1;
      const u = (wide / 2 - 0.1) * along;
      mesh.position.set(x + s * u + c * 0.55, Math.min(above + tall / 2 + 0.56, foot + front.high - 0.5), z - c * u + s * 0.55);
      mesh.rotation.y = -heading;
      mesh.castShadow = true;
      group.add(mesh);
    }
    // Its low edge stays above heads.
    const headroom = y - tall / 2 - 0.56;
    if (!awning && headroom > 1.95 && /bakery|convenience|grocer|butcher|cafe|restaurant|fast_food|florist|bar/.test(kind))
      awnings[(n >>> 22) % 2].push({ x, y: above - tall / 2, z, heading, e: Math.min(1.25, wide / 3.4), tint: me.board });
  }
  // Striped cloth with a valance, or plain cloth on a straight box.
  const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
  const [striped, plain] = awnings;
  const slope = (deep: number, thick: number, w: number, k = 0) => new THREE.BoxGeometry(deep, thick, w).rotateZ(-0.38).translate(0.62, -0.24, k);
  if (striped.length)
    group.add(
      repeat(
        parts([
          [slope(1.25, 0.03, 3.4), 0xffffff],
          [box(0.03, 0.2, 3.4, 1.2, -0.56, 0), 0xffffff],
          ...[-1.36, -0.68, 0, 0.68, 1.36].map((k): [THREE.BufferGeometry, number] => [slope(1.255, 0.036, 0.34, k), 0xf2e8d5]),
          ...[-1.36, -0.68, 0, 0.68, 1.36].map((k): [THREE.BufferGeometry, number] => [box(0.036, 0.2, 0.34, 1.2, -0.56, k), 0xf2e8d5]),
        ]),
        cloth,
        striped,
      ),
    );
  if (plain.length)
    group.add(
      repeat(
        parts([
          [slope(1.25, 0.025, 3.4), 0xffffff],
          [box(0.14, 0.12, 3.46, 0.07, -0.02, 0), 0xe6e6e2],
          [box(0.05, 0.06, 3.44, 1.2, -0.48, 0), 0xe6e6e2],
          ...[-1.5, 1.5].map((k): [THREE.BufferGeometry, number] => [slope(1.2, 0.02, 0.03, k).translate(0, -0.05, 0), 0x8d9093]),
        ]),
        cloth,
        plain,
      ),
    );
  return {
    group,
    shops,
    night: (t, night) => {
      neons.forEach(({ material, day }, i) => {
        const fails = i % 7 === 3 && Math.sin(t * 23 + i) * Math.sin(t * 3.1 + i) > 0.86;
        material.emissiveIntensity = night > 0.1 ? 0.8 + 5 * night * (fails ? 0.2 : 1) : day;
      });
    },
  };
}
