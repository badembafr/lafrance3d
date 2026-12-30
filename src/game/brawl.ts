import type { V2 } from "../shared/coordinates.ts";
import { clamp, d2, wrapAngle } from "../shared/geometry.ts";
import type { Why } from "../ui/words.ts";
import type { Crowd, Walker } from "../world/life/crowd.ts";
import { type Blow, KICK, type Sparring } from "../world/life/human.ts";
import type { Mobile } from "./state.ts";

/** One after the other, as long as the player goes on. */
const COMBO: Blow[] = ["jab", "cross", "hook", "jab", "jab", "cross", "kick"];
/** Of each blow: how long it takes in seconds, when it lands, how far it reaches and from where it leaves in meters, what it takes from the other. */
const BLOWS: Record<Blow, { lasts: number; lands: number; reach: number; from: number; hurts: number }> = {
  jab: { lasts: 0.5, lands: 0.28, reach: 1.15, from: 0.88, hurts: 1 },
  cross: { lasts: 0.56, lands: 0.27, reach: 1.15, from: 0.84, hurts: 1.3 },
  hook: { lasts: 0.86, lands: 0.28, reach: 1.6, from: 1.32, hurts: 2 },
  kick: { lasts: 0.62, lands: KICK, reach: 1.45, from: 1.05, hurts: 2 },
};
/** Fists stay up this long after the last blow; and a new combination starts after that long, in seconds. */
const GUARD = 3.2;
const PAUSE = 0.9;
/** The player turns to whoever is this close, in meters, and steps in or back this fast, in m/s. */
const LOCKS = { rival: 4.5, other: 3, wide: 1.9 };
const STEP = 5;
const REACHES = 0.34;
/** Slower than this, in m/s, the player keeps facing the one they fight. */
const HOLDS_STILL = 0.4;
/** What people do about it: so many hit back, so many run; the others take it and complain. */
const NERVE = { fights: 0.58, flees: 0.32 };
/** Blows that somebody takes before they fall. */
const HOLDS = { fights: 7, others: 2, player: 11 };
/** Somebody who fights: walking pace, seconds between two blows, distance at which they give up, seconds without a blow after which they calm down. */
const RIVAL = { pace: 2.6, waits: [0.5, 1.4], leaves: 13, calms: 11 };
/** Between two blows, fighters stay out of reach: this far from each other, more or less, in meters. */
const APART = { usual: 1.45, give: 0.18 };
/** How often they strike twice in a row, or stop a blow with their forearms, and what is left of it; how long the arms stay up, in seconds. */
const SKILL = { again: 0.45, blocks: 0.22, through: 0.35, covers: 0.55 };
/** The player catches their breath, in points per second. */
const RECOVERS = 0.45;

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
  /** Share of it that is over. */
  get done() {
    return this.blow ? this.clock : 0;
  }
  /** It has not landed yet. */
  get leaves() {
    return this.blow !== null && !this.landed;
  }
}

/** Somebody who has been hit and hits back. */
interface Rival {
  m: Walker;
  swing: Swing;
  left: number;
  recoil: number;
  /** Seconds since the last blow received. */
  struck: number;
  wait: number;
  /** The blow that they come closer for. */
  plans: Blow | null;
  /** How fast they step ahead, or back, in m/s. */
  steps: number;
  calm: number;
  next: number;
  /** Time left with the forearms up, in seconds. */
  covers: number;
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
  /** The player closes in before the blow leaves, for this long at most; Infinity when nothing was asked. */
  private closes = Number.POSITIVE_INFINITY;
  private since = 99;
  private recoil = 0;
  private struck = 9;
  private left = HOLDS.player;
  private readonly rivals = new Map<Walker, Rival>();
  /** Where the one that the player fights is: the look goes there by itself. */
  target: V2 | null = null;

  constructor(private readonly ring: Ring) {}

