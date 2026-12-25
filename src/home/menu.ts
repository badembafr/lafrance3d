import type { Entry } from "../data/zone.ts";
import { recommended } from "../game/device.ts";
import { keep, PRESETS, preset, presetOf, readSettings } from "../game/settings.ts";
import { TIMES_OF_DAY, type TimeOfDay } from "../rendering/times-of-day.ts";
import { el } from "../shared/dom.ts";
import { storage } from "../shared/storage.ts";
import { choice } from "../ui/choice.ts";
import { FINISHES, finishOf } from "../world/life/cars/finishes.ts";
import { GARAGE, modelOf } from "../world/life/cars/garage.ts";

const row = (name: string, ...content: HTMLElement[]) => el("div", { class: "row" }, el("span", {}, name), ...content);

/** Time of day chosen by the player; the evening light by default. */
export const timeOfDay = (): TimeOfDay => TIMES_OF_DAY.find(([time]) => time === storage.read("timeOfDay"))?.[0] ?? "golden";

/** What to choose before playing, under the "Play" button. Every choice is remembered; the game reads them when it starts. */
export function menuRows(zone: Entry, on: { district: () => void; timeOfDay: (t: TimeOfDay) => void }): HTMLElement[] {
  const mobile = matchMedia("(pointer: coarse)").matches;
  const place = el("button", { type: "button", class: "value" }, zone.name, el("small", {}, "Changer"));
  place.addEventListener("click", on.district);

  const car = choice(
    "car",
    GARAGE.map(({ id, name }): [string, string] => [id, name]),
    modelOf(storage.read("car")).id,
    (id) => storage.write("car", id),
  );

  const chosen = finishOf(storage.read("finish"));
  const finish = choice(
    "finish",
    FINISHES.map(({ id, name }): [string, string] => [id, name]),
    chosen.id,
    (id) => {
      storage.write("finish", id);
      paint.textContent = finishOf(id).name;
    },
  );
  finish.classList.add("colors");
  FINISHES.forEach((f, k) => {
    finish.querySelectorAll("span")[k].style.background = `#${f.paint.toString(16).padStart(6, "0")}`;
  });
  const paint = el("output", {}, chosen.name);

  const settings = readSettings(mobile);
  // "Ultra" only makes a phone hot.
  const presets = mobile ? PRESETS.filter(([name]) => name !== "ultra") : PRESETS;
  const graphics = choice("graphics", presets, presetOf(settings), (name) => keep({ ...readSettings(mobile), ...preset(name) }));
  const advised = PRESETS.find(([name]) => name === recommended(mobile))![1];
  const time = choice<TimeOfDay>("time", TIMES_OF_DAY, timeOfDay(), (t) => {
    storage.write("timeOfDay", t);
    on.timeOfDay(t);
  });
  return [
    row("Quartier", place),
    row("Voiture", car),
    row("Couleur", paint, finish),
    row("Moment", time),
    row("Graphismes", graphics, el("small", {}, `${advised} : conseillé pour ton appareil`)),
  ];
}
