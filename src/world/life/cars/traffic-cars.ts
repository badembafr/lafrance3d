import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { underside } from "../../../game/bike.ts";
import type { Disc } from "../../../game/obstacles.ts";
import { shared } from "../../../rendering/atmosphere.ts";
import type { V2 } from "../../../shared/coordinates.ts";
import { d2 } from "../../../shared/geometry.ts";
import { drawing, text } from "../../helpers3d.ts";
import { assemble, FAR, NEAR, shadowShell, wheel } from "./assembly.ts";
import { BUS, BusDoors } from "./bus.ts";
import type { CarDesign } from "./design.ts";
import { cockpit, Door, type Doorway } from "./door.ts";
import { ESTATE } from "./estate.ts";
import { HATCHBACK } from "./hatchback.ts";
import { OLDTIMER } from "./oldtimer.ts";
import { colored, paint } from "./paint.ts";
import { REFUSE, RefuseBody } from "./refuse.ts";
import { SEDAN } from "./sedan.ts";
import { SUV } from "./suv.ts";
import { VAN } from "./van.ts";

const DESIGNS = { sedan: SEDAN, estate: ESTATE, hatchback: HATCHBACK, suv: SUV, oldtimer: OLDTIMER, van: VAN, bus: BUS, refuse: REFUSE };
export type Kind = keyof typeof DESIGNS;
/** Empty, in kilograms. */
const MASS: Record<Kind, number> = {
  oldtimer: 850,
  hatchback: 1150,
  sedan: 1450,
  estate: 1550,
  suv: 1850,
  van: 2200,
  bus: 12500,
  refuse: 16000,
};
/** What a box and its load add to a van. */
const LOAD = 1300;
export const heightOf = (kind: Kind) => DESIGNS[kind].dimensions.height;

/** Common colors in France: a lot of white, grey and black. */
export const TINTS = [
  0xe9eae8, 0xe9eae8, 0xdfe1e0, 0x9a9ea2, 0x74797e, 0x5a5f65, 0x33373c, 0x16181b, 0x0e0f11, 0x1d2c44, 0x2d4a72, 0x7b1b1a, 0x4b5249, 0xa89c86,
];
const DIRT = 0.35;
/** One blink of the hazard lights, in milliseconds. */
const BLINK = 760;
/** Turns of the steering wheel for one turn of the front wheels. */
const TURNS = 7;
/** A moving car is drawn in detail up to this distance, in meters. */
const CLOSE = { full: 38, lite: 14 };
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
  const rim = kind === "van" || kind === "bus" || kind === "refuse" ? design.rim : 0x8d9195;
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

/** Variation on a kind of car: with a few numbers, six designs become a whole street. */
export interface Shape {
  kind: Kind;
  /** Scale of the length, of the height, of the width and of the wheels. */
  long?: number;
  tall?: number;
  wide?: number;
  wheels?: number;
  /** Lit sign on the roof, or box of a delivery truck. */
  extra?: "taxi" | "truck";
  /** Where a bus goes, written above its windshield, on its side and at the back. */
  destination?: string;
}
export interface TrafficCar {
  group: THREE.Group;
  design: CarDesign;
  /** Half its width, in meters. */
  wide: number;
  /** In kilograms. */
  mass: number;
  /** `flash`: full beam. */
  roll: (d: number, steer: number, brake: number, flash: boolean) => void;
  /** Hazard lights, which blink by themselves. */
  warns: (yes: boolean) => void;
  /** At a distance from the camera, in meters: beyond a few steps, the car is drawn with far fewer triangles. */
  seen: (from: number) => void;
  /** Somebody can be guessed at the wheel, or nobody. */
  occupied: (yes: boolean) => void;
  /** From 0 to 1: it leaves the map, grain by grain. */
  going: { value: number };
  /** Doors of a bus. */
  doors: BusDoors | null;
  /** Hopper and crew of a truck that empties the bins. */
  refuse: RefuseBody | null;
  /** Its driver's door, cut out for as long as it is needed. */
  door: () => Door | null;
}
/** The driver's door of a drawing, below the roof. */
function doorwayOf({ door, dimensions, interior: { room, seat } }: CarDesign): Doorway | null {
  if (!door) return null;
  const [hinge, latch, low] = door;
  return { hinge, latch, low, high: dimensions.height - 0.12, inner: room[2] * 0.6, seat: [seat[0], seat[1], seat[2]], room };
}
const scaled = ([x, y, z]: [number, number, number], [long, tall, wide]: number[]): [number, number, number] => [x * long, y * tall, z * wide];

