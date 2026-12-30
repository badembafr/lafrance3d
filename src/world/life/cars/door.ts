import * as THREE from "three";
import { box, parts } from "../../helpers3d.ts";
import type { Interior } from "./design.ts";
import { PIECE } from "./paint.ts";

/** Where the driver's door is, in the frame of the car: hinged ahead, on the left; `inner`: it is farther than this from the middle. In meters. */
export interface Doorway {
  hinge: number;
  latch: number;
  low: number;
  high: number;
  inner: number;
  /** Driver's seat: ahead of the middle, height of its cushion, distance to the left. */
  seat: [number, number, number];
  /** Cabin of a drawn car: its body goes through it, below the windows, and is hollowed out there. */
  room?: Interior["room"];
}
/** How far a door swings, in radians. */
const SWING = 1.12;
/** Up the side of a drawn cabin, from its foot, at 0, to the middle of the roof, at 1: the door stops here, below the edge of the roof. */
const EDGE_OF_ROOF = 0.6;

type Corner = number[];

/** What is on each side of a straight cut through a flat shape. `side`: how far a corner is on the kept side. */
function slice(corners: Corner[], side: (c: Corner) => number): [Corner[], Corner[]] {
  const [kept, left]: [Corner[], Corner[]] = [[], []];
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length];
    const [da, db] = [side(a), side(b)];
    (da >= 0 ? kept : left).push(a);
    if (da >= 0 === db >= 0) return;
    const k = da / (da - db);
    const middle = a.map((v, j) => v + (b[j] - v) * k);
    kept.push(middle);
    left.push(middle);
  });
  return [kept, left];
}

/** Cuts the door out of a body: what stays, and the door. Both keep the materials and the shades of the body, and its frame. */
export function cutDoor(shape: THREE.BufferGeometry, { hinge, latch, low, high, inner, seat, room }: Doorway) {
  const names = Object.keys(shape.attributes);
  const attributes = names.map((name) => shape.attributes[name] as THREE.BufferAttribute);
  const position = shape.attributes.position;
  const start = (name: string) => names.slice(0, names.indexOf(name)).reduce((n, before) => n + shape.attributes[before].itemSize, 0);
  const at = start("position");
  const read = (i: number): Corner => attributes.flatMap((a) => Array.from({ length: a.itemSize }, (_, k) => a.array[i * a.itemSize + k]));
  const planes: ((c: Corner) => number)[] = [
    (c) => -inner - c[at + 2],
    (c) => c[at] - latch,
    (c) => hinge - c[at],
    (c) => c[at + 1] - low,
    (c) => high - c[at + 1],
  ];
  const { uv, piece } = shape.attributes;
  /** Of a drawn car: is this triangle part of its cabin, or of the body right under it, inside the car? */
  const drawn = room && uv && piece?.itemSize === 4;
  const around = drawn ? start("uv") : 0;
  const ofCabin = (i: number) => drawn && piece.getW(i) === PIECE.cabin;
  const hidden = (three: number[]) => {
    if (!drawn || piece.getW(three[0]) !== PIECE.body) return false;
    const [x, y, z] = [0, 1, 2].map((k) => three.reduce((sum, i) => sum + position.getComponent(i, k), 0) / 3);
    return x > room[0] && x < room[1] && y > seat[1] + 0.25 && Math.abs(z) < room[2] - 0.02;
  };
  const index = shape.index?.array;
  const count = index ? index.length : position.count;
  const vertex = (k: number) => (index ? index[k] : k);
  const kept: number[] = [];
  const [bits, door]: [Corner[], Corner[]] = [[], []];
  const fan = (corners: Corner[], into: Corner[]) => {
    for (let k = 2; k < corners.length; k++) into.push(corners[0], corners[k - 1], corners[k]);
  };
  for (let k = 0; k < count; k += 3) {
    const three = [vertex(k), vertex(k + 1), vertex(k + 2)];
    if (hidden(three)) continue;
    const outside = (of: (i: number) => boolean) => three.every(of);
    if (
      outside((i) => position.getZ(i) > -inner) ||
      outside((i) => position.getX(i) > hinge) ||
      outside((i) => position.getX(i) < latch) ||
      outside((i) => position.getY(i) < low) ||
      outside((i) => position.getY(i) > high) ||
      (ofCabin(three[0]) && outside((i) => uv.getX(i) > EDGE_OF_ROOF))
    ) {
      kept.push(...three);
      continue;
    }
    let corners = three.map(read);
    for (const plane of ofCabin(three[0]) ? [...planes, (c: Corner) => EDGE_OF_ROOF - c[around]] : planes) {
      const [inside, left] = slice(corners, plane);
      fan(left, bits);
      corners = inside;
      if (corners.length < 3) break;
    }
    fan(corners, door);
  }
  const made = (corners: Corner[], before: boolean) => {
    const geometry = new THREE.BufferGeometry();
    let from = 0;
    attributes.forEach((a, n) => {
      const first = before ? a.array.length : 0;
      const array = new (a.array.constructor as Float32ArrayConstructor)(first + corners.length * a.itemSize);
      if (before) array.set(a.array);
      corners.forEach((c, i) => {
        for (let k = 0; k < a.itemSize; k++) array[first + i * a.itemSize + k] = c[from + k];
      });
      geometry.setAttribute(names[n], new THREE.BufferAttribute(array, a.itemSize, a.normalized));
      from += a.itemSize;
    });
    return geometry;
  };
  const rest = made(bits, true);
  rest.setIndex([...kept, ...bits.map((_, i) => position.count + i)]);
  return { rest, door: made(door, false) };
}

