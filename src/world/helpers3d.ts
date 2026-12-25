import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const box = (x: number, y: number, z: number, tx = 0, ty = 0, tz = 0) => new THREE.BoxGeometry(x, y, z).translate(tx, ty, tz);
export const cylinder = (r1: number, r2: number, h: number, tx = 0, ty = 0, tz = 0, n = 10) =>
  new THREE.CylinderGeometry(r2, r1, h, n).translate(tx, ty + h / 2, tz);
/** Merges parts into one mesh, each with its vertex color. */
export function parts(l: [THREE.BufferGeometry, number][]) {
  const color = new THREE.Color();
  return mergeGeometries(
    l.map(([geometry, k]) => {
      const geometry2 = geometry.index ? geometry.toNonIndexed() : geometry;
      const n = geometry2.attributes.position.count;
      const a = new Float32Array(n * 3);
      color.set(k);
      for (let i = 0; i < n; i++) a.set([color.r, color.g, color.b], i * 3);
      geometry2.setAttribute("color", new THREE.BufferAttribute(a, 3));
      for (const q of Object.keys(geometry2.attributes)) if (!["position", "normal", "uv", "color"].includes(q)) geometry2.deleteAttribute(q);
      if (!geometry2.attributes.uv) geometry2.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      return geometry2;
    }),
  )!;
}
export interface Pose {
  x: number;
  y: number;
  z: number;
  heading?: number;
  e?: number;
  /** Scale of the height, then of the width, on top of `e`. */
  h?: number;
  w?: number;
  tint?: number /** Camber, in radians. */;
  tilt?: number;
}
const Y = new THREE.Vector3(0, 1, 0);
const matrix = new THREE.Matrix4();
const rotation = new THREE.Quaternion();
const color2 = new THREE.Color();
/** Same object placed in several spots, in a single draw call. The front of the object (+x) follows `heading`. */
export function repeat(geometry: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], poses: Pose[], shadow = true) {
  const instances = new THREE.InstancedMesh(geometry, m, poses.length);
  poses.forEach((p, i) => {
    instances.setMatrixAt(
      i,
      matrix.compose(
        new THREE.Vector3(p.x, p.y, p.z),
        p.tilt
          ? rotation.setFromEuler(new THREE.Euler(p.tilt, -(p.heading ?? 0), p.tilt * 0.7, "YZX"))
          : rotation.setFromAxisAngle(Y, -(p.heading ?? 0)),
        new THREE.Vector3(p.w ?? 1, p.h ?? 1, p.w ?? 1).multiplyScalar(p.e ?? 1),
      ),
    );
    if (p.tint !== undefined) instances.setColorAt(i, color2.set(p.tint));
  });
  instances.castShadow = shadow;
  instances.receiveShadow = true;
  return instances;
}
/** Drawn texture; `px` pixels per meter. */
export function drawing(l: number, h: number, px: number, f: (context: CanvasRenderingContext2D, L: number, H: number) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(l * px);
  canvas.height = Math.round(h * px);
  f(canvas.getContext("2d")!, canvas.width, canvas.height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
/** Centered text that shrinks to fit the width. */
export function text(
  context: CanvasRenderingContext2D,
  s: string,
  cx: number,
  cy: number,
  size: number,
  max: number,
  police = "700 {}px 'Arial Narrow', Arial, sans-serif",
) {
  let t = size;
  do context.font = police.replace("{}", String(t));
  while (context.measureText(s).width > max && --t > 6);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(s, cx, cy);
}
/** Flat panel, facing +x, grey back. */
export function panel(texture: THREE.Texture, l: number, h: number, poses: Pose[], opts: { disc?: boolean; luminous?: number } = {}) {
  const g = opts.disc ? new THREE.CircleGeometry(l / 2, 32) : new THREE.PlaneGeometry(l, h);
  g.rotateY(Math.PI / 2);
  const material = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.45,
    transparent: false,
    alphaTest: 0.5,
    emissive: opts.luminous ? 0xffffff : 0,
    emissiveMap: opts.luminous ? texture : null,
    emissiveIntensity: opts.luminous ?? 0,
  });
  const back = g.clone().rotateY(Math.PI);
  const group = new THREE.Group();
  group.add(repeat(g, material, poses, false));
  const D = poses.map((p) => ({ ...p, x: p.x - Math.cos(p.heading ?? 0) * 0.012, z: p.z - Math.sin(p.heading ?? 0) * 0.012 }));
  group.add(
    repeat(
      back,
      new THREE.MeshStandardMaterial({ color: 0x8c9094, roughness: 0.5, metalness: 0.5, alphaTest: 0.5, alphaMap: null, map: null }),
      opts.disc || !texture.userData.cutout ? D : [],
      false,
    ),
  );
  return group;
}
