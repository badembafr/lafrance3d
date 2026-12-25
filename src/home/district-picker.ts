import type { Entry } from "../data/zone.ts";
import { el } from "../shared/dom.ts";
import { MAP_FRAME, OUTLINE, onMap } from "./france-outline.ts";

const SVG = "http://www.w3.org/2000/svg";
/** From this number of districts on, a search field appears. */
const MANY = 8;

/** "Saint-Denis (93)" gives the town and the department. */
export function townOf({ place }: Entry) {
  const [, town, department] = /^(.*?)\s*\((\w+)\)$/.exec(place) ?? ["", place, ""];
  return { town, department };
}

/** Town, district and department, on one line of the list. */
function lineOf(zone: Entry): Node[] {
  const { town, department } = townOf(zone);
  return [el("b", {}, town), el("span", {}, zone.name), ...(department ? [el("small", {}, department)] : [])];
}

const stripAccents = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

function drawing(tag: string, attrs: Record<string, string>) {
  const e = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) e.setAttribute(name, value);
  return e;
}

/** Map of France with the open districts: pick a dot, a line, or leave at random. */
export class DistrictPicker {
  private readonly box: HTMLDialogElement;
  private readonly list = el("ul");
  private readonly points = new Map<string, SVGElement>();

  constructor(
    page: HTMLElement,
    private readonly zones: Entry[],
    private readonly choose: (id: string) => void,
  ) {
    const closeButton = el("button", { type: "button", class: "close-button" }, "Fermer");
    closeButton.addEventListener("click", () => this.box.close());
    const first = zones.length === 1;
    const add = el("a", { href: "#contribute" }, "Ajoute ton quartier");
    add.addEventListener("click", () => this.box.close());
    this.box = el(
      "dialog",
      { class: "picker", "aria-labelledby": "title-choice" },
      this.map(),
      el(
        "div",
        { class: "districts" },
        el("header", {}, el("h2", { id: "title-choice" }, "Où veux-tu te poser ?"), closeButton),
        ...this.tools(),
        this.list,
        el("p", {}, first ? "C'est le tout premier. " : "Le tien n'y est pas encore ? ", add, " : il apparaîtra sur cette carte."),
      ),
    );
    this.box.addEventListener("click", (e) => {
      if (e.target === this.box) this.box.close();
    });
    this.fill("");
    page.append(this.box);
  }

  open(current: string) {
    for (const [id, point] of this.points) point.classList.toggle("current", id === current);
    for (const b of this.list.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.id === current));
    this.box.showModal();
  }

  destroy() {
    this.box.remove();
  }

  private take(id: string) {
    this.box.close();
    this.choose(id);
  }

  private map() {
    const svg = drawing("svg", { viewBox: MAP_FRAME.join(" "), "aria-hidden": "true" });
    svg.append(drawing("path", { d: OUTLINE }));
    for (const zone of this.zones) {
      const [x, y] = onMap([zone.x, zone.y]);
      const point = drawing("circle", { cx: String(x), cy: String(y), r: "15" });
      point.addEventListener("click", () => this.take(zone.id));
      point.addEventListener("pointerenter", () => this.display(zone.id));
      point.addEventListener("pointerleave", () => this.display(null));
      this.points.set(zone.id, point);
      svg.append(point);
    }
    return svg;
  }

  /** Search and random start, when there is something to choose from. */
  private tools(): Node[] {
    const { zones } = this;
    if (zones.length < 2) return [];
    const random = el("button", { type: "button", class: "random" }, "Surprends-moi");
    random.addEventListener("click", () => {
      const others = zones.filter((z) => !this.points.get(z.id)?.classList.contains("current"));
      this.take(others[Math.floor(Math.random() * others.length)].id);
    });
    if (zones.length <= MANY) return [el("div", { class: "tools" }, random)];
    const searchInput = el("input", { type: "search", placeholder: "Ville, quartier ou département", "aria-label": "Chercher un quartier" });
    searchInput.addEventListener("input", () => this.fill(searchInput.value));
    return [el("div", { class: "tools" }, searchInput, random)];
  }

  private fill(search: string) {
    const word = stripAccents(search.trim());
    const found = this.zones.filter((z) => stripAccents(`${z.place} ${z.name}`).includes(word));
    const lines = found
      .sort((a, b) => a.place.localeCompare(b.place, "fr"))
      .map((zone) => {
        const button = el("button", { type: "button", "data-id": zone.id }, ...lineOf(zone));
        button.addEventListener("click", () => this.take(zone.id));
        button.addEventListener("pointerenter", () => this.display(zone.id));
        button.addEventListener("pointerleave", () => this.display(null));
        return el("li", {}, button);
      });
    this.list.replaceChildren(...(lines.length ? lines : [el("li", {}, "Aucun quartier ne porte ce nom pour l'instant.")]));
  }

  /** Links the list and the map: hovering one highlights the other. */
  private display(id: string | null) {
    for (const [other, point] of this.points) point.classList.toggle("aim", other === id);
    for (const b of this.list.querySelectorAll("button")) b.classList.toggle("aim", b.dataset.id === id);
  }
}
