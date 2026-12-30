import { storage } from "../shared/storage.ts";
import type { Mode } from "./state.ts";

/** Where the player was when the district had to be rebuilt. */
export interface Bookmark {
  mode: Mode;
  x: number;
  z: number;
  heading: number;
  bare: boolean;
  panel: boolean;
}
/** A page that a phone closed by itself is opened again within this time, in milliseconds; later, it is another visit. */
const RECENT = 10 * 60_000;
const KEY = "place";

/** Written while the player plays, on this device only: a phone short of memory closes a page without a word. */
export const remember = (id: string, place: Bookmark) => storage.write(KEY, JSON.stringify({ id, at: Date.now(), ...place }));
/** The player leaves on purpose: the next visit starts from the sky. */
export const forget = () => storage.write(KEY, "");

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
/** Where to go on after a page that closed by itself, if it has just happened. */
export function interrupted(now = Date.now()): (Bookmark & { id: string }) | null {
  try {
    const { id, at, mode, x, z, heading, bare } = JSON.parse(storage.read(KEY) || "null") ?? {};
    const known = ["car", "bike", "foot"].includes(mode) && typeof id === "string" && [at, x, z, heading].every(isNumber);
    if (!known || now - at > RECENT || at > now) return null;
    return { id, mode, x, z, heading, bare: bare === true, panel: false };
  } catch {
    return null;
  }
}
