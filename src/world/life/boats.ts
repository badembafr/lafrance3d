import * as THREE from "three";
import { applyLighting } from "../../rendering/atmosphere.ts";
import { clamp } from "../../shared/geometry.ts";
import { rand } from "../../shared/random.ts";
import { box, cylinder, parts } from "../helpers3d.ts";
import { churn, foamMaterial, wake } from "../nature/foam.ts";

type Part = [THREE.BufferGeometry, number];
type V3 = [number, number, number];

/** A boat as it is drawn: the water line at height zero, the middle of the hull at the origin, the bow toward +x. */
export interface BoatModel {
  group: THREE.Group;
  /** What it leaves on the water: flat, whatever the hull does. */
  foam: THREE.Group;
  /** Turns the helm and stirs the water. `turn`: from -1 to 1; `throttle`: from -1 to 1; `v`: speed along the hull; `time` in seconds. */
  animate: (turn: number, throttle: number, v: number, time: number) => void;
}

const painted = (o: THREE.MeshStandardMaterialParameters = {}) =>
  applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide, ...o }), { mobile: true });
const solid = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
};
/** Quads with one color each. */
function skin() {
  const pos: number[] = [];
  const colors: number[] = [];
  const color = new THREE.Color();
  return {
    quad: (a: V3, b: V3, c: V3, d: V3, tint: number) => {
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      color.set(tint);
      for (let i = 0; i < 6; i++) colors.push(color.r, color.g, color.b);
    },
    geometry: () => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      g.computeVertexNormals();
      return g;
    },
  };
}
/** Water stirred by the propeller, and the streaks that open behind. */
function stirred(stern: number, wash: number, long: number, wide: number) {
  const foam = new THREE.Group();
  const boil = new THREE.Mesh(churn(7), foamMaterial());
  boil.position.set(stern - wash * 0.7, 0.035, 0);
  const trail = new THREE.Mesh(wake(stern, long, wide), foamMaterial());
  trail.position.y = 0.03;
  foam.add(boil, trail);
  const stir = (throttle: number, v: number, time: number) => {
    const strong = Math.abs(throttle);
    boil.visible = strong > 0.04;
    boil.scale.set(wash * (1 + 0.12 * Math.sin(time * 9)), 1, wash * (0.72 + 0.1 * Math.sin(time * 7.3 + 1)));
    boil.rotation.y = Math.floor(time * 9) * 2.4;
    (boil.material as THREE.Material).opacity = clamp(strong * 0.9, 0, 0.8);
    trail.visible = Math.abs(v) > 0.4;
    trail.scale.set(0.45 + Math.abs(v) * 0.13, 1, 0.8 + Math.abs(v) * 0.05);
    (trail.material as THREE.Material).opacity = clamp((Math.abs(v) - 0.4) * 0.16, 0, 0.6);
  };
  return { foam, stir };
}

/** Sizes of the small boat: length, half width, floor above the water, and the bench at the stern where one steers. */
export const SKIFF = { length: 4.8, half: 0.95, floor: 0.06, bench: 0.4, seat: [-1.5, 0.34] as const, tiller: 0.62 };

