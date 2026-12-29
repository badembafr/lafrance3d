import * as THREE from "three";
import type { V2 } from "../../shared/coordinates.ts";
import { rand } from "../../shared/random.ts";

/** A wall that can be painted: its foot from left to right as seen by who looks at it, the height of its foot and of its top. */
export interface Paintable {
  a: V2;
  b: V2;
  foot: number;
  top: number;
}
/** A big painting seen on a photo: where it is on its wall, how high it starts, and which of the big ones it looks like. */
export interface PaintingSurvey {
  a: V2;
  b: V2;
  y: number;
  h: number;
  look: number;
  note?: string;
}
interface Painting extends PaintingSurvey {
  small: boolean;
}

/** Bones of capital letters, one digit for x (0 to 6) and one for y (0 to 9), strokes apart. A thick round brush over them makes the fat letters, a thin one the signatures. */
const BONES: Record<string, string> = {
  A: "093069 1757",
  B: "000959575404 0040515304",
  C: "624002073968",
  D: "00093956532000",
  E: "60000969 0444",
  F: "600009 0444",
  G: "5130020739696535",
  I: "3039",
  K: "0009 600569",
  L: "000969",
  M: "0900366069",
  N: "09006960",
  O: "30020739676230",
  P: "090040626405",
  R: "090040626405 3569",
  S: "6140012466683908",
  T: "0060 3039",
  U: "0007396760",
  V: "003960",
  W: "0019355960",
  X: "0069 6009",
  Z: "00600969",
};
/** The brush closes the eye of an A: it is painted back in the color of the outline. */
const EYES: Record<string, V2> = { A: [3, 4.6], R: [3.2, 2.3], P: [3.2, 2.3] };
/** Invented words that mean nothing about anybody. */
const BIG = ["PLOUF", "NUAGE", "VOLT", "TOTEM", "KIWI", "MOKA", "ZEBRE", "ROBOT"];
const SMALL = [
  "TILT",
  "PIXEL",
  "RADIS",
  "TUBA",
  "GALET",
  "ZEST",
  "ORAGE",
  "PANDA",
  "COMETE",
  "FUSEE",
  "OKAPI",
  "BOLIDE",
  "LUNE",
  "ZIG",
  "MISTRAL",
  "NOUBA",
];
/** Fill from top to bottom, every other letter, outline, halo. */
const LOOKS: { fill: [string, string][]; line: string; halo?: string }[] = [
  {
    fill: [
      ["#a9d873", "#7fbf57"],
      ["#e9a3a8", "#d98088"],
    ],
    line: "#27304f",
    halo: "#e7a13c",
  },
  { fill: [["#f1f0ec", "#d9d9d6"]], line: "#1d1d20" },
  { fill: [["#7fc4e6", "#2f74b8"]], line: "#14213d", halo: "#f3f1ea" },
  {
    fill: [
      ["#f4cf4e", "#e0702f"],
      ["#f6dc7c", "#dd5a3a"],
    ],
    line: "#4a1c1c",
  },
  { fill: [["#c9ccd0", "#8f959c"]], line: "#16181b", halo: "#b8433c" },
  { fill: [["#b89bd6", "#6c4f9c"]], line: "#241a3a", halo: "#cfe3a0" },
  { fill: [["#8fd0bb", "#3d8f7f"]], line: "#1b2b2a" },
  { fill: [["#e98aa8", "#b8405f"]], line: "#f2efe8", halo: "#2b2230" },
];
const INKS = ["#1c1d20", "#1c1d20", "#22418c", "#a4312c", "#c3c6c8", "#2f6b46", "#5b3a86"];
/** The sheet: four big ones per row on two rows, then eight signatures per row on four rows. A big one is 512 by 256 pixels. */
const [WIDE, HIGH] = [2048, 1024];

type Pen = CanvasRenderingContext2D;
const TURN = Math.PI * 2;

