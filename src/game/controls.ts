import { clamp } from "../shared/geometry.ts";
import { type Action, keys } from "./keys.ts";
import type { Command } from "./riding.ts";
import type { Mode } from "./state.ts";

/** What keys and gestures trigger in the game session. */
export interface Actions {
  mode: () => Mode;
  inPhotoMode: () => boolean;
  photo: () => void;
  nextTimeOfDay: () => void;
  map: () => void;
  settings: () => void;
  /** A panel is open over the game. Returns true if it was closed. */
  closePanel: () => boolean;
  /** Horn or bell, while the key is held; on foot, talks to whoever is there. */
  act: (held: boolean) => void;
  /** Full beam, while the key is held: "let me through", "after you". */
  flash: (held: boolean) => void;
  /** Full beam, until asked again. */
  lights: () => void;
  /** Looks back, while the key is held. */
  behind: (held: boolean) => void;
  /** Fists and feet, on foot. */
  strike: () => void;
  getOnOrOff: () => void;
  /** Takes the car, or gives it back for the bike. */
  car: () => void;
  switchCar: () => void;
  /** From the driver's seat, or from behind the car. */
  switchView: () => void;
  /** Shows or hides everything drawn over the game. */
  toggleInterface: () => void;
  interfaceHidden: () => boolean;
  /** The mouse was handed over to the game, or given back. */
  mouse: (captured: boolean) => void;
  hop: () => void;
  /** The player takes over during the guided tour. */
  takeOver: () => void;
  /** Click on the district, in aerial view, in window pixels. */
  pose: (x: number, y: number) => void;
}

/** In aerial view, two keys turn around the aimed point. */
const PIVOT_LEFT = ["KeyQ"];
const PIVOT_RIGHT = ["KeyE"];
/** Distance the thumb travels to give everything, as a share of the stick. */
const REACH = 0.42;