/** A moving car: wheels that spin and steer, headlights at night, brake lights when braking. */
export function trafficCar(
  { kind, long = 1, tall = 1, wide = 1, wheels: big = 1, extra, destination }: Shape,
  hue: number,
  lite: boolean,
): TrafficCar {
  const { design, near, far, shell } = modelOf(kind);
  const group = new THREE.Group();
  const lights = { value: new THREE.Vector3() };
  const someone = 0.13 + ((hue * 0.6180339) % 0.85);
  const driver = { value: someone };
  const steering = { value: 0 };
  const doors = kind === "bus" ? new BusDoors() : null;
  const material = paint(design, { lights, moving: true, simple: lite, inside: true, dirt: DIRT, driver, steering, opening: doors?.opening });
  material.color.set(hue);
  const body = new THREE.Mesh(lite ? far.body : near.body, material);
  const shadow = new THREE.Mesh(shell, shadowMaterial);
  body.receiveShadow = shadow.castShadow = true;
  shadow.layers.set(SHADOW_LAYER);
  for (const part of [body, shadow]) part.scale.set(long, tall, wide);
  group.add(body, shadow);
  if (extra) group.add(extra === "taxi" ? taxiSign(design.dimensions.height * tall) : cargoBox());
  if (destination) group.add(destinationSigns(destination));
  const refuse = kind === "refuse" ? new RefuseBody() : null;
  if (refuse) group.add(refuse.group);
  if (doors) group.add(doors.group);
  const rubber = colored(true);
  const wheels = positionsOf(design).map(({ x, y, z, side, front }) => {
    const steered = new THREE.Object3D();
    const face = new THREE.Object3D();
    const spinning = new THREE.Mesh(lite ? far.wheel : near.wheel, rubber);
    steered.position.set(x * long, y * big, z * wide);
    face.scale.setScalar(big);
    if (side < 0) face.rotation.y = Math.PI;
    group.add(steered.add(face.add(spinning)));
    return { steered, spinning, front, side };
  });
  const going = { value: 0 };
  group.traverse((o) => {
    // Everything but the crew of a truck, who share one material with the others.
    const own = o instanceof THREE.Mesh ? (o.material as THREE.Material).userData : null;
    if (own?.vanishes && own.key !== "people") own.going = going;
  });
  const { dimensions: size, lamps } = design;
  const scale = [long, tall, wide];
  let angle = 0;
  let away = lite;
  return {
    group,
    refuse,
    going,
    doors,
    wide: (size.track + 0.13) * wide,
    mass: MASS[kind] * long * tall * wide + (extra === "truck" ? LOAD : 0),
    design: {
      ...design,
      dimensions: { ...size, length: size.length * long, height: size.height * tall },
      lamps: { front: scaled(lamps.front, scale), rear: scaled(lamps.rear, scale) },
    },
    roll: (d, steer, brake, flash) => {
      angle += d / (size.radius * big);
      for (const w of wheels) {
        w.spinning.rotation.z = -angle * w.side;
        if (w.front) w.steered.rotation.y = -steer;
      }
      steering.value = steer * TURNS;
      refuse?.flash();
      const night = shared.night.value > 0.1;
      lights.value.set(flash ? 24 : night ? 6 : 0.4, (night ? 2.6 : 0.3) + brake * 5, lights.value.z);
    },
    warns: (yes) => {
      lights.value.z = yes && performance.now() % BLINK < BLINK / 2 ? 9 : 0;
    },
    seen: (from) => {
      const now = from > (lite ? CLOSE.lite : CLOSE.full);
      if (now === away) return;
      away = now;
      const shapes = now ? far : near;
      body.geometry = shapes.body;
      for (const w of wheels) w.spinning.geometry = shapes.wheel;
    },
    occupied: (yes) => {
      driver.value = yes ? someone : 0;
    },
    door: () => {
      const way = doorwayOf(design);
      return way && new Door(group, way, [body], cockpit(design));
    },
  };
}

