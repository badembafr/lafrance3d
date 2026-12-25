import * as THREE from "three";
import type { Zone } from "../../data/zone.ts";
import { applyLighting } from "../../rendering/atmosphere.ts";
import type { Frame, V2 } from "../../shared/coordinates.ts";
import { d2 } from "../../shared/geometry.ts";
import { box, cylinder, drawing, type Pose, parts, repeat } from "../helpers3d.ts";
import { Line } from "../street/network.ts";

type Height = (x: number, z: number) => number;
/** Tracks closer than this belong to the same railway land, in meters. */
const REACH = 3.4;
const GAP = 4;
/** Top of the ballast and of the rails above the ground. */
const BALLAST = 0.2;
const RAIL = 0.36;
const GAUGE = 1.435;
const FENCE = 2;
/** Trains: cars, length of a car, speed in m/s, and seconds between two of them. */
const TRAIN = { cars: 6, length: 25.5, speed: 21, pause: 24 };

const isTrack = (o: Zone["osm"][number]) => o.tags.railway === "rail" && o.pts.length > 1;

/** Land taken by a railway, known meter by meter: nobody walks, drives or parks there. */
export class RailwayLand {
  private readonly cells = new Set<string>();

  constructor(zone: Pick<Zone, "osm">, limits: Frame) {
    const near = (r: number) => {
      const set = new Set<string>();
      for (const o of zone.osm)
        if (isTrack(o))
          for (const [x, z] of new Line(o.pts).p) {
            if (x < limits.x0 - 9 || x > limits.x1 + 9 || z < limits.z0 - 9 || z > limits.z1 + 9) continue;
            for (let i = Math.floor(x - r); i <= x + r; i++)
              for (let j = Math.floor(z - r); j <= z + r; j++) if (Math.hypot(i + 0.5 - x, j + 0.5 - z) < r) set.add(`${i},${j}`);
          }
      return set;
    };
    // The strips between two tracks belong to the railway too: widen, then shrink back.
    const wide = near(REACH + GAP);
    const inner = (i: number, j: number) =>
      [0, 1, 2, 3, 4, 5, 6, 7].every((k) =>
        wide.has(`${i + Math.round(Math.cos((k * Math.PI) / 4) * GAP)},${j + Math.round(Math.sin((k * Math.PI) / 4) * GAP)}`),
      );
    for (const c of wide) {
      const [i, j] = c.split(",").map(Number);
      if (inner(i, j)) this.cells.add(c);
    }
  }

  get exists() {
    return this.cells.size > 0;
  }

  has(x: number, z: number) {
    return this.cells.has(`${Math.floor(x)},${Math.floor(z)}`);
  }

  /** Share of a path that lies on railway land. */
  share(pts: V2[]) {
    if (!this.exists || pts.length < 2) return 0;
    const { p } = new Line(pts);
    return p.filter(([x, z]) => this.has(x, z)).length / p.length;
  }

  /** Its outline, as straight pieces of a few meters. */
  fence({ x0, z0, x1, z1 }: Frame): [V2, V2][] {
    const pieces: [V2, V2][] = [];
    const run = (along: (k: number) => [V2, V2], from: number, to: number, open: (k: number) => boolean) => {
      for (let k = from; k <= to; k++) {
        if (!open(k)) continue;
        const start = k;
        while (k < to && open(k + 1)) k++;
        pieces.push([along(start)[0], along(k)[1]]);
      }
    };
    const inside = (i: number, j: number) => this.cells.has(`${i},${j}`);
    for (let j = Math.ceil(z0); j <= z1; j++)
      run(
        (i) => [
          [i, j],
          [i + 1, j],
        ],
        Math.ceil(x0),
        Math.floor(x1),
        (i) => inside(i, j - 1) !== inside(i, j),
      );
    for (let i = Math.ceil(x0); i <= x1; i++)
      run(
        (j) => [
          [i, j],
          [i, j + 1],
        ],
        Math.ceil(z0),
        Math.floor(z1),
        (j) => inside(i - 1, j) !== inside(i, j),
      );
    return smoothed(pieces);
  }
}

