import { clamp } from "../shared/geometry.ts";
import { storage } from "../shared/storage.ts";
import { recommended } from "./device.ts";

export type Quality = "low" | "medium" | "high";
export const QUALITIES: [Quality, string][] = [
  ["low", "Faible"],
  ["medium", "Moyenne"],
  ["high", "Élevée"],
];

export type Textures = "lite" | "fines";
export const TEXTURES: [Textures, string][] = [
  ["lite", "Légères"],
  ["fines", "Fines"],
];
/** Frames per second to come close to, without cutting a refresh of the screen in two; 0: all those that the screen can show. */
export type FpsLimit = "30" | "60" | "90" | "120" | "0";
export const FPS_LIMITS: [FpsLimit, string][] = [
  ["0", "Illimité"],
  ["120", "120"],
  ["90", "90"],
  ["60", "60"],
  ["30", "30"],
];

/** Motor of the car: its sound and its gears. "own": the one the car comes with. */
export type Motor = "own" | "electric" | "inline6" | "straight6" | "boxer4" | "v8";
export const MOTORS: [Motor, string][] = [
  ["own", "D'origine"],
  ["electric", "Électrique"],
  ["inline6", "6 cylindres"],
  ["straight6", "6 japonais"],
  ["boxer4", "Rallye"],
  ["v8", "V8"],
];

/** What the player sets; kept in their browser from one visit to the next. */
export interface Settings {
  quality: Quality;
  /** Pixels computed per page pixel; `null`: the machine decides alone, to stay smooth. */
  fineness: number | null;
  limit: FpsLimit;
  textures: Textures;
  /** Soft shadows where objects touch. */
  contact: boolean;
  reflections: boolean;
  /** Motion blur. */
  blur: boolean;
  /** Shows the frames per second. */
  counter: boolean;
  /** From 0 to 1. */
  volume: number;
  /** Look speed with the mouse or a finger; 1 by default. */
  look: number;
  /** The car brakes by itself in front of people, and never knocks anybody down. */
  gentle: boolean;
  /** Blows damage the car, until a garage repairs it. */
  damage: boolean;
  /** Without a garage, it is mended by itself after a while without any blow. */
  mends: boolean;
  motor: Motor;
  /** People in the street speak aloud; what they say is written anyway. */
  voices: boolean;
}
export const FINENESS = { min: 0.5, max: 2 };
export const LOOK = { min: 0.3, max: 2.5 };

const effects = (quality: Quality) => {
  const yes = quality !== "low";
  return { contact: yes, reflections: yes, blur: yes };
};
type Image = Omit<Settings, "limit" | "counter" | "volume" | "look" | "gentle" | "damage" | "mends" | "motor" | "voices">;
export type Preset = "low" | "medium" | "high" | "ultra";
export const PRESETS: [Preset, string][] = [
  ["low", "Bas"],
  ["medium", "Moyen"],
  ["high", "Élevé"],
  ["ultra", "Ultra"],
];
/** Ready-made image settings, from the lightest to the most beautiful. All but the last one let the machine adjust the sharpness to stay smooth. */
export function preset(name: Preset): Image {
  const quality = name === "ultra" ? "high" : name;
  return {
    quality,
    fineness: name === "ultra" ? 2 : null,
    textures: name === "low" ? "lite" : "fines",
    ...effects(quality),
  };
}
export const defaultSettings = (mobile: boolean): Settings => ({
  ...preset(recommended(mobile)),
  // A phone that draws 120 images per second heats up and empties its battery.
  limit: mobile ? "60" : "0",
  counter: false,
  volume: 0.6,
  look: 1,
  gentle: false,
  damage: true,
  mends: true,
  motor: "own",
  voices: true,
});
/** Preset that matches the settings exactly, if there is one. */
export const presetOf = (r: Settings) =>
  PRESETS.find(([name]) => Object.entries(preset(name)).every(([k, v]) => r[k as keyof Settings] === v))?.[0] ?? null;
/** Choosing a quality resets the effects and fineness that go with it. */
export const withQuality = (r: Settings, quality: Quality): Settings => ({ ...r, quality, fineness: null, ...effects(quality) });

/** Reads the saved settings back; any damaged or unknown value is replaced by the default one. */
export function readSettings(mobile: boolean): Settings {
  const departure = defaultSettings(mobile);
  let keep: Partial<Record<keyof Settings, unknown>>;
  try {
    keep = JSON.parse(storage.read("settings") ?? "{}") ?? {};
  } catch {
    return departure;
  }
  const num = (v: unknown, min: number, max: number, otherwise: number) =>
    typeof v === "number" && Number.isFinite(v) ? clamp(v, min, max) : otherwise;
  const yes = (v: unknown, otherwise: boolean) => (typeof v === "boolean" ? v : otherwise);
  const quality = QUALITIES.find(([q]) => q === keep.quality)?.[0] ?? departure.quality;
  const usual = effects(quality);
  return {
    quality,
    fineness: typeof keep.fineness === "number" ? num(keep.fineness, FINENESS.min, FINENESS.max, 1) : null,
    limit: FPS_LIMITS.find(([v]) => v === keep.limit)?.[0] ?? departure.limit,
    textures: TEXTURES.find(([v]) => v === keep.textures)?.[0] ?? departure.textures,
    contact: yes(keep.contact, usual.contact),
    reflections: yes(keep.reflections, usual.reflections),
    blur: yes(keep.blur, usual.blur),
    counter: yes(keep.counter, departure.counter),
    volume: num(keep.volume, 0, 1, departure.volume),
    look: num(keep.look, LOOK.min, LOOK.max, departure.look),
    gentle: yes(keep.gentle, departure.gentle),
    damage: yes(keep.damage, departure.damage),
    mends: yes(keep.mends, departure.mends),
    voices: yes(keep.voices, departure.voices),
    motor: MOTORS.find(([v]) => v === keep.motor)?.[0] ?? departure.motor,
  };
}
export const keep = (r: Settings) => storage.write("settings", JSON.stringify(r));
