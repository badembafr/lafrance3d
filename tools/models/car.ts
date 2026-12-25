/**
 * Turns a free 3D car (glTF binary) into the light format of the game: public/models/cars/<id>.json.
 *
 *   npx tsx tools/models/car.ts <id> <file.glb>
 *
 * Its parts are recognized by their names, then by their colors and places: paint, windows, lamps, wheels. Logos and plates are left out,
 * textures are replaced by plain surfaces, corners are smoothed, the shade of each point is computed, and triangles are simplified.
 * The model named "Car Concept" also gives the cabin that every car shows from the driver's seat: cabin.json.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { MeshoptEncoder as E, MeshoptSimplifier as S } from "meshoptimizer";
import { Box3, Matrix4, Quaternion, Vector3 } from "three";

interface Gltf {
  nodes: { name?: string; mesh?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
  meshes: { primitives: { attributes: Record<string, number>; indices?: number; material?: number }[] }[];
  materials?: { name?: string; alphaMode?: string; pbrMetallicRoughness?: { baseColorFactor?: number[]; metallicFactor?: number } }[];
  accessors: { bufferView: number; byteOffset?: number; componentType: number; count: number; type: "SCALAR" | "VEC2" | "VEC3" | "VEC4" }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
  scenes: { nodes: number[] }[];
}

const [id, path] = process.argv.slice(2);
if (!/^[a-z-]+$/.test(id ?? "") || !path) throw new Error("usage: npx tsx tools/models/car.ts <id> <file.glb>");
await Promise.all([S.ready, E.ready]);
const glb = readFileSync(path);
const jsonLength = glb.readUInt32LE(12);
const gltf = JSON.parse(glb.toString("utf8", 20, 20 + jsonLength)) as Gltf;
const binary = glb.subarray(28 + jsonLength);
/** Its author already smoothed it, and it has a real interior. */
const concept = gltf.nodes.some((n) => n.name === "InteriorSteeringCylinder");

function numbers(index: number) {
  const a = gltf.accessors[index];
  const view = gltf.bufferViews[a.bufferView];
  const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
  const readers: Record<number, [number, (o: number) => number]> = {
    5121: [1, (o) => binary.readUInt8(o)],
    5123: [2, (o) => binary.readUInt16LE(o)],
    5125: [4, (o) => binary.readUInt32LE(o)],
    5126: [4, (o) => binary.readFloatLE(o)],
  };
  const [size, read] = readers[a.componentType];
  const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const stride = view.byteStride ?? size * width;
  return Float64Array.from({ length: a.count * width }, (_, k) => read(start + Math.floor(k / width) * stride + (k % width) * size));
}

/** In the order of `SURFACES` in src/world/life/cars/player-car.ts. */
const SURFACES = [
  "paint",
  "gloss",
  "plastic",
  "fabric",
  "leather",
  "metal",
  "mirror",
  "rim",
  "tire",
  "caliper",
  "headlight",
  "taillight",
  "signal",
] as const;
type Surface = (typeof SURFACES)[number] | "glass" | "none";
const NAMES: [RegExp, Surface][] = [
  [/emblem|logo|badge|licen[cs]e|number.?plate|steeringdash$/i, "none"],
  [/dashsides|steeringwheel/i, "fabric"],
  [/^transparent|lens|cover/i, "none"], // clear covers in front of the lamps
  [/glass|window|windshield|windscreen/i, "glass"],
  [/paint 2/i, "gloss"],
  [/paint|carrosserie|body.?colou?r/i, "paint"],
  [/rear.?l|tail|brake.?l|stop.?l|red/i, "taillight"],
  [/head.?l|day.?l|front.?l|led/i, "headlight"],
  [/turn|signal|indicator|blink/i, "signal"],
  [/brake$|caliper/i, "caliper"],
  [/rim2|mirror|chrome/i, "mirror"],
  [/rim|alloy/i, "rim"],
  [/tire|tyre|rubber/i, "tire"],
  [/interior [23]|leather|seat/i, "leather"],
  [/interior|panel|floormat|carpet|fabric|dash/i, "fabric"],
  [/hardware|disc|exhaust|metal|steel|alumin/i, "metal"],
];
function surfaceOf(material: number | undefined, part: string): Surface {
  const m = material === undefined ? undefined : gltf.materials?.[material];
  // The name of the part decides first what must disappear or keep dark; the material decides the rest.
  const byPart = NAMES.slice(0, 2).find(([name]) => name.test(part));
  if (byPart) return byPart[1];
  const known = NAMES.find(([name]) => name.test(m?.name ?? ""));
  if (known) return known[1];
  const [r, g, b] = m?.pbrMetallicRoughness?.baseColorFactor ?? [0.02, 0.02, 0.02];
  if (r > 0.25 && r > g * 3 && r > b * 3) return "taillight";
  return Math.max(r, g, b) > 0.7 ? "headlight" : "plastic";
}

