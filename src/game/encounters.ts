import type { V2 } from "../shared/coordinates.ts";
import { d2 } from "../shared/geometry.ts";
import type { Crowd, Walker } from "../world/life/crowd.ts";
import type { Tram, Tramset } from "../world/life/tram.ts";
import type { Boat } from "./boat.ts";
import type { Mobile } from "./state.ts";

/** Something the player can do right here, on foot. */
export interface Offer {
  text: string;
  act: () => void;
}
interface Screen {
  /** What someone says, or nothing to close the bubble. */
  speak: (words: string) => void;
  announce: (text: string) => void;
}

/** Within arm's reach to start talking; farther than this, the conversation is over. */
const TALK = { start: 2.3, end: 4.5 };
/** From the side of a stopped tram, in meters. */
const DOOR = 3.4;
const FLOOR = 0.34;

/** What the player does with others on foot: talk to people, get on the tram and off it, take the boat. Missions will start from here. */
export class Encounters {
  private talk: { with: Walker; lines: string[]; said: number } | null = null;
  private ride: { tramset: Tramset; car: number } | null = null;
  /** The player holds the tiller. */
  sailing = false;
  private count = 0;

  constructor(
    private readonly crowd: Crowd,
    private readonly tram: Tram,
    private readonly boat: Boat | null,
    /** Closest point of the bank, if there is one. */
    private readonly bank: () => V2 | null,
    private readonly screen: Screen,
    private readonly conversation: (seed: number) => string[],
  ) {}

  get aboard() {
    return this.ride !== null || this.sailing;
  }

  /** The most useful thing to do from where the player stands. */
  offer(p: Mobile, leave: (at: V2) => void): Offer | null {
    if (this.sailing) {
      const bank = this.boat!.speed < 1.6 ? this.bank() : null;
      return bank && { text: "Accoster", act: () => this.land(bank, leave) };
    }
    if (this.ride) {
      const { tramset, car } = this.ride;
      if (tramset.waiting <= 0 || !tramset.modules[car].visible) return null;
      return { text: "Descendre", act: () => this.getOff(leave) };
    }
    if (this.talk) return { text: this.talk.said < this.talk.lines.length ? "Écouter la suite" : "Au revoir", act: () => this.say() };
    const door = this.door([p.x, p.z]);
    if (door) return { text: "Monter dans le tram", act: () => this.getOn(door) };
    if (this.boat?.inReach([p.x, p.z])) return { text: "Prendre le bateau", act: () => this.sail() };
    const someone = this.crowd.within([p.x, p.z], TALK.start);
    return someone && { text: "Parler", act: () => this.greet(someone) };
  }

  /** Keeps the passenger in the tram, and ends a conversation when the player walks away. */
  advance(p: Mobile) {
    if (this.talk && d2([p.x, p.z], this.spot(this.talk.with)) > TALK.end) this.hush();
    if (this.sailing) {
      const { x, y, z } = this.boat!.deck;
      Object.assign(p, { x, y, z, heading: this.boat!.heading, v: 0, h: 0, vh: 0 });
    }
    if (!this.ride) return;
    const { position, rotation } = this.ride.tramset.modules[this.ride.car];
    Object.assign(p, { x: position.x, y: position.y + FLOOR, z: position.z, heading: -rotation.y, v: 0, h: 0, vh: 0 });
  }

  /** The player stops walking: they take the bike, or fly away. */
  stop() {
    this.hush();
    this.ride = null;
    this.sailing = false;
  }

  private sail() {
    this.hush();
    this.sailing = true;
    this.screen.announce("À toi la barre");
  }

  private land(at: V2, leave: (at: V2) => void) {
    this.sailing = false;
    leave(at);
  }

  private spot = (m: Walker): V2 => [m.human.group.position.x, m.human.group.position.z];

  private greet(someone: Walker) {
    someone.listening = true;
    this.talk = { with: someone, lines: this.conversation(++this.count + someone.tick), said: 0 };
    this.say();
  }

  private say() {
    const { talk } = this;
    if (!talk) return;
    const words = talk.lines[talk.said++];
    if (words) this.screen.speak(words);
    else this.hush();
  }

  private hush() {
    if (!this.talk) return;
    this.talk.with.listening = false;
    this.talk = null;
    this.screen.speak("");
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
    const { position } = this.ride!.tramset.modules[this.ride!.car];
    const here: V2 = [position.x, position.z];
    this.ride = null;
    // On the platform if there is one, otherwise beside the track.
    const platform = this.tram.waitings.map(([x, , z]): V2 => [x, z]).sort((a, b) => d2(a, here) - d2(b, here))[0];
    leave(platform && d2(platform, here) < 14 ? platform : here);
  }
}
