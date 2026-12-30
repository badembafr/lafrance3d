import type { Zone } from "../data/zone.ts";
import { ACTIONS, type Action, keys } from "../game/keys.ts";
import type { Mode } from "../game/state.ts";
import { install, needsIcon } from "../home/install.ts";
import { SHARED_CREDITS } from "../project.ts";
import { el } from "../shared/dom.ts";
import { Gauge } from "./gauge.ts";
import { type IconName, icon } from "./icons.ts";

export type Pedal = "gas" | "brake" | "handbrake";
export interface DashboardActions {
  mode: (mode: Mode) => void;
  timeOfDay: () => void;
  settings: () => void;
  sound: () => void;
  volume: (volume: number) => void;
  photo: () => void;
  toggleInterface: () => void;
  map: () => void;
  spot: () => void;
  view: () => void;
  hop: () => void;
  strike: () => void;
  ringBell: (held: boolean) => void;
  flash: (held: boolean) => void;
  pedal: (pedal: Pedal, held: boolean) => void;
}

const MODES: [Mode, string][] = [
  ["flyover", "Survol"],
  ["bike", "Vélo"],
  ["car", "Voiture"],
  ["foot", "À pied"],
  ["tour", "Balade"],
];
/** Keys and what they do, in the order they are shown; on a phone, one sentence. "walk" stands for the four keys that move. */
const HINTS: Record<Mode, { keys: [Action | "walk" | (string & {}), string][]; finger: string }> = {
  flyover: {
    keys: [
      ["Glisser", "se déplacer"],
      ["Clic droit", "tourner"],
      ["Molette", "zoomer"],
      ["Clic sur une rue", "s'y poser"],
    ],
    finger: "Un doigt pour te déplacer, deux pour tourner et zoomer. Touche une rue pour t'y poser.",
  },
  bike: {
    keys: [
      ["walk", "rouler"],
      ["fast", "sprint"],
      ["jump", "saut"],
      ["act", "sonnette"],
      ["ride", "descendre"],
    ],
    finger: "Pouce gauche pour rouler, pouce droit pour regarder.",
  },
  car: {
    keys: [
      ["walk", "conduire"],
      ["jump", "frein à main"],
      ["act", "klaxon"],
      ["behind", "derrière"],
      ["view", "cockpit"],
      ["ride", "descendre"],
    ],
    finger: "Pouce gauche pour tourner, pédales à droite.",
  },
  foot: {
    keys: [
      ["walk", "marcher"],
      ["fast", "courir"],
      ["jump", "sauter, plonger"],
      ["act", "parler"],
      ["ride", "monter à bord"],
      ["strike", "frapper"],
    ],
    finger: "Pouce gauche pour marcher, pouce droit pour regarder.",
  },
  tour: { keys: [["walk", "reprendre le guidon"]], finger: "La balade suit les vraies rues. Touche l'écran à gauche pour reprendre." },
};
/** Said one at a time to whoever stops for a while. `{action}` becomes the name of the key. */
const TIPS: Partial<Record<Mode, string[]>> = {
  car: [
    "Tiens {behind} pour voir derrière toi.",
    "{jump} en plein virage : la voiture dérape.",
    "{map} ouvre la carte : clique une rue pour lancer le GPS.",
    "Voiture abîmée ? Arrête-toi devant un garage.",
    "{lights} : pleins phares. {flash} : appel de phares.",
    "La nuit il pleut : freine plus tôt, ça glisse.",
    "{switchCar} change de voiture.",
    "{ride} pour descendre, une fois à l'arrêt.",
  ],
  bike: [
    "{jump} pour sauter.",
    "{wheelie} en roulant : roue arrière.",
    "Rends le vélo à une station avec {ride}.",
    "{map} ouvre la carte et le GPS.",
  ],
  foot: [
    "{ride} devant une portière : la voiture est à toi, garée ou au feu rouge.",
    "{strike} ou le clic : coup de poing. Certains se défendent !",
    "{jump} face à un mur ou un grillage : tu l'escalades.",
    "{jump} au bord de l'eau : tu plonges.",
    "Approche-toi d'un passant et parle-lui avec {act}.",
    "La barque et la péniche se pilotent : {ride} à côté.",
    "{interface} cache tous les boutons.",
  ],
};
const HELP_DURATION = 6500;
const NOTICE_DURATION = 3200;
/** Speed at which the arc is full, in m/s. */
const FULL = { car: 70, bike: 12 };

