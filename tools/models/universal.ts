/**
 * Motions that the Rocketbox library does not have (blows, jumps, swimming, climbing): the Universal Animation Library 1 and 2 of Quaternius (CC0, https://quaternius.com), read for the skeleton of the game.
 * The site of the author has no direct link to a file: they come from a public copy, and their fingerprint is checked.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import * as THREE from "three";
import { type GLTF, GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { BONES, direction, place, turnToGame } from "./rocketbox.ts";

const COPY = "https://raw.githubusercontent.com/Ladoladola/characteractionconcepttest/21cd93dd7a974880f6d4e6c2cc87c7b49ca1f0ab/";
const CACHE = "cache/universal/";
const PRINTS = {
  UAL1_Standard: "69591853d817488edaa8fd9bf8fc1d821eaeaf789f8627b3cd23b41c4ed67997",
  UAL2_Standard: "8cee20ab1bc55130092447e810e26df22dd2803eccc54f52137a7d54d7ab88a8",
};
export type Library = keyof typeof PRINTS;

/** The bone of this library for each one of the game. */
const TWINS = BONES.map((bone) => {
  const [, side, part] = bone.match(/^Bip01_(?:([LR])_)?(\w+)$/) as RegExpMatchArray;
  const names: Record<string, string> = {
    Pelvis: "pelvis",
    Spine1: "spine_02",
    Spine2: "spine_03",
    Neck: "neck_01",
    Head: "Head",
    MJaw: "Head",
    Clavicle: "clavicle",
    UpperArm: "upperarm",
    Forearm: "lowerarm",
    Hand: "hand",
    Finger2: "middle_01",
    Thigh: "thigh",
    Calf: "calf",
    Foot: "foot",
    Toe0: "ball",
  };
  return side ? `${names[part]}_${side.toLowerCase()}` : names[part];
});
/** Bones that do not point the same way in the two bodies at rest, and the one that shows where each points: arms and legs. */
const POINTS = BONES.map((bone, k) =>
  /UpperArm|Forearm|Thigh|Calf|Foot/.test(bone) ? k + 1 : /Hand/.test(bone) ? BONES.length - (bone.includes("_L_") ? 2 : 1) : -1,
);

const toGame = (v: THREE.Vector3) => new THREE.Vector3(v.z, v.y, -v.x);
const libraries = new Map<Library, Promise<GLTF>>();

async function open(name: Library): Promise<GLTF> {
  const kept = `${CACHE}${name}.glb`;
  if (!existsSync(kept)) {
    const answer = await fetch(`${COPY}${name}.glb`);
    if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
    mkdirSync(CACHE, { recursive: true });
    writeFileSync(kept, Buffer.from(await answer.arrayBuffer()));
  }
  const b = readFileSync(kept);
  if (createHash("sha256").update(b).digest("hex") !== PRINTS[name])
    throw new Error(`${kept} is not the file of the author: delete it and start again`);
  Object.assign(globalThis, { self: globalThis });
  return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer, "");
}

/** One motion, for a body whose bones stand at `rest` and whose pelvis is `tall` meters high. */
export async function universal(library: Library, name: string, rest: THREE.Vector3[], tall: number) {
  if (!libraries.has(library)) libraries.set(library, open(library));
  const { scene, animations } = (await libraries.get(library)) as GLTF;
  const own = TWINS.map((twin) => scene.getObjectByName(twin) as THREE.Object3D);
  const mixer = new THREE.AnimationMixer(scene);
  const play = (clip: string) => {
    const found = animations.find((a) => a.name === clip);
    if (!found) throw new Error(`${library} has no motion ${clip}`);
    mixer.stopAllAction();
    mixer.clipAction(found).play();
    return found.duration;
  };
  const at = (t: number) => {
    mixer.setTime(t);
    scene.updateMatrixWorld(true);
  };
  play("A_TPose");
  at(0);
  const still = own.map((bone) => turnToGame(direction(bone)).invert());
  const places = own.map((bone) => toGame(place(bone)));
  const share = tall / places[0].y;
  const fits = POINTS.map((to, k) =>
    to < 0
      ? new THREE.Quaternion()
      : new THREE.Quaternion().setFromUnitVectors(rest[to].clone().sub(rest[k]).normalize(), places[to].clone().sub(places[k]).normalize()),
  );
  const duration = play(name);
  return {
    duration,
    pose(t: number) {
      at(Math.min(t, duration - 1e-4));
      return {
        pelvis: toGame(place(own[0])).multiplyScalar(share),
        foot: toGame(place(own[15])).multiplyScalar(share),
        turns: own.map((bone, k) => turnToGame(direction(bone)).multiply(still[k]).multiply(fits[k]).normalize()),
      };
    },
  };
}
