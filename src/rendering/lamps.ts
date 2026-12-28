import * as THREE from "three";
import type { PlaceLight } from "./lighting.ts";

interface Lamp {
  x: number;
  z: number;
  /** Lit radius on the ground. */
  r: number;
  color: number;
  force: number;
}
const PIXELS_PER_METER = 2;
/** Beyond this, the materials would not know where to look. */
const MAX_LAMPS = 254;
/** Each four-meter cell keeps the four strongest lamps. */
const CELL = 4;
const FADE: [number, number][] = [
  [0, 0.62],
  [0.15, 0.5],
  [0.35, 0.24],
  [0.6, 0.08],
  [1, 0],
];
const isStreetLamp = (l: Lamp) => l.r >= 10;
const range = (l: Lamp) => (isStreetLamp(l) ? 27 : 11);
const power = (l: Lamp) => l.force * (isStreetLamp(l) ? 470 : 30);

/** Night lighting: a map of the pools of light on the ground, and the list of real lamps for reflections and walls. */
export class LampMap {
  private readonly lamps: Lamp[] = [];
  private readonly canvas = document.createElement("canvas");
  private readonly context: CanvasRenderingContext2D;
  private readonly frame: THREE.Vector4;

  constructor(private readonly light: PlaceLight) {
    this.frame = light.uniforms.frame.value;
    this.canvas.width = this.frame.z * PIXELS_PER_METER;
    this.canvas.height = this.frame.w * PIXELS_PER_METER;
    this.context = this.canvas.getContext("2d")!;
    this.context.fillStyle = "#000";
    this.context.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.context.globalCompositeOperation = "lighter";
  }

  readonly drop = (x: number, z: number, r: number, color: number, force: number) => {
    this.lamps.push({ x, z, r, color, force });
    const px = (x - this.frame.x) * PIXELS_PER_METER;
    const py = (z - this.frame.y) * PIXELS_PER_METER;
    const radius = r * PIXELS_PER_METER;
    const c = new THREE.Color(color);
    const stain = this.context.createRadialGradient(px, py, 0, px, py, radius);
    for (const [where, part] of FADE) {
      const channels = [c.r, c.g, c.b].map((v) => Math.round(v * 255 * force * part));
      stain.addColorStop(where, `rgb(${channels.join(",")})`);
    }
    this.context.fillStyle = stain;
    this.context.fillRect(px - radius, py - radius, 2 * radius, 2 * radius);
  };

  /** Hands the map and the lamps to the materials, once all lamps are placed. */
  finalize(ground: (x: number, z: number) => number) {
    const stains = new THREE.CanvasTexture(this.canvas);
    stains.flipY = false;
    stains.colorSpace = THREE.NoColorSpace;
    const { uniforms } = this.light;
    uniforms.lamps.value = stains;

    const lamps = this.lamps.slice(0, MAX_LAMPS);
    const n = Math.max(1, lamps.length);
    const l = Math.ceil(this.frame.z / CELL);
    const h = Math.ceil(this.frame.w / CELL);
    const width = Math.max(l, n);
    // Row 0: positions and ranges; row 1: colors; then the lamps useful to each cell.
    const data = new Float32Array(width * (h + 2) * 4);
    lamps.forEach((lamp, i) => {
      const c = new THREE.Color(lamp.color);
      const p = power(lamp);
      const high = isStreetLamp(lamp);
      data.set([lamp.x, ground(lamp.x, lamp.z) + (high ? 7.35 : 2.75), lamp.z, range(lamp)], i * 4);
      data.set([c.r * p, c.g * p, c.b * p, high ? 1 : 0], (width + i) * 4);
    });
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < l; i++) {
        const x = this.frame.x + ((i + 0.5) * this.frame.z) / l;
        const z = this.frame.y + ((j + 0.5) * this.frame.w) / h;
        const received = (lamp: Lamp) =>
          Math.hypot(lamp.x - x, lamp.z - z) > range(lamp) + 3
            ? 0
            : power(lamp) / ((lamp.x - x) ** 2 + (lamp.z - z) ** 2 + (isStreetLamp(lamp) ? 40 : 6));
        lamps
          .map((lamp, rank) => ({ rank, e: received(lamp) }))
          .filter((q) => q.e > 0.02)
          .sort((a, b) => b.e - a.e)
          .slice(0, 4)
          .forEach((q, k) => {
            data[((j + 2) * width + i) * 4 + k] = q.rank + 1;
          });
      }
    }
    const texture = new THREE.DataTexture(data, width, h + 2, THREE.RGBAFormat, THREE.FloatType);
    texture.needsUpdate = true;
    uniforms.lamD.value = texture;
    uniforms.lamT.value.set(l, h);
  }
}