/** Everything shown over the 3D view: thin glass, small icons, and nothing in the middle. */
export class Dashboard {
  readonly scene: HTMLElement;
  readonly canvas = el("canvas", { class: "view3d", "aria-label": "Vue 3D du quartier" });
  readonly map = el("canvas", { class: "map", width: "340", height: "340", role: "button", tabindex: "0", "aria-label": "Ouvrir la carte" });
  readonly stick = el("div", { class: "stick", hidden: true }, el("i"));
  private readonly gauge = new Gauge();
  private readonly soundButton: HTMLButtonElement;
  /** Volume, next to the sound button: set it without opening the settings. */
  private readonly volume = el("input", { type: "range", min: "0", max: "1", step: "0.02", hidden: true, "aria-label": "Volume du son" });
  private readonly timeButton: HTMLButtonElement;
  private readonly counter = el("output", { hidden: true });
  private readonly contextButton = el("button", { class: "glass", hidden: true });
  /** Driver's seat or outside view, while driving a car. */
  private readonly viewButton = el("button", { class: "glass", hidden: true });
  private readonly modeButtons: [Mode, HTMLButtonElement][];
  private readonly thumbs: Record<"gas" | "brake" | "handbrake" | "hop" | "strike" | "bell" | "flash", HTMLButtonElement>;
  private readonly street = el("strong");
  /** Under the street: the town, or the distance left when the GPS is on. */
  private readonly under = el("span");
  private readonly locator: HTMLElement;
  private readonly banner = el("p", { class: "place" });
  private readonly speech = el("p", { class: "speech glass", role: "status", hidden: true });
  private readonly help = el("p", { class: "help" });
  private town: string;
  private noticeUntil = 0;
  private place = "";
  private helping = 0;
  /** The advice to hold the phone sideways was given. */
  private advised = false;

