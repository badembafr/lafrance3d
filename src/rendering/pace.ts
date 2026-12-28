/**
 * One refresh of the screen out of how many must be drawn to come closest to a limit: every one at 75 Hz for 60, one out of two at 120 Hz.
 * Falling below the limit costs more than going above it.
 */
export function every(screen: number, limit: number) {
  let [best, least] = [1, Infinity];
  if (limit && screen > limit * 1.05)
    for (let n = 1; n <= 8; n++) {
      const off = Math.log(screen / n / limit);
      const cost = off > 0 ? off : -1.6 * off;
      if (cost < least) [best, least] = [n, cost];
    }
  return best;
}

/** Chooses which refreshes are drawn. Counting refreshes, not milliseconds: a frame that comes a little early is never thrown away. */
export class Pace {
  private drawn = 0;

  due(instant: number, screen: number, limit: number) {
    const skipped = every(screen, limit);
    if (skipped > 1 && Math.round(((instant - this.drawn) * screen) / 1000) < skipped) return false;
    this.drawn = instant;
    return true;
  }
}

/** Below this share of the pace aimed at, the image gets lighter; above the other one, it may get richer. */
const [SLOW, STEADY] = [0.9, 0.96];
/** A lighter image that brings less than this share of frames is useless: something else holds the machine. */
const WORTH = 1.08;
/** Measurements to wait for before trying a richer image. Each failure doubles the wait. */
const PATIENCE = { first: 4, most: 128 };

/** Decides how rich the image is, from 0, the most beautiful, to `last`, so that the machine keeps its pace. Whatever was given up is tried again later. */
export class Ladder {
  private calm = 0;
  private patience = PATIENCE.first;
  /** Where the descent started, and the pace there. */
  private descent: { rung: number; pace: number } | null = null;
  private climbed = false;
  /** Pace of a machine that a lighter image does not help. */
  private held = 0;

  constructor(
    readonly last: number,
    public rung: number,
  ) {}

  /** `pace`: frames per second just measured. True if the image changes. */
  judge(pace: number, aimed: number) {
    const { rung, climbed } = this;
    this.climbed = false;
    if (pace < aimed * SLOW) this.sink(pace, aimed, climbed);
    else {
      this.descent = null;
      this.held = 0;
      if (climbed) this.patience = PATIENCE.first;
      if (pace > aimed * STEADY && this.rung > 0 && ++this.calm > this.patience) {
        this.calm = 0;
        this.climbed = true;
        this.rung--;
      }
    }
    return this.rung !== rung;
  }

  private sink(pace: number, aimed: number, climbed: boolean) {
    this.calm = 0;
    if (climbed) {
      this.patience = Math.min(PATIENCE.most, this.patience * 2);
      this.rung++;
      return;
    }
    if (this.held && pace > this.held * 0.85) return;
    this.descent ??= { rung: this.rung, pace };
    if (this.rung < this.last) this.rung = Math.min(this.last, this.rung + (pace < aimed / 2 ? 2 : 1));
    else if (pace < this.descent.pace * WORTH) {
      this.held = pace;
      this.rung = this.descent.rung;
      this.descent = null;
    }
  }
}