/** Chains the little steps of a grid outline, then keeps one point every few meters: a fence runs straight. */
function smoothed(pieces: [V2, V2][]): [V2, V2][] {
  const ends = new Map<string, V2[]>();
  const add = (a: V2, b: V2) => void ends.set(String(a), [...(ends.get(String(a)) ?? []), b]);
  for (const [a, b] of pieces) {
    add(a, b);
    add(b, a);
  }
  const result: [V2, V2][] = [];
  const take = (a: V2, b: V2) => {
    ends.set(
      String(a),
      ends.get(String(a))!.filter((p) => String(p) !== String(b)),
    );
    ends.set(
      String(b),
      ends.get(String(b))!.filter((p) => String(p) !== String(a)),
    );
  };
  const starts = [...ends].sort(([, a], [, b]) => a.length - b.length).map(([k]) => k.split(",").map(Number) as V2);
  for (const start of starts)
    while (ends.get(String(start))!.length) {
      const chain = [start];
      for (let p = start; ends.get(String(p))!.length; ) {
        const q = ends.get(String(p))![0];
        take(p, q);
        chain.push(q);
        p = q;
      }
      let last = chain[0];
      for (const [i, p] of chain.entries())
        if (d2(last, p) > 6 || i === chain.length - 1) {
          if (d2(last, p) > 0.5) result.push([last, p]);
          last = p;
        }
    }
  return result;
}

export interface Railway {
  group: THREE.Group;
  /** Fences that stop the player. */
  walls: [V2, V2][];
  advance: (dt: number) => void;
}

