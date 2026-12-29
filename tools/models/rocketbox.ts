/**
 * What the two tools of people share: the Microsoft Rocketbox library (MIT, https://github.com/microsoft/Microsoft-Rocketbox), its skeleton of 81 bones, and the 24 that the game moves.
 * Files are read once from GitHub and kept in `cache/rocketbox`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";

const LIBRARY = "https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/Assets/";
const CACHE = "cache/rocketbox/";

/** The bones of the game, in the order of `src/world/life/human.ts`; the left side comes first. */
export const BONES = [
  "Pelvis",
  "Spine1",
  "Spine2",
  "Neck",
  "Head",
  ...["L", "R"].flatMap((s) => ["Clavicle", "UpperArm", "Forearm", "Hand"].map((b) => `${s}_${b}`)),
  ...["L", "R"].flatMap((s) => ["Thigh", "Calf", "Foot", "Toe0"].map((b) => `${s}_${b}`)),
  "MJaw",
  "L_Finger2",
  "R_Finger2",
].map((b) => `Bip01_${b}`);
const JAW = BONES.length - 3;

/** Bones of the game that move what a bone of the library moved. */
export function kept(name: string): number[] {
  const own = BONES.indexOf(name);
  if (own >= 0) return [own];
  // The lowest of three back bones is shared between its two neighbors.
  if (name === "Bip01_Spine") return [0, 1];
  if (/MJaw|MTongue|BottomLip|MouthBottom/.test(name)) return [JAW];
  const finger = name.match(/^Bip01_([LR])_Finger(\d)/);
  if (finger) return [finger[2] === "0" ? BONES.indexOf(`Bip01_${finger[1]}_Hand`) : JAW + (finger[1] === "L" ? 1 : 2)];
  return [name === "Bip01" ? 0 : BONES.indexOf("Bip01_Head")];
}

/** A file of the library, read from the network the first time. */
export async function file(name: string): Promise<Buffer> {
  const kept = path.join(CACHE, name);
  if (!existsSync(kept)) {
    const answer = await fetch(LIBRARY + name.split("/").map(encodeURIComponent).join("/"));
    if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
    mkdirSync(path.dirname(kept), { recursive: true });
    writeFileSync(kept, Buffer.from(await answer.arrayBuffer()));
  }
  return readFileSync(kept);
}

/** Reads a scene without its pictures, which this loader would ask to a page. */
export async function scene(name: string): Promise<THREE.Group> {
  const deaf = { addEventListener() {}, removeEventListener() {}, style: {} };
  Object.assign(globalThis, { self: globalThis, document: { createElementNS: () => deaf } });
  const b = await file(name);
  const group = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer, "");
  group.updateMatrixWorld(true);
  return group;
}

/** From centimeters, face toward +z, to the frame of the game: meters, face toward +x, left toward -z. */
export const toGame = (v: THREE.Vector3) => new THREE.Vector3(v.z / 100, v.y / 100, -v.x / 100);
const TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
const BACK = TURN.clone().invert();
/** Same thing for the direction of a bone. */
export const turnToGame = (q: THREE.Quaternion) => TURN.clone().multiply(q).multiply(BACK).normalize();

/** Direction of a bone in the whole scene. */
export const direction = (o: THREE.Object3D) => {
  const q = new THREE.Quaternion();
  o.matrixWorld.decompose(new THREE.Vector3(), q, new THREE.Vector3());
  return q;
};
export const place = (o: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
export const base64 = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64");
