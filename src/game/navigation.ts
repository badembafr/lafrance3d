import type { Zone } from "../data/zone.ts";
import type { V2 } from "../shared/coordinates.ts";
import { d2, projected } from "../shared/geometry.ts";

interface Link {
  to: string;
  length: number;
  /** Against the direction of traffic. */
  wrongWay: boolean;
}
interface Piece {
  a: V2;
  b: V2;
  oneWay: boolean;
}

/** Driving against the traffic costs as much as this many times the distance: only when there is no other way. */
const WRONG_WAY = 40;
/** Farther from the line than this, another one is computed; closer to the goal than that, the player has arrived. In meters. */
const LOST = 24;
const ARRIVED = 12;
const key = (p: V2) => `${Math.round(p[0])},${Math.round(p[1])}`;
const DRIVABLE = /chaussée|Rond-point|Bretelle/;

/** Shortest ways through the real streets. */
export class Streets {
  private readonly links = new Map<string, Link[]>();
  private readonly points = new Map<string, V2>();
  private readonly pieces: Piece[] = [];

  constructor({ roads }: Pick<Zone, "roads">, byCar: boolean) {
    for (const road of roads) {
      // On foot, footbridges count too.
      if (byCar ? road.level !== 0 || !DRIVABLE.test(road.nature) : road.level < 0) continue;
      const oneWay = byCar && (road.direction === "Sens direct" || road.direction === "Sens inverse");
      const pts = road.direction === "Sens inverse" ? road.pts.slice().reverse() : road.pts;
      for (let i = 1; i < pts.length; i++) {
        const [a, b] = [pts[i - 1], pts[i]];
        this.pieces.push({ a, b, oneWay });
        this.join(a, b, false);
        this.join(b, a, oneWay);
      }
    }
  }

  private join(a: V2, b: V2, wrongWay: boolean) {
    this.points.set(key(a), a);
    this.points.set(key(b), b);
    this.links.set(key(a), [...(this.links.get(key(a)) ?? []), { to: key(b), length: d2(a, b), wrongWay }]);
  }

  private closest(p: V2) {
    let best: { piece: Piece; q: V2; d: number } | null = null;
    for (const piece of this.pieces) {
      const { q, d } = projected(p, piece.a, piece.b);
      if (!best || d < best.d) best = { piece, q, d };
    }
    return best;
  }

  /** From one point to another, along the streets; nothing when no street links them. */
  way(from: V2, to: V2): V2[] | null {
    const [start, end] = [this.closest(from), this.closest(to)];
    if (!start || !end) return null;
    if (start.piece === end.piece) return [from, start.q, end.q, to];
    const cost = new Map<string, number>();
    const before = new Map<string, string>();
    const queue = new Set<string>();
    const reach = (k: string, c: number, by?: string) => {
      if (c >= (cost.get(k) ?? Infinity)) return;
      cost.set(k, c);
      if (by) before.set(k, by);
      queue.add(k);
    };
    reach(key(start.piece.b), d2(start.q, start.piece.b));
    reach(key(start.piece.a), d2(start.q, start.piece.a) * (start.piece.oneWay ? WRONG_WAY : 1));
    const goals = new Map([
      [key(end.piece.a), d2(end.q, end.piece.a)],
      [key(end.piece.b), d2(end.q, end.piece.b) * (end.piece.oneWay ? WRONG_WAY : 1)],
    ]);
    while (queue.size) {
      let here = "";
      for (const k of queue) if (!here || cost.get(k)! < cost.get(here)!) here = k;
      queue.delete(here);
      for (const { to: next, length, wrongWay } of this.links.get(here) ?? [])
        reach(next, cost.get(here)! + length * (wrongWay ? WRONG_WAY : 1), here);
    }
    const last = [...goals].filter(([k]) => cost.has(k)).sort((a, b) => cost.get(a[0])! + a[1] - cost.get(b[0])! - b[1])[0]?.[0];
    if (!last) return null;
    const line: V2[] = [end.q, to];
    for (let k: string | undefined = last; k; k = before.get(k)) line.unshift(this.points.get(k)!);
    return [from, start.q, ...line];
  }
}

/** The GPS: a goal, the way to it, and the distance left. It finds another way by itself when the player leaves the line. */
export class Guide {
  goal: V2 | null = null;
  line: V2[] = [];
  /** In meters. */
  left = 0;
  private maps: { car?: Streets; foot?: Streets } = {};

  constructor(private zone: Pick<Zone, "roads">) {}

  /** The map has changed: the way is computed again on the streets of today. */
  learn(zone: Pick<Zone, "roads">) {
    this.zone = zone;
    this.maps = {};
  }

  start(from: V2, goal: V2, byCar: boolean) {
    this.goal = goal;
    // No street for a car? The way on foot shows at least where to go.
    this.line = this.streets(byCar).way(from, goal) ?? this.streets(false).way(from, goal) ?? [from, goal];
    this.follow(from);
  }

  stop() {
    this.goal = null;
    this.line = [];
    this.left = 0;
  }

  /** Call it a few times per second. Returns true on arrival. */
  advance(p: V2, byCar: boolean) {
    if (!this.goal) return false;
    if (this.follow(p) > LOST) this.start(p, this.goal, byCar);
    if (d2(p, this.goal) > ARRIVED && this.left > ARRIVED) return false;
    this.stop();
    return true;
  }

  /** Drops what is behind the player; returns their distance to the line. */
  private follow(p: V2) {
    let best = { d: Infinity, i: 1, q: p };
    for (let i = 1; i < this.line.length; i++) {
      const { d, q } = projected(p, this.line[i - 1], this.line[i]);
      if (d < best.d - 0.5) best = { d, i, q };
    }
    this.line = [best.q, ...this.line.slice(best.i)];
    this.left = this.line.reduce((sum, q, i) => (i ? sum + d2(this.line[i - 1], q) : 0), 0);
    return best.d;
  }

  private streets(byCar: boolean) {
    this.maps[byCar ? "car" : "foot"] ??= new Streets(this.zone, byCar);
    return this.maps[byCar ? "car" : "foot"]!;
  }
}
