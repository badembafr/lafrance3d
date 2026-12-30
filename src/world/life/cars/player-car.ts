import * as THREE from "three";
import { decode, type MeshData } from "../../../data/mesh.ts";
import { bytes, readJSON } from "../../../data/reading.ts";
import type { Handling } from "../../../game/car-driving.ts";
import type { Motor } from "../../../game/settings.ts";
import { type Plane, settle } from "../../../game/stance.ts";
import { applyLighting, shared } from "../../../rendering/atmosphere.ts";
import { Cracks } from "./cracks.ts";
import { type Blow, Dents } from "./dents.ts";
import { cockpit, Door, type Doorway } from "./door.ts";
import { type Finish, finishOf } from "./finishes.ts";
import { GARAGE, type Model, modelOf } from "./garage.ts";
import { Instruments } from "./instruments.ts";
import { loadOwnBody, type OwnBody } from "./own-body.ts";
import { meanColor, portrait, type Subject } from "./portrait.ts";
import type { TrafficCar } from "./traffic-cars.ts";

type V3 = [number, number, number];
type Packed = Omit<MeshData, "u" | "m"> & { k: string; i2: string };
/** Written by tools/models/car.ts. `k`: surface number and shade of each point; `i2`: fewer triangles, for phones. */
interface BodyFile {
  /** Length and height. */
  size: [number, number];
  wheels: { front: V3; rear: V3 };
  /** Driver's eye: ahead of the middle, height, distance to the left. */
  eye: V3;
  /** Where the lamps shine from, on the right side: ahead of the middle, height, distance from the middle. */
  lamps: { front: V3; rear: V3 };
  parts: { body: Packed; glass: Packed; wheel: Packed; caliper?: Packed };
}
interface CabinFile {
  steering: { at: V3; axis: V3 };
  parts: { cabin: Packed; driver: Packed; steering: Packed };
}

