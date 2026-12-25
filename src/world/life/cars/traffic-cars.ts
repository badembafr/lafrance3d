import * as THREE from "three";
import { underside } from "../../../game/bike.ts";
import { shared } from "../../../rendering/atmosphere.ts";
import { assemble, FAR, NEAR, shadowShell, wheel } from "./assembly.ts";
import type { CarDesign } from "./design.ts";
import { ESTATE } from "./estate.ts";
import { HATCHBACK } from "./hatchback.ts";
import { colored, paint } from "./paint.ts";
import { SEDAN } from "./sedan.ts";
import { VAN } from "./van.ts";

const DESIGNS = { sedan: SEDAN, estate: ESTATE, hatchback: HATCHBACK, van: VAN };
export type Kind = keyof typeof DESIGNS;
export const heightOf = (kind: Kind) => DESIGNS[kind].dimensions.height;

/** Common colors in France: a lot of white, grey and black. */
export const TINTS = [
  0xe9eae8, 0xe9eae8, 0xdfe1e0, 0x9a9ea2, 0x74797e, 0x5a5f65, 0x33373c, 0x16181b, 0x0e0f11, 0x1d2c44, 0x2d4a72, 0x7b1b1a, 0x4b5249, 0xa89c86,
];
const DIRT = 0.35;
/** Layer of the shadow casters that are not drawn. */
const SHADOW_LAYER = 3;
const shadowMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

interface Shapes {
  body: THREE.BufferGeometry;
  wheel: THREE.BufferGeometry;
}
interface Model {
  design: CarDesign;
  near: Shapes;
  far: Shapes;
  shell: THREE.BufferGeometry;
}
const models = new Map<Kind, Model>();
/** Built the first time a kind of car is needed. */
function modelOf(kind: Kind): Model {
  const known = models.get(kind);
  if (known) return known;
  const design = DESIGNS[kind];
  const rim = kind === "van" ? design.rim : 0x8d9195;
  const model = {
    design,
    near: { body: assemble(design, NEAR), wheel: wheel(design.dimensions, rim, 22) },
    far: { body: assemble(design, FAR), wheel: wheel(design.dimensions, rim, 9) },
    shell: shadowShell(design),
  };
  models.set(kind, model);
  return model;
}
const positionsOf = ({ dimensions: { front, rear, radius, track } }: CarDesign) =>
  [front, rear].flatMap((x) => [1, -1].map((side) => ({ x, y: radius, z: side * track, side, front: x === front })));

export interface TrafficCar {
  group: THREE.Group;
  design: CarDesign;
  roll: (d: number, steer: number, brake: number) => void;
}
/** A moving car: wheels that spin and steer, headlights at night, brake lights when braking. */
export function trafficCar(kind: Kind, hue: number, lite: boolean): TrafficCar {
  const { design, near, far, shell } = modelOf(kind);
  const shapes = lite ? far : near;
  const group = new THREE.Group();
  const lights = { value: new THREE.Vector2() };
  const material = paint(design, { lights, moving: true, simple: lite, dirt: DIRT, driver: 0.13 + ((hue * 0.6180339) % 0.85) });
  material.color.set(hue);
  const body = new THREE.Mesh(shapes.body, material);
  const shadow = new THREE.Mesh(shell, shadowMaterial);
  body.receiveShadow = shadow.castShadow = true;
  shadow.layers.set(SHADOW_LAYER);
  group.add(body, shadow);
  const rubber = colored(true);
  const wheels = positionsOf(design).map(({ x, y, z, side, front }) => {
    const steered = new THREE.Object3D();
    const face = new THREE.Object3D();
    const spinning = new THREE.Mesh(shapes.wheel, rubber);
    steered.position.set(x, y, z);
    if (side < 0) face.rotation.y = Math.PI;
    group.add(steered.add(face.add(spinning)));
    return { steered, spinning, front, side };
  });
  let angle = 0;
  return {
    group,
    design,
    roll: (d, steer, brake) => {
      angle += d / design.dimensions.radius;
      for (const w of wheels) {
        w.spinning.rotation.z = -angle * w.side;
        if (w.front) w.steered.rotation.y = -steer;
      }
      const night = shared.night.value > 0.1;
      lights.value.set(night ? 6 : 0.4, (night ? 2.6 : 0.3) + brake * 5);
    },
  };
}