  /** How the player stands, or nothing when they are at peace. */
  get stance(): Sparring | null {
    const guard = clamp((GUARD - this.since) * 3, 0, 1);
    if (!guard && this.recoil < 0.01) return null;
    return { guard, blow: this.swing.blow, done: this.swing.done, struck: this.struck, recoil: this.recoil };
  }

  /** The player strikes, as soon as the previous blow is over. */
  strike() {
    if (this.swing.blow || this.closes < REACHES) return;
    this.combo = this.since > PAUSE ? 0 : (this.combo + 1) % COMBO.length;
    this.closes = 0;
    this.since = 0;
  }

  /** Everybody goes home: the player takes a car, flies away, falls. */
  stop() {
    for (const { m } of this.rivals.values()) this.ring.crowd.letGo(m, null);
    this.rivals.clear();
    this.swing.blow = null;
    this.target = null;
    this.closes = Number.POSITIVE_INFINITY;
    this.since = 99;
  }

  /** `p`: the player, on foot; `blocked`: where one can stand. */
  animate(dt: number, p: Mobile, blocked: (x: number, z: number) => [number, number]) {
    this.since += dt;
    this.recoil *= Math.exp(-dt * 7);
    this.struck += dt;
    this.left = Math.min(HOLDS.player, this.left + RECOVERS * dt);
    this.target = this.since < GUARD ? this.aimed(p) : null;
    if (this.target) this.stepIn(this.target, dt, p, blocked);
    if (this.closes < REACHES) {
      this.closes += dt;
      const gap = this.target ? d2(this.target, [p.x, p.z]) : 0;
      const blow = COMBO[this.combo];
      if (gap < BLOWS[blow].from + 0.12 || this.closes >= REACHES) {
        this.closes = Number.POSITIVE_INFINITY;
        this.swing.start(blow);
      }
    }
    const landed = this.swing.animate(dt);
    if (landed) this.land(landed, p);
    for (const rival of this.rivals.values()) this.answer(rival, dt, p, blocked);
  }

  /** Whoever fights the player, wherever they stand; otherwise somebody ahead, more or less. */
  private aimed(p: Mobile): V2 | null {
    let [best, gap]: [V2 | null, number] = [null, LOCKS.rival];
    for (const { m, next } of this.rivals.values()) {
      const { x, z } = m.human.group.position;
      const d = d2([x, z], [p.x, p.z]) + (next ? 1 : 0);
      if (d < gap) [best, gap] = [[x, z], d];
    }
    return best ?? this.ring.crowd.facing([p.x, p.z], p.heading, LOCKS.other, LOCKS.wide);
  }
  /** The player turns to that one, and comes within reach to strike. */
  private stepIn(at: V2, dt: number, p: Mobile, blocked: (x: number, z: number) => [number, number]) {
    const strikes = this.swing.blow !== null || this.closes < REACHES;
    if (!strikes && Math.abs(p.v) > HOLDS_STILL) return;
    const [dx, dz] = [at[0] - p.x, at[1] - p.z];
    p.heading += wrapAngle(Math.atan2(dz, dx) - p.heading) * Math.min(1, dt * (strikes ? 20 : 9));
    const far = Math.max(0.05, Math.hypot(dx, dz));
    if (!strikes || (this.swing.blow && !this.swing.leaves)) return;
    // Each blow leaves from its own distance: the hook jumps in, the fists need to be close.
    const step = clamp(far - BLOWS[this.swing.blow ?? COMBO[this.combo]].from, -STEP * 0.5 * dt, STEP * dt) / far;
    [p.x, p.z] = blocked(p.x + dx * step, p.z + dz * step);
  }