/** Surfaces of the model, in the order of tools/models/car.ts: color, roughness, metalness, varnish. */
const SURFACES: [number, number, number, number][] = [
  [0x040405, 0.28, 0.3, 1], // paint
  [0x030304, 0.2, 0.1, 1], // gloss: roof and sills
  [0x101114, 0.5, 0, 0], // plastic
  [0x1c1d20, 0.8, 0, 0], // fabric
  [0xe9e5dd, 0.48, 0, 0], // leather
  [0x8b8f94, 0.3, 0.9, 0], // metal
  [0xb9bdc2, 0.06, 1, 0], // mirror
  [0x09090b, 0.24, 0.75, 0.5], // rim
  [0x0a0a0b, 0.92, 0, 0], // tire
  [0x1a1b1e, 0.35, 0.3, 0], // caliper
  [0x101216, 0.08, 0, 0], // headlight
  [0x160203, 0.12, 0, 0], // tail light
  [0x160b02, 0.12, 0, 0], // turn signal
];
/** Characters. Real engines of this size do about the same: 0 to 100 km/h in a little over 3 seconds. */
const HANDLING: Record<Exclude<Motor, "own">, Handling> = {
  electric: { mass: 2100, brakes: 16.5, power: 270, pull: 10.4, rear: 0.6, grip: 1.12, topSpeed: 72, gears: null },
  inline6: { mass: 1650, brakes: 21, power: 225, pull: 9.6, rear: 0.78, grip: 1.12, topSpeed: 81, gears: [14, 21, 29, 38, 48, 59, 70, 82] },
  straight6: { mass: 1560, brakes: 18.5, power: 220, pull: 9.4, rear: 0.7, grip: 1.12, topSpeed: 82, gears: [17, 27, 38, 50, 64, 82] },
  boxer4: { mass: 1500, brakes: 20, power: 205, pull: 9.8, rear: 0.5, grip: 1.16, topSpeed: 73, gears: [15, 24, 34, 45, 58, 74] },
  v8: { mass: 1750, brakes: 19, power: 235, pull: 10, rear: 0.6, grip: 1.1, topSpeed: 84, gears: [15, 23, 31, 40, 51, 62, 73, 85] },
};
/** An ordinary car, taken in the street: it was not made to race. */
const EVERYDAY: Handling & { brakes: number } = {
  brakes: 13.5,
  power: 95,
  pull: 4.6,
  rear: 0,
  grip: 0.98,
  topSpeed: 50,
  gears: [12, 20, 29, 38, 51],
};
/** The one that EVERYDAY describes, in kilograms: a small old car is nimble and slow, a loaded truck is slow in everything. */
const FAMILY = 1450;
const ordinary = (mass: number): Handling => {
  const light = Math.min(1.25, FAMILY / mass);
  const { power, pull, grip, brakes } = EVERYDAY;
  return {
    ...EVERYDAY,
    mass,
    // Small brakes and a heavy load: a truck needs twice the room of a family car.
    brakes: brakes * light ** 0.6,
    power: power * light ** 0.4,
    pull: pull * light ** 0.5,
    grip: grip * light ** 0.15,
    topSpeed: Math.min(50, 24 + mass / 55),
  };
};
const LAMP = { head: 10, tail: 11, signal: 12 };
/** From the eye of a driver down to the cushion of the seat, and the height of a cushion at least, in meters. */
const SITS = { under: 0.73, least: 0.16 };
/** The door of a car brought by the player: hinge and latch from the eye, room left behind the front wheel, bottom, and thickness of the side; in meters. */
const DOORS = { hinge: 0.72, latch: -0.36, wheel: 0.1, low: 0.26, thick: 0.2 };
/** A lamp that nobody could recognize breaks when a blow lands this close, in meters, and this hard. */
const LENS = { near: 0.8, hard: 0.16 };
/** Where the eye of the driver is in the cabin file. */
const CABIN_EYE = [0.36, 0.995];
/** Its door panels are farther than this from the middle, in meters. */
const DOOR_PANEL = 0.64;
/** Turns of the steering wheel for one turn of the front wheels. */
const STEERING_RATIO = 4.5;