  constructor(
    zone: Zone,
    private readonly mobile: boolean,
    actions: DashboardActions,
  ) {
    this.town = zone.place;
    const button = (name: string, image: IconName, action: () => void, more: Record<string, string> = {}) =>
      onClick(el("button", { type: "button", title: name, "aria-label": name, ...more }, icon(image)), action);

    this.map.addEventListener("click", actions.map);
    this.map.addEventListener("keydown", (e) => {
      if (e.key === "Enter") actions.map();
    });
    this.soundButton = button("Activer le son", "mute", actions.sound);
    this.timeButton = button("Moment de la journée", "day", actions.timeOfDay);
    this.volume.addEventListener("input", () => actions.volume(Number(this.volume.value)));
    // The arrow keys move the slider without moving the player; once released, the keyboard goes back to the game.
    this.volume.addEventListener("keydown", (e) => e.stopPropagation());
    this.volume.addEventListener("pointerup", () => this.volume.blur());

    this.modeButtons = MODES.map(([mode, name]) => {
      // On a phone, only the current way to move is shown: a touch unfolds the others.
      const b = button(name, mode, () => {
        const unfolds = this.mobile && this.scene.dataset.mode === mode;
        this.scene.classList.toggle("choosing", unfolds && !this.scene.classList.contains("choosing"));
        if (!unfolds) actions.mode(mode);
      });
      b.append(el("span", {}, name));
      return [mode, b];
    });
    const holding = (name: string, image: IconName, which: string, press: (held: boolean) => void) => {
      const b = el("button", { type: "button", class: `glass ${which}`, "aria-label": name }, icon(image));
      b.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        press(true);
      });
      for (const end of ["pointerup", "pointercancel", "pointerleave"]) b.addEventListener(end, () => press(false));
      return b;
    };
    const pedal = (name: string, image: IconName, which: Pedal) => holding(name, image, which, (held) => actions.pedal(which, held));
    this.thumbs = {
      handbrake: pedal("Frein à main", "slide", "handbrake"),
      flash: holding("Appel de phares", "beam", "flash", actions.flash),
      bell: holding("Sonnette ou klaxon", "bell", "bell", actions.ringBell),
      hop: button("Sauter", "jump", actions.hop, { class: "glass hop" }),
      strike: button("Frapper", "fist", actions.strike, { class: "glass strike" }),
      brake: pedal("Freiner ou reculer", "brake", "brake"),
      gas: pedal("Accélérer", "gas", "gas"),
    };
    this.locator = el("div", { class: "locator", hidden: true }, this.map, el("p", {}, this.street, this.under));

    this.scene = el(
      "div",
      { class: "scene" },
      this.canvas,
      el("a", { class: "back glass", href: "#", title: "Changer de quartier", "aria-label": "Changer de quartier" }, icon("home")),
      el(
        "div",
        { class: "toolbar glass" },
        this.counter,
        this.volume,
        this.soundButton,
        this.timeButton,
        button("Photo", "photo", actions.photo),
        ...(document.fullscreenEnabled || (this.mobile && needsIcon()) ? [button("Plein écran", "screen", () => void this.fillScreen())] : []),
        button("Réglages", "settings", actions.settings),
        button(this.mobile ? "Masquer les boutons" : `Masquer les boutons (${keys.name("interface")})`, "eye", actions.toggleInterface),
        ...(this.mobile ? [button("Plus de boutons", "more", () => this.scene.classList.toggle("more"), { class: "more" })] : []),
      ),
      button("Afficher les boutons", "eye", actions.toggleInterface, { class: "restore" }),
      this.locator,
      this.gauge.element,
      this.banner,
      el("nav", { class: "modes glass", "aria-label": "Mode de déplacement" }, ...this.modeButtons.map(([, b]) => b)),
      this.stick,
      el("div", { class: "thumbs", hidden: true }, ...Object.values(this.thumbs)),
      el("div", { class: "prompts" }, onClick(this.contextButton, actions.spot), onClick(this.viewButton, actions.view)),
      this.speech,
      this.help,
      el("details", { class: "credits" }, el("summary", {}, `${digest(zone)} `, el("u", {}, "Crédits")), el("p", {}, credits(zone))),
    );
  }

  mode(mode: Mode) {
    const riding = mode === "bike" || mode === "car" || mode === "tour";
    const driving = mode === "car";
    for (const [m, b] of this.modeButtons) b.setAttribute("aria-pressed", String(m === mode));
    this.explain(mode);
    this.locator.hidden = mode === "flyover";
    this.gauge.element.hidden = !riding;
    const touch = this.mobile && mode !== "flyover" && mode !== "tour";
    this.stick.hidden = !touch;
    this.stick.classList.toggle("wide", driving);
    this.thumbs.gas.parentElement!.hidden = !touch;
    for (const name of ["gas", "brake", "handbrake", "flash"] as const) this.thumbs[name].hidden = !driving;
    this.thumbs.hop.hidden = driving;
    this.thumbs.strike.hidden = mode !== "foot";
    this.thumbs.bell.hidden = mode === "foot";
    if (mode === "flyover") this.contextButton.hidden = true;
    this.viewButton.hidden = !driving;
    this.scene.dataset.mode = mode;
  }

  private tip = 0;
  /** The player has stopped for a while: the keys come back with one tip, and stay until they move again. */
  remind(mode: Mode, yes: boolean) {
    if (!yes) return this.help.classList.add("gone");
    const tips = TIPS[mode];
    if (!tips || this.mobile) return;
    const said = tips[this.tip++ % tips.length].split(/\{(\w+)\}/).map((part, i) => (i % 2 ? el("kbd", {}, keys.name(part as Action)) : part));
    this.explain(mode);
    clearTimeout(this.helping);
    this.help.append(el("span", { class: "tip" }, ...said));
  }

  /** What to do with the keys or the thumbs, for a few seconds. */
  private explain(mode: Mode) {
    const { keys: list, finger } = HINTS[mode];
    // Upright works too, but sideways shows twice as much street: said once.
    if (this.mobile && mode !== "flyover" && !this.advised && matchMedia("(orientation: portrait)").matches) {
      this.advised = true;
      return this.hint(["Couche ton téléphone : on voit bien mieux la rue."]);
    }
    const name = (key: string) => (key === "walk" ? keys.walk : ACTIONS.some(([a]) => a === key) ? keys.name(key as Action) : key);
    this.hint(this.mobile ? [finger] : list.map(([key, what]) => el("span", {}, el("kbd", {}, name(key)), what)));
  }

  /** While the game holds the mouse, the buttons step back, and the way out is shown. */
  mouse(captured: boolean) {
    this.scene.classList.toggle("aiming", captured);
    if (captured) this.hint([el("span", {}, el("kbd", {}, "Échap"), "récupérer la souris")]);
  }

  private hint(words: (Node | string)[]) {
    this.help.replaceChildren(...words);
    this.help.classList.remove("gone");
    clearTimeout(this.helping);
    this.helping = window.setTimeout(() => this.help.classList.add("gone"), HELP_DURATION);
  }

  /** Browsers only accept it right after a key or a touch. */
  async fillScreen() {
    if (!document.fullscreenEnabled) return needsIcon() ? install() : undefined;
    if (document.fullscreenElement) return document.exitFullscreen();
    await document.documentElement.requestFullscreen().catch(() => {});
  }

  timeOfDay(name: string, night: boolean) {
    this.timeButton.title = `Moment : ${name}`;
    this.timeButton.setAttribute("aria-label", this.timeButton.title);
    this.timeButton.replaceChildren(icon(night ? "night" : "day"));
  }

  /** Frames per second; 0 to show nothing. */
  measure(ips: number) {
    this.counter.hidden = !ips;
    this.counter.textContent = `${Math.round(ips)} img/s`;
  }

  sound(active: boolean) {
    const name = active ? "Couper le son" : "Activer le son";
    this.soundButton.title = name;
    this.soundButton.setAttribute("aria-label", name);
    this.soundButton.replaceChildren(icon(active ? "sound" : "mute"));
    this.volume.hidden = !active;
  }

  /** Places the volume slider, from 0 to 1. */
  placeVolume(volume: number) {
    this.volume.value = String(volume);
  }

  /** `left`: meters left to the goal of the GPS, or 0. */
  guide(left: number) {
    this.under.classList.toggle("guided", left > 0);
    this.under.textContent =
      left > 0
        ? `GPS : ${left < 950 ? `${Math.max(10, Math.round(left / 10) * 10)} m` : `${(left / 1000).toFixed(1).replace(".", ",")} km`}`
        : this.town;
  }

  rollOn(speed: number, driving: boolean, street: string) {
    this.gauge.show(speed, driving ? FULL.car : FULL.bike);
    this.street.textContent = street;
  }

  /** At the helm of a boat, the speed shows on foot too. */
  sailing(yes: boolean) {
    if (this.scene.dataset.mode === "foot") this.gauge.element.hidden = !yes;
  }

  /** Context button, with the key that does the same thing, or nothing. */
  spot(text: string | null, key: string, urgent = false) {
    this.contextButton.hidden = !text;
    // What matters now is shown in the middle, even on a phone where the rest is folded.
    this.scene.classList.toggle("urgent", urgent);
    if (text) this.label(this.contextButton, text, key);
  }

  /** Name of the other view, on its button. */
  view(inside: boolean) {
    this.label(this.viewButton, inside ? "Vue extérieure" : "Vue cockpit", keys.name("view"));
  }

  private label(button: HTMLElement, text: string, key: string) {
    if (button.dataset.text === text + key) return;
    button.dataset.text = text + key;
    button.replaceChildren(...(this.mobile ? [] : [el("kbd", {}, key)]), text);
  }

  /** Just the game: only the speed and the touch controls remain. */
  get bare() {
    return this.scene.classList.contains("bare");
  }
  set bare(hidden: boolean) {
    this.scene.classList.toggle("bare", hidden);
  }

  /** The player walks into another district: only a new town is worth a message. */
  enter(town: string) {
    if (town !== this.town) this.announce(town);
    this.town = town;
  }

  /** One-off message: it takes precedence over place names for three seconds. */
  announce(text: string) {
    this.noticeUntil = performance.now() + NOTICE_DURATION;
    this.place = text;
    this.banner.textContent = text;
    this.banner.classList.add("seen");
  }

  /** What someone met in the street says; an empty string closes the bubble. */
  speak(words: string) {
    this.speech.hidden = !words;
    this.speech.textContent = words;
  }

  /** Place being passed, or an empty string. */
  pass(place: string) {
    if (place === this.place || performance.now() < this.noticeUntil) return;
    this.place = place;
    if (place) this.banner.textContent = place;
    this.banner.classList.toggle("seen", place !== "");
  }

  /** Makes the view visible: until then, it gets ready behind the home page. */
  ready() {
    this.scene.classList.add("ready");
  }
}

/** The button hands the keyboard back to the game after each click. */
function onClick<B extends HTMLButtonElement>(button: B, action: () => void) {
  button.addEventListener("click", () => {
    action();
    button.blur();
  });
  return button;
}

const digest = (zone: Zone) =>
  `© ${zone.credits
    .map((c) => c.author.split(" (")[0])
    .slice(0, 3)
    .join(", ")}.`;
const credits = (zone: Zone) => `Données : ${zone.credits.map((c) => `${c.source}, ${c.author} (${c.licence})`).join(" ; ")}. ${SHARED_CREDITS}`;