/** Small open boat of painted wood: a rounded bow that rises, three benches, fenders, a lifebuoy, and an outboard steered by its tiller. */
export function skiff(): BoatModel {
  const group = new THREE.Group();
  const [L, w] = [SKIFF.length / 2, SKIFF.half];
  const N = 22;
  /** Along the hull, from the stern, 0, to the bow, 1: half width at the top and at the bottom, and height of the edge. */
  const at = (t: number) => {
    const bow = Math.max(0, (t - 0.5) / 0.5);
    const top = w * (0.88 + 0.12 * Math.sin(Math.min(1, t / 0.5) * Math.PI * 0.5)) * Math.sqrt(Math.max(0, 1 - bow ** 2.6));
    return {
      x: -L + t * SKIFF.length,
      top,
      low: top * (0.74 - 0.3 * bow),
      edge: 0.43 + 0.05 * (1 - t) ** 2 + 0.26 * bow ** 2,
      keel: -0.3 + 0.2 * bow ** 3,
    };
  };
  const s = skin();
  const inside = skin();
  for (let i = 0; i < N; i++) {
    const [a, b] = [at(i / N), at((i + 1) / N)];
    for (const k of [1, -1]) {
      const line = (p: ReturnType<typeof at>, wide: number, y: number): V3 => [p.x, y, wide * k];
      const strip = (f: (p: ReturnType<typeof at>) => V3, g: (p: ReturnType<typeof at>) => V3, tint: number, on = s) =>
        on.quad(f(a), f(b), g(b), g(a), tint);
      strip(
        (p) => line(p, p.low * 0.35, p.keel),
        (p) => line(p, p.low, p.keel + 0.1),
        0x24303a,
      );
      strip(
        (p) => line(p, p.low, p.keel + 0.1),
        (p) => line(p, p.top * 0.95, 0.06),
        0x24303a,
      );
      strip(
        (p) => line(p, p.top * 0.95, 0.06),
        (p) => line(p, p.top, p.edge - 0.12),
        0xe7e3d6,
      );
      strip(
        (p) => line(p, p.top + 0.012, p.edge - 0.12),
        (p) => line(p, p.top + 0.03, p.edge),
        0x2a5a7c,
      );
      // Gunwale, then the inside down to the floor.
      strip(
        (p) => line(p, p.top + 0.03, p.edge),
        (p) => line(p, Math.max(0, p.top - 0.07), p.edge + 0.012),
        0x8a5a34,
      );
      strip(
        (p) => line(p, Math.max(0, p.top - 0.07), p.edge + 0.012),
        (p) => line(p, Math.max(0, p.top * 0.9 - 0.08), SKIFF.floor),
        0xcfc8b6,
        inside,
      );
      strip(
        (p) => line(p, Math.max(0, p.top * 0.9 - 0.08), SKIFF.floor),
        (p) => [p.x, SKIFF.floor, 0],
        0x967149,
        inside,
      );
    }
  }
  // Flat stern, with a pad for the motor.
  const o = at(0);
  s.quad([-L, o.keel, -o.low * 0.35], [-L, o.keel, o.low * 0.35], [-L, 0.06, o.top * 0.95], [-L, 0.06, -o.top * 0.95], 0x24303a);
  s.quad([-L, 0.06, -o.top * 0.95], [-L, 0.06, o.top * 0.95], [-L, o.edge, o.top], [-L, o.edge, -o.top], 0xe7e3d6);
  inside.quad(
    [-L + 0.07, SKIFF.floor, -o.top * 0.8],
    [-L + 0.07, SKIFF.floor, o.top * 0.8],
    [-L + 0.07, o.edge, o.top - 0.07],
    [-L + 0.07, o.edge, 0.07 - o.top],
    0xcfc8b6,
  );
  s.quad([-L, o.edge, -o.top], [-L, o.edge, o.top], [-L + 0.07, o.edge, o.top - 0.07], [-L + 0.07, o.edge, 0.07 - o.top], 0x8a5a34);
  const lining = solid(inside.geometry(), painted({ roughness: 0.75 }));
  lining.castShadow = false;
  group.add(solid(s.geometry(), painted()), lining);

  const wood = 0x8a5a34;
  const fittings: Part[] = [];
  for (const [x, wide] of [
    [-1.55, 1.6],
    [0.1, 1.68],
    [1.35, 1.3],
  ])
    fittings.push(
      [box(0.34, 0.045, wide, x, SKIFF.bench, 0), wood],
      [box(0.05, SKIFF.bench - SKIFF.floor, wide * 0.8, x, (SKIFF.bench + SKIFF.floor) / 2, 0), 0xcfc8b6],
    );
  for (const x of [-1.9, 1.75])
    for (const k of [-1, 1]) fittings.push([box(0.16, 0.05, 0.04, x, 0.5 + (x > 0 ? 0.08 : 0), k * (x > 0 ? 0.62 : 0.8)), 0xb9bdbb]);
  // Fenders hanging outside, a coiled rope, a lifebuoy on the front bench.
  for (const [x, k] of [
    [-1.1, 1],
    [0.75, 1],
    [-1.1, -1],
    [0.75, -1],
  ])
    fittings.push(
      [new THREE.CapsuleGeometry(0.075, 0.26, 4, 10).translate(x, 0.2, k * 1.03), 0xf1efe8],
      [cylinder(0.008, 0.008, 0.16, x, 0.36, k * 1.01, 5), 0x3a3a38],
    );
  for (const r of [0.15, 0.11]) fittings.push([new THREE.TorusGeometry(r, 0.022, 6, 18).rotateX(Math.PI / 2).translate(1.86, 0.33, 0), 0xc8b890]);
  for (let k = 0; k < 8; k++)
    fittings.push([
      new THREE.TorusGeometry(0.24, 0.055, 8, 6, Math.PI / 4)
        .rotateZ((k * Math.PI) / 4)
        .rotateX(Math.PI / 2)
        .translate(1.35, SKIFF.bench + 0.075, 0),
      k % 2 ? 0xe9e6dc : 0xc8452e,
    ]);
  fittings.push([box(0.3, 0.2, 0.42, -2.02, SKIFF.floor + 0.12, -0.42), 0xb5382a]);
  group.add(solid(parts(fittings), painted({ roughness: 0.6 })));

  // Outboard: it turns as a whole around its bracket, with its tiller.
  const outboard = new THREE.Group();
  outboard.position.set(-L - 0.1, 0, 0);
  const motor = 0x23272b;
  const cowl = new THREE.CapsuleGeometry(0.17, 0.2, 6, 14).scale(1.12, 1, 0.92).translate(-0.06, 0.82, 0);
  outboard.add(
    solid(
      parts([
        [cowl, motor],
        [box(0.4, 0.035, 0.325, -0.06, 0.7, 0), 0xd4d6d4],
        [box(0.16, 0.7, 0.11, -0.05, 0.3, 0), motor],
        [box(0.3, 0.03, 0.24, -0.1, -0.08, 0), motor],
        [box(0.12, 0.3, 0.16, 0.1, 0.42, 0), 0x4c5257],
        [new THREE.CylinderGeometry(0.02, 0.022, 0.44, 8).rotateZ(Math.PI / 2).translate(0.32, SKIFF.tiller, 0), motor],
        [new THREE.CylinderGeometry(0.03, 0.03, 0.16, 10).rotateZ(Math.PI / 2).translate(0.6, SKIFF.tiller, 0), 0x0e0f10],
      ]),
      painted({ roughness: 0.4, metalness: 0.2 }),
    ),
  );
  group.add(outboard);
  const { foam, stir } = stirred(-L - 0.2, 0.85, 9, 1.1);
  return {
    group,
    foam,
    animate: (turn, throttle, v, time) => {
      outboard.rotation.y = turn * 0.55;
      // The motor shakes a little, more when it works.
      outboard.position.y = Math.sin(time * 71) * 0.0025 * (0.4 + Math.abs(throttle));
      stir(throttle, v, time);
    },
  };
}

