/** Settings of the four times of day, shared by the renderer and by the computation of indirect light (tools/zone/lighting.ts). */
export type TimeOfDay = "morning" | "day" | "golden" | "night";
export const TIMES_OF_DAY: [TimeOfDay, string][] = [
  ["morning", "Matin"],
  ["day", "Jour"],
  ["golden", "Soir"],
  ["night", "Nuit"],
];
export const HOURS = TIMES_OF_DAY.map(([timeOfDay]) => timeOfDay);
/** `edge`: haze that closes the zone; `strength`: direct sun; `env`: sky reflections; `sky`: brightness of the sky; `air`: haze (tint, sun share, density, thickness). */
export interface Setting {
  el: number;
  az: number;
  sun: number[];
  force: number;
  disque: number;
  bright: number;
  env: number;
  exposure: number;
  key: number /** Strongest amplification of the eye in the shade. */;
  gain: number;
  contrast: number;
  satur: number;
  local: number;
  night: number;
  rain: number;
  air: [number[], number[], number, number];
  halo: number /** Sunbeams visible in the air. */;
  veil: number;
  rays: number;
  glares: number[];
  sky: number;
  edge: number[];
}
export const SETTINGS: Record<TimeOfDay, Setting> = {
  morning: {
    el: 30,
    az: 95,
    sun: [1, 0.89, 0.76],
    force: 8.4,
    disque: 1,
    bright: 0.96,
    env: 0.95,
    exposure: 1.0,
    key: 0.44,
    gain: 9.5,
    contrast: 1.68,
    satur: 1.04,
    local: 0.17,
    night: 0,
    rain: 0,
    air: [[0.78, 0.8, 0.84], [1.0, 0.84, 0.66], 0.0005, 34],
    halo: 0.045,
    veil: 0.42,
    rays: 0.12,
    glares: [2.4, 1.85, 1.2],
    sky: 0.92,
    edge: [0.92, 0.92, 0.94],
  },
  // An afternoon of spring or autumn: a low sun draws the relief of stones, and trees cast long shadows on the facades.
  day: {
    el: 26,
    az: -48,
    sun: [1, 0.925, 0.81],
    force: 9.6,
    disque: 1,
    bright: 0.97,
    env: 0.95,
    exposure: 1.0,
    key: 0.52,
    gain: 10.5,
    contrast: 1.74,
    satur: 1.1,
    local: 0.17,
    night: 0,
    rain: 0,
    air: [[0.66, 0.67, 0.7], [1.0, 0.84, 0.64], 0.00045, 50],
    halo: 0.045,
    veil: 0.16,
    rays: 0.09,
    glares: [2, 1.5, 0.9],
    sky: 0.74,
    edge: [0.94, 0.92, 0.9],
  },
  golden: {
    el: 10,
    az: -120,
    sun: [1, 0.66, 0.36],
    force: 11.5,
    disque: 1,
    bright: 0.92,
    env: 0.95,
    exposure: 1.0,
    key: 0.4,
    gain: 10,
    contrast: 1.74,
    satur: 1.1,
    local: 0.16,
    night: 0.12,
    rain: 0,
    air: [[0.74, 0.76, 0.8], [2.3, 1.5, 0.82], 0.0006, 42],
    halo: 0.055,
    veil: 0.34,
    rays: 0.14,
    glares: [3.4, 2.15, 1.1],
    sky: 1.0,
    edge: [0.98, 0.8, 0.6],
  },
  night: {
    el: 42,
    az: 60,
    sun: [0.56, 0.66, 0.88],
    force: 0,
    disque: 0,
    bright: 1,
    env: 0.9,
    exposure: 1.0,
    key: 0.1,
    gain: 5.5,
    contrast: 1.36,
    satur: 1.05,
    local: 0.16,
    night: 1,
    rain: 1,
    air: [[0.85, 0.85, 0.85], [0, 0, 0], 0.003, 30],
    halo: 0.1,
    veil: 0,
    rays: 0,
    glares: [0, 0, 0],
    sky: 0.13,
    edge: [0.011, 0.011, 0.013],
  },
};
/** Direction of the sun (x east, y up, z south). */
export const towardSun = (r: Setting): [number, number, number] => {
  const e = (r.el * Math.PI) / 180;
  const a = (r.az * Math.PI) / 180;
  return [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)];
};
/** Light volume: 3 m cells, storeys closer together near the ground, four stacked blocks (sky, its direction, bounces, their direction). */
export const VOLUME = { stride: 3, storeys: 22, maxSky: 1.6, maxBounce: 1.6, gutter: 2 };
