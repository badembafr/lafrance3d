import * as THREE from "three";
import { el } from "../shared/dom.ts";

/** What people say to the player: stuck behind them, nearly run into, honked at, or let through. Most of them are patient, and a bus driver always is. */
const WORDS = {
  blocked: [
    "Je peux passer, s'il te plaît ?",
    "Prends ton temps.",
    "Tout va bien ?",
    "Besoin d'un coup de main ?",
    "Quand tu veux !",
    "Allez, avance !",
    "T'es en panne ?",
    "Pas de souci, j'attends.",
    "C'est pas un parking ici !",
    "Tu me laisses passer ?",
    "Je vais être en retard, moi !",
  ],
  bus: ["Prenez votre temps, je patiente.", "Bonjour ! Je peux passer ?", "Attention, le bus est large.", "Merci de laisser passer le bus."],
  scared: ["Eh oh !", "Doucement !", "Ça va pas, non ?", "Regarde devant toi !", "Oh là, attention !", "Mais il est fou !", "Hé, ralentis !"],
  honked: [
    "Oui, oui, j'avance !",
    "Pas la peine de klaxonner !",
    "Laisse-moi passer, quand même.",
    "C'est bon, je t'ai vu !",
    "Oh, du calme !",
    "Deux secondes !",
    "Ça réveille, dis donc.",
  ],
  thanks: ["Merci !", "Merci, bonne route !", "C'est gentil !", "Ah, merci."],
  waits: ["Vas-y, passe.", "Passe, je t'en prie.", "Allez-y, j'attends."],
};
export type Why = keyof typeof WORDS;
/** At the same time on screen, and how long a sentence stays, in seconds. */
const BUBBLES = 3;
const LASTS = 2.4;

interface Bubble {
  element: HTMLElement;
  over: THREE.Object3D | null;
  height: number;
  until: number;
}

/** Short sentences above the heads, in the street: plain page elements, so that the image costs nothing more. */
export class Shouts {
  readonly element = el("div", { class: "shouts", "aria-live": "off" });
  private readonly bubbles: Bubble[] = Array.from({ length: BUBBLES }, () => {
    const element = el("p", { class: "shout", hidden: true });
    this.element.append(element);
    return { element, over: null, height: 0, until: 0 };
  });
  private readonly at = new THREE.Vector3();
  private time = 0;
  private turn = 0;

  /** `who`: number of the person, so that two neighbors do not say the same thing. */
  say(who: number, why: Why, over: THREE.Object3D, height: number) {
    if (this.bubbles.some((b) => b.over === over)) return;
    const bubble = this.bubbles.find((b) => !b.over);
    if (!bubble) return;
    const list = WORDS[why];
    bubble.element.textContent = list[(who * 3 + this.turn++) % list.length];
    Object.assign(bubble, { over, height, until: this.time + LASTS });
  }

  /** Every frame: each bubble follows the one who speaks. */
  place(camera: THREE.Camera, canvas: HTMLElement, time: number) {
    this.time = time;
    for (const b of this.bubbles) {
      if (!b.over) continue;
      this.at.copy(b.over.position);
      this.at.y += b.height;
      this.at.project(camera);
      const seen = this.at.z < 1 && Math.abs(this.at.x) < 1.05 && Math.abs(this.at.y) < 1.05;
      if (time > b.until) b.over = null;
      b.element.hidden = !b.over || !seen;
      if (b.element.hidden) continue;
      const [x, y] = [((this.at.x + 1) / 2) * canvas.clientWidth, ((1 - this.at.y) / 2) * canvas.clientHeight];
      b.element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }
}
