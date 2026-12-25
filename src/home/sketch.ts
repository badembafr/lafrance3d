import type { Zone } from "../data/zone.ts";
import type { V2 } from "../shared/coordinates.ts";
import { el } from "../shared/dom.ts";
import { clamp } from "../shared/geometry.ts";

/** Turns per second of the model, and its frames per second: it must leave the processor to the city being built. */
const SPIN = 0.012;
const FPS = 24;
/** Height of a building the map says nothing about, in meters. */
const USUAL_HEIGHT = 9;

/** The district drawn in lines while it is built for real: its streets, then its buildings coming out of the ground. Same data, same progress. */
export class Sketch {
  readonly canvas = el("canvas", { class: "sketch", "aria-hidden": "true" });
  private readonly context = this.canvas.getContext("2d")!;
  private zone: Zone | null = null;
  private goal = 0;
  private part = 0;
  private last = 0;
  private frame = 0;
  private readonly still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** The real plan has arrived. */
  show(zone: Zone) {
    this.zone = zone;
    if (!this.frame) this.frame = requestAnimationFrame((t) => this.tick(t));
  }

  /** Real loading progress, from 0 to 1. */
  advance(part: number) {
    this.goal = part;
    this.canvas.classList.toggle("done", part >= 1);
  }

  stop() {
    cancelAnimationFrame(this.frame);
    this.zone = null;
    this.canvas.remove();
  }

  private tick(t: number) {
    if (!this.zone) return;
    this.frame = requestAnimationFrame((u) => this.tick(u));
    if (t - this.last < 1000 / FPS) return;
    const dt = Math.min(0.1, (t - this.last) / 1000);
    this.last = t;
    this.part += (this.goal - this.part) * Math.min(1, dt * 1.6);
    if (this.goal >= 1 && this.part > 0.995) return cancelAnimationFrame(this.frame); // the game is ready: nothing more to draw
    this.draw(this.zone, this.still ? 0.4 : t / 1000);
  }

  private draw({ frame, roads, buildings }: Zone, time: number) {
    const { canvas, context: c } = this;
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    if (!w || !h) return;
    const ratio = Math.min(devicePixelRatio, 1.5);
    if (canvas.width !== Math.round(w * ratio)) [canvas.width, canvas.height] = [Math.round(w * ratio), Math.round(h * ratio)];
    const middle: V2 = [(frame.x0 + frame.x1) / 2, (frame.z0 + frame.z1) / 2];
    const scale = (Math.min(canvas.width, canvas.height * 1.5) / Math.max(frame.x1 - frame.x0, frame.z1 - frame.z0)) * 0.72;
    const [cos, sin] = [Math.cos(0.6 + time * SPIN * 6.28), Math.sin(0.6 + time * SPIN * 6.28)];
    const at = ([x, z]: V2, y = 0): V2 => {
      const [a, b] = [x - middle[0], z - middle[1]];
      return [canvas.width / 2 + (a * cos - b * sin) * scale, canvas.height * 0.56 + ((a * sin + b * cos) * 0.5 - y * 0.86) * scale];
    };
    const inside = ([x, z]: V2) => x > frame.x0 && x < frame.x1 && z > frame.z0 && z < frame.z1;
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.lineJoin = c.lineCap = "round";

    // First quarter: the streets run across the paper.
    const streets = clamp(this.part * 4, 0, 1);
    c.strokeStyle = "rgb(255 206 128 / 0.75)";
    c.lineWidth = 1.6 * ratio;
    c.beginPath();
    for (const { pts } of roads) {
      const shown = Math.max(2, Math.ceil(pts.length * streets));
      pts.slice(0, streets > 0 ? shown : 0).forEach((p, i) => {
        if (i && inside(p) && inside(pts[i - 1])) c.lineTo(...at(p));
        else c.moveTo(...at(p));
      });
    }
    c.stroke();

    // Then each building rises in its turn.
    c.lineWidth = ratio;
    const n = buildings.length;
    buildings.forEach((b, i) => {
      const risen = clamp((this.part - 0.15 - (0.6 * i) / n) * 5, 0, 1);
      if (!risen) return;
      const top = (b.height ?? USUAL_HEIGHT) * (1 - (1 - risen) ** 3);
      for (const [outline] of b.polys) {
        if (!inside(outline[0])) continue;
        c.beginPath();
        for (const p of outline) c.lineTo(...at(p, top));
        c.closePath();
        c.fillStyle = `rgb(150 190 220 / ${0.16 * risen})`;
        c.fill();
        for (const p of outline) {
          c.moveTo(...at(p));
          c.lineTo(...at(p, top));
        }
        c.strokeStyle = `rgb(214 232 244 / ${0.55 * risen})`;
        c.stroke();
      }
    });
  }
}
