import * as THREE from "three";
import type { Mobile } from "../../game/state.ts";
import { applyLighting } from "../../rendering/atmosphere.ts";
import { clamp, wrapAngle } from "../../shared/geometry.ts";
import { Human } from "./human.ts";

const cloth = (color: number, roughness: number) =>
  applyLighting(new THREE.MeshStandardMaterial({ color, roughness, side: THREE.DoubleSide }), { mobile: true });

/** Surface drawn point by point: `at(u, v)`, both from 0 to 1. */
function surface(columns: number, rows: number, at: (u: number, v: number) => [number, number, number]) {
  const g = new THREE.PlaneGeometry(1, 1, columns, rows);
  const p = g.attributes.position;
  for (let k = 0; k < p.count; k++) p.setXYZ(k, ...at(p.getX(k) + 0.5, p.getY(k) + 0.5));
  g.computeVertexNormals();
  return g;
}

/** Hood of a sweatshirt, down on the back of the neck. In the frame of the torso joint. */
export function hood() {
  const roll = surface(40, 18, (u, v) => {
    const around = (u - 0.5) * 3.7;
    const back = Math.max(0, Math.cos(around * 0.62)) ** 1.6;
    const turn = v * Math.PI * 2;
    const fold = 1 + 0.07 * Math.sin(turn * 3 + around * 2.4) + 0.05 * Math.sin(around * 7);
    const [thick, high] = [(0.013 + 0.034 * back) * fold, (0.017 + 0.05 * back) * fold];
    const [rx, rz] = [0.074 + 0.028 * back, 0.088 + 0.012 * back];
    const out = Math.cos(turn) * thick;
    return [0.012 - Math.cos(around) * (rx + out), 0.318 - 0.028 * back + Math.sin(turn) * high, Math.sin(around) * (rz + out)];
  });
  const mesh = new THREE.Mesh(roll, cloth(0x7b7d82, 0.93));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** Cap with a curved visor. In the frame of the head joint. */
export function cap() {
  const group = new THREE.Group();
  const black = cloth(0x16171a, 0.82);
  const add = (g: THREE.BufferGeometry) => {
    const mesh = new THREE.Mesh(g, black);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  };
  // Crown: six panels, straighter in front.
  add(
    surface(48, 14, (u, v) => {
      const a = u * Math.PI * 2;
      const up = v * Math.PI * 0.5;
      const seam = 1 - 0.012 * Math.max(0, Math.cos(a * 6)) ** 24 * Math.cos(up);
      const front = Math.max(0, Math.cos(a)) * 0.12 * Math.sin(up);
      const r = Math.cos(up) ** (0.72 - front) * seam;
      return [0.008 + Math.cos(a) * r * 0.116, 0.062 + Math.sin(up) ** 1.12 * 0.139, Math.sin(a) * r * 0.093];
    }),
  );
  add(new THREE.SphereGeometry(0.0065, 10, 8).translate(0.008, 0.201, 0));
  // Visor: longer in the middle, bent down on the sides; two faces a few millimeters apart.
  for (const under of [0, 1])
    add(
      surface(26, 8, (u, v) => {
        const a = (u - 0.5) * 2.05;
        const reach = v * 0.072 * Math.cos(a * 0.86) ** 0.7;
        const z = Math.sin(a) * (0.0935 + reach * 0.25);
        return [0.008 + Math.cos(a) * 0.115 + reach, 0.071 - reach * 0.16 - z * z * 3.1 - under * 0.0045, z];
      }),
    );
  return group;
}

/** The player on foot: street clothes, and a body that leans when it starts, stops or turns while running. */
export class PlayerOnFoot {
  private readonly human = new Human("walker");
  readonly group = this.human.group;
  private last = { v: 0, heading: 0 };
  private roll = 0;
  private pitch = 0;

  constructor() {
    this.human.tagline(cap(), "head");
    this.human.tagline(hood(), "torso");
    this.group.rotation.order = "YXZ";
  }

  place({ x, y, z, h, v, heading }: Mobile, dt: number) {
    const { last } = this;
    const t = Math.max(dt, 1e-3);
    const turn = clamp(wrapAngle(heading - last.heading) / t, -4, 4);
    const push = clamp((v - last.v) / t, -12, 9);
    this.last = { v, heading };
    this.roll += (clamp(turn * v * 0.017, -0.2, 0.2) - this.roll) * Math.min(1, dt * 7);
    this.pitch += (clamp(push * 0.02, -0.1, 0.13) - this.pitch) * Math.min(1, dt * 6);
    this.group.position.set(x, y + h, z);
    this.group.rotation.set(this.roll, -heading, -this.pitch);
    this.human.walk(Math.abs(v), dt, h > 0 ? 1 : 0);
  }

  /** A foot touched the ground since the last call. */
  stepped() {
    return this.human.stepped();
  }
}