/** Barge: height of its deck and of the floor of its wheelhouse over the water; from its stern, the pilot and the wheel; radius of the wheel. */
export const BARGE = { deck: 1.05, floor: 2.27, pilot: 8.87, helm: 9.35, wheel: 0.46 };

/** Motor barge loaded with sand. Length, width, holds and colors read on the aerial photo; the rest is assumed, without a name or registration. */
export function barge(L: number, width: number): BoatModel {
  const group = new THREE.Group();
  /** Everything is measured from the stern, then centered. */
  const hold = new THREE.Group();
  hold.position.x = -L / 2;
  group.add(hold);
  const W = width / 2;
  const half = (t: number) =>
    t < 0.06 ? W * Math.sqrt(1 - ((0.06 - t) / 0.06) ** 2 * 0.72) : t > 0.915 ? W * Math.sqrt(Math.max(0.0004, 1 - ((t - 0.915) / 0.085) ** 2)) : W;
  const sheer = (t: number) => 1.02 + 0.55 * Math.max(0, (t - 0.86) / 0.14) ** 2 + 0.28 * Math.max(0, (0.09 - t) / 0.09) ** 2;
  const N = 44;
  const stride = (i: number) => (i < 34 ? (i / 34) * 0.915 : 0.915 + 0.085 * Math.sin(((i - 34) / 10) * Math.PI * 0.5));
  const s = skin();
  for (let i = 0; i < N; i++) {
    const [t0, t1] = [stride(i), stride(i + 1)];
    const [x0, x1] = [t0 * L, t1 * L];
    const [a, b] = [half(t0), half(t1)];
    const [h0, h1] = [sheer(t0), sheer(t1)];
    for (const k of [1, -1]) {
      const p = (x: number, y: number, z: number): V3 => [x, y, z * k];
      const q = (A: V3, B: V3, D: V3, E: V3, tint: number) => (k > 0 ? s.quad(A, B, D, E, tint) : s.quad(B, A, E, D, tint));
      q(p(x0, -0.7, a * 0.94), p(x1, -0.7, b * 0.94), p(x1, 0.28, b), p(x0, 0.28, a), 0x2b2522);
      q(p(x0, 0.28, a), p(x1, 0.28, b), p(x1, h1 - 0.12, b), p(x0, h0 - 0.12, a), 0x6e302a);
      q(
        p(x0, h0 - 0.12, a + 0.05),
        p(x1, h1 - 0.12, b + 0.05),
        p(x1, h1 + 0.1, b + 0.05),
        p(x0, h0 + 0.1, a + 0.05),
        t0 > 0.88 ? 0xd9d5cb : 0x3a3532,
      );
      q(p(x0, h0 + 0.1, a + 0.05), p(x1, h1 + 0.1, b + 0.05), p(x1, h1, b - 0.16), p(x0, h0, a - 0.16), 0x5e2a25);
    }
    s.quad([x0, h0, -a + 0.1], [x0, h0, a - 0.1], [x1, h1, b - 0.1], [x1, h1, -b + 0.1], t0 > 0.87 ? 0x8d3f36 : t0 < 0.05 ? 0x7a3a33 : 0x7d4038);
  }
  s.quad([0, -0.7, -half(0)], [0, -0.7, half(0)], [0, sheer(0), half(0)], [0, sheer(0), -half(0)], 0x5a2620);
  const hull = solid(s.geometry(), painted({ metalness: 0.15 }));
  hull.name = "barge";
  hold.add(hull);

  // Coamings of the two holds, and piles of sand.
  const v: Part[] = [];
  const heap = skin();
  const random = rand(5);
  for (const [a, b] of [
    [12.8, 26.4],
    [32.2, 46.6],
  ]) {
    const w = W - 0.75;
    const y = 1.02;
    for (const k of [-1, 1]) v.push([box(b - a, 0.72, 0.09, (a + b) / 2, y + 0.36, k * w), 0xb9b2a4]);
    for (const x of [a, b]) v.push([box(0.09, 0.72, 2 * w, x, y + 0.36, 0), 0xb9b2a4]);
    for (let x = a + 1.2; x < b; x += 1.9) for (const k of [-1, 1]) v.push([box(0.08, 0.6, 0.16, x, y + 0.32, k * (w + 0.08)), 0x98917f]);
    const [nx, nz] = [26, 12];
    const top = (i: number, j: number) => {
      const [u, q] = [i / nx, j / nz];
      const e = Math.sin(Math.PI * clamp(u, 0, 1)) ** 0.5 * Math.sin(Math.PI * q) ** 0.75;
      return y + 0.34 + e * (1.05 + 0.22 * Math.sin(u * 17 + q * 3) + 0.12 * Math.sin(u * 41 + q * 9));
    };
    const at = (i: number, j: number): V3 => [a + 0.06 + ((b - a - 0.12) * i) / nx, top(i, j), -w + 0.05 + ((2 * w - 0.1) * j) / nz];
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++)
        heap.quad(at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j), new THREE.Color(0xcdbb98).multiplyScalar(0.86 + 0.2 * random()).getHex());
  }
  const sand = solid(heap.geometry(), painted({ roughness: 1 }));
  sand.castShadow = false;
  hold.add(sand);

  // Quarters, wheelhouse with real windows, winch, bollards.
  const white = 0xe6e3da;
  const d = BARGE.deck;
  const [front, back, side] = [10.08, 7.1, 1.74];
  v.push(
    [box(8.6, 1.15, 4.9, 6.6, d + 0.57, 0), white],
    [box(8.9, 0.07, 5.2, 6.6, d + 1.18, 0), 0xcfccc2],
    [box(8.7, 0.14, 4.96, 6.6, d + 0.12, 0), 0x274a63],
    [box(3.5, 0.08, 4.0, 8.6, d + 3.22, 0), 0xd8d4c9],
    [cylinder(0.04, 0.02, 3.2, 7.4, d + 3.2, 0, 6), 0xd5d5d0],
    [box(1.1, 0.09, 0.16, 8.2, d + 3.55, 0), 0xd5d5d0],
    [box(1.5, 0.75, 1.4, 1.9, d + 0.4, 0.4), 0x4b5a55],
    // Dashboard and pillar of the wheel.
    [box(0.34, 0.86, 2.7, 9.8, d + 1.65, 0), 0x6b4a30],
    [box(0.1, 0.9, 0.1, BARGE.helm + 0.12, d + 1.66, 0), 0x3b3a36],
  );
  for (const x of [front, back]) v.push([box(0.07, 0.8, 2 * side, x, d + 1.6, 0), white], [box(0.07, 0.16, 2 * side, x, d + 3.1, 0), white]);
  for (const k of [-side, side])
    v.push(
      [box(front - back, 0.8, 0.07, (front + back) / 2, d + 1.6, k), white],
      [box(front - back, 0.16, 0.07, (front + back) / 2, d + 3.1, k), white],
    );
  for (const x of [front, (front + back) / 2, back]) for (const k of [-side, side]) v.push([box(0.09, 1.95, 0.09, x, d + 2.2, k), white]);
  for (const k of [-0.58, 0.58]) v.push([box(0.06, 1.1, 0.06, front, d + 2.5, k), white]);
  for (const [x, k] of [
    [1.4, 1],
    [1.4, -1],
    [28.6, 1],
    [28.6, -1],
    [48.6, 1],
    [48.6, -1],
  ])
    for (const e of [-0.2, 0.2]) v.push([cylinder(0.1, 0.09, 0.55, x + e, sheer(x / L) - 0.02, k * (half(x / L) - 0.6), 8), 0x23211f]);
  v.push(
    [box(1.1, 0.7, 1.6, 50.4, sheer(0.95) + 0.3, 0), 0x3f4b48],
    [new THREE.CylinderGeometry(0.34, 0.34, 1.2, 14).rotateX(Math.PI / 2).translate(50.4, sheer(0.95) + 0.75, 0), 0x2c2f2d],
    [new THREE.TorusGeometry(0.62, 0.13, 8, 20).rotateX(Math.PI / 2).translate(29.6, 1.2, 0.8), 0x2a2d30],
    [new THREE.TorusGeometry(0.42, 0.12, 8, 18).rotateX(Math.PI / 2).translate(29.6, 1.36, 0.8), 0x31353a],
    [box(0.8, 0.35, 2.2, 30.6, 1.2, -1), 0x8d8879],
  );
  hold.add(solid(parts(v), painted({ roughness: 0.5, metalness: 0.2 })));

  const dark: Part[] = [];
  for (const k of [-1, 1]) for (let i = 0; i < 4; i++) dark.push([box(0.8, 0.42, 0.03, 3.4 + i * 1.6, d + 0.72, k * 2.46), 0x1a2528]);
  hold.add(solid(parts(dark), painted({ roughness: 0.12, metalness: 0.4 })));
  const panes: Part[] = [];
  for (const x of [front, back]) panes.push([box(0.012, 1.04, 2 * side - 0.08, x, d + 2.52, 0), 0xffffff]);
  for (const k of [-side, side]) panes.push([box(front - back - 0.08, 1.04, 0.012, (front + back) / 2, d + 2.52, k), 0xffffff]);
  const glass = new THREE.Mesh(
    parts(panes),
    applyLighting(new THREE.MeshStandardMaterial({ color: 0x8fa9ad, roughness: 0.08, transparent: true, opacity: 0.2, depthWrite: false })),
  );
  hold.add(glass);

  // The wheel, seen from behind: rim, spokes and handles.
  const wheel = new THREE.Group();
  wheel.position.set(BARGE.helm, BARGE.floor + 1.02, 0);
  const rim: Part[] = [[new THREE.TorusGeometry(BARGE.wheel, 0.028, 8, 32).rotateY(Math.PI / 2), 0x7a4a26]];
  for (let k = 0; k < 8; k++) rim.push([cylinder(0.014, 0.018, BARGE.wheel + 0.13, 0, 0, 0, 6).rotateX((k * Math.PI) / 4), 0x7a4a26]);
  rim.push([new THREE.CylinderGeometry(0.07, 0.07, 0.08, 14).rotateZ(Math.PI / 2), 0xb08d3e]);
  wheel.add(solid(parts(rim), painted({ roughness: 0.45 })));
  hold.add(wheel);

  const { foam, stir } = stirred(-L / 2 - 0.4, 3.6, 26, 3.6);
  return {
    group,
    foam,
    animate: (turn, throttle, v2, time) => {
      wheel.rotation.x = turn * 2.4;
      stir(throttle, v2, time);
    },
  };
}
