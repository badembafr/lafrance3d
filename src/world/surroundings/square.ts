import * as THREE from "three";
import { readTexture } from "../../data/mesh.ts";
import { readJSON } from "../../data/reading.ts";
import { type Disc, Obstacles } from "../../game/obstacles.ts";
import { giveBack } from "../../rendering/give-back.ts";
import { type Frame, inFrame, type Origin, type V2 } from "../../shared/coordinates.ts";
import { hull, inRing } from "../../shared/geometry.ts";
import { between, type Pace, type Work } from "../../shared/pacing.ts";
import type { Deck } from "../street/flights.ts";
import { offTheWalls } from "../street/parking.ts";
import { distantCars } from "./distant-cars.ts";
import { distantTrees } from "./distant-trees.ts";
import { type DistantLight, distantWater, groundMaterial, HOLES, JOIN, lightDistant } from "./materials.ts";
import type { Repeated } from "./repeated.ts";
import { Volumes } from "./volumes.ts";

type Height = (x: number, z: number) => number;
/** Someone this close under a deck, in meters, walks on it. */
export const ON_DECK = 1.8;

/** `shapes.json` of a square, written by tools/surroundings, in meters from its north-west corner. */
export interface Shapes {
  side: number;
  stride: number;
  /** Heights of the ground every `stride` meters, each one from the previous, in twentieths of a meter. */
  terrain: number[];
  /** [group, bottom, slope x, slope z, top, x, z, least, most, color, ...outlines], in decimeters and deltas. */
  volumes: (number | number[])[][];
  bridges: [number[], V2[]][];
  water: [number, V2[]][];
  /** x, ground, z, height, radius. */
  trees: number[][];
  /** Parked cars seen by the laser: x, ground, z, heading, length, height. */
  cars: number[][];
  /** Walls read on photos: a point inside the building, color, 1 when it has no window. */
  facades: number[][];
}

/** A district that is open: it draws all this in detail, so the squares do not. */
export interface Rebuilt {
  frame: Frame;
  /** Its buildings, some of which cross its sides. */
  outlines: V2[][][];
  ground: Height;
  /** Its staircases and footbridges, some of which end on the other bank. */
  stairs: Deck[];
}

/** Side of a square, and where its name says it is: the kilometers of its west and north sides on the national grid. */
export const SIDE = 1000;
export function cornerOf(name: string, origin: Origin): V2 {
  const [x, y] = name.split("-").map((v) => Number(v) * SIDE);
  return [x - origin.x, origin.y - y];
}
/** Seen from the district, a street that leaves it: sidewalks, then the carriageway, each with its width beyond that of the map, in meters. */
const STREET = [
  [8, "#8d8a86"],
  [3, "#6f6f73"],
] as const;
/** The strip that joins two grounds starts this far under the detailed one, one point per meter, and ends this far beyond the hole. */
const TUCK = 0.3;
const OVERLAP = 0.4;

const overlap = (a: Frame, b: THREE.Box3 | Frame) => {
  const { x0, z0, x1, z1 } = b instanceof THREE.Box3 ? { x0: b.min.x, z0: b.min.z, x1: b.max.x, z1: b.max.z } : b;
  return x0 < a.x1 && x1 > a.x0 && z0 < a.z1 && z1 > a.z0;
};

/** One square kilometer of the surroundings: relief, water, bridges, simplified buildings, trees and parked cars, all from the laser. */
export class Square {
  readonly group = new THREE.Group();
  readonly walls = new Obstacles([], { water: [] });
  readonly frame: Frame;
  readonly water: V2[][];
  /** x, ground, z, height, radius, in the scene. */
  readonly trees: number[][];
  volumes!: Volumes;
  private crowns: Repeated[] = [];
  private parked: Repeated[] = [];
  private cars: number[][];
  private readonly heights: Float32Array;
  private readonly light: DistantLight;
  private readonly strip: THREE.Mesh;
  private canvas: HTMLCanvasElement | null = null;

  private constructor(
    readonly name: string,
    private readonly corner: V2,
    private readonly shapes: Shapes,
    private readonly photo: THREE.Texture,
    lightmap: THREE.Texture,
  ) {
    const [x0, z0] = corner;
    this.frame = { x0, z0, x1: x0 + SIDE, z1: z0 + SIDE };
    this.group.name = name;
    this.light = { farT: { value: lightmap }, farC: { value: new THREE.Vector4(x0, z0, SIDE, SIDE) } };
    const placed = (list: number[][]) => list.map(([x, y, z, ...rest]) => [x0 + x, y, z0 + z, ...rest]);
    this.trees = placed(shapes.trees);
    this.cars = placed(shapes.cars);
    this.water = shapes.water.map(([, ring]) => ring.map(([x, z]): V2 => [x0 + x, z0 + z]));
    this.heights = new Float32Array(shapes.terrain.length);
    let v = 0;
    shapes.terrain.forEach((d, k) => {
      v += d;
      this.heights[k] = v / 20;
    });
    this.strip = new THREE.Mesh(new THREE.BufferGeometry(), groundMaterial(photo, this.light, HOLES.rest));
    this.strip.name = "surroundings-ground";
    this.strip.frustumCulled = false;
  }

