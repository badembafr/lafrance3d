import { recommended } from "../game/device.ts";
import { ACTIONS, type Action, keys } from "../game/keys.ts";
import {
  FINENESS,
  FPS_LIMITS,
  type FpsLimit,
  LOOK,
  MOTORS,
  PRESETS,
  preset,
  presetOf,
  QUALITIES,
  type Settings,
  TEXTURES,
  withQuality,
} from "../game/settings.ts";
import { TIMES_OF_DAY, type TimeOfDay } from "../rendering/times-of-day.ts";
import { el } from "../shared/dom.ts";
import { screenRate } from "../shared/screen.ts";
import { choice } from "./choice.ts";
import { type GarageActions, garagePanel } from "./garage-panel.ts";
import { icon } from "./icons.ts";

export interface SettingsActions {
  change: (settings: Settings) => void;
  timeOfDay: (timeOfDay: TimeOfDay) => void;
  defaultSettings: () => void;
  garage: GarageActions;
}

/** Every limit is offered, whatever the screen: only a try tells which one runs best on a machine. The pace of the screen is shown beside the one that has none. */
const limits = () =>
  FPS_LIMITS.map(([value, name]): [FpsLimit, string] => [value, value === "0" ? `${name} (écran : ${Math.round(screenRate())})` : name]);

/** Settings panel: each change applies right away, behind the panel. */
export class SettingsPanel {
  readonly element: HTMLDialogElement;
  private readonly measure = el("output", { class: "measure" });
  private readonly body = el("div", { class: "body" });
  private readonly garage: HTMLElement;
  private settings: Settings | null = null;
  /** The player opened the detailed settings. */
  private detailed = false;
  private timeOfDay: TimeOfDay = "night";

  constructor(
    private readonly actions: SettingsActions,
    private readonly mobile: boolean,
  ) {
    this.garage = garagePanel(actions.garage);
    const closeButton = el("button", { type: "button", "aria-label": "Fermer les réglages" }, icon("close"));
    const fallback = el("button", { type: "button" }, "Tout remettre par défaut");
    closeButton.addEventListener("click", () => this.element.close());
    fallback.addEventListener("click", () => actions.defaultSettings());
    this.element = el(
      "dialog",
      { class: "settings-panel", "aria-label": "Réglages" },
      el("header", {}, el("h2", {}, "Réglages"), closeButton),
      this.body,
      el("footer", {}, fallback, this.measure),
    );
    this.element.addEventListener("keydown", (e) => {
      e.stopPropagation(); // the arrow keys move a slider, they do not ride the bike
      if (e.key === "Escape") this.element.close();
    });
  }

  toggle() {
    if (this.element.open) this.element.close();
    else this.element.show();
  }

  show(settings: Settings, timeOfDay: TimeOfDay) {
    this.garage.dispatchEvent(new Event("shown"));
    this.settings = settings;
    this.timeOfDay = timeOfDay;
    const active = document.activeElement?.id;
    this.body.replaceChildren(...this.sections(settings));
    if (active) this.body.querySelector<HTMLElement>(`#${CSS.escape(active)}`)?.focus();
  }

  ips(value: number) {
    this.measure.textContent = value ? `${Math.round(value)} images par seconde` : "";
  }

  private sections(r: Settings) {
    return [
      group(
        "Graphismes",
        choice("preset", this.mobile ? PRESETS.filter(([name]) => name !== "ultra") : PRESETS, presetOf(r), (name) =>
          this.actions.change({ ...r, ...preset(name) }),
        ),
        el("p", { class: "label" }, this.advice(r)),
      ),
      this.details(
        el("p", { class: "label" }, "Qualité des lumières"),
        choice("quality", QUALITIES, r.quality, (q) => this.actions.change(withQuality(r, q))),
        el("p", { class: "label" }, "Textures"),
        choice("textures", TEXTURES, r.textures, (textures) => this.actions.change({ ...r, textures })),
        el("p", { class: "label" }, "Images par seconde"),
        choice("limit", limits(), r.limit, (limit) => this.actions.change({ ...r, limit })),
        this.check("fineness-auto", "Netteté automatique, pour rester fluide", r.fineness === null, (yes) => ({ fineness: yes ? null : 1 })),
        ...(r.fineness === null
          ? []
          : [
              this.slider(
                "fineness",
                "Netteté",
                r.fineness,
                FINENESS,
                (v) => ({ fineness: v }),
                (v) => `${Math.round(v * 100)}%`,
              ),
            ]),
        this.check("contact", "Ombres de contact", r.contact, (contact) => ({ contact })),
        this.check("reflections", "Reflets", r.reflections, (reflections) => ({ reflections })),
        this.check("blur", "Flou de mouvement", r.blur, (blur) => ({ blur })),
      ),
      group(
        "Moment",
        choice("timeOfDay", TIMES_OF_DAY, this.timeOfDay, (m) => this.actions.timeOfDay(m)),
      ),
      group(
        "Mon garage",
        this.garage,
        el("p", { class: "label" }, "Moteur"),
        choice("motor", MOTORS, r.motor, (motor) => this.actions.change({ ...r, motor })),
        this.check("gentle", "Freiner tout seul devant les passants", r.gentle, (gentle) => ({ gentle })),
        this.check("damage", "La voiture s'abîme dans les chocs", r.damage, (damage) => ({ damage })),
        this.check("mends", "Elle se répare seule après une minute sans choc", r.mends, (mends) => ({ mends })),
      ),
      group(
        "Son",
        this.slider(
          "volume",
          "Volume",
          r.volume,
          { min: 0, max: 1 },
          (volume) => ({ volume }),
          (v) => `${Math.round(v * 100)}%`,
        ),
        this.check("voices", "Voix des passants", r.voices, (voices) => ({ voices })),
      ),
      group(
        "Confort",
        this.check("counter", "Afficher les images par seconde", r.counter, (counter) => ({ counter })),
        this.slider(
          "look",
          "Vitesse du regard",
          r.look,
          LOOK,
          (look) => ({ look }),
          (v) => `× ${v.toFixed(1).replace(".", ",")}`,
        ),
      ),
      ...(this.mobile ? [] : [this.keyboard()]),
    ];
  }