type P3 = [number, number, number];
interface Piece {
  name: string;
  surface: Surface;
  /** Corners of the triangles, three by three. */
  p: P3[];
  n: P3[];
}
const pieces: Piece[] = [];
const frames = new Map<string, Matrix4>();
(function visit(list: number[], parent: Matrix4, path: string) {
  for (const index of list) {
    const { name = "", children = [], matrix, translation, rotation, scale, mesh } = gltf.nodes[index];
    const local = matrix
      ? new Matrix4().fromArray(matrix)
      : new Matrix4().compose(
          new Vector3().fromArray(translation ?? [0, 0, 0]),
          new Quaternion().fromArray(rotation ?? [0, 0, 0, 1]),
          new Vector3().fromArray(scale ?? [1, 1, 1]),
        );
    const world = parent.clone().multiply(local);
    const full = `${path}/${name}`;
    if (name) frames.set(name, world);
    if (mesh !== undefined)
      for (const { attributes, indices, material } of gltf.meshes[mesh].primitives) {
        const surface = surfaceOf(material, name);
        if (surface === "none") continue;
        const p = numbers(attributes.POSITION);
        const n = numbers(attributes.NORMAL);
        const order = indices === undefined ? Array.from({ length: p.length / 3 }, (_, k) => k) : Array.from(numbers(indices));
        const toNormal = world.clone().invert().transpose();
        const v = new Vector3();
        pieces.push({
          name: full,
          surface,
          p: order.map(
            (k) =>
              v
                .fromArray(p, k * 3)
                .applyMatrix4(world)
                .toArray() as P3,
          ),
          n: order.map(
            (k) =>
              v
                .fromArray(n, k * 3)
                .transformDirection(toNormal)
                .toArray() as P3,
          ),
        });
      }
    visit(children, world, full);
  }
})(gltf.scenes[0].nodes, new Matrix4(), "");

// Into the frame of the game: front toward +x, right toward +z, tires on the ground, real length in meters.
const bounds = (list: Piece[]) => new Box3().setFromPoints(list.flatMap((q) => q.p.map((v) => new Vector3(...v))));
const middle = (surface: Surface) => {
  const list = pieces.filter((q) => q.surface === surface);
  return list.length ? bounds(list).getCenter(new Vector3()) : null;
};
const size = bounds(pieces).getSize(new Vector3());
const along = size.x > size.z ? "x" : "z";
const [head, tail] = [middle("headlight"), middle("taillight")];
const forward = head && tail ? Math.sign(head[along] - tail[along]) : 1;
const long = Math.max(size.x, size.z);
const unit = long > 3.2 && long < 5.6 ? 1 : 4.8 / long;
/** The concept car is wider than a street allows; its wheels keep their shape. */
const width = concept ? 0.92 : 1;
const turn = new Matrix4().makeRotationY(along === "z" ? (forward > 0 ? Math.PI / 2 : -Math.PI / 2) : forward > 0 ? 0 : Math.PI);
const box = bounds(pieces);
const center = box.getCenter(new Vector3());
const settle = turn
  .clone()
  .multiply(new Matrix4().makeScale(unit, unit, unit))
  .multiply(new Matrix4().makeTranslation(concept ? 0 : -center.x, concept ? 0 : -box.min.y, concept ? 0 : -center.z));
for (const q of pieces) {
  const v = new Vector3();
  q.p = q.p.map(
    (c) =>
      v
        .set(...c)
        .applyMatrix4(settle)
        .toArray() as P3,
  );
  q.n = q.n.map(
    (c) =>
      v
        .set(...c)
        .transformDirection(settle)
        .toArray() as P3,
  );
}
const inGame = (name: string) => settle.clone().multiply(frames.get(name) ?? new Matrix4());

