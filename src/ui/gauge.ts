import { el } from "../shared/dom.ts";

const SVG = "http://www.w3.org/2000/svg";
/** Three quarters of a circle, open at the bottom, on a grid of 100. */
const ARC = "M20.3 79.7a42 42 0 1 1 59.4 0";

function arc(name: string) {
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", ARC);
  path.setAttribute("class", name);
  path.setAttribute("pathLength", "100");
  return path;
}

/** Speed, in a thin arc that fills up. It is the only thing left on screen when the interface is hidden. */
export class Gauge {
  readonly element: HTMLElement;
  private readonly number = el("b", {}, "0");
  private readonly level = arc("level");

  constructor() {
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("aria-hidden", "true");
    svg.append(arc("rail"), this.level);
    this.element = el("p", { class: "gauge", hidden: true }, svg, this.number, el("small", {}, "km/h"));
  }

  /** `speed` in m/s; `full`: speed at which the arc is full. */
  show(speed: number, full: number) {
    this.number.textContent = String(Math.round(Math.abs(speed) * 3.6));
    // The first meters per second already show: the arc follows the square root.
    this.level.style.strokeDasharray = `${Math.sqrt(Math.min(1, Math.abs(speed) / full)) * 100} 200`;
  }
}
