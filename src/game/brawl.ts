import type { V2 } from "../shared/coordinates.ts";
import { clamp, d2, wrapAngle } from "../shared/geometry.ts";
import type { Why } from "../ui/words.ts";
import type { Crowd, Walker } from "../world/life/crowd.ts";
import type { Blow, Sparring } from "../world/life/human.ts";
import type { Mobile } from "./state.ts";

/** One after the other, as long as the player goes on. */
const COMBO: Blow[] = ["left", "right", "left", "kick"];
/** Of each blow: how long it takes in seconds, when it lands, how far it reaches in meters, what it takes from the other. */
const BLOWS: Record<Blow, { lasts: number; lands: number; reach: number; hurts: number }> = {
  left: { lasts: 0.36, lands: 0.4, reach: 1.15, hurts: 1 },
  right: { lasts: 0.42, lands: 0.42, reach: 1.2, hurts: 1 },
  kick: { lasts: 0.62, lands: 0.45, reach: 1.45, hurts: 2 },
};
/** Fists stay up this long after the last blow; and a new combination starts after that long, in seconds. */
const GUARD = 2.6;
const PAUSE = 0.9;
/** The player turns to whoever is this close, and steps in until this distance, in meters. */
const LOCKS = 2.4;
const CLOSE = 0.82;
const STEP = 3.4;
/** What people do about it: so many hit back, so many run; the others take it and complain. */
const NERVE = { fights: 0.42, flees: 0.4 };
/** Blows that somebody takes before they fall. */
const HOLDS = { fights: 7, others: 2, player: 7 };
/** Somebody who fights: walking pace, seconds between two blows, distance at which they give up, seconds without a blow after which they calm down. */
const RIVAL = { pace: 2.3, waits: [0.55, 1.5], leaves: 11, calms: 9 };
/** The player catches their breath, in points per second. */
const RECOVERS = 0.2;

/** A blow that goes out and comes back. */
class Swing {
  blow: Blow | null = null;
  private clock = 0;
  private landed = false;
  start(blow: Blow) {
    Object.assign(this, { blow, clock: 0, landed: false });
  }
  /** Returns the blow at the moment when it lands. */
  animate(dt: number): Blow | null {
    const { blow } = this;
    if (!blow) return null;
    const { lasts, lands } = BLOWS[blow];
    this.clock += dt / lasts;
    if (this.clock >= 1) this.blow = null;
    if (this.landed || this.clock < lands) return null;
    this.landed = true;
    return blow;
  }
  /** How far it goes: quick on the way out, slower on the way back. */
  get reach() {
    if (!this.blow) return 0;
    const { lands } = BLOWS[this.blow];
    const k = this.clock < lands ? this.clock / lands : 1 - (this.clock - lands) / (1 - lands);
    return k * k * (3 - 2 * k);
  }
}

/** Somebody who has been hit and hits back. */
interface Rival {
  m: Walker;
  swing: Swing;
  left: number;
  recoil: number;
  wait: number;
  calm: number;
  next: number;
}
export interface Ring {
  crowd: Crowd;
  /** Somebody has something to say about it. */
  says: (m: Walker, why: Why) => void;
  /** A blow lands: how strong, and where. */
  lands: (strength: number, at: V2) => void;
  /** The player takes one, or falls at last. */
  hit: (from: V2, falls: boolean) => void;
}

/** Fists and feet, on foot: the player strikes, and people run, complain, or answer. */
export class Brawl {
  private readonly swing = new Swing();
  private combo = 0;
  private since = 99;
  private recoil = 0;
  private left = HOLDS.player;
  private readonly rivals = new Map<Walker, Rival>();

  constructor(private readonly ring: Ring) {}

  /** How the player stands, or nothing when they are at peace. */
  get stance(): Sparring | null {
    const guard = clamp((GUARD - this.since) * 3, 0, 1);
    if (!guard && this.recoil < 0.01) return null;
    return { guard, blow: this.swing.blow, reach: this.swing.reach, recoil: this.recoil };
  }

  /** The player strikes, as soon as the previous blow is over. */
  strike() {
    if (this.swing.blow) return;
    this.combo = this.since > PAUSE ? 0 : (this.combo + 1) % COMBO.length;
    this.swing.start(COMBO[this.combo]);
    this.since = 0;
  }

  /** Everybody goes home: the player takes a car, flies away, falls. */
  stop() {
    for (const { m } of this.rivals.values()) this.ring.crowd.letGo(m, null);
    this.rivals.clear();
    this.swing.blow = null;
    this.since = 99;
  }

  /** `p`: the player, on foot; `blocked`: where one can stand. */
  animate(dt: number, p: Mobile, blocked: (x: number, z: number) => [number, number]) {
    this.since += dt;
    this.recoil *= Math.exp(-dt * 7);
    this.left = Math.min(HOLDS.player, this.left + RECOVERS * dt);
    if (this.swing.blow) this.stepIn(dt, p, blocked);
    const landed = this.swing.animate(dt);
    if (landed) this.land(landed, p);
    for (const rival of this.rivals.values()) this.answer(rival, dt, p, blocked);
  }

