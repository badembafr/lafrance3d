import type { V2 } from "../shared/coordinates.ts";
import { d2 } from "../shared/geometry.ts";
import type { Crowd, Someone } from "../world/life/crowd.ts";
import type { Tram, Tramset } from "../world/life/tram.ts";
import type { Mobile } from "./state.ts";

/** Something the player can do right here, on foot. */
export interface Offer {
  text: string;
  act: () => void;
  /** Words go with the key to act; everything else, with the one to get on and off. */
  talks?: boolean;
}
interface Screen {
  /** What someone says, or nothing to close the bubble. `who`: their number, for their voice. */
  speak: (words: string, who: number) => void;
  announce: (text: string) => void;
}

/** Within arm's reach to start talking; farther than this, the conversation is over. */
const TALK = { start: 2.6, end: 4.8 };
/** Time to hear and read a sentence, in milliseconds: the next one follows by itself. */
const HEARD = { least: 1500, letter: 68 };
/** From the side of a stopped tram, in meters. */
const DOOR = 3.4;
const FLOOR = 0.34;

/** What the player does with others on foot: talk to people, get on the tram and off it. Missions will start from here. */
export class Encounters {
  private talk: { with: Someone; lines: string[]; said: number; until: number } | null = null;
  private ride: { tramset: Tramset; car: number } | null = null;
  private count = 0;

  constructor(
    private readonly crowd: Crowd,
    private readonly tram: Tram,
    private readonly screen: Screen,
    private readonly conversation: (seed: number) => string[],
  ) {}

  get aboard() {
    return this.ride !== null;
  }

  /** The most useful thing to do from where the player stands. `nearby`: something else to take right here. */
  offer(p: Mobile, leave: (at: V2) => void, nearby: () => Offer | null): Offer | null {
    if (this.ride) {
      const { tramset, car } = this.ride;
      if (tramset.waiting <= 0 || !tramset.modules[car].visible) return null;
      return { text: "Descendre", act: () => this.getOff(leave) };
    }
    if (this.talk) return { text: this.talk.said < this.talk.lines.length ? "Passer" : "Au revoir", act: () => this.say(), talks: true };
    const door = this.door([p.x, p.z]);
    if (door) return { text: "Monter dans le tram", act: () => this.getOn(door) };
    const boat = nearby();
    if (boat) return boat;
    const someone = this.crowd.within([p.x, p.z], TALK.start);
    return someone && { text: "Parler", act: () => this.greet(someone), talks: true };
  }

  /** Keeps the passenger in the tram, and ends a conversation when the player walks away. */
  advance(p: Mobile) {
    if (this.talk && d2([p.x, p.z], this.talk.with.at()) > TALK.end) this.hush();
    else if (this.talk && performance.now() > this.talk.until) this.say();
    if (!this.ride) return;
    const { position, rotation } = this.ride.tramset.modules[this.ride.car];
    Object.assign(p, { x: position.x, y: position.y + FLOOR, z: position.z, heading: -rotation.y, v: 0, h: 0, vh: 0 });
  }

  /** The player stops walking: they take the bike, or fly away. */
  stop() {
    this.hush();
    this.ride = null;
  }

  private greet(someone: Someone) {
    someone.listen(true);
    this.talk = { with: someone, lines: this.conversation(++this.count + someone.seed), said: 0, until: 0 };
    this.say();
  }

  private say() {
    const { talk } = this;
    if (!talk) return;
    const words = talk.lines[talk.said++];
    if (!words) return this.hush();
    talk.until = performance.now() + HEARD.least + words.length * HEARD.letter;
    this.screen.speak(words, talk.with.seed);
  }

  private hush() {
    if (!this.talk) return;
    this.talk.with.listen(false);
    this.talk = null;
    this.screen.speak("", 0);
  }

  /** Car of a stopped tram whose side is close enough to step in. */
  private door(p: V2) {
    for (const tramset of this.tram.tramsets) {
      if (tramset.waiting <= 0) continue;
      const car = tramset.modules.findIndex(({ visible, position, rotation }) => {
        const [dx, dz] = [p[0] - position.x, p[1] - position.z];
        const [c, s] = [Math.cos(rotation.y), -Math.sin(rotation.y)];
        return visible && Math.abs(dx * c + dz * s) < 4 && Math.abs(dz * c - dx * s) < DOOR;
      });
      if (car >= 0) return { tramset, car };
    }
    return null;
  }

  private getOn(door: { tramset: Tramset; car: number }) {
    this.hush();
    this.ride = door;
    this.screen.announce("Dans le tram. Descends au prochain arrêt.");
  }

  private getOff(leave: (at: V2) => void) {
    const { tramset, car } = this.ride!;
    const { position } = tramset.modules[car];
    this.ride = null;
    leave(this.tram.platform(tramset.l, [position.x, position.z]));
  }
}