/** Tracks on their ballast, catenary, fences, and trains that go by. Tracks: OpenStreetMap; livery and timetable: made up. */
export function buildRailway(zone: Zone, land: RailwayLand, ground: Height, limits: Frame): Railway {
  const group = new THREE.Group();
  if (!land.exists) return { group, walls: [], advance: () => {} };
  const within = ([x, z]: V2) => x > limits.x0 + 3 && x < limits.x1 - 3 && z > limits.z0 + 3 && z < limits.z1 - 3;
  const lines = joined(zone.osm.filter(isTrack).map((o) => o.pts))
    .map((pts) => {
      const { p } = new Line(pts);
      const from = p.findIndex(within);
      const to = p.findLastIndex(within);
      return from >= 0 && to - from > 20 ? new Line(p.slice(from, to + 1)) : null;
    })
    .filter((l): l is Line => l !== null);
  // The laser saw the ground between the rails: evened out, it carries the track.
  const levels = lines.map((line) => {
    const raw = line.p.map((p) => ground(...p));
    return raw.map((_, i) => {
      const near = raw.slice(Math.max(0, i - 12), i + 13).sort((a, b) => a - b);
      return near[near.length >> 1];
    });
  });

  // Ballast and sleepers: one drawn strip, so that kilometers of track cost a single call.
  const track = drawing(3.6, 2.4, 110, (c, W, H) => {
    c.fillStyle = "#6f6860";
    c.fillRect(0, 0, W, H);
    for (let i = 0; i < 5200; i++) {
      const v = 70 + ((i * 7919) % 97);
      c.fillStyle = `rgb(${v + 14},${v + 6},${v - 4})`;
      const s = 2 + (i % 4);
      c.fillRect((i * 104729) % W, (i * 15485863) % H, s, s);
    }
    for (let k = 0; k < 4; k++) {
      c.fillStyle = "#a9a49a";
      c.fillRect(W * 0.16, ((k + 0.28) * H) / 4, W * 0.68, H * 0.11);
      c.fillStyle = "rgb(40 34 28 / 0.35)";
      c.fillRect(W * 0.16, ((k + 0.28) * H) / 4 + H * 0.1, W * 0.68, H * 0.02);
    }
  });
  track.wrapS = track.wrapT = THREE.RepeatWrapping;
  const strip = (sections: [number, number, number][], step: number) => {
    const pos: number[] = [];
    const uv: number[] = [];
    const id: number[] = [];
    lines.forEach((line, n) => {
      for (let i = 0; ; i = Math.min(line.L, i + step)) {
        const q = line.en(Math.min(i, line.L - 0.001));
        const y = levels[n][Math.min(levels[n].length - 1, Math.round(i))] + n * 0.003;
        const o = pos.length / 3;
        for (const [w, h, u] of sections) {
          pos.push(q.x - Math.sin(q.heading) * w, y + h, q.z + Math.cos(q.heading) * w);
          uv.push(u, i / 2.4);
        }
        if (i)
          for (let k = 0; k + 1 < sections.length; k++)
            id.push(o + k - sections.length, o + k + 1, o + k, o + k - sections.length, o + k + 1 - sections.length, o + k + 1);
        if (i >= line.L) break;
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(id);
    g.computeVertexNormals();
    return g;
  };
  const add = (g: THREE.BufferGeometry, m: THREE.Material, name: string) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.name = name;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  const stone = applyLighting(new THREE.MeshStandardMaterial({ map: track, roughness: 0.96, side: THREE.DoubleSide }));
  add(strip([[2.3, -0.25, -0.14], [1.8, BALLAST, 0], [-1.8, BALLAST, 1], [-2.3, -0.25, 1.14]], 4), stone, "ballast"); // biome-ignore format: a cross-section
  const steel = applyLighting(new THREE.MeshStandardMaterial({ color: 0x8b857d, roughness: 0.34, metalness: 0.85, side: THREE.DoubleSide }));
  for (const side of [-1, 1]) {
    const m = (side * GAUGE) / 2;
    add(strip([[m + 0.035, BALLAST, 0], [m + 0.035, RAIL, 0], [m - 0.035, RAIL, 0], [m - 0.035, BALLAST, 0]], 4), steel, "rail"); // biome-ignore format: a cross-section
  }

  // Catenary: a mast every fifty meters beside each track that has room for it, and its wires.
  const masts: Pose[] = [];
  const wires: number[] = [];
  lines.forEach((line, n) => {
    const y = (s: number) => levels[n][Math.min(levels[n].length - 1, Math.round(s))];
    for (let s = 8; s < line.L; s += 50) {
      const q = line.en(s);
      for (const side of [1, -1]) {
        const p: V2 = [q.x - Math.sin(q.heading) * 2.9 * side, q.z + Math.cos(q.heading) * 2.9 * side];
        if (lines.some((o, k) => k !== n && o.chainage(p).d < 2.2) || masts.some((m) => d2([m.x, m.z], p) < 20)) continue;
        masts.push({ x: p[0], y: y(s), z: p[1], heading: q.heading - (Math.PI / 2) * side });
        break;
      }
      const e = line.en(Math.min(line.L - 0.01, s + 50));
      for (const h of [5.6, 6.9]) wires.push(q.x, y(s) + h, q.z, e.x, y(Math.min(line.L, s + 50)) + h, e.z);
    }
  });
  const painted = applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.4 }));
  const mast = parts([
    [box(0.24, 7.6, 0.2, 0, 3.8, 0), 0x7d837f],
    [box(3.1, 0.07, 0.07, 1.5, 6.9, 0), 0x6d736f],
    [box(2.7, 0.05, 0.05, 1.4, 5.7, 0), 0x6d736f],
    [cylinder(0.05, 0.05, 0.3, 0.3, 5.6, 0), 0x3b2a24],
  ]);
  if (masts.length) group.add(repeat(mast, painted, masts));
  const cable = new THREE.BufferGeometry();
  cable.setAttribute("position", new THREE.Float32BufferAttribute(wires, 3));
  group.add(new THREE.LineSegments(cable, new THREE.LineBasicMaterial({ color: 0x24272a, transparent: true, opacity: 0.7 })));

  // Fence: welded mesh between posts. In the detailed district only: farther away, nobody would see it.
  const walls = land.fence(zone.frame);
  const mesh = drawing(0.4, 0.4, 160, (c, W, H) => {
    c.clearRect(0, 0, W, H);
    c.strokeStyle = "#4d6a5a";
    c.lineWidth = 3;
    for (let k = 0; k < 8; k++) c.strokeRect((k * W) / 8, -2, W, H + 4);
    c.lineWidth = 5;
    for (let k = 0; k < 2; k++) c.strokeRect(-4, (k * H) / 2, W + 8, H);
  });
  mesh.wrapS = mesh.wrapT = THREE.RepeatWrapping;
  const pos: number[] = [];
  const uv: number[] = [];
  const posts: Pose[] = [];
  for (const [a, b] of walls) {
    const [ya, yb] = [ground(...a), ground(...b)];
    const L = d2(a, b) / 0.4;
    pos.push(a[0], ya, a[1], b[0], yb, b[1], b[0], yb + FENCE, b[1], a[0], ya, a[1], b[0], yb + FENCE, b[1], a[0], ya + FENCE, a[1]);
    uv.push(0, 0, L, 0, L, 5, 0, 0, L, 5, 0, 5);
    posts.push({ x: a[0], y: ya, z: a[1] });
  }
  if (walls.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    add(g, applyLighting(new THREE.MeshStandardMaterial({ map: mesh, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.6 })), "railway-fence");
    group.add(
      repeat(
        box(0.06, FENCE + 0.08, 0.06, 0, FENCE / 2, 0),
        applyLighting(new THREE.MeshStandardMaterial({ color: 0x466253, roughness: 0.6 })),
        posts,
      ),
    );
  }

  // Trains on the two longest tracks, in opposite directions.
  const longest = lines.map((line, n) => ({ line, n })).sort((a, b) => b.line.L - a.line.L);
  const runs = longest.slice(0, 2).filter(({ line }) => line.L > 250);
  const trains = runs.map(({ line, n }, k) => {
    const cars = trainCars();
    group.add(cars);
    return { line, level: levels[n], cars, way: k ? -1 : 1, s: k * line.L * 0.5, pause: 0 };
  });
  const matrix = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const spot = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const none = new THREE.Vector3(0, 0, 0);
  const long = TRAIN.cars * TRAIN.length;
  return {
    group,
    walls,
    advance: (dt) => {
      for (const t of trains) {
        t.pause -= dt;
        t.cars.visible = t.pause <= 0;
        if (t.pause > 0) continue;
        t.s += TRAIN.speed * dt;
        if (t.s > t.line.L + long) {
          t.s = 0;
          t.pause = TRAIN.pause;
        }
        for (let k = 0; k < TRAIN.cars; k++) {
          const d = t.s - (k + 0.5) * TRAIN.length;
          const here = d > 13 && d < t.line.L - 13;
          const q = t.line.en(Math.max(0, t.way > 0 ? d : t.line.L - d));
          const y = t.level[Math.max(0, Math.min(t.level.length - 1, Math.round(t.way > 0 ? d : t.line.L - d)))];
          const end = k === 0 ? 0 : k === TRAIN.cars - 1 ? Math.PI : 0;
          turn.setFromAxisAngle(up, -q.heading + (t.way > 0 ? 0 : Math.PI) + end);
          t.cars.setMatrixAt(k, matrix.compose(spot.set(q.x, (y ?? 0) + RAIL, q.z), turn, here ? one : none));
        }
        t.cars.instanceMatrix.needsUpdate = true;
      }
    },
  };
}

