import * as THREE from "three";

/** Size of the picture, in pixels, and of what it shows, in meters. */
export const PORTRAIT = { width: 264, height: 100, long: 5.6 };
/** Light from above and from the side where one stands. */
const LIGHT = new THREE.Vector3(0.25, 0.8, 0.55).normalize();

export interface Subject {
  geometry: THREE.BufferGeometry;
  /** Color of the point `i`, from 0 to 1. */
  color: (i: number) => ArrayLike<number>;
  /** Shift of the whole piece, in meters. */
  at?: [number, number, number];
}

/** A car seen from its right side, drawn point by point: no need of the graphics card, which is busy with the street. */
export function portrait(subjects: Subject[]): HTMLCanvasElement {
  const { width, height, long } = PORTRAIT;
  const scale = width / long;
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  const image = context.createImageData(width, height);
  const depth = new Float32Array(width * height).fill(Number.NEGATIVE_INFINITY);
  const floor = height - 6;
  for (const { geometry, color, at: [ax, ay, az] = [0, 0, 0] } of subjects) {
    const { position, normal } = geometry.attributes;
    const { index } = geometry;
    const count = index ? index.count : position.count;
    for (let k = 0; k < count; k += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => (index ? index.getX(k + j) : k + j));
      const px = [a, b, c].map((i) => width / 2 + (position.getX(i) + ax) * scale);
      const py = [a, b, c].map((i) => floor - (position.getY(i) + ay) * scale);
      const pz = [a, b, c].map((i) => position.getZ(i) + az);
      const area = (px[1] - px[0]) * (py[2] - py[0]) - (px[2] - px[0]) * (py[1] - py[0]);
      if (Math.abs(area) < 1e-6) continue;
      const shade = 0.42 + 0.75 * Math.abs(normal.getX(a) * LIGHT.x + normal.getY(a) * LIGHT.y + normal.getZ(a) * LIGHT.z);
      const hue = color(a);
      const [x0, x1] = [Math.max(0, Math.floor(Math.min(...px))), Math.min(width - 1, Math.ceil(Math.max(...px)))];
      const [y0, y1] = [Math.max(0, Math.floor(Math.min(...py))), Math.min(height - 1, Math.ceil(Math.max(...py)))];
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const v = ((x + 0.5 - px[0]) * (py[2] - py[0]) - (px[2] - px[0]) * (y + 0.5 - py[0])) / area;
          const w = ((px[1] - px[0]) * (y + 0.5 - py[0]) - (x + 0.5 - px[0]) * (py[1] - py[0])) / area;
          if (v < -0.02 || w < -0.02 || v + w > 1.02) continue;
          const z = pz[0] + (pz[1] - pz[0]) * v + (pz[2] - pz[0]) * w;
          const i = y * width + x;
          if (z <= depth[i]) continue;
          depth[i] = z;
          // Linear light to the screen.
          for (let j = 0; j < 3; j++) image.data[i * 4 + j] = 255 * Math.min(1, Math.max(0, (hue[j] + 0.035) * shade)) ** 0.45;
          image.data[i * 4 + 3] = 255;
        }
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

/** Mean color of a picture, in linear light. */
export function meanColor(texture: THREE.Texture | null): [number, number, number] {
  if (!texture?.image) return [1, 1, 1];
  const canvas = Object.assign(document.createElement("canvas"), { width: 8, height: 8 });
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return [1, 1, 1];
  context.drawImage(texture.image as ImageBitmap, 0, 0, 8, 8);
  const { data } = context.getImageData(0, 0, 8, 8);
  const sum = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) for (let j = 0; j < 3; j++) sum[j] += (data[i + j] / 255) ** 2.2;
  return sum.map((v) => v / 64) as [number, number, number];
}
