import * as THREE from "three";
import { el } from "../shared/dom.ts";
import { Bag, type Why, WORDS } from "./words.ts";

/** At the same time on screen, and how long a sentence stays, in seconds. */
const BUBBLES = 3;
const LASTS = 2.4;

interface Bubble {
  element: HTMLElement;
  over: THREE.Object3D | null;
  height: number;
  until: number;
}

/** Short sentences above the heads, in the street: plain page elements, so that the image costs nothing more. */
export class Shouts {
  readonly element = el("div", { class: "shouts", "aria-live": "off" });
  private readonly bubbles: Bubble[] = Array.from({ length: BUBBLES }, () => {
    const element = el("p", { class: "shout", hidden: true });
    this.element.append(element);
    return { element, over: null, height: 0, until: 0 };
  });
  private readonly at = new THREE.Vector3();
  private time = 0;
  private readonly bags = Object.fromEntries(Object.entries(WORDS).map(([why, words]) => [why, new Bag(words)])) as Record<Why, Bag<string>>;

  /** Returns the words, for whoever says them aloud, or nothing when there is no room left. */
  say(why: Why, over: THREE.Object3D, height: number): string {
    if (this.bubbles.some((b) => b.over === over)) return "";
    const bubble = this.bubbles.find((b) => !b.over);
    if (!bubble) return "";
    const words = this.bags[why].draw();
    bubble.element.textContent = words;
    Object.assign(bubble, { over, height, until: this.time + LASTS });
    return words;
  }

  /** Every frame: each bubble follows the one who speaks. */
  place(camera: THREE.Camera, canvas: HTMLElement, time: number) {
    this.time = time;
    for (const b of this.bubbles) {
      if (!b.over) continue;
      this.at.copy(b.over.position);
      this.at.y += b.height;
      this.at.project(camera);
      const seen = this.at.z < 1 && Math.abs(this.at.x) < 1.05 && Math.abs(this.at.y) < 1.05;
      if (time > b.until) b.over = null;
      b.element.hidden = !b.over || !seen;
      if (b.element.hidden) continue;
      const [x, y] = [((this.at.x + 1) / 2) * canvas.clientWidth, ((1 - this.at.y) / 2) * canvas.clientHeight];
      b.element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }
}
