import { type Building, type Coverage, type Facade, type Photo, type Zone, zoneFolder } from "../data/zone.ts";
import { PROJECT } from "../project.ts";
import type { V2 } from "../shared/coordinates.ts";
import { el, externalLink } from "../shared/dom.ts";
import { clamp, inPolygon, projected } from "../shared/geometry.ts";

const COLORS: Record<Coverage, string> = { good: "#14866d", partial: "#d98a00", none: "#c8372d" };
const NAMES: Record<Coverage, string> = { good: "Bien couverte", partial: "En partie", none: "Sans photo" };
const INK = "#1b2a41";
const BLUE = "#1f5fa8";
const LAYERS = {
  ortho: "Photo aérienne",
  buildings: "Bâtiments",
  roads: "Axes des rues",
  facades: "Couverture des façades",
  photos: "Photos Panoramax",
  osm: "Objets OpenStreetMap",
  bikes: "Stations de vélos",
};
type Layer = keyof typeof LAYERS;

const meters = (v: number | null | undefined) => (v == null ? "inconnue" : `${v.toFixed(1).replace(".", ",")} m`);
const percent = (v: number) => `${Math.round(v * 100)}%`;
const factSheet = (lines: [string, string][]) => el("dl", {}, ...lines.flatMap(([k, v]) => [el("dt", {}, k), el("dd", {}, v)]));

/** Plan seen from above that shows the data of a zone as downloaded. It is for checking, not for playing. */
export function controlPlan(root: HTMLElement, zone: Zone): () => void {
  document.title = `Plan : ${zone.name} - ${PROJECT.name}`;
  const plan = new Plan(zone);
  root.replaceChildren(plan.element);
  return () => plan.close();
}

class Plan {
  readonly element: HTMLElement;
  private readonly actives = new Set<Layer>(["ortho", "buildings", "facades", "photos", "bikes"]);
  private readonly byPhoto: Map<string, Photo>;
  private readonly canvas = el("canvas", { "aria-label": "Plan de contrôle de la zone" });
  private readonly context = this.canvas.getContext("2d")!;
  private readonly detail = el("section");
  private readonly size: ResizeObserver;
  private image: HTMLImageElement | null = null;
  private scale = 0;
  private center: V2;
  private width = 0;
  private height = 0;
  private slide: { x: number; y: number; moves: number } | null = null;
  private choice: { building?: Building; facade?: Facade } = {};

  constructor(private readonly zone: Zone) {
    const { frame } = zone;
    this.byPhoto = new Map(zone.photos.map((p) => [p.id, p]));
    this.center = [(frame.x0 + frame.x1) / 2, (frame.z0 + frame.z1) / 2];
    const view = el("div", { class: "view" }, this.canvas, this.credits());
    this.element = el("div", { class: "plan" }, this.panel(), view);
    this.listenToGestures();
    if (zone.image) {
      const image = new Image();
      image.addEventListener("load", () => {
        this.image = image;
        this.draw();
      });
      image.src = `${zoneFolder(zone.id)}ortho.webp`;
    }
    this.size = new ResizeObserver(() => this.resize(view));
    this.size.observe(view);
  }

  close() {
    this.size.disconnect();
  }

  // Left panel

  private panel() {
    const { zone } = this;
    const { summary } = zone;
    const total = summary.meters.good + summary.meters.partial + summary.meters.none || 1;
    const bar = el("div", { class: "bar" });
    const states: Coverage[] = ["good", "partial", "none"];
    for (const state of states) {
      const part = el("i");
      part.style.background = COLORS[state];
      part.style.flex = String(summary.meters[state]);
      bar.append(part);
    }
    return el(
      "aside",
      { class: "panel" },
      el("p", {}, el("a", { href: "#" }, "Tous les quartiers"), " ", el("a", { href: `#${zone.id}` }, "Voir en 3D")),
      el("h1", {}, zone.name),
      el("p", { class: "smooth" }, zone.place),
      el("h2", {}, "Façades vues de la rue"),
      bar,
      factSheet(states.map((e) => [`${NAMES[e]} (${summary.facades[e]} façades)`, percent(summary.meters[e] / total)])),
      el("p", { class: "smooth" }, "Calcul d'après la position des photos : un arbre ou un camion peut encore cacher une façade « bien couverte »."),
      el("h2", {}, "Bâtiments"),
      factSheet([
        ["Dans la zone", String(summary.buildings)],
        ["Sans hauteur dans la BD TOPO", String(summary.withoutHeight)],
        ["Écart de plus de 1 m avec le LiDAR", `${summary.gapsOver1m} sur ${summary.comparedHeights}`],
        ["Vol LiDAR", [...new Set(zone.lidar.map((d) => d.flight))].join(", ") || "absent"],
      ]),
      el("h2", {}, "Couches"),
      this.legend(),
      ...(zone.gaps.length ? [el("h2", {}, "Données manquantes")] : []),
      ...zone.gaps.map((t) => el("p", { class: "alert" }, t)),
      this.detail,
    );
  }

