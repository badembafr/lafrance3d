import type { Entry, Zone } from "../data/zone.ts";
import type { TimeOfDay } from "../rendering/times-of-day.ts";
import { el } from "../shared/dom.ts";
import { DistrictPicker } from "./district-picker.ts";
import { shareButtons } from "./install.ts";
import { menuRows, timeOfDay } from "./menu.ts";
import { Sketch } from "./sketch.ts";
import { curiosities, stageAt } from "./stages.ts";

/** What a click may land on without starting the game. */
const CONTROLS = "a, button, input, label, summary, .menu, .picker";

/** Time to read a sentence. */
const TIP_MS = 4200;

/** Title screen: a street of the game behind the menu, while the real one loads. The text lives in index.html. */
export class Home {
  private readonly backdrop: HTMLElement;
  private readonly button: HTMLElement;
  private readonly label: HTMLElement;
  private readonly state: HTMLElement;
  private readonly gauge: HTMLElement;
  private readonly choice: DistrictPicker;
  private readonly sketch = new Sketch();
  private readonly tip: HTMLElement;
  private part = 0;
  private requested = false;
  private readonly end = new AbortController();

  constructor(
    private readonly page: HTMLElement,
    zone: Entry,
    zones: Entry[],
    actions: { enter: () => void; change: (id: string) => void },
  ) {
    const find = (s: string) => page.querySelector<HTMLElement>(s)!;
    this.backdrop = find("[data-backdrop]");
    this.button = find("[data-enter]");
    this.label = find("[data-label]");
    this.state = find("[data-state]");
    this.gauge = find("[data-gauge]");
    this.tip = find("[data-tip]");
    this.tip.textContent = "";
    this.backdrop.after(this.sketch.view);
    find("[data-extras]").replaceChildren(shareButtons(zone.name, zone.id));
    const { signal } = this.end;
    this.button.addEventListener(
      "click",
      (e) => {
        e.preventDefault();
        this.play(actions.enter);
      },
      { signal },
    );
    // Once the city is there, a click anywhere plays, except on a setting or a link.
    find("[data-anywhere]").addEventListener(
      "click",
      (e) => {
        if (this.part >= 1 && !(e.target as Element).closest(CONTROLS)) this.play(actions.enter);
      },
      { signal },
    );
    this.choice = new DistrictPicker(page, zones, (id) => id !== zone.id && actions.change(id));
    find("[data-rows]").replaceChildren(...menuRows(zone, { district: () => this.choice.open(zone.id), timeOfDay: (t) => void this.show(t) }));
    this.page.hidden = false;
    this.page.classList.remove("leaving", "ready");
    this.busy(false);
    this.advance(0);
    void this.show(timeOfDay());
  }

  /** On a phone, the game takes the whole screen where the browser allows it: only a touch can ask for it. */
  private play(enter: () => void) {
    if (matchMedia("(pointer: coarse)").matches && document.fullscreenEnabled && !document.fullscreenElement)
      void document.documentElement.requestFullscreen().catch(() => {});
    enter();
  }

  /** The plan of the district has arrived: it is drawn while the real one is built, with something to read. */
  plan(zone: Zone) {
    if (this.part >= 1 || this.end.signal.aborted) return;
    this.sketch.show(zone);
    const list = curiosities(zone);
    let k = 0;
    const next = () => {
      this.tip.replaceChildren(el("span", {}, list[k++ % list.length])); // a new element replays the fade
    };
    next();
    const turn = setInterval(() => (this.part < 1 ? next() : clearInterval(turn)), TIP_MS);
    this.end.signal.addEventListener("abort", () => clearInterval(turn));
  }

  /** Real loading progress, from 0 to 1. */
  advance(part: number) {
    this.part = Math.max(this.part, part);
    this.sketch.advance(this.part);
    const ready = this.part >= 1;
    this.gauge.style.transform = `scaleX(${this.part})`;
    this.page.classList.toggle("ready", ready);
    const percent = `${Math.round(this.part * 100)}%`;
    if (this.requested) {
      this.label.textContent = ready ? "C'est parti" : `Chargement ${percent}`;
      this.state.textContent = ready ? "On prépare l'image" : `${stageAt(this.part)}. Le jeu se lance tout seul.`;
    } else this.state.textContent = ready ? "C'est prêt. Touche n'importe où pour jouer." : `${stageAt(this.part)}, ${percent}`;
    if (ready) this.tip.textContent = "";
  }

  /** The visitor clicked: the button answers at once, even if not everything is loaded. `false` if they had already clicked. */
  wait() {
    if (this.requested) return false;
    this.busy(true);
    this.page.scrollTo({ top: 0, behavior: "smooth" });
    this.advance(this.part);
    return true;
  }

  fail(message: string) {
    this.busy(false);
    this.state.textContent = message;
  }

  /** Something did not come: the game tries again by itself after this many seconds, as soon as the network is back, or at a touch on the button. `there`: the network works, only a file is missing. */
  async lost(seconds: number, there: boolean) {
    const why = there ? "Un fichier n'est pas arrivé" : "Connexion perdue";
    this.label.textContent = "Réessayer";
    this.button.ariaBusy = "false";
    await new Promise<void>((resume) => {
      const waiting = new AbortController();
      const { signal } = waiting;
      const again = () => {
        waiting.abort();
        resume();
      };
      const say = () => {
        if (seconds < 0 || this.end.signal.aborted) again();
        else this.state.textContent = `${why}. Nouvel essai dans ${seconds--} s.`;
      };
      const clock = setInterval(say, 1000);
      signal.addEventListener("abort", () => clearInterval(clock));
      addEventListener("online", again, { signal });
      this.button.addEventListener("click", again, { signal });
      say();
    });
    this.button.ariaBusy = "true";
    this.advance(this.part);
  }

  private busy(yes: boolean) {
    this.requested = yes;
    this.button.ariaBusy = String(yes);
    this.label.textContent = "Jouer";
  }

  /** Cross-fade to the game. */
  fadeOut() {
    this.page.classList.add("leaving");
    setTimeout(() => this.close(), 750);
  }

  close() {
    this.end.abort();
    this.choice.destroy();
    this.sketch.stop();
    this.page.hidden = true;
    this.backdrop.replaceChildren();
  }

  /** The street at this time of day, over the previous picture. */
  private async show(time: TimeOfDay) {
    const picture = el("img", { src: `images/${time}.jpg`, alt: "", class: time });
    await picture.decode().catch(() => {}); // without the picture, the menu stays readable
    if (this.end.signal.aborted) return;
    const before = [...this.backdrop.children];
    this.backdrop.append(picture);
    setTimeout(() => before.forEach((p) => void p.remove()), 1300);
  }
}