/** Keyboard, mouse and fingers, brought down to a single driving command. */
export class Controls {
  /** Look asked by the mouse or the finger, in radians: to the right and down. */
  readonly look = { dx: 0, dy: 0 };
  /** Time of the last manual look. */
  lastLook = -99;
  /** Look speed, set by the player. */
  sensitivity = 1;
  private readonly pressed = new Set<string>();
  private lastSign = 0;
  private readonly thumb = { x: 0, y: 0, id: -1 };
  private readonly finger = { x: 0, y: 0, id: -1 };
  private readonly click = { x: 0, y: 0, t: 0, alone: false, consumed: false };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly stick: HTMLElement,
    private readonly actions: Actions,
    private readonly clock: () => number,
    signal: AbortSignal,
  ) {
    const o = { signal };
    addEventListener("keydown", (e) => this.pressing(e), o);
    addEventListener("keyup", (e) => this.letGo(e.code), o);
    addEventListener("blur", () => this.letGoAll(), o);
    canvas.addEventListener("pointerdown", (e) => this.press(e), o);
    canvas.addEventListener("pointerup", (e) => this.clickEnd(e), o);
    addEventListener("pointermove", (e) => this.slide(e), o);
    canvas.addEventListener("click", () => this.captureMouse(), o);
    document.addEventListener(
      "mousemove",
      (e) => {
        if (this.captured) this.turnHead(e.movementX, e.movementY);
      },
      o,
    );
    // Escape releases the mouse before the page hears about it: the buttons come back with the pointer.
    document.addEventListener(
      "pointerlockchange",
      () => {
        actions.mouse(this.captured);
        if (!this.captured && actions.interfaceHidden()) actions.toggleInterface();
      },
      o,
    );
    addEventListener("pointerup", (e) => this.release(e), o);
    addEventListener("pointercancel", (e) => this.release(e), o);
    // Two quick taps, or two fingers, never zoom the page: there would be no way back.
    // Only on the game: anywhere else, a phone waits for this answer before it scrolls, and the home page stayed stuck while the city was being built.
    const scene = canvas.closest(".scene") ?? canvas;
    for (const kind of ["dblclick", "gesturestart"]) scene.addEventListener(kind, (e) => e.preventDefault(), o);
    stick.addEventListener(
      "pointerdown",
      (e) => {
        this.thumb.id = e.pointerId;
        e.preventDefault();
      },
      o,
    );
  }

  get lookingManually() {
    return this.finger.id >= 0;
  }

  /** The mouse is handed to the game: it turns the head without holding a button. */
  get captured() {
    return document.pointerLockElement === this.canvas;
  }

  /** Touch pedals, while they are held. */
  readonly pedals = { gas: false, brake: false, handbrake: false };

  free() {
    if (this.captured) document.exitPointerLock();
    this.letGoAll();
  }

  private letGo(code: string) {
    this.pressed.delete(code);
    const action = keys.read(code);
    if (action === "act") this.actions.act(false);
    if (action === "flash") this.actions.flash(false);
    if (action === "behind") this.actions.behind(false);
  }

  private letGoAll() {
    this.pressed.clear();
    this.actions.act(false);
    this.actions.flash(false);
    this.actions.behind(false);
  }

  /** Time since the last key, click or move of the mouse, in seconds of play. */
  get idle() {
    return this.clock() - this.lastSign;
  }

  /** A click in the street hands the mouse over to the game: it turns the view without holding a button. Escape gives it back. */
  private captureMouse() {
    if (this.click.consumed || this.actions.mode() === "flyover" || this.actions.inPhotoMode() || !matchMedia("(pointer: fine)").matches) return;
    const requested = this.canvas.requestPointerLock?.() as Promise<void> | undefined;
    requested?.catch(() => {});
  }

  private turnHead(dx: number, dy: number) {
    // Some browsers send a move without its size when the mouse is handed over: once added, it would never leave the view.
    if (!Number.isFinite(dx + dy)) return;
    const speed = (this.captured ? 0.0024 : 0.005) * this.sensitivity;
    this.look.dx += dx * speed;
    this.look.dy = clamp(this.look.dy + dy * speed, -0.45, 1.15);
    this.lastLook = this.lastSign = this.clock();
  }

  read(): Command {
    const pressed = (codes: string[]) => (codes.some((c) => this.pressed.has(c)) ? 1 : 0);
    const { pedals, thumb } = this;
    // In the car, the left thumb only steers: the right one has the pedals.
    const y = this.actions.mode() === "car" ? 0 : thumb.y;
    return {
      advance: Math.min(1, pressed(keys.of("advance")) + Number(pedals.gas) + Math.max(0, -y)),
      brake: Math.min(1, pressed(keys.of("back")) + Number(pedals.brake) + Math.max(0, y)),
      // Gentle around the center, full at the edge.
      turn: clamp(pressed(keys.of("right")) - pressed(keys.of("left")) + Math.sign(thumb.x) * Math.abs(thumb.x) ** 1.25, -1, 1),
      // A finger all the way to the edge of the stick: sprint, in any direction on foot.
      fast: pressed(keys.of("fast")) > 0 || (this.actions.mode() === "foot" ? Math.hypot(thumb.x, y) > 0.93 : y < -0.93),
      wheelie: pressed(keys.of("wheelie")) > 0,
      handbrake: pressed(keys.of("jump")) > 0 || pedals.handbrake,
      pivot: pressed(PIVOT_RIGHT) - pressed(PIVOT_LEFT),
      touch: this.thumb.id >= 0,
    };
  }

  private pressing(e: KeyboardEvent) {
    this.lastSign = this.clock();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    keys.hear(e.code, e.key);
    const { actions } = this;
    const once = !e.repeat;
    if (e.code === "Escape") {
      if (actions.inPhotoMode()) actions.photo();
      else if (!actions.closePanel() && actions.interfaceHidden()) actions.toggleInterface();
      return;
    }
    const flying = actions.mode() === "flyover";
    const action = keys.read(e.code);
    if (!action && !(flying && [...PIVOT_LEFT, ...PIVOT_RIGHT].includes(e.code))) return;
    if (action === "photo") return once ? actions.photo() : undefined;
    if (actions.inPhotoMode()) return;
    const anywhere: Partial<Record<Action, () => void>> = {
      map: actions.map,
      interface: actions.toggleInterface,
      time: actions.nextTimeOfDay,
      settings: actions.settings,
    };
    const street: Partial<Record<Action, () => void>> = {
      act: () => actions.act(true),
      flash: () => actions.flash(true),
      behind: () => actions.behind(true),
      lights: actions.lights,
      ride: actions.getOnOrOff,
      strike: actions.strike,
      view: actions.switchView,
      switchCar: actions.switchCar,
      swap: actions.car,
    };
    const asked = action && (anywhere[action] ?? (flying ? undefined : street[action]));
    if (asked) return once ? asked() : undefined;
    e.preventDefault();
    if (!flying) {
      if (actions.mode() === "tour") actions.takeOver();
      if (action === "jump" && once) actions.hop();
    }
    this.pressed.add(e.code);
  }

  private press(e: PointerEvent) {
    this.lastSign = this.clock();
    if (this.captured && e.button === 0) this.actions.strike();
    Object.assign(this.click, { x: e.clientX, y: e.clientY, t: performance.now(), alone: e.isPrimary, consumed: false });
    const mode = this.actions.mode();
    // The stick comes under the thumb, wherever it lands on the left of the screen.
    if (e.pointerType !== "mouse" && mode !== "flyover" && this.thumb.id < 0 && e.clientX < innerWidth * 0.45 && e.clientY > innerHeight * 0.3) {
      if (mode === "tour") this.actions.takeOver();
      this.thumb.id = e.pointerId;
      this.stick.style.left = `${e.clientX - this.stick.offsetWidth / 2}px`;
      this.stick.style.top = `${e.clientY - this.stick.offsetHeight / 2}px`;
      this.stick.classList.add("held");
      return;
    }
    if (mode !== "flyover" && this.finger.id < 0) {
      Object.assign(this.finger, { id: e.pointerId, x: e.clientX, y: e.clientY });
    }
  }

  private clickEnd(e: PointerEvent) {
    const { click } = this;
    const moves = Math.hypot(e.clientX - click.x, e.clientY - click.y) > 7;
    if (this.actions.mode() !== "flyover" || !click.alone || moves || performance.now() - click.t > 450) return;
    click.consumed = true;
    const frame = this.canvas.getBoundingClientRect();
    this.actions.pose(((e.clientX - frame.left) / frame.width) * 2 - 1, 1 - ((e.clientY - frame.top) / frame.height) * 2);
  }

  private slide(e: PointerEvent) {
    if (e.pointerId === this.finger.id) {
      if (!this.captured) this.turnHead(e.clientX - this.finger.x, e.clientY - this.finger.y);
      this.finger.x = e.clientX;
      this.finger.y = e.clientY;
    }
    if (e.pointerId === this.thumb.id) {
      const b = this.stick.getBoundingClientRect();
      const reach = Math.max(1, b.width * REACH);
      const x = (e.clientX - b.left - b.width / 2) / reach;
      const y = (e.clientY - b.top - b.height / 2) / reach;
      const l = Math.max(1, Math.hypot(x, y));
      this.pose(x / l, y / l);
    }
  }

  private release(e: PointerEvent) {
    if (e.pointerId === this.finger.id) this.finger.id = -1;
    if (e.pointerId === this.thumb.id) {
      this.thumb.id = -1;
      this.stick.removeAttribute("style");
      this.stick.classList.remove("held");
      this.pose(0, 0);
    }
  }

  private pose(x: number, y: number) {
    this.thumb.x = x;
    this.thumb.y = y;
    const disc = this.stick.firstElementChild as HTMLElement;
    disc.style.transform = x || y ? `translate(${x * 26}px, ${this.actions.mode() === "car" ? 0 : y * 26}px)` : "";
  }
}