  private legend() {
    const cells = (Object.entries(LAYERS) as [Layer, string][]).map(([layer, name]) => {
      const check = el("input", { type: "checkbox", checked: this.actives.has(layer) });
      check.addEventListener("change", () => {
        if (check.checked) this.actives.add(layer);
        else this.actives.delete(layer);
        this.draw();
      });
      return el("label", {}, check, name);
    });
    return el("div", { class: "legend" }, ...cells);
  }

  private credits() {
    const links = this.zone.credits.flatMap((c, i) => [i ? ", " : "© ", externalLink(c.url, `${c.source} : ${c.author}`)]);
    return el("div", { class: "credits" }, ...links);
  }

  private showDetail() {
    const { building, facade } = this.choice;
    this.detail.replaceChildren();
    if (building) {
      this.detail.append(
        el("h2", {}, "Bâtiment"),
        factSheet([
          ["Identifiant IGN", building.id.replace(/^BATIMENT0*/, "")],
          ["Usage", [building.usage, building.usage2].filter(Boolean).join(", ") || "inconnu"],
          ["Construit vers", building.year ? String(building.year) : "inconnu"],
          ["Étages", building.storeys == null ? "inconnu" : String(building.storeys)],
          ["Hauteur BD TOPO", meters(building.height)],
          ["LiDAR, médiane du toit", meters(building.lidar?.median)],
          ["LiDAR, point haut", meters(building.lidar?.top)],
        ]),
      );
    }
    if (facade) {
      const photos = facade.photos.flatMap(({ id, part }) => {
        const photo = this.byPhoto.get(id);
        if (!photo) return [];
        const text = ` montre ${percent(part)} de la façade. ${photo.author}, ${photo.licence}`;
        return [el("li", {}, externalLink(photo.page, `Photo du ${photo.date}`), text)];
      });
      this.detail.append(
        el("h2", {}, `Façade : ${NAMES[facade.state].toLowerCase()}`),
        factSheet([
          ["Longueur", meters(facade.length)],
          ["Vue par une photo", percent(facade.part)],
        ]),
        el("ul", { class: "photos" }, ...photos),
      );
      if (facade.from) this.detail.append(el("p", {}, "Le point rouge montre où se placer pour la photographier."));
    }
    if (building || facade) this.detail.scrollIntoView({ block: "nearest" });
  }

  // Drawing

  private toScreen([x, z]: V2): V2 {
    return [(x - this.center[0]) * this.scale + this.width / 2, (z - this.center[1]) * this.scale + this.height / 2];
  }

  private toScene(x: number, y: number): V2 {
    return [(x - this.width / 2) / this.scale + this.center[0], (y - this.height / 2) / this.scale + this.center[1]];
  }

  private resize(view: HTMLElement) {
    const { frame } = this.zone;
    this.width = view.clientWidth;
    this.height = view.clientHeight;
    this.canvas.width = this.width * devicePixelRatio;
    this.canvas.height = this.height * devicePixelRatio;
    if (!this.scale && this.width) {
      this.scale = Math.min(this.width / (frame.x1 - frame.x0 + 30), this.height / (frame.z1 - frame.z0 + 30));
    }
    this.draw();
  }

  private draw() {
    const { context: c, zone, actives, scale } = this;
    const { frame } = zone;
    c.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    c.clearRect(0, 0, this.width, this.height);
    c.lineJoin = c.lineCap = "round";
    const corner = this.toScreen([frame.x0, frame.z0]);
    const size: V2 = [(frame.x1 - frame.x0) * scale, (frame.z1 - frame.z0) * scale];
    if (actives.has("ortho") && this.image) c.drawImage(this.image, ...corner, ...size);

    if (actives.has("buildings")) {
      for (const b of zone.buildings) {
        this.outline(b);
        this.fillUp("rgb(255 201 77 / .5)", "evenodd");
        this.stroke("rgb(27 42 65 / .7)", 1);
      }
    }
    if (actives.has("roads")) {
      for (const r of zone.roads) {
        this.line(r.pts);
        this.stroke("#fff", 3);
        this.stroke("#444", 1.2);
      }
    }
    if (actives.has("facades")) {
      for (const f of zone.facades) {
        this.line([f.a, f.b]);
        this.stroke(COLORS[f.state], Math.max(3, scale));
      }
    }
    if (actives.has("osm")) {
      for (const { pts, tags } of zone.osm) {
        if (pts.length !== 1) continue;
        this.disc(pts[0], 3);
        this.fillUp(tags.natural === "tree" ? "#2e7d32" : tags.shop ? "#8e3b9c" : "#333");
      }
    }
    if (actives.has("photos")) for (const p of zone.photos) this.photo(p);
    if (actives.has("bikes")) {
      for (const s of zone.stations) {
        this.disc(s.p, 7);
        this.fillUp("#14866d");
        this.stroke("#fff", 2);
      }
    }
    c.setLineDash([6, 6]);
    c.strokeStyle = INK;
    c.lineWidth = 1.5;
    c.strokeRect(...corner, ...size);
    c.setLineDash([]);
    this.selection();
  }