function taxiSign(height: number) {
  const sign = drawing(0.42, 0.14, 400, (c, W, H) => {
    c.fillStyle = "#e9f3ea";
    c.fillRect(0, 0, W, H);
    c.fillStyle = "#15522c";
    c.font = `700 ${H * 0.72}px Arial, sans-serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("TAXI", W / 2, H * 0.55);
  });
  const material = new THREE.MeshStandardMaterial({ map: sign, emissiveMap: sign, emissive: 0x66a877, emissiveIntensity: 0.5, roughness: 0.4 });
  material.userData.vanishes = true;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.14).rotateY(Math.PI / 2), material);
  mesh.position.set(-0.15, height + 0.06, 0);
  return mesh;
}

/** Amber letters on black, lit day and night. */
function destinationSigns(words: string) {
  const sign = drawing(1.9, 0.26, 220, (c, W, H) => {
    c.fillStyle = "#060605";
    c.fillRect(0, 0, W, H);
    c.fillStyle = "#ffa928";
    text(c, words, W / 2, H * 0.55, H * 0.78, W * 0.94, "700 {}px Arial, sans-serif");
  });
  const material = new THREE.MeshStandardMaterial({ map: sign, emissiveMap: sign, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.4 });
  material.userData.vanishes = true;
  const face = (wide: number, high: number, turn: number, x: number, y: number, z: number) =>
    new THREE.PlaneGeometry(wide, high).rotateY(turn).translate(x, y, z);
  const shape = mergeGeometries([
    face(1.86, 0.25, Math.PI / 2, 5.945, 2.7, 0),
    face(1.3, 0.18, 0, 3.1, 2.52, 1.28),
    face(0.9, 0.16, -Math.PI / 2, -6.02, 2.62, 0),
  ]);
  return new THREE.Mesh(shape, material);
}

/** White box behind the cabin of a van. */
function cargoBox() {
  const material = new THREE.MeshStandardMaterial({ color: 0xe4e5e3, roughness: 0.55, metalness: 0.1 });
  material.userData.vanishes = true;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(3.7, 2.15, 2.1), material);
  mesh.position.set(-1.15, 1.85, 0);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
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
  /** What stops the others around it. */
  discs?: Disc[];
}
/** Where the driver's door of a parked car is. */
const doorOf = ({ x, z, heading, kind, wide = 1 }: ParkedCar): V2 => {
  const { door, dimensions } = DESIGNS[kind];
  const ahead = door ? (door[0] + door[1]) / 2 : 0;
  const left = (dimensions.track + 0.13) * wide;
  return [x + Math.cos(heading) * ahead + Math.sin(heading) * left, z + Math.sin(heading) * ahead - Math.cos(heading) * left];
};
/** Parked cars: a single draw call per kind; the detailed one is only used up close. */
export function parkedCars(cars: ParkedCar[], lite: boolean) {
  const group = new THREE.Group();
  const off = { value: new THREE.Vector3() };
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
  const gone = new Set<ParkedCar>();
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
      return { close, list, wheels, still: [under, shell], body, wheelRow: row(shapes.wheel, rubber, list.length * 4) };
    });
  });
  const matrix = new THREE.Matrix4();
  const sphere = new THREE.Sphere();
  const center = new THREE.Vector3();
  const nowhere = new THREE.Matrix4().makeScale(0, 0, 0);
  const closeRange = lite ? 11 : 26;
  return {
    group,
    /** The car whose driver's door is the closest, among those within reach. */
    within: ([x, z]: V2, reach: number): ParkedCar | null => {
      const gap = (p: ParkedCar) => d2(doorOf(p), [x, z]);
      const near = batches.flatMap(({ close, list }) => (close ? list.filter((p) => gap(p) < reach) : []));
      return near.sort((a, b) => gap(a) - gap(b))[0] ?? null;
    },
    /** The one that a disc touches. */
    touched: ({ x, z }: { x: number; z: number }, radius: number): ParkedCar | null => {
      for (const { close, list } of batches) {
        if (!close) continue;
        for (const p of list) {
          const [dx, dz] = [x - p.x, z - p.z];
          if (Math.abs(dx) + Math.abs(dz) > 6 || gone.has(p)) continue;
          const [c, s] = [Math.cos(p.heading), Math.sin(p.heading)];
          const { length, track } = DESIGNS[p.kind].dimensions;
          const [along, across] = [Math.abs(dx * c + dz * s), Math.abs(dz * c - dx * s)];
          if (along < (length * (p.long ?? 1)) / 2 + radius && across < (track + 0.13) * (p.wide ?? 1) + radius) return p;
        }
      }
      return null;
    },
    /** Somebody drives it away, or runs into it. */
    remove: (car: ParkedCar) => {
      for (const { close, list, still } of batches) {
        const i = list.indexOf(car as (typeof list)[number]);
        if (i < 0) continue;
        gone.add(car);
        if (!close) continue;
        for (const mesh of still) {
          mesh.setMatrixAt(i, nowhere);
          mesh.instanceMatrix.needsUpdate = true;
        }
      }
    },
    /** Rebuilds the lists for this frame: only the cars in view are drawn. */
    watch: (here: THREE.Vector3, view: THREE.Frustum) => {
      for (const { close, list, wheels, body, wheelRow } of batches) {
        let n = 0;
        for (const p of list) {
          if (gone.has(p)) continue;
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