/** Follows the bones of a letter, corners rounded. */
function trace(pen: Pen, letter: string) {
  pen.beginPath();
  for (const stroke of BONES[letter].split(" ")) {
    const p = Array.from({ length: stroke.length / 2 }, (_, i): V2 => [+stroke[i * 2] / 6 - 0.5, +stroke[i * 2 + 1] / 9 - 0.5]);
    pen.moveTo(...p[0]);
    for (let i = 1; i < p.length - 1; i++) {
      const [x, y] = [(p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2];
      pen.quadraticCurveTo(p[i][0], p[i][1], x, y);
    }
    pen.lineTo(...p[p.length - 1]);
  }
}
/** Paints the letters of a word one after the other, each with its own lean. The path is drawn in the frame of the letter, the brush keeps its width. */
function word(
  pen: Pen,
  letters: { letter: string; x: number; y: number; w: number; h: number; lean: number }[],
  each: (i: number, stroke: () => void) => void,
) {
  letters.forEach(({ letter, x, y, w, h, lean }, i) => {
    each(i, () => {
      pen.save();
      pen.translate(x, y);
      pen.rotate(lean);
      pen.scale(w, h);
      trace(pen, letter);
      pen.restore();
      pen.stroke();
    });
  });
}
function big(pen: Pen, k: number, random: () => number) {
  const look = LOOKS[k];
  const text = BIG[k];
  const step = 450 / (text.length + 0.35);
  const brush = step * 0.4;
  const letters = [...text].map((letter, i) => ({
    letter,
    x: 31 + step * (i + 0.68),
    y: 124 + (random() - 0.5) * 14,
    w: step * (letter === "I" ? 0.5 : 0.66),
    h: 132 + random() * 16,
    lean: (random() - 0.5) * 0.16,
  }));
  if (look.halo) {
    pen.strokeStyle = pen.fillStyle = look.halo;
    pen.lineWidth = brush + 40;
    word(pen, letters, (_, stroke) => stroke());
    for (let i = 0; i < 150; i++) {
      pen.beginPath();
      pen.arc(24 + random() * 464, random() < 0.5 ? 14 + random() * 34 : 206 + random() * 38, 0.8 + random() * 2.6, 0, TURN);
      pen.fill();
    }
  }
  // Thickness, thrown down and to the right.
  pen.strokeStyle = look.line;
  pen.lineWidth = brush + 11;
  for (let e = 3; e <= 12; e += 3) {
    pen.save();
    pen.translate(e, e);
    word(pen, letters, (_, stroke) => stroke());
    pen.restore();
  }
  word(pen, letters, (i, stroke) => {
    const [from, to] = look.fill[i % look.fill.length];
    const ink = pen.createLinearGradient(0, 60, 0, 196);
    ink.addColorStop(0, from);
    ink.addColorStop(1, to);
    pen.strokeStyle = look.line;
    pen.lineWidth = brush + 11;
    stroke();
    pen.strokeStyle = ink;
    pen.lineWidth = brush;
    stroke();
    const eye = EYES[text[i]];
    if (eye) {
      const { x, y, w, h } = letters[i];
      pen.fillStyle = look.line;
      pen.beginPath();
      pen.ellipse(x + (eye[0] / 6 - 0.5) * w, y + (eye[1] / 9 - 0.5) * h, brush * 0.13, brush * 0.24, 0, 0, TURN);
      pen.fill();
    }
    // Light on the upper left of each letter.
    pen.save();
    pen.translate(-brush * 0.24, -brush * 0.24);
    pen.strokeStyle = "rgba(255,255,255,0.75)";
    pen.lineWidth = brush * 0.11;
    pen.setLineDash([brush * 1.1, 400]);
    stroke();
    pen.restore();
  });
  drips(pen, look.line, 5, random, () => [50 + random() * 410, 196]);
}
function small(pen: Pen, k: number, random: () => number) {
  const text = SMALL[k % SMALL.length];
  const ink = INKS[k % INKS.length];
  const step = 190 / text.length;
  pen.strokeStyle = pen.fillStyle = ink;
  pen.lineWidth = 5 + random() * 4;
  pen.transform(1, -0.05 - random() * 0.12, -0.22, 1, 26, 12);
  const tall = 46 + random() * 20;
  word(
    pen,
    [...text].map((letter, i) => ({
      letter,
      x: 28 + step * (i + 0.5),
      y: 60 + (random() - 0.5) * 12,
      w: step * (0.72 + random() * 0.3),
      h: tall * (i ? 0.8 + random() * 0.3 : 1.25),
      lean: (random() - 0.5) * 0.25,
    })),
    (_, stroke) => stroke(),
  );
  // The flourish under the name, and a star or a halo above it.
  pen.lineWidth *= 0.7;
  pen.beginPath();
  pen.moveTo(218, 92);
  pen.quadraticCurveTo(110, 112, 30, 98);
  if (k % 3) pen.quadraticCurveTo(70, 104, 150, 112);
  pen.stroke();
  if (k % 4 === 0) {
    pen.beginPath();
    pen.ellipse(120, 14, 22, 5, 0, 0, TURN);
    pen.stroke();
  }
  drips(pen, ink, 2, random, () => [40 + random() * 170, 82]);
}
function drips(pen: Pen, ink: string, n: number, random: () => number, from: () => V2) {
  pen.strokeStyle = ink;
  pen.lineWidth = 2.2;
  for (let i = 0; i < n; i++) {
    const [x, y] = from();
    pen.beginPath();
    pen.moveTo(x, y);
    pen.lineTo(x, y + 10 + random() * 26);
    pen.stroke();
  }
}
/** Every painting on one sheet; half the size on a phone. */
function sheet(lite: boolean) {
  const scale = lite ? 0.5 : 1;
  const canvas = document.createElement("canvas");
  canvas.width = WIDE * scale;
  canvas.height = HIGH * scale;
  const pen = canvas.getContext("2d")!;
  pen.lineCap = pen.lineJoin = "round";
  const random = rand(4711);
  const cell = (x: number, y: number, w: number, h: number, paint: () => void) => {
    pen.save();
    pen.setTransform(scale, 0, 0, scale, x * scale, y * scale);
    pen.beginPath();
    pen.rect(2, 2, w - 4, h - 4);
    pen.clip();
    paint();
    pen.restore();
  };
  for (let k = 0; k < 8; k++) cell((k % 4) * 512, Math.floor(k / 4) * 256, 512, 256, () => big(pen, k, random));
  for (let k = 0; k < 32; k++) cell((k % 8) * 256, 512 + Math.floor(k / 8) * 128, 256, 128, () => small(pen, k, random));
  // Rain and rough plaster have eaten some of the paint.
  pen.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 9000; i++) {
    pen.globalAlpha = 0.35 + random() * 0.6;
    pen.fillRect(random() * canvas.width, random() * canvas.height, (0.8 + random() * 2.2) * scale, (0.8 + random() * 2.2) * scale);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = lite ? 2 : 8;
  return texture;
}

/** Straight stretches of walls that a street, a path or a quay looks at. Nobody paints the side that only a garden sees. */
export function facingStreet(
  walls: { pts: V2[]; h: number; thick: number }[],
  supports: { p: number[][]; side: number }[],
  ground: (x: number, z: number) => number,
  road: (x: number, z: number) => number,
): Paintable[] {
  const list: Paintable[] = [];
  for (const { pts, h, thick } of walls) {
    if (h < 1.5) continue;
    pts.slice(1).forEach((q, i) => {
      const p = pts[i];
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (L < 4) return;
      const [nx, nz] = [-(q[1] - p[1]) / L, (q[0] - p[0]) / L];
      const [mx, mz] = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const near = (side: number) => [2, 4, 6, 9, 12].findIndex((d) => road(mx + nx * d * side, mz + nz * d * side) > 0);
      const [front, back] = [near(1), near(-1)];
      if (front === back) return;
      const side = back < 0 || (front >= 0 && front < back) ? 1 : -1;
      const out = ([x, z]: V2): V2 => [x + (nx * side * thick) / 2, z + (nz * side * thick) / 2];
      const feet = [p, q].map(([x, z]) => ground(x + nx * side * 0.4, z + nz * side * 0.4));
      const [a, b] = side > 0 ? [out(p), out(q)] : [out(q), out(p)];
      list.push({ a, b, foot: Math.max(...feet), top: Math.min(...feet) + h });
    });
  }
  // The low side of a retaining wall, by stretches that do not bend.
  for (const { p, side } of supports)
    for (let i = 0; i < p.length - 1; ) {
      const bend = (n: number) => {
        const [a, b] = [p[i], p[n]];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return Math.max(...p.slice(i, n + 1).map((q) => Math.abs((q[0] - a[0]) * (b[1] - a[1]) - (q[1] - a[1]) * (b[0] - a[0])) / L));
      };
      let end = i + 1;
      while (end + 1 < p.length && bend(end + 1) < 0.012) end++;
      const stretch = p.slice(i, end + 1);
      const [a, b] = [p[i], p[end]].map(([x, z]): V2 => [x, z]);
      const [foot, top] = [Math.max(...stretch.map((q) => q[3])), Math.min(...stretch.map((q) => q[2]))];
      if (top - foot > 1.2 && Math.hypot(b[0] - a[0], b[1] - a[1]) > 3) list.push(side > 0 ? { a: b, b: a, foot, top } : { a, b, foot, top });
      i = end;
    }
  return list;
}

/** Signatures and a few big letters on the walls that face a street. A wall keeps the same ones from one visit to the next. */
export function scribble(walls: Paintable[], surveyed: PaintingSurvey[]): Painting[] {
  const list: Painting[] = surveyed.map((s) => ({ ...s, small: false }));
  for (const { a, b, foot, top } of walls) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const random = rand(Math.round(a[0] * 7 + a[1] * 13 + 9001));
    const at = (u: number): V2 => [a[0] + ((b[0] - a[0]) * u) / L, a[1] + ((b[1] - a[1]) * u) / L];
    for (let u = 0.6 + random() * 3; u < L - 1.2; u += 4 + random() * 7) {
      const [chance, size] = [random(), random()];
      const isBig = chance < 0.16 && top - foot > 1.9;
      if (chance > 0.5) continue;
      const h = isBig ? Math.min(1.9, top - foot - 0.35) : 0.5 + size * 0.35;
      const w = h * 2;
      if (u + w > L - 0.3 || foot + 0.2 + h > top) continue;
      const middle = at(u + w / 2);
      if (surveyed.some((s) => Math.hypot((s.a[0] + s.b[0]) / 2 - middle[0], (s.a[1] + s.b[1]) / 2 - middle[1]) < 9)) continue;
      const y = foot + (isBig ? 0.15 : Math.min(0.55 + size * 0.6, top - foot - h - 0.1));
      list.push({ a: at(u), b: at(u + w), y, h, look: Math.floor(random() * (isBig ? 8 : 32)), small: !isBig });
      u += w;
    }
  }
  return list;
}

/** One mesh for the whole district, a hair in front of the walls. */
export function buildGraffiti(paintings: Painting[], lite: boolean) {
  if (!paintings.length) return null;
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (const { a, b, y, h, look, small: signature } of paintings) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [nx, nz] = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
    const [u, v, w, t] = signature
      ? [(look % 8) * 256, 512 + Math.floor(look / 8) * 128, 256, 128]
      : [(look % 4) * 512, Math.floor(look / 4) * 256, 512, 256];
    const n = position.length / 3;
    for (const [[x, z], up, right] of [
      [a, 0, 0],
      [b, 0, 1],
      [b, 1, 1],
      [a, 1, 0],
    ] as [V2, number, number][]) {
      position.push(x + nx * 0.018, y + up * h, z + nz * 0.018);
      normal.push(nx, 0, nz);
      uv.push((u + right * w) / WIDE, 1 - (v + (1 - up) * t) / HIGH);
    }
    index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      map: sheet(lite),
      transparent: true,
      depthWrite: false,
      roughness: 0.82,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  mesh.name = "graffiti";
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;
  return mesh;
}
