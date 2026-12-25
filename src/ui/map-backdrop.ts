import type { Zone } from "../data/zone.ts";
import type { Frame, V2 } from "../shared/coordinates.ts";
import { type Line, streets } from "../world/street/network.ts";
import type { Surroundings } from "../world/surroundings.ts";

const COLORS = {
  ground: "rgb(14 19 26 / 0.5)",
  water: "#1d4a69",
  street: "#46525e",
  path: "#28323b",
  building: "#212a33",
  tram: "#a98f3c",
  bikes: "#3fae87",
  ink: "#f2f5f7",
};

/** What the maps show: the district, and the kilometer around it when there is one. */
export interface Mapped {
  zone: Zone;
  trams: Line[];
  around: Pick<Surroundings, "bounds" | "footprints" | "water" | "open"> | null;
}
export function frameOfMap({ zone, around }: Mapped): Frame {
  if (!around?.open) return zone.frame;
  const [x0, z0, x1, z1] = around.bounds;
  return { x0, z0, x1, z1 };
}

/** Everything seen from above, drawn only once. `k`: pixels per meter; `names`: writes the street names. */
export function mapBackdrop(mapped: Mapped, k: number, names = false) {
  const { zone, trams, around } = mapped;
  const { x0, z0, x1, z1 } = frameOfMap(mapped);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round((x1 - x0) * k);
  canvas.height = Math.round((z1 - z0) * k);
  const c = canvas.getContext("2d")!;
  c.fillStyle = COLORS.ground; // see-through, like the rest of the interface
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.setTransform(k, 0, 0, k, -x0 * k, -z0 * k); // drawn in meters
  c.lineCap = c.lineJoin = "round";
  const follow = (pts: V2[]) =>
    pts.forEach(([x, z], i) => {
      i ? c.lineTo(x, z) : c.moveTo(x, z);
    });
  const surface = (rings: V2[][], color: string) => {
    c.beginPath();
    for (const a of rings) follow(a);
    c.fillStyle = color;
    c.fill("evenodd");
  };
  const stroke = (pts: V2[], color: string, width: number) => {
    c.beginPath();
    follow(pts);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  };
  for (const ring of around?.water ?? []) surface([ring], COLORS.water);
  for (const poly of zone.water.flat()) surface(poly, COLORS.water);
  const list = streets(zone);
  for (const r of list) stroke(r.pts, r.road ? COLORS.street : COLORS.path, r.road ? r.l + 2 : 2);
  for (const ring of around?.footprints ?? []) surface([ring], COLORS.building);
  for (const b of zone.buildings) for (const poly of b.polys) surface(poly, COLORS.building);
  for (const t of trams) stroke(t.p, COLORS.tram, 1.2);
  c.fillStyle = COLORS.bikes;
  for (const s of zone.stations) c.fillRect(s.p[0] - 3, s.p[1] - 3, 6, 6);
  if (names) writeNames(c, frameOfMap(mapped), list);
  return canvas;
}

/** One label per street, on its longest visible stretch. */
function writeNames(c: CanvasRenderingContext2D, { x0, z0, x1, z1 }: Frame, list: ReturnType<typeof streets>) {
  const best = new Map<string, { l: number; x: number; z: number; angle: number }>();
  for (const { name, pts } of list) {
    if (!name) continue;
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      const [x, z] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (x < x0 + 20 || x > x1 - 20 || z < z0 + 20 || z > z1 - 20 || l < Math.max(16, best.get(name)?.l ?? 0)) continue;
      const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      best.set(name, { l, x, z, angle: Math.cos(angle) < 0 ? angle + Math.PI : angle });
    }
  }
  c.font = `600 ${(x1 - x0) / 70}px system-ui, sans-serif`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.lineWidth = 1.6;
  c.strokeStyle = "rgb(14 19 26 / 0.8)";
  c.fillStyle = COLORS.ink;
  for (const [name, { x, z, angle }] of best) {
    c.save();
    c.translate(x, z);
    c.rotate(angle);
    c.strokeText(name, 0, 0);
    c.fillText(name, 0, 0);
    c.restore();
  }
}

/** Arrow of the player, pointing along its heading. */
export function arrow(c: CanvasRenderingContext2D, x: number, y: number, heading: number, size = 1) {
  c.save();
  c.translate(x, y);
  c.rotate(heading);
  c.scale(size, size);
  c.beginPath();
  c.moveTo(15, 0);
  c.lineTo(-10, 10);
  c.lineTo(-5, 0);
  c.lineTo(-10, -10);
  c.closePath();
  c.shadowColor = "rgb(0 0 0 / 0.6)";
  c.shadowBlur = 8;
  c.fillStyle = "#fff";
  c.fill();
  c.restore();
}