  private land(blow: Blow, p: Mobile) {
    const { crowd, lands, says } = this.ring;
    const { reach, hurts } = BLOWS[blow];
    const m = crowd.reached([p.x, p.z], p.heading, reach);
    if (!m) return;
    const { x, z } = m.human.group.position;
    const known = this.rivals.get(m);
    const rival = known ?? this.provoke(m);
    if (!known) crowd.alarm(m, [p.x, p.z]);
    rival.calm = 0;
    // Somebody who fights sees some of them coming.
    const stopped = known && !rival.next && !rival.swing.blow && Math.random() < SKILL.blocks;
    lands((hurts / 2) * (stopped ? SKILL.through : 1), [x, z]);
    rival.left -= hurts * (stopped ? SKILL.through : 1);
    rival.struck = stopped ? 9 : 0;
    rival.recoil = stopped ? 0.3 : Math.min(1.3, 0.6 + hurts * 0.35);
    if (stopped) {
      rival.covers = SKILL.covers;
      rival.wait = Math.min(rival.wait, 0.25);
      if (rival.left > 0) return;
    }
    // A blow that lands stops the one that was coming.
    rival.swing.blow = rival.plans = null;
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
    const rival: Rival = {
      m,
      swing: new Swing(),
      left: fights ? HOLDS.fights : HOLDS.others,
      recoil: 0,
      struck: 9,
      wait: 0.6,
      plans: null,
      steps: 0,
      calm: 0,
      next: 0,
      covers: 0,
    };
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
    rival.struck += dt;
    rival.calm += dt;
    rival.covers = Math.max(0, rival.covers - dt);
    const over = rival.next ? rival.calm > 0.55 : gap > RIVAL.leaves || rival.calm > RIVAL.calms;
    if (over) {
      this.rivals.delete(m);
      crowd.letGo(m, [p.x, p.z], rival.next === 1);
      return;
    }
    m.heading += wrapAngle(Math.atan2(dz, dx) - m.heading) * Math.min(1, dt * 7);
    // Pushed back by the blow; then they come in for theirs, and out again.
    const goal = rival.plans ? BLOWS[rival.plans].from : swing.blow ? BLOWS[swing.blow].from : APART.usual;
    const away = gap - goal;
    const give = rival.plans ? 0.06 : swing.blow ? 0.3 : APART.give;
    let wants = 0;
    if (rival.recoil > 0.5) wants = -1.5;
    else if (!rival.next && Math.abs(away) > give) wants = clamp(away * 5, -1.5, RIVAL.pace);
    // Nobody starts or stops at once.
    rival.steps += clamp(wants - rival.steps, -14 * dt, 14 * dt);
    const step = (rival.steps * dt) / Math.max(gap, 0.01);
    const [nx, nz] = blocked(x + dx * step, z + dz * step);
    crowd.stand(m, [nx, nz]);
    m.human.walk((d2([nx, nz], [x, z]) / Math.max(dt, 1e-3)) * Math.sign(rival.steps), dt);
    const { struck, recoil } = rival;
    if (rival.next) m.human.spar({ guard: 0, blow: null, done: 0, struck, recoil }, dt);
    else m.human.spar({ guard: 1, blow: swing.blow, done: swing.done, struck, recoil, block: Math.min(1, rival.covers * 6) }, dt);
    rival.wait -= dt;
    if (rival.wait <= 0 && !rival.plans && !swing.blow) rival.plans = COMBO[Math.floor(Math.random() * COMBO.length)];
    if (rival.plans && Math.abs(gap - BLOWS[rival.plans].from) < 0.12) {
      swing.start(rival.plans);
      rival.plans = null;
      const again = Math.random() < SKILL.again;
      rival.wait = 0.5 + (again ? 0 : RIVAL.waits[0] + Math.random() * (RIVAL.waits[1] - RIVAL.waits[0]));
    }
    const blow = swing.animate(dt);
    if (!blow || d2([p.x, p.z], [nx, nz]) > BLOWS[blow].reach || p.h > 0.5) return;
    this.recoil = Math.min(1, 0.5 + BLOWS[blow].hurts * 0.25);
    this.struck = 0;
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
