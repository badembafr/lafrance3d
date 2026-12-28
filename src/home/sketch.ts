import type { Zone } from "../data/zone.ts";
import type { V2 } from "../shared/coordinates.ts";
import { el } from "../shared/dom.ts";

/** Side of each drawing, in pixels. */
const SIZE = 900;
/** Heights at which the district is cut, in meters: one sheet each, like the layers of a cardboard model. */
const CUTS = [3, 7, 11, 15, 20, 26, 34];
/** Height of a building the map says nothing about, in meters. */
const USUAL_HEIGHT = 9;

/**
 * The district drawn in lines while it is built for real: its streets, then its buildings coming out of the ground. Same data, same progress.
 * Drawn once, on sheets that the browser turns by itself (`turn` in home.css): it stays smooth while the page is busy building the city.
 */
export class Sketch {
  private readonly model = el("div", { class: "model" });
  readonly view = el("div", { class: "sketch", "aria-hidden": "true" }, this.model);

  /** The real plan has arrived. */
  show({ frame, roads, buildings }: Zone) {
    const side = Math.max(frame.x1 - frame.x0, frame.z1 - frame.z0);
    const middle: V2 = [(frame.x0 + frame.x1) / 2, (frame.z0 + frame.z1) / 2];
    const at = ([x, z]: V2): V2 => [SIZE / 2 + ((x - middle[0]) / side) * SIZE, SIZE / 2 + ((z - middle[1]) / side) * SIZE];
    const inside = ([x, z]: V2) => x > frame.x0 && x < frame.x1 && z > frame.z0 && z < frame.z1;
    const sheet = (height: number, draw: (c: CanvasRenderingContext2D) => void) => {
      const canvas = el("canvas", { width: `${SIZE}`, height: `${SIZE}` });
      // As high as it is wide: a share of the side, which the style sheet knows.
      canvas.style.transform = `translateZ(calc(var(--side) * ${(height / side).toFixed(4)}))`;
      const c = canvas.getContext("2d")!;
      c.lineJoin = c.lineCap = "round";
      draw(c);
      return canvas;
    };
    const streets = sheet(0, (c) => {
      c.strokeStyle = "rgb(255 206 128 / 0.8)";
      c.lineWidth = 3;
      c.beginPath();
      for (const { pts } of roads)
        pts.forEach((p, i) => {
          if (i && inside(p) && inside(pts[i - 1])) c.lineTo(...at(p));
          else c.moveTo(...at(p));
        });
      c.stroke();
    });
    const floors = CUTS.map((height) =>
      sheet(height, (c) => {
        c.strokeStyle = "rgb(214 232 244 / 0.6)";
        c.fillStyle = "rgb(150 190 220 / 0.07)";
        c.lineWidth = 2;
        for (const b of buildings) {
          if ((b.height ?? USUAL_HEIGHT) < height) continue;
          for (const [outline] of b.polys) {
            if (!inside(outline[0])) continue;
            c.beginPath();
            for (const p of outline) c.lineTo(...at(p));
            c.closePath();
            c.fill();
            c.stroke();
          }
        }
      }),
    );
    this.model.replaceChildren(streets, ...floors);
    this.advance(this.part);
  }

  private part = 0;
  /** Real loading progress, from 0 to 1. */
  advance(part: number) {
    this.part = part;
    [...this.model.children].forEach((sheet, i, all) => {
      sheet.classList.toggle("shown", part >= (0.8 * i) / all.length);
    });
    this.view.classList.toggle("done", part >= 1);
  }

  stop() {
    this.view.remove();
  }
}
