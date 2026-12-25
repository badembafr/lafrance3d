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
/** Maximum frames per second; 0: as many as the screen can show. */
export type FpsLimit = "30" | "60" | "120" | "0";
export const FPS_LIMITS: [FpsLimit, string][] = [
  ["30", "30"],
  ["60", "60"],
  ["120", "120"],
  ["0", "Sans limite"],
];

/** Motor of the car: its sound and its gears. "own": the one the car comes with. */
export type Motor = "own" | "electric" | "inline6" | "v8";
export const MOTORS: [Motor, string][] = [
  ["own", "D'origine"],
  ["electric", "Électrique"],
  ["inline6", "6 cylindres"],
  ["v8", "V8"],
];

/** What the player sets; kept in their browser from one visit to the next. */
export interface Settings {
  quality: Quality;
  /** Pixels computed per page pixel; `null`: the machine decides alone, to stay smooth. */
  fineness: number | null;
  ips: FpsLimit;
  textures: Textures;
  /** Soft shadows where objects touch. */
  contact: boolean;
  reflections: boolean;
  /** Motion blur. */
  blur: boolean;
  /**
   * Fluidity above all: fewer pixels are computed, then rebuilt at full sharpness from the previous images,
   * and what the eye does not follow (distant shadows, reflections, light in the air) is drawn less often.
   */
  boost: boolean;
  /** Shows the frames per second. */
  counter: boolean;
  /** From 0 to 1. */
  volume: number;
  /** Look speed with the mouse or a finger; 1 by default. */
  look: number;
  motor: Motor;
}
export const FINENESS = { min: 0.5, max: 2 };
export const LOOK = { min: 0.3, max: 2.5 };

const effects = (quality: Quality) => {
  const yes = quality !== "low";
  return { contact: yes, reflections: yes, blur: yes };
};
type Image = Omit<Settings, "counter" | "volume" | "look" | "motor">;
export type Preset = "low" | "performance" | "medium" | "high" | "ultra";
export const PRESETS: [Preset, string][] = [
  ["low", "Bas"],
  ["performance", "Performance"],
  ["medium", "Moyen"],
  ["high", "Élevé"],
  ["ultra", "Ultra"],
];
/** Ready-made image settings, from the lightest to the most beautiful. All but the last one let the machine adjust the sharpness to stay smooth. */
export function preset(name: Preset): Image {
  if (name === "performance")
    return { quality: "medium", fineness: null, ips: "120", textures: "fines", contact: true, reflections: true, blur: false, boost: true };
  const quality = name === "ultra" ? "high" : name;
  return {
    quality,
    fineness: name === "ultra" ? 2 : null,
    ips: name === "ultra" ? "0" : "60",
    textures: name === "low" ? "lite" : "fines",
    ...effects(quality),
    boost: false,
  };
}
export const defaultSettings = (mobile: boolean): Settings => ({
  ...preset(recommended(mobile)),
  counter: false,
  volume: 0.6,
  look: 1,
  motor: "own",
});
/** Preset that matches the settings exactly, if there is one. */
export const presetOf = (r: Settings) =>
  PRESETS.find(([name]) => Object.entries(preset(name)).every(([k, v]) => r[k as keyof Settings] === v))?.[0] ?? null;
/** Choosing a quality resets the effects and fineness that go with it. */
export const withQuality = (r: Settings, quality: Quality): Settings => ({ ...r, quality, fineness: null, ...effects(quality), boost: false });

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
    ips: FPS_LIMITS.find(([v]) => v === keep.ips)?.[0] ?? departure.ips,
    textures: TEXTURES.find(([v]) => v === keep.textures)?.[0] ?? departure.textures,
    contact: yes(keep.contact, usual.contact),
    reflections: yes(keep.reflections, usual.reflections),
    blur: yes(keep.blur, usual.blur),
    boost: yes(keep.boost, departure.boost),
    counter: yes(keep.counter, departure.counter),
    volume: num(keep.volume, 0, 1, departure.volume),
    look: num(keep.look, LOOK.min, LOOK.max, departure.look),
    motor: MOTORS.find(([v]) => v === keep.motor)?.[0] ?? departure.motor,
  };
}
export const keep = (r: Settings) => storage.write("settings", JSON.stringify(r));