// Four wheels: everything named like one, sorted by corner. The rear left one, which is not turned, serves for all.
const isWheel = (q: Piece) =>
  /wheel(?!s?.?arch)|rim|tire|tyre/i.test(q.name.replace(/InteriorSteering\w*/g, "")) || q.surface === "tire" || q.surface === "rim";
const wheels = pieces.filter(isWheel);
// A wheel is a tire and a rim, whatever its author named the metal.
for (const q of wheels) if (q.surface === "plastic" || q.surface === "paint" || q.surface === "metal") q.surface = "rim";
const corner = (front: boolean) => {
  const p: Vector3[] = [];
  for (const q of wheels.filter((w) => w.surface === "tire"))
    for (let k = 0; k < q.p.length; k += 3) {
      const [x, , z] = q.p[k];
      if (x > 0 === front && z < 0) p.push(...[0, 1, 2].map((c) => new Vector3(...q.p[k + c])));
    }
  return new Box3().setFromPoints(p);
};
const [frontBox, rearBox] = [corner(true), corner(false)];
const [frontHub, rearHub] = [frontBox.getCenter(new Vector3()), rearBox.getCenter(new Vector3())];
const radius = rearBox.getSize(new Vector3()).y / 2;
const rearTrack = Math.abs(rearHub.z);

class Part {
  p: P3[] = [];
  n: P3[] = [];
  k: number[] = [];
}
const parts: Record<string, Part> = {};
const into = (name: string) => {
  parts[name] ??= new Part();
  return parts[name];
};
const steeringFrame = concept ? inGame("InteriorSteeringCylinder") : null;
const pivot = steeringFrame ? new Vector3().setFromMatrixPosition(steeringFrame) : new Vector3();
for (const q of pieces) {
  if (wheels.includes(q)) {
    for (let k = 0; k < q.p.length; k += 3) {
      const [x, , z] = q.p[k];
      // Only the rear left corner; axles and what joins two wheels are hidden under the car.
      if (x > 0 || z > -0.4 || Math.hypot(x - rearHub.x, q.p[k][1] - rearHub.y) > radius * 1.1) continue;
      const part = into(/pad|caliper/i.test(q.name) || q.surface === "caliper" ? "caliper" : "wheel");
      for (let c = 0; c < 3; c++) {
        const [a, b, d] = q.p[k + c];
        const [e, f, g] = q.n[k + c];
        // Seen from the right side of the car, its center at zero.
        part.p.push([-(a - rearHub.x), b - rearHub.y, -(d - rearHub.z)]);
        part.n.push([-e, f, -g]);
        part.k.push(SURFACES.indexOf(q.surface as (typeof SURFACES)[number]));
      }
    }
    continue;
  }
  const steering = /InteriorSteeringCylinder/.test(q.name);
  const inside = concept && /\/Interior|Pedal/.test(q.name);
  const name =
    q.surface === "glass"
      ? "glass"
      : steering
        ? "steering"
        : inside
          ? /SteeringBase|DashColumn|Handle|Pedal/.test(q.name)
            ? "driver"
            : "cabin"
          : "body";
  const part = into(name);
  const offset = steering ? pivot : new Vector3();
  q.p.forEach(([x, y, z], k) => {
    part.p.push([x - offset.x, y - offset.y, (z - offset.z) * width]);
    const v = new Vector3(q.n[k][0], q.n[k][1], q.n[k][2] / width).normalize();
    part.n.push([v.x, v.y, v.z]);
    part.k.push(q.surface === "glass" ? 0 : SURFACES.indexOf(q.surface as (typeof SURFACES)[number]));
  });
}

