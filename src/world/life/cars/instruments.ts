import * as THREE from "three";
import { applyLighting, shared } from "../../../rendering/atmosphere.ts";
import { drawing } from "../../helpers3d.ts";

/** What the screen of the car shows. */
export interface ScreenState {
  /** In m/s, negative when reversing. */
  speed: number;
  /** Share of the power used, from -1 (braking) to 1. */
  effort: number;
  moving: boolean;
  street: string;
  /** Mini-map already drawn for the dashboard. */
  map: HTMLCanvasElement;
}

/** Size in meters, pixels per meter, and radius of the curve around the driver. */
const SCREEN = { width: 0.66, height: 0.125, pixels: 1900, radius: 0.95 };
const GEARS = ["P", "R", "D"];

/** Curved screen in front of the driver: speed and power on the left, street and map on the right. */
export class Instruments {
  readonly mesh: THREE.Mesh;
  private readonly texture: THREE.CanvasTexture;
  private readonly pen: CanvasRenderingContext2D;

  constructor() {
    const { width, height, pixels, radius } = SCREEN;
    this.texture = drawing(width, height, pixels, () => {});
    this.pen = (this.texture.image as HTMLCanvasElement).getContext("2d")!;
    const shape = new THREE.PlaneGeometry(width, height, 24, 1);
    const p = shape.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const a = p.getX(k) / radius;
      p.setXYZ(k, Math.sin(a) * radius, p.getY(k), radius - Math.cos(a) * radius);
    }
    shape.computeVertexNormals();
    const lit = new THREE.MeshStandardMaterial({ color: 0x030304, roughness: 1, emissive: 0xffffff, emissiveMap: this.texture });
    lit.userData.key = "instruments"; // clean glass: no grain
    lit.onBeforeRender = () => {
      lit.emissiveIntensity = shared.night.value > 0.1 ? 0.7 : 2.6;
    };
    // The plane looks to +z: it is turned toward the back of the car, and tilted up to the driver.
    this.mesh = new THREE.Mesh(shape.rotateX(-0.24).rotateY(-Math.PI / 2), applyLighting(lit, { mobile: true }));
    this.mesh.position.set(1.36, 0.795, 0);
  }

  show({ speed, effort, moving, street, map }: ScreenState) {
    const { pen } = this;
    const { width: L, height: H } = pen.canvas;
    const u = H / 100;
    pen.fillStyle = "#050607";
    pen.fillRect(0, 0, L, H);

    const text = (words: string, x: number, y: number, size: number, hue: string, weight = 500, align: CanvasTextAlign = "left", widest?: number) => {
      pen.fillStyle = hue;
      pen.textAlign = align;
      pen.textBaseline = "alphabetic";
      pen.font = `${weight} ${size * u}px system-ui, sans-serif`;
      pen.fillText(words, x, y * u, widest);
    };
    text(String(Math.round(Math.abs(speed) * 3.6)), 118 * u, 72, 62, "#ffffff", 300, "right");
    text("km/h", 126 * u, 72, 14, "#8b949d");
    const gear = speed < -0.3 ? 1 : moving ? 2 : 0;
    GEARS.forEach((g, i) => {
      text(g, (126 + i * 14) * u, 38, 15, i === gear ? "#ffffff" : "#4a5158", 600);
    });

    // Power bar: to the right when pulling, to the left when the brakes give energy back.
    const [x0, x1, y] = [L * 0.36, L * 0.66, 55 * u];
    const rest = x0 + (x1 - x0) * 0.25;
    pen.lineCap = "round";
    const stroke = (a: number, b: number, hue: string, width: number) => {
      pen.strokeStyle = hue;
      pen.lineWidth = width * u;
      pen.beginPath();
      pen.moveTo(a, y);
      pen.lineTo(b, y);
      pen.stroke();
    };
    stroke(x0, x1, "#1c2126", 5);
    if (effort > 0.01) stroke(rest, rest + (x1 - rest) * Math.min(1, effort), "#ffffff", 5);
    if (effort < -0.01) stroke(rest, rest + (rest - x0) * Math.max(-1, effort), "#4fd6a0", 5);
    text(street, (x0 + x1) / 2, 86, 14, "#b9c1c8", 500, "center", x1 - x0);
    if (!map.width) return;
    const [left, side] = [L * 0.72, L * 0.28];
    pen.drawImage(map, 0, map.height * 0.28, map.width, (map.width * H) / side, left, 0, side, H);
    const fade = pen.createLinearGradient(left, 0, left + side * 0.3, 0);
    fade.addColorStop(0, "#050607");
    fade.addColorStop(1, "rgb(5 6 7 / 0)");
    pen.fillStyle = fade;
    pen.fillRect(left, 0, side * 0.3, H);
    this.texture.needsUpdate = true;
  }
}
