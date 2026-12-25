import { el } from "../shared/dom.ts";

/** Hides the game while the district or its image is prepared behind it. The spinner keeps turning even when the page is busy. */
export class Curtain {
  private readonly element: HTMLElement;
  private readonly gauge = el("i");

  constructor(text: string) {
    this.element = el("div", { class: "curtain", role: "status" }, el("p", {}, el("b", { class: "spinner" }), text, this.gauge));
    document.body.append(this.element);
  }

  /** From 0 to 1. */
  advance(part: number) {
    this.gauge.style.transform = `scaleX(${part})`;
  }

  /** Fades away. */
  open() {
    this.element.classList.add("gone");
    setTimeout(() => this.remove(), 600);
  }

  remove() {
    this.element.remove();
  }
}
