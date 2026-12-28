import type { Frame, V2 } from "../shared/coordinates.ts";
import { ROUTE } from "./full-map.ts";
import { arrow, frameOfMap, type Mapped, mapBackdrop } from "./map-backdrop.ts";

/** Meters shown across, and fineness of the drawing kept in memory. */
const ACROSS = 154;
const PIXELS_PER_METER = { computer: 2, phone: 1.4 };
/** Height of the player on the map: more room for what comes ahead. */
const AHEAD = 0.6;
/** Moving point on the map: [x, z, color]. */
export type MovingPoint = [number, number, string];

/** Mini-map with the street ahead at the top, drawn once then turned around the player. */
export class MiniMap {
  private backdrop!: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;
  private frame!: Frame;
  private readonly k: number;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    mapped: Mapped,
    mobile: boolean,
  ) {
    this.k = mobile ? PIXELS_PER_METER.phone : PIXELS_PER_METER.computer;
    this.context = canvas.getContext("2d")!;
    this.learn(mapped);
  }

  /** The map has changed: it is drawn again. */
  learn(mapped: Mapped) {
    this.frame = frameOfMap(mapped);
    this.backdrop = mapBackdrop(mapped, this.k);
  }

  draw(x: number, z: number, heading: number, movers: MovingPoint[], route: V2[] = []) {
    const { context: c, backdrop, frame, k } = this;
    const side = this.canvas.width;
    const place = (px: number, pz: number) => [(px - frame.x0) * k, (pz - frame.z0) * k];
    const [cx, cy] = place(x, z);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, side, side);
    c.translate(side / 2, side * AHEAD);
    c.rotate(-heading - Math.PI / 2);
    const zoom = side / (ACROSS * k);
    c.scale(zoom, zoom);
    c.translate(-cx, -cy);
    c.drawImage(backdrop, 0, 0);
    if (route.length) {
      c.beginPath();
      for (const p of route) c.lineTo(...(place(...p) as [number, number]));
      c.strokeStyle = ROUTE;
      c.lineWidth = 3.6 * k;
      c.lineCap = c.lineJoin = "round";
      c.stroke();
      c.fillStyle = "#fff";
      c.beginPath();
      c.arc(...(place(...route[route.length - 1]) as [number, number]), 3.4 * k, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }
    for (const [mx, mz, color] of movers) {
      c.fillStyle = color;
      c.beginPath();
      c.arc(...(place(mx, mz) as [number, number]), 2 * k, 0, Math.PI * 2);
      c.fill();
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
    arrow(c, side / 2, side * AHEAD, -Math.PI / 2, 1.15);
  }
}