  /** The keys, one per line: a click, then the new key. */
  private keyboard() {
    const lines = el("div", { class: "keys" });
    const draw = () =>
      lines.replaceChildren(
        ...ACTIONS.map(([action, what]) => {
          const b = el("button", { type: "button", "aria-label": `Changer la touche : ${what}` }, keys.name(action));
          b.addEventListener("click", () => this.listen(b, action, draw));
          return el("label", {}, el("span", {}, what), b);
        }),
      );
    draw();
    const usual = el("button", { type: "button" }, "Touches d'origine");
    usual.addEventListener("click", () => {
      keys.reset();
      draw();
    });
    const box = el("details", { open: this.keyed }, el("summary", {}, "Touches du clavier"), el("div", {}, lines, usual));
    box.addEventListener("toggle", () => {
      this.keyed = box.open;
    });
    return box;
  }
  /** The player opened the list of keys. */
  private keyed = false;

  /** Waits for the next key and gives it to this action. */
  private listen(button: HTMLButtonElement, action: Action, done: () => void) {
    button.textContent = "Appuie…";
    button.classList.add("waiting");
    const end = new AbortController();
    const finish = () => {
      end.abort();
      done();
    };
    button.addEventListener(
      "keydown",
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "Escape") return finish();
        keys.hear(e.code, e.key);
        if (keys.bind(action, e.code)) finish();
        else button.textContent = "Pas celle-là";
      },
      { signal: end.signal },
    );
    button.addEventListener("blur", finish, { signal: end.signal });
  }

  /** One line to know which preset to pick. */
  private advice(r: Settings) {
    const chosen = presetOf(r);
    if (!chosen) return "Réglages personnalisés.";
    if (chosen === recommended(this.mobile)) return "Conseillé pour ton appareil.";
    const order = PRESETS.map(([name]) => name);
    const heavier = order.indexOf(chosen) > order.indexOf(recommended(this.mobile));
    return heavier ? "Plus beau, mais demande une bonne carte graphique." : "Plus léger et plus fluide.";
  }

  /** Every image setting, one by one, folded until asked for. */
  private details(...content: HTMLElement[]) {
    const box = el("details", { open: this.detailed }, el("summary", {}, "Réglages détaillés"), el("div", {}, ...content));
    box.addEventListener("toggle", () => {
      this.detailed = box.open;
    });
    return box;
  }

  private check(id: string, text: string, value: boolean, change: (yes: boolean) => Partial<Settings>) {
    const input = el("input", { type: "checkbox", id, checked: value });
    input.addEventListener("change", () => this.applied(change(input.checked)));
    return el("label", { class: "check" }, input, text);
  }

  private slider(
    id: string,
    text: string,
    value: number,
    { min, max }: { min: number; max: number },
    change: (v: number) => Partial<Settings>,
    write: (v: number) => string,
  ) {
    const input = el("input", { type: "range", id, min: String(min), max: String(max), step: "0.05", value: String(value) });
    const lu = el("output", {}, write(value));
    input.addEventListener("input", () => {
      lu.textContent = write(input.valueAsNumber);
    });
    input.addEventListener("change", () => this.applied(change(input.valueAsNumber)));
    return el("label", { class: "slider" }, el("span", {}, text), input, lu);
  }

  private applied(change: Partial<Settings>) {
    if (this.settings) this.actions.change({ ...this.settings, ...change });
  }
}

const group = (title: string, ...content: HTMLElement[]) => el("fieldset", {}, el("legend", {}, title), ...content);