/** Models drawn with hard edges everywhere look like paper: corners under 40 degrees become curves. */
function smooth(part: Part) {
  const key = (p: P3) => p.map((v) => Math.round(v * 2000)).join();
  const faces: Vector3[] = [];
  const around = new Map<string, number[]>();
  for (let k = 0; k < part.p.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map((i) => new Vector3(...part.p[k + i]));
    faces.push(b.sub(a).cross(c.sub(a)));
    for (let i = 0; i < 3; i++) {
      const q = `${key(part.p[k + i])}|${part.k[k]}`;
      around.set(q, [...(around.get(q) ?? []), k / 3]);
    }
  }
  const flat = faces.map((f) => f.clone().normalize());
  part.p.forEach((p, k) => {
    const own = flat[Math.floor(k / 3)];
    const sum = new Vector3();
    for (const f of around.get(`${key(p)}|${part.k[k]}`) ?? []) if (flat[f].dot(own) > 0.766) sum.add(faces[f]);
    // Some surfaces are drawn inside out: they keep the side their author chose.
    if (sum.lengthSq() === 0) return;
    sum.normalize();
    if (sum.dot(new Vector3(...part.n[k])) < 0) sum.negate();
    part.n[k] = [sum.x, sum.y, sum.z];
  });
}
if (!concept) for (const part of Object.values(parts)) smooth(part);

/** Share of open air around each point: rays through a grid of small cubes filled by the car itself. */
const CUBE = 0.045;
const REACH = 0.75;
const filled = new Set<number>();
const cube = (x: number, y: number, z: number) =>
  (Math.floor(x / CUBE) + 100) * 1e6 + (Math.floor(y / CUBE) + 100) * 1e3 + Math.floor(z / CUBE) + 100;
const solid = ["body", "cabin", "driver"].flatMap((n) => (parts[n] ? [parts[n]] : []));
for (const { p } of solid)
  for (let k = 0; k < p.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map((i) => new Vector3(...p[k + i]));
    const steps = Math.ceil(Math.max(a.distanceTo(b), a.distanceTo(c), b.distanceTo(c)) / (CUBE * 0.7)) || 1;
    for (let i = 0; i <= steps; i++)
      for (let j = 0; j <= steps - i; j++) {
        const [u, v] = [i / steps, j / steps];
        filled.add(cube(a.x + (b.x - a.x) * u + (c.x - a.x) * v, a.y + (b.y - a.y) * u + (c.y - a.y) * v, a.z + (b.z - a.z) * u + (c.z - a.z) * v));
      }
  }
const RAYS = Array.from({ length: 40 }, (_, k) => {
  const y = 1 - (2 * (k + 0.5)) / 40;
  const r = Math.sqrt(1 - y * y);
  return new Vector3(Math.cos(k * 2.39996) * r, y, Math.sin(k * 2.39996) * r);
});
function shade([x, y, z]: P3, [nx, ny, nz]: P3) {
  let [open, all] = [0, 0];
  for (const d of RAYS) {
    const weight = d.x * nx + d.y * ny + d.z * nz;
    if (weight <= 0.05) continue;
    all += weight;
    let free = 1;
    for (let t = CUBE * 1.9; t < REACH; t += CUBE) {
      const h = y + ny * CUBE + d.y * t;
      if (h > 0 && !filled.has(cube(x + nx * CUBE + d.x * t, h, z + nz * CUBE + d.z * t))) continue;
      free = Math.min(1, t / REACH) * 0.75;
      break;
    }
    open += weight * free;
  }
  return all ? open / all : 1;
}

