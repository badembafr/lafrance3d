import type { OwnModel, OwnPiece } from "../../../data/own-model.ts";

/** What the player may correct: its length in meters, and which end is the front. */
export interface OwnFit {
  length: number | null;
  turned: boolean;
}
export const OWN_LENGTH = { min: 2.4, max: 7 };
/** A model that is neither tiny nor huge is believed; otherwise it becomes this long, in meters. */
const BELIEVED = { from: 3, to: 6.4 };
const USUAL_LENGTH = 4.8;
const NAMES = {
  wheel: /wheel|roue|tire|tyre|pneu|\brim|_rim|rim_|jante|felge|rueda|llanta/,
  notWheel: /steer|volant|arch|fender|well|spare|cover_body|caliper|etrier|étrier|brake_?light/,
  front: /head_?-?\s?li|headlamp|phare|hood|bonnet|capot|grill|calandre|windshield|windscreen|pare-?brise|front_?bumper/,
  rear: /tail_?-?\s?li|rear_?li|back_?li|trunk|boot_?lid|coffre|exhaust|echappement|échappement|spoiler|rear_?bumper|stop_?li/,
  glass: /glass|window|vitre|windshield|windscreen|pare-?brise|glas\b/,
};
/** A wheel, once at its size: as tall as it is long, near the ground, not too wide. In meters. */
const ROUND = { from: 0.42, to: 0.98, uneven: 0.2, wide: 0.55, off: 0.14 };

/** Points of one material, ready for the graphics card. */
export interface OwnPart {
  material: number;
  glass: boolean;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
}
export interface FittedCar {
  length: number;
  height: number;
  width: number;
  /** Front and rear axles, ahead of the middle, half the track and the radius, in meters. */
  front: number;
  rear: number;
  track: number;
  radius: number;
  body: OwnPart[];
  /** Around their own middle: front left, front right, rear left, rear right. Empty when no wheel could be told apart. */
  wheels: OwnPart[][];
}

type Bounds = { min: number[]; max: number[] };
const empty = (): Bounds => ({ min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });
function widen(b: Bounds, p: ArrayLike<number>, at = 0) {
  for (let k = 0; k < 3; k++) {
    b.min[k] = Math.min(b.min[k], p[at + k]);
    b.max[k] = Math.max(b.max[k], p[at + k]);
  }
}
const boundsOf = ({ positions, corners }: OwnPiece) => {
  const b = empty();
  for (const c of corners) widen(b, positions, c * 3);
  return b;
};

/** Does a piece have the shape and the place of a wheel? */
function isRound({ min, max }: Bounds) {
  const [dx, dy, dz] = [0, 1, 2].map((k) => max[k] - min[k]);
  return dy > ROUND.from && dy < ROUND.to && Math.abs(dx - dy) < dy * ROUND.uneven && dz < ROUND.wide && min[1] < ROUND.off;
}

/** Collects triangles by material, and gives back plain arrays. */
class Heap {
  private readonly lists = new Map<string, { material: number; glass: boolean; p: number[]; n: number[]; t: number[] }>();
  add(q: OwnPiece, glass: boolean, i: number, around: number[]) {
    const key = `${q.material}${glass}`;
    let list = this.lists.get(key);
    if (!list) {
      list = { material: q.material, glass, p: [], n: [], t: [] };
      this.lists.set(key, list);
    }
    const [a, b, c] = [q.corners[i], q.corners[i + 1], q.corners[i + 2]];
    const P = q.positions;
    const [ux, uy, uz] = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]];
    const [vx, vy, vz] = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]];
    const flat = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const corner of [a, b, c]) {
      for (let k = 0; k < 3; k++) list.p.push(P[corner * 3 + k] - around[k]);
      const n = q.normals ? [q.normals[corner * 3], q.normals[corner * 3 + 1], q.normals[corner * 3 + 2]] : flat;
      const l = Math.hypot(n[0], n[1], n[2]) || 1;
      list.n.push(n[0] / l, n[1] / l, n[2] / l);
      list.t.push(q.uvs ? q.uvs[corner * 2] : 0, q.uvs ? q.uvs[corner * 2 + 1] : 0);
    }
  }
  parts(): OwnPart[] {
    return [...this.lists.values()].map(({ material, glass, p, n, t }) => ({
      material,
      glass,
      positions: Float32Array.from(p),
      normals: Float32Array.from(n),
      uvs: Float32Array.from(t),
    }));
  }
}

/**
 * Makes a car of the game out of any model: lengthwise along x with its nose ahead, on the ground, in meters, wheels apart so that they roll and
 * steer. The front is told by the names of its pieces, else by the habit of the format, which looks toward +z.
 */