/** The inside of a car that is only drawn on its windows: seen once a door is open. The back of its own metal does the rest. */
export function cockpit({ interior: { room, seat, leather } }: { interior: Pick<Interior, "room" | "seat" | "leather"> }) {
  const [rear, dash, half] = room;
  const [x, y, left] = seat;
  const back = Math.max(rear, x - 1.5);
  const [dark, trim] = [0x17181b, 0x232529];
  const long = dash - back;
  const pieces: [THREE.BufferGeometry, number][] = [
    [box(long, 0.04, half * 2, back + long / 2, 0.31, 0), dark],
    [box(0.34, 0.34, half * 1.94, dash - 0.17, y + 0.25, 0), trim],
    [box(0.1, y + 0.1, half * 1.94, dash - 0.02, (y + 0.4) / 2, 0), dark],
    [box(0.9, 0.24, 0.16, x + 0.3, y - 0.06, 0), trim],
  ];
  if (rear < x - 1)
    pieces.push([box(0.5, 0.18, half * 1.8, x - 0.8, y - 0.08, 0), leather], [box(0.14, 0.52, half * 1.8, x - 1.08, y + 0.2, 0), leather]);
  for (const z of [-left, left])
    pieces.push(
      [box(0.52, 0.17, 0.5, x + 0.07, y - 0.08, z), leather],
      [box(0.14, 0.62, 0.48, x - 0.24, y + 0.28, z), leather],
      [box(0.09, 0.18, 0.26, x - 0.29, y + 0.72, z), leather],
    );
  const rim = new THREE.TorusGeometry(0.18, 0.016, 8, 22)
    .rotateY(Math.PI / 2)
    .rotateZ(0.42)
    .translate(x + 0.44, y + 0.36, -left);
  const hub = new THREE.CylinderGeometry(0.05, 0.035, 0.24, 10).rotateZ(-1.15).translate(x + 0.53, y + 0.31, -left);
  pieces.push([rim, 0x0c0c0d], [hub, 0x101113]);
  const mesh = new THREE.Mesh(parts(pieces), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
  mesh.receiveShadow = true;
  return mesh;
}

/** The driver's door of a car, cut out of its body the time somebody gets in or out: the rest of the time, the car stays in one piece. */
export class Door {
  private readonly hinge = new THREE.Group();
  private readonly added: THREE.Object3D[] = [];
  private readonly closed: { mesh: THREE.Mesh; visible: boolean }[];
  /** From the middle of the car to its side, in meters. */
  readonly edge: number;
  /** Handle, in the frame of the car. */
  private readonly grip = new THREE.Vector3();

  /**
   * `meshes`: body and windows, all in the frame of `car`; `inside`: what appears through the opening.
   * `card`: a cabin that has its own door panels, farther than `inner` from the middle, in the frame of `within`.
   */
  constructor(
    private readonly car: THREE.Object3D,
    readonly way: Doorway,
    meshes: THREE.Mesh[],
    inside: THREE.Object3D | null,
    card?: { mesh: THREE.Mesh; within: THREE.Object3D; inner: number },
  ) {
    this.closed = [...meshes, ...(card ? [card.mesh] : [])].map((mesh) => ({ mesh, visible: mesh.visible }));
    const lined = new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.9, side: THREE.BackSide });
    const edge = this.side(meshes[0].geometry);
    this.edge = edge * meshes[0].scale.z;
    this.hinge.position.set(way.hinge, 0, -edge);
    this.hinge.scale.copy(meshes[0].scale);
    this.hinge.position.multiply(meshes[0].scale);
    for (const { mesh, visible } of this.closed) {
      const panel = mesh === card?.mesh ? card : null;
      panel?.within.updateMatrix();
      const { rest, door } = panel
        ? cutDoor(mesh.geometry.clone().applyMatrix4(panel.within.matrix), { ...way, inner: panel.inner })
        : cutDoor(mesh.geometry, way);
      const [still, leaf] = [rest, door].map((geometry) => {
        const part = new THREE.Mesh(geometry, mesh.material);
        part.castShadow = part.receiveShadow = true;
        part.visible = visible;
        return part;
      });
      still.scale.copy(mesh.scale);
      leaf.position.set(-way.hinge, 0, edge);
      if (way.room) for (const part of [still, leaf]) part.add(new THREE.Mesh(part.geometry, lined));
      this.hinge.add(leaf);
      this.add(still);
      mesh.visible = false;
    }
    if (!card) this.hinge.add(this.lining(edge));
    this.add(this.hinge);
    if (inside) {
      inside.scale.copy(meshes[0].scale);
      this.add(inside);
    }
    this.grip.set(way.latch + 0.12, Math.min(0.86, way.low + 0.55), -edge - 0.02);
  }

  private add(object: THREE.Object3D) {
    this.car.add(object);
    this.added.push(object);
  }

  /** How far the body goes to the left where the door is hinged. */
  private side(shape: THREE.BufferGeometry) {
    const p = shape.attributes.position;
    let edge = this.way.inner;
    for (let i = 0; i < p.count; i++)
      if (Math.abs(p.getX(i) - this.way.hinge) < 0.3 && Math.abs(p.getY(i) - 0.65) < 0.25) edge = Math.max(edge, -p.getZ(i));
    return edge;
  }

  /** The inner side of the door, up to the window: a panel, its armrest and its pocket. */
  private lining(edge: number) {
    const { hinge, latch, low, seat } = this.way;
    const long = hinge - latch - 0.06;
    const top = seat[1] + 0.42;
    const mesh = new THREE.Mesh(
      parts([
        [box(long, top - low - 0.05, 0.035, -long / 2 - 0.03, (top + low) / 2, 0.075), 0x26282c],
        [box(long * 0.5, 0.05, 0.08, -long * 0.55, seat[1] + 0.2, 0.12), 0x34373c],
        [box(long * 0.7, 0.12, 0.05, -long * 0.45, low + 0.14, 0.11), 0x1b1d20],
      ]),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
    );
    mesh.position.z = Math.min(0.02, edge - this.way.inner);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  /** From 0, shut, to 1, wide open. */
  set open(share: number) {
    this.hinge.rotation.y = -SWING * share;
  }
  /** Where the hand takes the door, in the scene. */
  handle(into: THREE.Vector3) {
    into.copy(this.grip);
    into.x -= this.way.hinge;
    into.z -= this.hinge.position.z / this.hinge.scale.z;
    this.hinge.updateWorldMatrix(true, false);
    return this.hinge.localToWorld(into);
  }

  /** The car in one piece again. */
  remove() {
    for (const { mesh, visible } of this.closed) mesh.visible = visible;
    for (const object of this.added) {
      object.removeFromParent();
      object.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
    }
  }
}