const base64 = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64");
/** Largest gap allowed, in meters: up close, then on a phone. */
const GAPS: Record<string, [number, number]> = { body: [0.0007, 0.004], cabin: [0.0016, 0.006], wheel: [0.0014, 0.006], steering: [0.0009, 0.003] };
function pack(name: string, part: Part) {
  const seen = new Map<string, number>();
  const [P, A, K]: number[][] = [[], [], []];
  const corners = part.p.map((p, k) => {
    const key = [...p.map((v) => Math.round(v * 4000)), ...part.n[k].map((v) => Math.round(v * 60)), part.k[k]].join();
    const known = seen.get(key);
    if (known !== undefined) return known;
    seen.set(key, K.length);
    P.push(...p);
    A.push(...part.n[k]);
    K.push(part.k[k]);
    return K.length - 1;
  });
  const [near, far] = GAPS[name] ?? [0.002, 0.008];
  // One surface at a time: a border between two materials never moves.
  const byKind = [...new Set(K)].map((kind) => Uint32Array.from(corners.filter((_, k) => part.k[k] === kind)));
  const simplify = (from: Uint32Array, error: number) =>
    from.length < 60
      ? from
      : S.simplifyWithAttributes(from, Float32Array.from(P), 3, Float32Array.from(A), 3, [0.004, 0.004, 0.004], null, 0, error, ["ErrorAbsolute"])[0];
  const fine = byKind.map((l) => simplify(l, near));
  const light = fine.map((l) => simplify(l, far));
  const [nearList, farList] = [fine, light].map((l) => l.flatMap((q) => Array.from(q)));
  const [map, used] = E.reorderMesh(Uint32Array.from([...nearList, ...farList]), true, true);
  const order = new Uint32Array(used);
  for (let i = 0; i < map.length; i++) if (map[i] !== 0xffffffff) order[map[i]] = i;
  let e = 0;
  for (const i of order) for (let q = 0; q < 3; q++) e = Math.max(e, Math.abs(P[i * 3 + q]));
  const take = (a: number[], scale: number) => Array.from(order).flatMap((i) => a.slice(i * 3, i * 3 + 3).map((v) => Math.round(v * scale)));
  const index = (l: number[]) => {
    const renumbered = l.map((i) => map[i]);
    return used > 65535 ? Uint32Array.from(renumbered) : Uint16Array.from(renumbered);
  };
  const shaded = solid.includes(part);
  const kinds = Array.from(order).flatMap((i) => [
    K[i],
    Math.round(255 * (shaded ? shade(P.slice(i * 3, i * 3 + 3) as P3, A.slice(i * 3, i * 3 + 3) as P3) : 1)),
  ]);
  console.log(`${name}: ${used} vertices, ${nearList.length / 3} triangles, ${farList.length / 3} on a phone`);
  return {
    e,
    g: used > 65535,
    p: base64(Int16Array.from(take(P, 32767 / e))),
    n: base64(Int8Array.from(take(A, 127))),
    k: base64(Uint8Array.from(kinds)),
    i: base64(index(nearList)),
    i2: base64(index(farList)),
  };
}

/** Middle of a lamp on the right side of the car, or a usual place. */
function lampAt(surface: "headlight" | "taillight", usual: P3): P3 {
  const kind = SURFACES.indexOf(surface);
  const p = (parts.body?.p ?? []).filter((v, k) => parts.body.k[k] === kind && v[2] > 0.3).map((v) => new Vector3(...v));
  return p.length ? (new Box3().setFromPoints(p).getCenter(new Vector3()).toArray() as P3) : usual;
}
/** Driver's eye: ahead of the middle of the car, height, distance to the left. It follows the windshield. */
function eye(): P3 {
  if (concept) return [0.36, 0.995, 0]; // its driver sits in the middle
  const shield = (parts.glass?.p ?? []).filter(([x, , z]) => x > -0.2 && Math.abs(z) < 0.5);
  const low = shield.reduce((a, b) => (b[1] < a[1] ? b : a));
  const high = shield.reduce((a, b) => (b[1] > a[1] ? b : a));
  return [high[0] - 0.33, low[1] + 0.145, rearTrack * 0.46];
}
const round = (l: number[]) => l.map((v) => Math.round(v * 1e4) / 1e4);
const write = (name: string, file: object) => {
  mkdirSync("public/models/cars", { recursive: true });
  const text = JSON.stringify(file);
  writeFileSync(`public/models/cars/${name}.json`, text);
  console.log(`public/models/cars/${name}.json, ${(text.length / 1e6).toFixed(2)} MB`);
};
const packed = (names: string[]) => Object.fromEntries(names.flatMap((n) => (parts[n] ? [[n, pack(n, parts[n])]] : [])));
const whole = bounds([{ name: "", surface: "paint", p: [...(parts.body?.p ?? []), ...(parts.glass?.p ?? [])], n: [] }]);
write(id, {
  size: round([whole.max.x - whole.min.x, whole.max.y]),
  wheels: { front: round([frontHub.x, radius, Math.abs(rearHub.z) * width]), rear: round([rearHub.x, radius, Math.abs(rearHub.z) * width]) },
  eye: round(eye()),
  lamps: { front: round(lampAt("headlight", [2.1, 0.7, 0.65])), rear: round(lampAt("taillight", [-2.1, 0.9, 0.6])) },
  parts: packed(["body", "glass", "wheel", "caliper"]),
});
if (steeringFrame)
  write("cabin", {
    steering: { at: round([pivot.x, pivot.y, pivot.z * width]), axis: round(new Vector3(0, 1, 0).transformDirection(steeringFrame).toArray()) },
    parts: packed(["cabin", "driver", "steering"]),
  });