export function fitCar({ pieces, materials }: OwnModel, fit: OwnFit): FittedCar {
  const whole = empty();
  const bounds = pieces.map(boundsOf);
  for (const b of bounds) {
    if (!Number.isFinite(b.min[0])) continue;
    widen(whole, b.min);
    widen(whole, b.max);
  }
  const size = whole.max.map((v, k) => v - whole.min[k]);
  const middle = whole.max.map((v, k) => (v + whole.min[k]) / 2);
  const alongX = size[0] > size[2];
  const [wide, long] = alongX ? [size[2], size[0]] : [size[0], size[2]];

  // Votes of the pieces that have a name: headlights ahead, tail lights behind.
  let votes = 0;
  pieces.forEach(({ name }, i) => {
    const lengthwise = alongX ? 0 : 2;
    const place = ((bounds[i].min[lengthwise] + bounds[i].max[lengthwise]) / 2 - middle[lengthwise]) / long;
    if (!Number.isFinite(place) || Math.abs(place) < 0.05) return;
    if (NAMES.front.test(name)) votes += Math.sign(place);
    else if (NAMES.rear.test(name)) votes -= Math.sign(place);
  });
  const ahead = (votes < 0 ? -1 : 1) * (fit.turned ? -1 : 1);
  const length = fit.length ?? (long > BELIEVED.from && long < BELIEVED.to ? long : USUAL_LENGTH);
  const scale = length / long;
  /** From the file to the car: x ahead, y up, z to the right. */
  const place = (v: Float32Array, moves: boolean) => {
    const out = new Float32Array(v.length);
    for (let i = 0; i < v.length; i += 3) {
      const [x, y, z] = moves ? [v[i] - middle[0], v[i + 1] - whole.min[1], v[i + 2] - middle[2]] : [v[i], v[i + 1], v[i + 2]];
      const s = moves ? scale : 1;
      // Turned around the vertical, never mirrored: letters stay readable.
      out[i] = (alongX ? x : z) * ahead * s;
      out[i + 1] = y * s;
      out[i + 2] = (alongX ? z : -x) * ahead * s;
    }
    return out;
  };
  const placed = pieces.map((q) => ({ ...q, positions: place(q.positions, true), normals: q.normals && place(q.normals, false) }));

  const isGlass = (q: OwnPiece) =>
    q.material >= 0 && (materials[q.material].clear || (NAMES.glass.test(materials[q.material].name) && materials[q.material].color[3] < 1));
  const named = placed.filter((q) => NAMES.wheel.test(q.name) && !NAMES.notWheel.test(q.name));
  const rolls = new Set(named.length ? named : placed.filter((q) => isRound(boundsOf(q))));
  // Whatever its name says, a wheel is low: a spare on the back or a rim on a badge stays on the body.
  const corners = [0, 1, 2, 3].map(empty);
  const quarter = (x: number, z: number) => (x > 0 ? 0 : 2) + (z > 0 ? 1 : 0);
  const each = (q: OwnPiece, see: (i: number, x: number, y: number, z: number) => void) => {
    for (let i = 0; i + 2 < q.corners.length; i += 3) {
      const [a, b, c] = [q.corners[i] * 3, q.corners[i + 1] * 3, q.corners[i + 2] * 3];
      const mean = (k: number) => (q.positions[a + k] + q.positions[b + k] + q.positions[c + k]) / 3;
      see(i, mean(0), mean(1), mean(2));
    }
  };
  for (const q of rolls)
    each(q, (i, x, y, z) => {
      if (y < ROUND.to) for (let k = 0; k < 3; k++) widen(corners[quarter(x, z)], q.positions, q.corners[i + k] * 3);
    });
  const centers = corners.map(({ min, max }) => min.map((v, k) => (v + max[k]) / 2));
  const four = corners.every(isRound);
  const [body, wheels] = [new Heap(), [0, 1, 2, 3].map(() => new Heap())];
  for (const q of placed) {
    const glass = isGlass(q);
    const wheel = four && rolls.has(q);
    each(q, (i, x, y, z) => {
      const k = quarter(x, z);
      if (wheel && y < ROUND.to) wheels[k].add(q, false, i, centers[k]);
      else body.add(q, glass, i, [0, 0, 0]);
    });
  }
  const height = size[1] * scale;
  const width = wide * scale;
  const mean = (a: number, b: number, k: number, sign = 1) => (centers[a][k] * (sign < 0 ? -1 : 1) + centers[b][k]) / 2;
  return {
    length,
    height,
    width,
    front: four ? mean(0, 1, 0) : length * 0.29,
    rear: four ? mean(2, 3, 0) : -length * 0.29,
    track: four ? Math.min(mean(0, 1, 2, -1), mean(2, 3, 2, -1)) : width * 0.42,
    radius: four ? centers.reduce((sum, c) => sum + c[1], 0) / 4 : 0.34,
    body: body.parts(),
    wheels: four ? wheels.map((w) => w.parts()) : [],
  };
}
