import { storage } from "../shared/storage.ts";

/** Everything a key can ask for. */
export type Action =
  | "advance"
  | "back"
  | "left"
  | "right"
  | "fast"
  | "jump"
  | "ride"
  | "act"
  | "strike"
  | "lights"
  | "flash"
  | "behind"
  | "view"
  | "switchCar"
  | "swap"
  | "map"
  | "time"
  | "photo"
  | "interface"
  | "wheelie"
  | "settings";

/**
 * Keys as physical places, named after an American keyboard: the hand never moves, whatever the letters say.
 * Same habits as in the big driving games. `Semicolon` is where the French M is.
 */
const DEFAULTS: Record<Action, string[]> = {
  advance: ["KeyW", "ArrowUp"],
  back: ["KeyS", "ArrowDown"],
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
  fast: ["ShiftLeft", "ShiftRight"],
  jump: ["Space"],
  ride: ["KeyF"],
  act: ["KeyE"],
  strike: ["KeyR"],
  lights: ["KeyH"],
  flash: ["KeyL"],
  behind: ["KeyC"],
  view: ["KeyV"],
  switchCar: ["KeyG"],
  swap: ["KeyB"],
  map: ["KeyM", "Semicolon"],
  time: ["KeyN"],
  photo: ["KeyP"],
  interface: ["KeyU"],
  wheelie: ["KeyX"],
  settings: ["KeyK"],
};
/** What each one does, for the settings, in the order they are shown. */
export const ACTIONS: [Action, string][] = [
  ["advance", "Avancer"],
  ["back", "Freiner, reculer"],
  ["left", "Gauche"],
  ["right", "Droite"],
  ["fast", "Courir, pédaler à fond"],
  ["jump", "Frein à main, saut, plonger"],
  ["ride", "Monter, descendre"],
  ["act", "Klaxon, parler, agir"],
  ["strike", "Frapper, à pied"],
  ["behind", "Regarder derrière"],
  ["view", "Vue cockpit"],
  ["lights", "Pleins phares"],
  ["flash", "Appel de phares"],
  ["switchCar", "Changer de voiture"],
  ["swap", "Voiture ou vélo"],
  ["wheelie", "Roue arrière à vélo"],
  ["map", "Carte et GPS"],
  ["time", "Moment de la journée"],
  ["photo", "Photo"],
  ["interface", "Jouer sans boutons"],
  ["settings", "Réglages"],
];
/** Keys that the browser or the system keeps for itself. */
const FORBIDDEN = /^(Control|Meta|Alt|OS|Escape|Tab|CapsLock|F\d|ContextMenu|PrintScreen|Lang|Power|Media|Browser)/;
const SPECIAL: Record<string, string> = {
  Space: "Espace",
  ShiftLeft: "Maj",
  ShiftRight: "Maj droite",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Enter: "Entrée",
  Backspace: "Retour",
  Backquote: "²",
};
/** Letters that move between an American keyboard and a French one. */
const AZERTY: Record<string, string> = { KeyW: "Z", KeyA: "Q", KeyQ: "A", KeyZ: "W", Semicolon: "M", KeyM: "," };

/** The keys of the player: they can be changed, they are remembered, and each one is shown with the letter of the real keyboard. */
export class Keys {
  private bound: Record<Action, string[]> = structuredClone(DEFAULTS);
  /** Letter printed on each key, as the browser says or as seen when it was pressed. */
  private readonly letters = new Map<string, string>();
  private readonly french = typeof navigator !== "undefined" && /^fr/i.test(navigator.language);

  constructor() {
    try {
      const saved = JSON.parse(storage.read("keys") ?? "null") as Partial<Record<Action, unknown>> | null;
      for (const [action] of ACTIONS) {
        const codes = saved?.[action];
        if (Array.isArray(codes) && codes.every((c) => typeof c === "string" && /^[A-Za-z0-9]{1,20}$/.test(c))) this.bound[action] = codes;
      }
    } catch {
      // unreadable: the usual keys
    }
    type Layout = { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } };
    void (globalThis.navigator as (Navigator & Layout) | undefined)?.keyboard
      ?.getLayoutMap?.()
      .then((map) => {
        for (const [code, letter] of map) this.letters.set(code, letter.toUpperCase());
      })
      .catch(() => {});
  }

  of(action: Action) {
    return this.bound[action];
  }

  /** What this key asks for, if it asks for something. */
  read(code: string): Action | null {
    for (const [action] of ACTIONS) if (this.bound[action].includes(code)) return action;
    return null;
  }

  /** Learns the letter of a key when it is pressed. */
  hear(code: string, key: string) {
    if (/^\S$/.test(key) && !this.letters.has(code)) this.letters.set(code, key.toUpperCase());
  }

  /** What is written on the key. */
  letter(code: string) {
    const known = SPECIAL[code] ?? this.letters.get(code) ?? (this.french ? AZERTY[code] : undefined);
    return known ?? code.replace(/^Key|^Digit|^Numpad/, "");
  }

  /** Name of the main key of an action. */
  name(action: Action) {
    return this.letter(this.bound[action][0] ?? "");
  }

  /** ZQSD, WASD or whatever the player chose. */
  get walk() {
    return (["advance", "left", "back", "right"] as const).map((a) => this.name(a)).join("");
  }

  /** Gives a key to an action; whoever had it takes the old one in exchange. Returns false for a key that cannot be used. */
  bind(action: Action, code: string) {
    if (FORBIDDEN.test(code) || !code) return false;
    const old = this.bound[action][0];
    const other = this.read(code);
    if (other && other !== action) this.bound[other] = this.bound[other].map((c) => (c === code ? old : c));
    this.bound[action] = [code, ...this.bound[action].slice(1).filter((c) => c !== code)];
    storage.write("keys", JSON.stringify(this.bound));
    return true;
  }

  reset() {
    this.bound = structuredClone(DEFAULTS);
    storage.write("keys", JSON.stringify(this.bound));
  }
}

/** One set of keys for the whole page. */
export const keys = new Keys();