  /** The player turns to the closest one, and comes within reach. */
  private stepIn(dt: number, p: Mobile, blocked: (x: number, z: number) => [number, number]) {
    const at = this.ring.crowd.facing([p.x, p.z], p.heading, LOCKS);
    if (!at) return;
    const [dx, dz] = [at[0] - p.x, at[1] - p.z];
    p.heading += wrapAngle(Math.atan2(dz, dx) - p.heading) * Math.min(1, dt * 16);
    const gap = Math.hypot(dx, dz) - CLOSE;
    if (gap <= 0) return;
    const step = Math.min(gap, STEP * dt) / (gap + CLOSE);
    [p.x, p.z] = blocked(p.x + dx * step, p.z + dz * step);
  }

  private land(blow: Blow, p: Mobile) {
    const { crowd, lands, says } = this.ring;
    const { reach, hurts } = BLOWS[blow];
    const m = crowd.reached([p.x, p.z], p.heading, reach);
    if (!m) return;
    const { x, z } = m.human.group.position;
    lands(hurts / 2, [x, z]);
    const rival = this.rivals.get(m) ?? this.provoke(m);
    rival.left -= hurts;
    rival.recoil = 1;
    rival.calm = 0;
    // A blow that lands stops the one that was coming.
    rival.swing.blow = null;
    rival.wait = Math.max(rival.wait, 0.35);
    const push = hurts * 1.1;
    const [c, s] = [Math.cos(p.heading), Math.sin(p.heading)];
    if (rival.left > 0) return;
    this.rivals.delete(m);
    crowd.fell(m, c * push * 1.5, s * push * 1.5, [p.x, p.z]);
    says(m, "beaten");
  }

  /** Whoever is hit for the first time shows what they are made of. */
  private provoke(m: Walker): Rival {
    const { crowd, says } = this.ring;
    crowd.hold(m);
    const dice = Math.random();
    const fights = dice < NERVE.fights;
    const rival = { m, swing: new Swing(), left: fights ? HOLDS.fights : HOLDS.others, recoil: 0, wait: 0.7, calm: 0, next: 0 };
    this.rivals.set(m, rival);
    says(m, fights ? "fights" : "hit");
    if (fights) return rival;
    // The others have understood: they leave at the end of the blow, or stay and complain.
    rival.wait = Number.POSITIVE_INFINITY;
    rival.next = dice < NERVE.fights + NERVE.flees ? 1 : 2;
    return rival;
  }

  private answer(rival: Rival, dt: number, p: Mobile, blocked: (x: number, z: number) => [number, number]) {
    const { m, swing } = rival;
    const { crowd, hit, lands } = this.ring;
    const { group } = m.human;
    const { x, z } = group.position;
    const [dx, dz] = [p.x - x, p.z - z];
    const gap = Math.hypot(dx, dz);
    rival.recoil *= Math.exp(-dt * 6);
    rival.calm += dt;
    const over = rival.next ? rival.calm > 0.55 : gap > RIVAL.leaves || rival.calm > RIVAL.calms;
    if (over) {
      this.rivals.delete(m);
      crowd.letGo(m, [p.x, p.z], rival.next === 1);
      return;
    }
    m.heading += wrapAngle(Math.atan2(dz, dx) - m.heading) * Math.min(1, dt * 7);
    // Pushed back by the blow, then closer again.
    const wants = rival.recoil > 0.5 ? -1.1 : rival.next || swing.blow ? 0 : gap > CLOSE + 0.2 ? RIVAL.pace : gap < CLOSE - 0.15 ? -0.9 : 0;
    const step = (wants * dt) / Math.max(gap, 0.01);
    const [nx, nz] = blocked(x + dx * step, z + dz * step);
    crowd.stand(m, [nx, nz]);
    m.human.walk(Math.max(0, wants), dt);
    if (rival.next) m.human.spar({ guard: 0, blow: null, reach: 0, recoil: rival.recoil });
    else m.human.spar({ guard: 1, blow: swing.blow, reach: swing.reach, recoil: rival.recoil });
    rival.wait -= dt;
    if (rival.wait <= 0 && gap < CLOSE + 0.35) {
      swing.start(Math.random() < 0.2 ? "kick" : Math.random() < 0.5 ? "left" : "right");
      rival.wait = RIVAL.waits[0] + Math.random() * (RIVAL.waits[1] - RIVAL.waits[0]) + 0.4;
    }
    const blow = swing.animate(dt);
    if (!blow || d2([p.x, p.z], [nx, nz]) > BLOWS[blow].reach || p.h > 0.5) return;
    this.recoil = 1;
    rival.calm = 0;
    this.since = Math.min(this.since, GUARD - 1);
    this.left -= BLOWS[blow].hurts;
    lands(0.6, [p.x, p.z]);
    const falls = this.left <= 0;
    if (falls) {
      this.left = HOLDS.player;
      this.stop();
    }
    hit([nx, nz], falls);
  }
}