  private photo(p: Photo) {
    const { context: c } = this;
    const [x, y] = this.toScreen(p.p);
    this.disc(p.p, 3.2);
    this.fillUp(p.fov >= 360 ? BLUE : "#fff");
    this.stroke(BLUE, 1.4);
    if (p.az == null || p.fov >= 360) return;
    const angle = (p.az * Math.PI) / 180;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.sin(angle) * 9, y - Math.cos(angle) * 9);
    c.stroke();
  }

  private selection() {
    const { building, facade } = this.choice;
    if (building) {
      this.outline(building);
      this.stroke(BLUE, 3);
    }
    if (!facade) return;
    this.line([facade.a, facade.b]);
    this.stroke(INK, Math.max(7, this.scale * 1.6));
    this.stroke(COLORS[facade.state], Math.max(4, this.scale));
    const middle: V2 = [(facade.a[0] + facade.b[0]) / 2, (facade.a[1] + facade.b[1]) / 2];
    for (const { id } of facade.photos) {
      const photo = this.byPhoto.get(id);
      if (!photo) continue;
      this.line([photo.p, middle]);
      this.stroke(BLUE, 1.2);
    }
    if (!facade.from) return;
    this.context.setLineDash([4, 4]);
    this.line([facade.from, middle]);
    this.stroke(COLORS.none, 2);
    this.context.setLineDash([]);
    this.disc(facade.from, 6);
    this.fillUp(COLORS.none);
  }

  private line(pts: V2[], newer = true) {
    if (newer) this.context.beginPath();
    pts.forEach((p, i) => {
      const q = this.toScreen(p);
      if (i) this.context.lineTo(...q);
      else this.context.moveTo(...q);
    });
  }

  private outline(b: Building) {
    this.context.beginPath();
    for (const ring of b.polys.flat()) {
      this.line(ring, false);
      this.context.closePath();
    }
  }

  private disc(p: V2, radius: number) {
    this.context.beginPath();
    this.context.arc(...this.toScreen(p), radius, 0, Math.PI * 2);
  }

  private stroke(color: string, width: number) {
    this.context.strokeStyle = color;
    this.context.lineWidth = width;
    this.context.stroke();
  }

  private fillUp(color: string, configure: CanvasFillRule = "nonzero") {
    this.context.fillStyle = color;
    this.context.fill(configure);
  }

  // Gestures

  private listenToGestures() {
    const { canvas } = this;
    canvas.addEventListener("pointerdown", (e) => {
      this.slide = { x: e.clientX, y: e.clientY, moves: 0 };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      const { slide } = this;
      if (!slide) return;
      const dx = e.clientX - slide.x;
      const dy = e.clientY - slide.y;
      this.slide = { x: e.clientX, y: e.clientY, moves: slide.moves + Math.abs(dx) + Math.abs(dy) };
      this.center = [this.center[0] - dx / this.scale, this.center[1] - dy / this.scale];
      this.draw();
    });
    canvas.addEventListener("pointerup", (e) => {
      const click = this.slide && this.slide.moves < 5;
      this.slide = null;
      if (click) this.choose(this.toScene(e.offsetX, e.offsetY));
    });
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const before = this.toScene(e.offsetX, e.offsetY);
        this.scale = clamp(this.scale * Math.exp(-e.deltaY * 0.0015), 0.5, 40);
        const after = this.toScene(e.offsetX, e.offsetY);
        this.center = [this.center[0] + before[0] - after[0], this.center[1] + before[1] - after[1]];
        this.draw();
      },
      { passive: false },
    );
  }

  private choose(p: V2) {
    let facade: Facade | undefined;
    let distance = 9 / this.scale;
    for (const f of this.zone.facades) {
      const { d } = projected(p, f.a, f.b);
      if (d >= distance) continue;
      distance = d;
      facade = f;
    }
    const building = this.zone.buildings.find((b) => (facade ? b.id === facade.bat : b.polys.some((q) => inPolygon(p, q))));
    this.choice = { facade, building };
    this.showDetail();
    this.draw();
  }
}
