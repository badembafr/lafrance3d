import type { Frame, V2 } from "../shared/coordinates.ts";
import { el } from "../shared/dom.ts";
import { closest, streets } from "../world/street/network.ts";
import { choice } from "./choice.ts";
import { arrow, frameOfMap, type Mapped, mapBackdrop } from "./map-backdrop.ts";

/** Farther from a street than this, in meters, the player goes exactly where they click. */
const REACH = 30;

type Travel = "guide" | "jump";
/** The way shown by the GPS, on both maps. */
export const ROUTE = "#3d8bff";

/** Full map: click a street, and the GPS shows the way or the player is there at once. It opens over the game, without reloading anything. */
export class FullMap {
  readonly element: HTMLElement;
  private readonly canvas = el("canvas", { "aria-label": "Carte du quartier : clique une rue pour t'y rendre" });
  private readonly context = this.canvas.getContext("2d")!;
  private readonly bubble = el("p", { class: "bubble", hidden: true });
  private backdrop: HTMLCanvasElement | null = null;
  private scale = 1;
  private player = { x: 0, z: 0, heading: 0 };
  private aim: V2 | null = null;
  private route: V2[] = [];
  private travel: Travel = "guide";
  private readonly stopButton = el("button", { type: "button", class: "quiet", hidden: true }, "Arrêter le GPS");
  private frame: Frame;

  constructor(
    private mapped: Mapped,
    /** The player wants to go there, on the nearest street: shown the way, or moved at once. */
    private readonly goTo: (p: V2, guided: boolean) => void,
    stopGuide: () => void,
  ) {
    this.frame = frameOfMap(mapped);
    const closeButton = el("button", { type: "button" }, "Fermer");
    closeButton.addEventListener("click", () => this.close());
    this.stopButton.addEventListener("click", () => {
      stopGuide();
      this.close();
    });
    const travel = choice<Travel>("travel", [["guide", "GPS"], ["jump", "Se téléporter"]], this.travel, (t) => {
      this.travel = t;
    }); // biome-ignore format: two short pairs
    this.element = el(
      "section",
      { class: "full-map", hidden: true, "aria-label": "Carte" },
      el("header", {}, el("h2", {}, "Où veux-tu aller ?"), travel, this.stopButton, closeButton),
      el("div", { class: "leaf" }, this.canvas, this.bubble),
    );
    this.element.addEventListener("click", (e) => {
      if (e.target === this.element) this.close();
    });
    this.canvas.addEventListener("pointermove", (e) => this.hover(e));
    this.canvas.addEventListener("pointerleave", () => this.hover(null));
    this.canvas.addEventListener("click", (e) => {
      this.goTo(this.toScene(e), this.travel === "guide");
      this.close();
    });
    new ResizeObserver(() => {
      if (!this.element.hidden) this.fit();
    }).observe(this.element);
  }

  /** The map has changed. */
  learn(mapped: Mapped) {
    this.mapped = mapped;
    this.frame = frameOfMap(mapped);
    if (this.isOpen) this.fit();
  }

  get isOpen() {
    return !this.element.hidden;
  }

  toggle(player: { x: number; z: number; heading: number }, route: V2[]) {
    if (this.isOpen) return this.close();
    this.route = route;
    this.stopButton.hidden = !route.length;
    this.player = player;
    this.element.hidden = false;
    this.fit();
  }

  close() {
    this.element.hidden = true;
    this.hover(null);
  }

  /** Fills the available space while keeping the proportions of the district. */
  private fit() {
    const { x0, z0, x1, z1 } = this.frame;
    const { clientWidth, clientHeight } = this.element;
    this.scale = Math.min((clientWidth - 32) / (x1 - x0), (clientHeight - 100) / (z1 - z0));
    const [l, h] = [(x1 - x0) * this.scale, (z1 - z0) * this.scale];
    const fineness = Math.min(2, devicePixelRatio);
    this.canvas.style.width = `${l}px`;
    this.canvas.style.height = `${h}px`;
    this.backdrop = mapBackdrop(this.mapped, this.scale * fineness, true);
    this.canvas.width = this.backdrop.width;
    this.canvas.height = this.backdrop.height;
    this.draw();
  }

  private toScene(e: MouseEvent): V2 {
    return [this.frame.x0 + e.offsetX / this.scale, this.frame.z0 + e.offsetY / this.scale];
  }

  /** Shows the exact place of arrival, and the name of the street. */
  private hover(e: PointerEvent | null) {
    const here = e && e.pointerType !== "touch" ? this.toScene(e) : null;
    const found =
      here &&
      closest(
        here,
        streets(this.mapped.zone).filter((r) => r.road),
      );
    const nearest = found && here && Math.hypot(found.q[0] - here[0], found.q[1] - here[1]) < REACH ? found : null;
    this.aim = nearest?.q ?? here;
    this.bubble.hidden = !nearest?.r.name;
    if (nearest?.r.name && e) {
      this.bubble.textContent = nearest.r.name;
      this.bubble.style.transform = `translate(${e.offsetX}px, ${e.offsetY}px) translate(-50%, -160%)`;
    }
    this.draw();
  }

  private draw() {
    if (!this.backdrop || !this.isOpen) return;
    const { context: c, player } = this;
    const { x0, x1, z0 } = this.frame;
    const k = this.canvas.width / (x1 - x0);
    const place = (x: number, z: number): V2 => [(x - x0) * k, (z - z0) * k];
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.drawImage(this.backdrop, 0, 0);
    if (this.route.length) {
      c.beginPath();
      for (const p of this.route) c.lineTo(...place(...p));
      c.strokeStyle = ROUTE;
      c.lineWidth = Math.max(4, k * 2.4);
      c.lineCap = c.lineJoin = "round";
      c.stroke();
    }
    if (this.aim) {
      c.beginPath();
      c.arc(...place(...this.aim), 7, 0, Math.PI * 2);
      c.fillStyle = "rgb(63 174 135 / .9)";
      c.fill();
      c.strokeStyle = "#fff";
      c.lineWidth = 2;
      c.stroke();
    }
    arrow(c, ...place(player.x, player.z), player.heading, Math.max(1, k * 0.42));
  }
}