  static async load(name: string, origin: Origin, leaves: Promise<THREE.Texture>, lite: boolean, pace: Pace): Promise<Square> {
    const base = `surroundings/${/^\d{4}-\d{4}$/.test(name) ? name : "unknown"}/`;
    const image = async (file: string, color: boolean) => {
      const texture = await readTexture(`${base}${file}.webp`, lite ? 1000 : 0, false);
      texture.flipY = false;
      texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      texture.anisotropy = lite ? 2 : 8;
      // Streets may be painted on the ground later.
      if (color) texture.onUpdate = null;
      return texture;
    };
    const [shapes, photo, lightmap, leaf] = await Promise.all([
      readJSON<Shapes>(`${base}shapes.json`),
      image("ground", true),
      image("lighting", false),
      leaves,
    ]);
    lightmap.generateMipmaps = false;
    lightmap.minFilter = THREE.LinearFilter;
    const square = new Square(name, cornerOf(name, origin), shapes, photo, lightmap);
    await between(square.build(leaf, lite), pace);
    giveBack(square.group);
    return square;
  }

  private *build(leaf: THREE.Texture, lite: boolean): Work<void> {
    const { shapes, light, group, walls } = this;
    this.lay();
    yield;
    this.volumes = yield* Volumes.raise(shapes, this.corner, this.ground, walls, light);
    group.add(...this.volumes.meshes, this.strip);
    yield;
    this.fill();
    for (const ring of this.water) walls.addWalls(ring.map((p, i): [V2, V2] => [p, ring[(i + 1) % ring.length]]));
    for (const { outline, height } of this.volumes.decks) walls.open(hull(outline), Math.min(...outline.map(([x, z]) => height(x, z))) - ON_DECK, []);
    yield* this.unpark();
    this.crowns = distantTrees(lite ? this.trees.filter((_, i) => i % 2 === 0) : this.trees, leaf, light, lite);
    yield;
    this.parked = distantCars(this.cars, light);
    for (const { meshes } of [...this.crowns, ...this.parked]) group.add(...meshes);
  }

  /** The laser sees a car through a gate, or under a roof: none stays in a wall. */
  private *unpark(): Work<void> {
    const kept: number[][] = [];
    for (const [i, [x, y, z, heading, ...size]] of this.cars.entries()) {
      if (i % 8 === 0) yield;
      for (const [a, b, turned] of offTheWalls([[x, z, heading]], this.walls, () => 1)) kept.push([a, y, b, turned, ...size]);
    }
    this.cars = kept;
  }