/** Pieces of the same track, end to end. */
function joined(pieces: V2[][]) {
  let list = pieces.map((p) => p.slice());
  for (let again = true; again; ) {
    again = false;
    for (let i = 0; i < list.length && !again; i++)
      for (let j = 0; j < list.length && !again; j++) {
        if (i === j) continue;
        const end = list[i][list[i].length - 1];
        const other = d2(end, list[j][0]) < 0.3 ? list[j] : d2(end, list[j][list[j].length - 1]) < 0.3 ? list[j].slice().reverse() : null;
        if (!other) continue;
        const whole = [...list[i], ...other.slice(1)];
        list = list.filter((_, k) => k !== i && k !== j);
        list.push(whole);
        again = true;
      }
  }
  return list;
}

/** Suburban train, white and blue, without any real livery: one mesh drawn once per car. */
function trainCars() {
  const side = drawing(TRAIN.length, 3.4, 40, (c, W, H) => {
    c.fillStyle = "#e7e9ea";
    c.fillRect(0, 0, W, H);
    c.fillStyle = "#1d3f6e";
    c.fillRect(0, H * 0.72, W, H * 0.28);
    c.fillStyle = "#d9782d";
    c.fillRect(0, H * 0.7, W, H * 0.025);
    c.fillStyle = "#14191e";
    c.fillRect(W * 0.03, H * 0.24, W * 0.94, H * 0.3);
    for (let k = 0; k < 3; k++) {
      const x = W * (0.2 + k * 0.3);
      c.fillStyle = "#c9ccce";
      c.fillRect(x - W * 0.028, H * 0.16, W * 0.056, H * 0.78);
      c.fillStyle = "#11161b";
      for (const s of [-1, 1]) c.fillRect(x + s * W * 0.013 - W * 0.01, H * 0.22, W * 0.02, H * 0.42);
    }
  });
  const uvOf = (g: THREE.BufferGeometry, u0: number, u1: number, v0: number, v1: number) => {
    const uv = g.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + (u1 - u0) * uv.getX(k), v0 + (v1 - v0) * uv.getY(k));
    return g;
  };
  const L = TRAIN.length - 0.7;
  const white = [0.02, 0.05, 0.9, 0.97] as const;
  const faces = [
    uvOf(new THREE.PlaneGeometry(L, 3.1).translate(0, 2.05, 1.42), 0, 1, 0, 1),
    uvOf(new THREE.PlaneGeometry(L, 3.1).rotateY(Math.PI).translate(0, 2.05, -1.42), 0, 1, 0, 1),
    uvOf(new THREE.PlaneGeometry(L, 2.86).rotateX(-Math.PI / 2).translate(0, 3.6, 0), ...white),
    uvOf(new THREE.PlaneGeometry(2.84, 1.35).rotateY(Math.PI / 2).translate(L / 2, 1.17, 0), 0.4, 0.45, 0.02, 0.25),
    uvOf(new THREE.PlaneGeometry(2.84, 1.8).rotateY(Math.PI / 2).translate(L / 2, 2.72, 0), 0.1, 0.12, 0.5, 0.7),
    uvOf(new THREE.PlaneGeometry(2.84, 3.1).rotateY(-Math.PI / 2).translate(-L / 2, 2.05, 0), 0.1, 0.12, 0.5, 0.7),
    uvOf(new THREE.BoxGeometry(L - 3, 0.55, 2.3).translate(0, 0.35, 0), 0.1, 0.12, 0.5, 0.7),
  ].map((g) => (g.index ? g.toNonIndexed() : g));
  const g = new THREE.BufferGeometry();
  for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2]] as const) // biome-ignore format: three short pairs
    g.setAttribute(
      name,
      new THREE.Float32BufferAttribute(
        faces.flatMap((f) => [...f.attributes[name].array]),
        size,
      ),
    );
  const cars = new THREE.InstancedMesh(g, applyLighting(new THREE.MeshStandardMaterial({ map: side, roughness: 0.32, metalness: 0.25 })), TRAIN.cars);
  cars.name = "train";
  cars.castShadow = cars.receiveShadow = true;
  cars.frustumCulled = false;
  return cars;
}