/** One material for the whole car: each point knows its surface, and how much light reaches it. */
function surfaces(look: THREE.Vector4[], finish: THREE.Vector2[], bulbs: { value: THREE.Vector3 }, seated: { value: number }) {
  const m = new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.03, side: THREE.DoubleSide });
  m.userData.key = "player-car";
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { look: { value: look }, finish: { value: finish }, bulbs, seated });
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec2 piece;\nflat varying float vSurface;\nvarying float vShade;\nvarying vec3 vPlace;",
      )
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSurface = piece.x;\nvShade = piece.y / 255.;\nvPlace = position;");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `
          #include <common>
          flat varying float vSurface;
          varying float vShade;
          varying vec3 vPlace;
          uniform vec4 look[${SURFACES.length}];
          uniform vec2 finish[${SURFACES.length}];
          uniform vec3 bulbs;
          uniform float seated;
        `,
      )
      .replace("#include <color_fragment>", "#include <color_fragment>\nint surface = int(vSurface + .5);\ndiffuseColor.rgb = look[surface].rgb;")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = look[surface].a;")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = finish[surface].x;")
      .replace(
        "#include <normal_fragment_maps>",
        `
          #include <normal_fragment_maps>
          if (surface == 3 || surface == 4) { // leather has a grain
            vec3 w = abs(cross(dFdx(vPlace), dFdy(vPlace)));
            vec2 at = w.y > max(w.x, w.z) ? vPlace.xz : w.x > w.z ? vPlace.zy : vPlace.xy;
            vec2 bump = texture2D(grain, at * 7.).xy + texture2D(grain, at * 17. + .37).xy - 1.;
            vec3 across = normalize(cross(normal, vec3(.1, 1., .2)));
            normal = normalize(normal + (across * bump.x + cross(normal, across) * bump.y) * .3);
          }
        `,
      )
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\nmaterial.clearcoat = finish[surface].y;")
      .replace(
        "#include <emissivemap_fragment>",
        `
          #include <emissivemap_fragment>
          if (surface == ${LAMP.head}) totalEmissiveRadiance += vec3(.92, .96, 1.) * bulbs.x;
          if (surface == ${LAMP.tail}) totalEmissiveRadiance += vec3(1., .03, .012) * bulbs.y;
          if (surface == ${LAMP.signal}) totalEmissiveRadiance += vec3(1., .03, .012) * bulbs.z;
        `,
      )
      .replace(
        "#include <aomap_fragment>",
        `
          #include <aomap_fragment>
          // Eyes get used to a dark cabin: from the seat, it is shown brighter.
          float open = mix(.45, 1., vShade) * (surface > 1 && surface < 5 ? 1. + 2.4 * seated : 1.);
          reflectedLight.indirectDiffuse *= open;
          reflectedLight.indirectSpecular *= vShade;
          clearcoatSpecularIndirect *= vShade;
        `,
      );
  };
  return applyLighting(m, { mobile: true });
}

/** The car of the player: a real 3D model, seen from outside or from the driver's seat. It can become another car without leaving the street. */
export class PlayerCar {
  readonly group = new THREE.Group();
  /** Where the light of the headlights starts from, and the point it aims at. */
  readonly headlight = new THREE.Object3D();
  readonly aim = new THREE.Object3D();
  /** Driver's eye, turned toward the front of the car. */
  readonly eye = new THREE.Object3D();
  readonly instruments = new Instruments();
  model: Model = GARAGE[0];
  dimensions = { length: 4.5, height: 1.3, front: 1.4, rear: -1.4, radius: 0.36, track: 0.85 };
  /** What is under the hood: it changes the sound, the gears and the way the car pulls. */
  motor: Exclude<Motor, "own"> = "electric";
  finish: Finish;
  lamps: BodyFile["lamps"] = { front: [2.1, 0.7, 0.65], rear: [-2.1, 0.9, 0.6] };
  private readonly body = new THREE.Group();
  private readonly cabin = new THREE.Group();
  private readonly glass: THREE.Mesh;
  /** What blows have done to the windows, and the same panes seen from the seat, where only the cracks show. */
  private readonly cracks = new Cracks();
  private readonly fromInside: THREE.MeshPhysicalMaterial;
  private panes: { outer: THREE.Mesh; inner: THREE.Mesh }[] = [];
  private readonly wheel: THREE.Mesh;
  private readonly column: THREE.Vector3;
  private readonly shell = new THREE.Group();
  private wheels: { steered: THREE.Object3D; spinning: THREE.Object3D; front: boolean; side: number; way: number }[] = [];
  private readonly look = SURFACES.map(([hue, roughness]) => {
    const { r, g, b } = new THREE.Color(hue);
    return new THREE.Vector4(r, g, b, roughness);
  });
  private readonly varnish = SURFACES.map(([, , metalness, varnish]) => new THREE.Vector2(metalness, varnish));
  private readonly intensity = { value: new THREE.Vector3(1, 1, 0) };
  private readonly seated = { value: 0 };
  /** How much brighter the cabin is shown: eyes get used to the dark. */
  private ambient = 1;
  private readonly varnished = surfaces(this.look, this.varnish, this.intensity, this.seated);
  private readonly tint: THREE.MeshPhysicalMaterial;
  private readonly files = new Map<string, Promise<BodyFile>>();
  private inside = false;
  /** The car of somebody else, which takes the place of the player's own. */
  borrowed: TrafficCar | null = null;
  private angle = 0;
  /** What blows have done to the bodywork. */
  private dents: Dents[] = [];

  static async load(lite: boolean, model: string | null, finish: string | null) {
    const car = new PlayerCar(await readJSON<CabinFile>("models/cars/cabin.json"), lite, finishOf(finish));
    await car.becomeOr(modelOf(model));
    return car;
  }

  private constructor(
    { steering, parts }: CabinFile,
    private readonly lite: boolean,
    finish: Finish,
  ) {
    this.finish = finish;
    // Tinted glass: it darkens what is behind, and leaves the mark of moving objects as it found it.
    this.tint = new THREE.MeshPhysicalMaterial({
      color: 0x020203,
      roughness: 0.04,
      metalness: 0,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    });
    Object.assign(this.tint, {
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    this.fromInside = this.cracks.on(this.tint.clone(), true);
    this.glass = this.add(new THREE.BufferGeometry(), this.cracks.on(this.tint), this.body);
    this.glass.castShadow = false;
    this.glazed([this.glass]);
    this.add(this.shape(parts.cabin), this.varnished, this.cabin);
    this.add(this.shape(parts.driver), this.varnished, this.cabin).name = "driver";
    this.wheel = this.add(this.shape(parts.steering), this.varnished, this.cabin);
    this.wheel.position.set(...steering.at);
    this.wheel.name = "steering";
    this.column = new THREE.Vector3(...steering.axis);
    this.cabin.add(this.instruments.mesh);
    this.eye.rotation.y = -Math.PI / 2;
    this.aim.position.set(16, 0.1, 0);
    this.body.add(this.shell, this.cabin, this.headlight, this.aim, this.eye);
    this.group.add(this.body);
    this.group.rotation.order = "YZX";
    this.group.name = "player-car";
    this.paint(finish);
  }

  /** The same, or the first one of the garage if the file of the player cannot be read any more. */
  async becomeOr(model: Model) {
    await this.become(model).catch((e) => {
      console.warn("Own car:", e);
      return this.become(GARAGE[0]);
    });
  }

  /** The panes of this car: whole from outside, cracked only from the seat. */
  private glazed(outers: THREE.Mesh[]) {
    for (const { inner } of this.panes) inner.removeFromParent();
    this.panes = outers.map((outer) => {
      const inner = new THREE.Mesh(outer.geometry, this.fromInside);
      inner.renderOrder = 3;
      outer.parent!.add(inner);
      return { outer, inner };
    });
  }

  /** The car that the player brought must fit otherwise. */
  ownChanged() {
    this.own = null;
    this.changed = true;
  }
  private changed = false;
  private own: { id: string; body: Promise<OwnBody> } | null = null;
  /** What the model has of its own: a cabin, a steering wheel. */
  private fitted: OwnBody["car"] | null = null;
  private ownWheel: { rim: THREE.Group; axis: THREE.Vector3 } | null = null;

  /** The model that the player brought takes the place of ours. If it cannot be read, nothing changes. */
  private async becomeOwn(model: Model) {
    if (this.own?.id !== model.id) this.own = { id: model.id, body: loadOwnBody(model, this.lite, this.cracks, this.intensity) };
    const { car, body, wheels } = await this.own.body.catch((e) => {
      this.own = null;
      throw e;
    });
    this.changed = false;
    this.model = model;
    this.fitted = car;
    const { length, height, front, rear, radius, track, width } = car;
    this.dimensions = { length, height, front, rear, radius, track };
    this.empty();
    const rim = new THREE.Group();
    if (car.steering) {
      rim.position.set(...car.steering.at);
      this.ownWheel = { rim, axis: new THREE.Vector3(...car.steering.axis) };
      this.shell.add(rim);
    }
    for (const mesh of body) (mesh.name === "steering" ? rim : this.shell).add(mesh);
    this.dents = body.filter((m) => m.name !== "glass" && m.name !== "steering").map((m) => new Dents(m.geometry));
    this.glazed(body.filter((m) => m.name === "glass"));
    this.glass.geometry.dispose();
    this.glass.geometry = new THREE.BufferGeometry();
    this.wheels = wheels.map((meshes, k) => {
      const [steered, spinning] = [new THREE.Object3D(), new THREE.Object3D()];
      const side = k % 2 ? 1 : -1;
      steered.position.set(k < 2 ? front : rear, radius, side * track);
      spinning.add(...meshes);
      steered.add(spinning);
      this.group.add(steered);
      return { steered, spinning, front: k < 2, side, way: 1 };
    });
    const out = width * 0.36;
    this.lamps = {
      front: car.lamps.front ?? [length / 2 - 0.12, height * 0.44, out],
      rear: car.lamps.rear ?? [-length / 2 + 0.1, height * 0.55, out],
    };
    this.settleIn(car.eye);
  }

  /** The bodywork and the wheels of the last car go away. */
  private empty() {
    for (const o of [this.shell, ...this.wheels.map((w) => w.steered)]) {
      o.traverse((m) => {
        if (!(m instanceof THREE.Mesh)) return;
        m.geometry.dispose();
        // The pictures of a brought car leave the graphics card; they come back if it does.
        if (this.fitted) m.material.map?.dispose();
      });
      if (o === this.shell) o.clear();
      else o.removeFromParent();
    }
    this.repair();
    this.out.fill(false);
    this.ownWheel = null;
  }

  /** The seat, the wheel and the screen go where the driver's eye is. */
  private settleIn([x, y, left]: V3) {
    this.eye.position.set(x, y, -left);
    this.headlight.position.set(this.lamps.front[0], this.lamps.front[1], 0);
    const stretch = this.model.borrowsCabin ? 0.94 : 1;
    this.cabin.position.set(x - CABIN_EYE[0] * stretch, y - CABIN_EYE[1], 0);
    this.cabin.scale.set(stretch, 1, 1);
    // The concept cabin has its wheel in the middle; elsewhere it goes in front of the driver, and the screen stays central.
    for (const name of ["driver", "steering"]) this.cabin.getObjectByName(name)!.position.z = -left;
    this.instruments.mesh.position.z = -left * 0.45;
    this.size = this.dimensions;
    this.seat = { eye: this.eye.position.clone(), lamps: this.lamps };
    this.sit(this.inside);
  }

  /** A car of the garage seen from the side, for whoever chooses. */
  async picture(model: Model): Promise<HTMLCanvasElement> {
    if (model.bytes) {
      // Read again if it is not the one being driven: only one brought car stays ready at a time.
      const { car, body, wheels } = this.own?.id === model.id ? await this.own.body : await loadOwnBody(model, true, new Cracks(), this.intensity);
      const subject = (mesh: THREE.Mesh, at?: V3): Subject => {
        const { color, map } = mesh.material as THREE.MeshPhysicalMaterial;
        const mean = meanColor(map);
        const hue = [color.r * mean[0], color.g * mean[1], color.b * mean[2]];
        return { geometry: mesh.geometry, color: () => hue, at };
      };
      const axle = (k: number): V3 => [k < 2 ? car.front : car.rear, car.radius, (k % 2 ? 1 : -1) * car.track];
      return portrait([
        ...body.map((mesh) => subject(mesh, mesh.name === "steering" ? car.steering?.at : undefined)),
        ...wheels.flatMap((meshes, k) => meshes.map((mesh) => subject(mesh, axle(k)))),
      ]);
    }
    const { wheels, parts } = await this.fileOf(model);
    const hues = this.look.map(({ x, y, z }) => [x, y, z]);
    const subject = (packed: Packed, glass: boolean, at?: V3): Subject => {
      const geometry = this.shape(packed);
      const { piece } = geometry.attributes;
      return { geometry, color: glass ? () => [0.01, 0.012, 0.016] : (i) => hues[Math.min(hues.length - 1, piece.getX(i))], at };
    };
    const [front, radius, track] = wheels.front;
    return portrait([
      subject(parts.body, false),
      subject(parts.glass, true),
      ...[front, wheels.rear[0]].map((axle) => subject(parts.wheel, false, [axle, radius, track])),
    ]);
  }
  private fileOf(model: Model) {
    if (!this.files.has(model.id)) this.files.set(model.id, readJSON<BodyFile>(`models/cars/${model.id}.json`));
    return this.files.get(model.id)!;
  }

  /** Changes the car, in the same place. The file is only read once. */
  async become(model: Model) {
    if (model === this.model && this.wheels.length && !this.borrowed && !this.changed) return;
    this.wear(null);
    if (model.bytes) return this.becomeOwn(model);
    const { size, wheels, eye, lamps, parts } = await this.fileOf(model);
    this.changed = false;
    this.model = model;
    const [front, radius, track] = wheels.front;
    this.dimensions = { length: size[0], height: size[1], front, rear: wheels.rear[0], radius, track };
    this.empty();
    this.fitted = null;
    this.dents = [new Dents(this.add(this.shape(parts.body), this.varnished, this.shell).geometry)];
    this.glass.geometry.dispose();
    this.glass.geometry = this.shape(parts.glass);
    this.glazed([this.glass]);
    // Without a cabin of its own, nothing must show through the windows.
    this.tint.opacity = model.borrowsCabin ? 1 : 0.8;

    const [tireAndRim, caliper] = [this.shape(parts.wheel), parts.caliper && this.shape(parts.caliper)];
    this.wheels = [front, wheels.rear[0]].flatMap((axle) =>
      [-1, 1].map((side) => {
        const steered = new THREE.Object3D();
        steered.position.set(axle, radius, side * track);
        const face = new THREE.Object3D();
        if (side < 0) face.rotation.y = Math.PI;
        const spinning = this.add(tireAndRim, this.varnished, face);
        if (caliper) this.add(caliper, this.varnished, face);
        steered.add(face);
        this.group.add(steered);
        return { steered, spinning, front: axle === front, side, way: side };
      }),
    );

    this.lamps = lamps;
    this.settleIn(eye);
  }
  /** What the player's own car is like, for when they come back to it. */
  private size = this.dimensions;
  private seat = { eye: new THREE.Vector3(), lamps: this.lamps };

  /** Takes the place of a car of the street, or gives it back with `null`: same wheel, same seat, another body. */
  wear(other: TrafficCar | null) {
    if (this.borrowed === other) return;
    this.borrowed?.group.removeFromParent();
    this.borrowed = other;
    this.everyday = other && ordinary(other.mass);
    for (const o of [this.shell, ...this.wheels.map((w) => w.steered)]) o.visible = !other;
    this.dimensions = this.size;
    this.lamps = this.seat.lamps;
    this.eye.position.copy(this.seat.eye);
    if (other) {
      const { dimensions: d, interior, lamps } = other.design;
      this.dimensions = { length: d.length, height: d.height, front: d.front, rear: d.rear, radius: d.radius, track: d.track };
      this.lamps = lamps;
      const [x, y, left] = interior.seat;
      this.eye.position.set(x + 0.06, y + 0.66, -left);
      other.group.position.set(0, 0, 0);
      other.group.rotation.set(0, 0, 0);
      other.group.visible = true;
      this.group.add(other.group);
    }
    const { x, y, z } = this.eye.position;
    const stretch = other || this.model.borrowsCabin ? 0.94 : 1;
    this.headlight.position.set(this.lamps.front[0], this.lamps.front[1], 0);
    this.cabin.position.set(x - CABIN_EYE[0] * stretch, y - CABIN_EYE[1], 0);
    this.cabin.scale.set(stretch, 1, 1);
    for (const name of ["driver", "steering"]) this.cabin.getObjectByName(name)!.position.z = z;
    this.instruments.mesh.position.z = z * 0.45;
    this.sit(this.inside);
  }

  /** The driver's door, cut out for as long as it is needed. `shut` puts the car back in one piece. */
  door(): Door | null {
    if (this.borrowed) return this.borrowed.door();
    if (this.fitted) return this.ownDoor(this.fitted);
    const { eye, height } = { eye: this.eye.position, height: this.dimensions.height };
    const [hinge, latch, low] = this.model.door;
    const way: Doorway = { hinge, latch, low, high: height - 0.1, inner: 0.42, seat: [eye.x - 0.04, eye.y - 0.73, -eye.z] };
    this.cabin.visible = true;
    const card = { mesh: this.cabin.children[0] as THREE.Mesh, within: this.cabin, inner: DOOR_PANEL };
    return new Door(this.body, way, [this.shell.children[0] as THREE.Mesh, this.glass], null, card);
  }

  /** Nobody knows where the door of a brought car is cut: beside its driver, between the front wheel and the back of the seat. */
  private ownDoor({ front, radius, height, eye: [x, y, left], furnished }: OwnBody["car"]): Door | null {
    const sheets = this.shell.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && o.material !== this.fromInside);
    if (!sheets.length) return null;
    sheets.sort((a, b) => b.geometry.attributes.position.count - a.geometry.attributes.position.count);
    let side = 0;
    for (const { geometry } of sheets) {
      const p = geometry.attributes.position;
      for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i) - x) < 0.25 && Math.abs(p.getY(i) - 0.65) < 0.15) side = Math.max(side, -p.getZ(i));
    }
    const hinge = Math.min(x + DOORS.hinge, front - radius - DOORS.wheel);
    const seat: V3 = [x - 0.04, Math.max(SITS.least, y - SITS.under), left];
    const way: Doorway = { hinge, latch: x + DOORS.latch, low: DOORS.low, high: height - 0.1, inner: side - DOORS.thick, seat };
    const room: [number, number, number, number] = [x - 1.4, x + 1, side - DOORS.thick, height - 0.1];
    return new Door(this.body, way, sheets, furnished ? null : cockpit({ interior: { room, seat: [...seat, 0.95], leather: 0x1c1d20 } }));
  }
  /** Seen from outside, somebody sits at the wheel: where, in the scene, and what their hands hold. Nothing behind opaque windows. */
  get driving() {
    if (!this.fitted || this.inside || this.borrowed || !this.panes.length) return null;
    const { x, y, z } = this.eye.position;
    this.body.updateWorldMatrix(true, false);
    const seat = Math.max(SITS.least, y - SITS.under);
    const at = this.body.localToWorld(new THREE.Vector3(x - 0.04, 0, z));
    const wheel = this.fitted.steering?.at ?? [x + 0.62, y - 0.25, z];
    const hold = (side: number) => this.body.localToWorld(new THREE.Vector3(wheel[0], wheel[1] + 0.03, wheel[2] + side * 0.17));
    return {
      kind: "board" as const,
      seated: 1,
      seat,
      at,
      turned: this.body.getWorldQuaternion(new THREE.Quaternion()),
      hand: hold(-1),
      right: hold(1),
    };
  }

  private add(geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  private shape({ k, i2, i, ...data }: Packed) {
    const geometry = decode({ ...data, i: this.lite ? i2 : i, u: "", m: 1 });
    geometry.deleteAttribute("uv");
    geometry.setAttribute("piece", new THREE.BufferAttribute(bytes(k), 2));
    return geometry;
  }

  get handling() {
    return this.everyday ?? HANDLING[this.motor];
  }
  /** How the borrowed car drives. */
  private everyday: Handling | null = null;

  /** Sheet metal gives way, lamps and mirrors break. */
  dent(blow: Blow) {
    if (this.borrowed) return;
    for (const sheet of this.dents) sheet.hit(blow);
    this.cracks.hit(
      blow,
      this.panes.map((p) => p.outer.geometry),
      this.dimensions.height,
    );
    const [ahead, , apart] = this.lamps.front;
    if (this.fitted && blow.hard > LENS.hard)
      [-1, 1].forEach((side, k) => {
        if (Math.hypot(blow.x - ahead, blow.z - side * apart) < LENS.near) this.out[k] = true;
      });
    this.sit(this.inside);
    const [left, right] = this.lit;
    // With one headlight left, the beam comes from its side.
    this.headlight.position.z = left === right ? 0 : (right ? 1 : -1) * this.lamps.front[2];
  }
  /** Share of the headlights that still work. */
  get beam() {
    if (this.borrowed) return 1;
    return (Number(this.lit[0]) + Number(this.lit[1])) / 2;
  }
  /** Headlights still working: left, then right. */
  get lit() {
    return [0, 1].map((k) => this.borrowed !== null || (!this.out[k] && this.dents.every((sheet) => sheet.lit[k])));
  }
  /** Lamps of a brought car that a blow has put out, whether or not its model says where they are. */
  private readonly out = [false, false];
  /** Color of its paint, as a number. */
  get color() {
    return new THREE.Color(this.finish.paint).getHex();
  }
  repair() {
    for (const sheet of this.dents) sheet.repair();
    this.cracks.repair();
    this.out.fill(false);
    this.headlight.position.z = 0;
    this.sit(this.inside);
  }

  paint(finish: Finish) {
    this.finish = finish;
    const { r, g, b } = new THREE.Color(finish.paint);
    this.look[0].set(r, g, b, finish.roughness);
    this.varnish[0].set(finish.metalness, finish.varnish);
  }

  /** From the driver's seat, the windows are clear. `ambient`: how much brighter the cabin is shown, for eyes used to the dark. */
  sit(inside: boolean, ambient = this.ambient) {
    this.inside = inside;
    this.ambient = ambient;
    for (const { outer, inner } of this.panes) {
      outer.visible = !inside && !this.borrowed;
      inner.visible = inside && !this.borrowed && this.cracks.any;
    }
    // A car that has its own cabin keeps it: ours is for the others.
    const own = !this.borrowed && this.fitted?.furnished;
    this.cabin.visible = !own && (inside || !(this.borrowed || this.model.borrowsCabin));
    this.seated.value = inside ? ambient : 0;
  }

  /** Full beam asked for by the driver. */
  flashing = false;

  /** Up or down from its place, for each wheel, in meters. */
  private readonly travel = [0, 0, 0, 0];
  /** Puts each wheel on its own ground: a curb lifts one of them, not the whole car. `flat`: tires without air, from 0 to 1. */
  rest(under: number[], plane: Plane, dt: number, flat: number[] = []) {
    settle(this.travel, under, plane, this.dimensions, dt);
    this.wheels.forEach((w, i) => {
      const empty = flat[i] ?? 0;
      w.steered.position.y = this.dimensions.radius * (1 - 0.13 * empty) + this.travel[i];
      // An empty tire is crushed under its rim, and wobbles as it rolls.
      w.steered.scale.set(1, 1 - 0.13 * empty, 1 + 0.12 * empty);
    });
  }

  /** `d`: meters covered; `roll` and `pitch`: the body leans on its springs, not the wheels. */
  animate(d: number, steering: number, roll: number, pitch: number, brake: number) {
    this.angle += d / this.dimensions.radius;
    for (const w of this.wheels) {
      w.spinning.rotation.z = -this.angle * w.way;
      if (w.front) w.steered.rotation.y = -steering;
    }
    this.wheel.quaternion.setFromAxisAngle(this.column, -steering * STEERING_RATIO);
    this.ownWheel?.rim.quaternion.setFromAxisAngle(this.ownWheel.axis, -steering * STEERING_RATIO);
    this.borrowed?.roll(d, steering, brake, this.flashing);
    this.body.rotation.set(roll, 0, pitch);
    const night = shared.night.value > 0.1;
    this.intensity.value.set(this.flashing ? 26 : night ? 9 : 2.6, (night ? 3.4 : 0.9) + brake * 7, (night ? 1.6 : 0.2) + brake * 5);
  }
}