  /** Altitude of the ground; past the sides of the square, that of its edge. */
  readonly ground = (x: number, z: number) => {
    const { heights: H, corner, shapes } = this;
    const n = shapes.side / shapes.stride + 1;
    const a = Math.max(0, Math.min(n - 1.001, (x - corner[0]) / shapes.stride));
    const b = Math.max(0, Math.min(n - 1.001, (z - corner[1]) / shapes.stride));
    const [i, j] = [Math.floor(a), Math.floor(b)];
    const [u, v] = [a - i, b - j];
    const k = j * n + i;
    return (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + n] * (1 - u) + H[k + n + 1] * u) * v;
  };

  private pose(geometry: THREE.BufferGeometry, material: THREE.Material, name: string) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
  }

  /** The ground, on a regular grid. */
  private lay() {
    const { heights, corner, shapes, photo, light } = this;
    const n = shapes.side / shapes.stride + 1;
    const p = new Float32Array(n * n * 3);
    const uv = new Float32Array(n * n * 2);
    const id: number[] = [];
    for (let j = 0, k = 0; j < n; j++)
      for (let i = 0; i < n; i++, k++) {
        p.set([corner[0] + i * shapes.stride, heights[k], corner[1] + j * shapes.stride], k * 3);
        uv.set([i / (n - 1), j / (n - 1)], k * 2);
        if (i < n - 1 && j < n - 1) id.push(k, k + n, k + 1, k + 1, k + n, k + n + 1);
      }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(p, 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geometry.setIndex(id);
    geometry.computeVertexNormals();
    this.pose(geometry, groundMaterial(photo, light, HOLES.ground), "surroundings-ground");
  }

  /** Rivers and canals, and the walls of their banks. */
  private fill() {
    const { shapes, frame, light } = this;
    const p: number[] = [];
    const id: number[] = [];
    const wall = { p: [] as number[], n: [] as number[], i: [] as number[] };
    /** Cut by the side of the square, the water goes on in the next one: there is no bank there. */
    const cut = ([x, z]: V2, [a, b]: V2) =>
      [frame.x0, frame.x1].some((s) => Math.abs(x - s) < 2 && Math.abs(a - s) < 2) ||
      [frame.z0, frame.z1].some((s) => Math.abs(z - s) < 2 && Math.abs(b - s) < 2);
    this.water.forEach((ring, k) => {
      const y = shapes.water[k][0];
      const o = p.length / 3;
      const v = ring.map(([x, z]) => new THREE.Vector2(x, z));
      for (const [x, z] of ring) p.push(x, y, z);
      for (const t of THREE.ShapeUtils.triangulateShape(v, [])) {
        const [a, b, d] = t.map((q) => v[q]);
        const s = (b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x);
        id.push(o + t[0], o + t[s > 0 ? 2 : 1], o + t[s > 0 ? 1 : 2]);
      }
      const area = ring.reduce((t, q, i) => t + q[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * q[1], 0);
      const r = area > 0 ? ring : [...ring].reverse();
      r.forEach(([x, z], i) => {
        const [a, b] = r[(i + 1) % r.length];
        if (cut([x, z], [a, b])) return;
        const d = Math.hypot(a - x, b - z) || 1;
        const [nx, nz] = [-(b - z) / d, (a - x) / d];
        const q = wall.p.length / 3;
        const top = (u: number, w: number) => Math.max(y + 0.3, this.ground(u - nx * 2.5, w - nz * 2.5) + 0.03);
        wall.p.push(x, y - 1, z, a, y - 1, b, a, top(a, b), b, x, top(x, z), z);
        for (let e = 0; e < 4; e++) wall.n.push(nx, 0, nz);
        wall.i.push(q, q + 1, q + 2, q, q + 2, q + 3);
      });
    });
    if (!p.length) return;
    const surface = new THREE.BufferGeometry();
    surface.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    surface.setIndex(id);
    surface.computeVertexNormals();
    this.pose(surface, distantWater(), "water");
    const banks = new THREE.BufferGeometry();
    banks.setAttribute("position", new THREE.Float32BufferAttribute(wall.p, 3));
    banks.setAttribute("normal", new THREE.Float32BufferAttribute(wall.n, 3));
    banks.setIndex(wall.i);
    const stone = new THREE.MeshStandardMaterial({ color: 0x8a8376, roughness: 0.95, side: THREE.DoubleSide });
    this.pose(banks, lightDistant(stone, light, "quay", ".7"), "surroundings-quays");
  }

  /** Takes out what the open districts draw themselves, and joins the ground to theirs. `planted`: trees that one of them has planted. */
  clear(open: Rebuilt[], planted: (tree: number[]) => boolean) {
    const beyond = (frame: Frame, outer: V2[]) => outer.some((p) => inFrame(p, this.frame) && !inFrame(p, frame));
    const decks = open.flatMap(({ frame, stairs }) => stairs.filter(({ quad }) => beyond(frame, quad)));
    for (const deck of decks) this.bridge(deck);
    const crossing = [
      ...open.flatMap(({ frame, outlines }) => outlines.filter(([outer]) => beyond(frame, outer))),
      ...decks.map(({ quad }) => [quad]),
    ];
    const boxes = crossing.map(([outer]) => new THREE.Box2().setFromPoints(outer.map(([x, z]) => new THREE.Vector2(x, z))));
    const P = new THREE.Vector2();
    const inside = (p: V2) => open.some(({ frame }) => inFrame(p, frame));
    const taken = (p: V2) => inside(p) || crossing.some(([outer], k) => boxes[k].containsPoint(P.set(...p)) && inRing(p, outer));
    this.volumes.clear(taken);
    const free = ([x, , z]: number[]) => !taken([x, z]);
    for (const cell of this.crowns) cell.keep((t) => free(t) && !planted(t));
    for (const cell of this.parked) cell.keep(free);
    this.walls.setDiscs([
      ...this.trees.filter(free).map(([x, , z, h]): Disc => [x, z, 0.12 + h * 0.012]),
      ...this.cars
        .filter(free)
        .flatMap(([x, , z, heading, long]) =>
          [-0.3, 0, 0.3].map((k): Disc => [x + Math.cos(heading) * long * k, z + Math.sin(heading) * long * k, 0.95]),
        ),
    ]);
    this.join(open);
  }

  private readonly bridged = new WeakSet<Deck>();
  /** Lets those who are high enough cross what a bridge goes over: a bank, a wall. */
  private bridge(deck: Deck) {
    if (this.bridged.has(deck)) return;
    this.bridged.add(deck);
    this.walls.open(deck.quad, deck.bar, deck.sides);
  }

  /** A strip of ground around each open district, from the height of its own ground to that of the simple one. */
  private join(open: Rebuilt[]) {
    const { corner, frame: mine } = this;
    const p: number[] = [];
    const uv: number[] = [];
    const id: number[] = [];
    for (const { frame, ground } of open) {
      const { x0, z0, x1, z1 } = frame;
      /** Points along the side of the district, and which way is out. */
      const edge: { p: V2; out: V2 }[] = [];
      const side = (a: V2, b: V2, out: V2, turn: V2) => {
        const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]));
        for (let k = 0; k <= n; k++) edge.push({ p: [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], out });
        edge.push({ p: b, out: turn });
      };
      side([x0, z0], [x1, z0], [0, -1], [1, -1]);
      side([x1, z0], [x1, z1], [1, 0], [1, 1]);
      side([x1, z1], [x0, z1], [0, 1], [-1, 1]);
      side([x0, z1], [x0, z0], [-1, 0], [-1, -1]);
      const first = p.length / 3;
      for (const {
        p: [x, z],
        out: [a, b],
      } of edge) {
        const near: V2 = [Math.min(x1 - TUCK, Math.max(x0 + TUCK, x)), Math.min(z1 - TUCK, Math.max(z0 + TUCK, z))];
        const far: V2 = [x + a * (JOIN + OVERLAP), z + b * (JOIN + OVERLAP)];
        p.push(near[0], ground(...near) - 0.03, near[1], far[0], this.ground(...far) + 0.01, far[1]);
        for (const [u, v] of [near, far]) uv.push((u - corner[0]) / SIDE, (v - corner[1]) / SIDE);
      }
      edge.forEach(({ p: [x, z], out: [a, b] }, k) => {
        const next = (k + 1) % edge.length;
        const middle: V2 = [(x + edge[next].p[0]) / 2 + (a * JOIN) / 2, (z + edge[next].p[1]) / 2 + (b * JOIN) / 2];
        if (!inFrame(middle, mine) || open.some((o) => o.frame !== frame && inFrame(middle, o.frame))) return;
        const [i, j] = [first + k * 2, first + next * 2];
        id.push(i, j, i + 1, i + 1, j, j + 1);
      });
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(id);
    geometry.computeVertexNormals();
    this.strip.geometry.dispose();
    this.strip.geometry = geometry;
    this.strip.visible = id.length > 0;
  }

  /** Draws only what is in this rectangle. */
  show(seen: Frame) {
    this.group.visible = overlap(seen, this.frame);
    if (!this.group.visible) return;
    for (const mesh of this.volumes.meshes) mesh.visible = !mesh.userData.empty && overlap(seen, mesh.geometry.boundingBox!);
    for (const { meshes } of [...this.crowns, ...this.parked]) {
      const { center: c, radius: r } = meshes[0].boundingSphere!;
      for (const mesh of meshes) mesh.visible = mesh.count > 0 && overlap(seen, { x0: c.x - r, z0: c.z - r, x1: c.x + r, z1: c.z + r });
    }
  }

  /** On the aerial photo, crowns hide the streets and make lawns of them: those that leave a district are drawn again. */
  pave(streets: { pts: V2[]; width: number }[]) {
    const { photo, corner } = this;
    const met = streets.filter(({ pts }) => pts.some((p) => inFrame(p, this.frame, -20)));
    if (!met.length) return;
    if (!this.canvas) {
      const image = photo.image as HTMLImageElement;
      this.canvas = document.createElement("canvas");
      [this.canvas.width, this.canvas.height] = [image.width, image.height];
      this.canvas.getContext("2d")?.drawImage(image, 0, 0);
    }
    const context = this.canvas.getContext("2d");
    if (!context) return;
    const scale = this.canvas.width / SIDE;
    [context.lineCap, context.lineJoin] = ["round", "round"];
    context.globalCompositeOperation = "source-atop";
    context.setTransform(scale, 0, 0, scale, -corner[0] * scale, -corner[1] * scale);
    for (const [more, color] of STREET)
      for (const { pts, width } of met) {
        context.beginPath();
        for (const p of pts) context.lineTo(...p);
        [context.lineWidth, context.strokeStyle] = [width + more, color];
        context.stroke();
      }
    (photo as THREE.Texture).image = this.canvas;
    photo.needsUpdate = true;
  }

  dispose() {
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      if (o instanceof THREE.InstancedMesh) o.dispose();
      (o.material as THREE.Material).dispose();
    });
    this.photo.dispose();
    this.light.farT.value.dispose();
  }
}