export interface ParkedCar {
  x: number;
  y: number;
  z: number;
  heading: number;
  slope?: number;
  kind: Kind;
  tint: number;
  /** Scale of the height, of the length and of the width: no two cars are quite the same. */
  tall?: number;
  long?: number;
  wide?: number;
}
/** Parked cars: a single draw call per kind; the detailed one is only used up close. */
export function parkedCars(cars: ParkedCar[], lite: boolean) {
  const group = new THREE.Group();
  const off = { value: new THREE.Vector2() };
  const rubber = colored(false);
  const placed = cars.map((p) => ({
    ...p,
    matrix: new THREE.Matrix4().compose(
      new THREE.Vector3(p.x, p.y, p.z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -p.heading, p.slope ?? 0, "YZX")),
      new THREE.Vector3(p.long ?? 1, p.tall ?? 1, p.wide ?? 1),
    ),
    color: new THREE.Color(p.tint),
  }));
  const row = (shape: THREE.BufferGeometry, material: THREE.Material, count: number) => {
    const mesh = new THREE.InstancedMesh(shape, material, count);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.count = 0;
    group.add(mesh);
    return mesh;
  };
  const kinds = [...new Set(cars.map((c) => c.kind))];
  const batches = kinds.flatMap((kind) => {
    const model = modelOf(kind);
    const { design } = model;
    const list = placed.filter((p) => p.kind === kind);
    const under = underside(design.dimensions.length, 1.8, list.length) as unknown as THREE.InstancedMesh;
    const shell = row(model.shell, shadowMaterial, list.length);
    under.frustumCulled = false;
    group.add(under);
    shell.layers.set(SHADOW_LAYER);
    shell.castShadow = true;
    shell.count = list.length;
    list.forEach((p, i) => {
      under.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, 0.03, 0).multiply(p.matrix));
      shell.setMatrixAt(i, p.matrix);
    });
    const wheels = positionsOf(design).map(({ x, y, z, side }) => {
      const m = new THREE.Matrix4().makeRotationY(side < 0 ? Math.PI : 0);
      return m.setPosition(x, y, z);
    });
    return ([true, false] as const).map((close) => {
      const shapes = close ? model.near : model.far;
      const body = row(shapes.body, paint(design, { lights: off, moving: false, simple: !close, dirt: DIRT }), list.length);
      body.setColorAt(0, new THREE.Color(1, 1, 1));
      return { close, list, wheels, body, wheelRow: row(shapes.wheel, rubber, list.length * 4) };
    });
  });
  const matrix = new THREE.Matrix4();
  const sphere = new THREE.Sphere();
  const center = new THREE.Vector3();
  const closeRange = lite ? 11 : 26;
  return {
    group,
    /** Rebuilds the lists for this frame: only the cars in view are drawn. */
    watch: (here: THREE.Vector3, view: THREE.Frustum) => {
      for (const { close, list, wheels, body, wheelRow } of batches) {
        let n = 0;
        for (const p of list) {
          const isClose = Math.hypot(p.x - here.x, p.z - here.z) + Math.max(0, here.y - p.y - 4) < closeRange;
          if (isClose !== close || !view.intersectsSphere(sphere.set(center.set(p.x, p.y + 0.8, p.z), 2.9))) continue;
          body.setMatrixAt(n, p.matrix);
          body.setColorAt(n, p.color);
          for (const [k, w] of wheels.entries()) wheelRow.setMatrixAt(n * 4 + k, matrix.multiplyMatrices(p.matrix, w));
          n++;
        }
        body.count = n;
        wheelRow.count = n * 4;
        body.instanceMatrix.needsUpdate = wheelRow.instanceMatrix.needsUpdate = true;
        if (body.instanceColor) body.instanceColor.needsUpdate = true;
      }
    },
  };
}
