import { rand } from "../../shared/random.ts";
import type { Look } from "./human.ts";

/** Colors one sees on people in a French street, from the most to the least common. */
const TOPS = [
  0x23262b, 0x2c3a52, 0x8b8d8f, 0xe4e0d6, 0x5b2730, 0x3c4a3a, 0xa98f6a, 0x6f8fae, 0x7a4a2e, 0xb8862f, 0x9b3a34, 0x49657a, 0xc9b9a0, 0x4b3f5c,
];
const BOTTOMS = [0x2a3242, 0x1d1e21, 0x54575b, 0x8d7b5d, 0x4a5a75, 0x4c4a3d, 0x6b6f76, 0xb5a88f];
/** Clothes made of one piece of cloth: top and bottom change together. */
const ONE_PIECE = new Set(["kamis", "scarf"]);
/** A working outfit has its own colors. */
const NEVER = new Set(["worker"]);

/** Outfits that each person owns. */
export const OUTFITS = 5;
/** Two people with the same body rarely wear the same thing: outfit number 0 is the one of the picture. */
export function lookOf(name: string, outfit: number): Look {
  if (NEVER.has(name) || !outfit) return {};
  const random = rand([...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7) + outfit * 101);
  const [b, c] = [random(), random()];
  // Cheap dice favor the first colors of the list.
  const pick = (list: number[], d: number) => list[Math.floor(d ** 1.35 * list.length)];
  const top = pick(TOPS, b);
  if (ONE_PIECE.has(name)) return { top, bottom: top };
  return { top, ...(c > 0.45 && { bottom: pick(BOTTOMS, (c - 0.45) / 0.55) }) };
}
