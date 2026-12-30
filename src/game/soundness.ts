/** Fields whose value is a number that no longer means anything. */
export function brokenFields(o: object): string[] {
  const broken: string[] = [];
  for (const key in o) {
    const v = (o as Record<string, unknown>)[key];
    if (typeof v === "number" && !Number.isFinite(v)) broken.push(key);
  }
  return broken;
}

/**
 * One impossible number spreads from step to step until the whole picture is gray, and only starting again gets rid of it.
 * This keeps the last sound state of something that moves, and gives back the fields that broke.
 */
export class Soundness<T extends object> {
  private readonly last: Record<string, number> = {};

  constructor(private readonly name: string) {}

  /** Returns true when something had to be put back. */
  check(o: T): boolean {
    const fields = o as Record<string, unknown>;
    let mended = false;
    for (const key in fields) {
      const v = fields[key];
      if (typeof v !== "number") continue;
      if (Number.isFinite(v)) this.last[key] = v;
      else {
        if (!mended) console.warn(`Impossible number in the ${this.name}: ${brokenFields(o)}`);
        fields[key] = this.last[key] ?? 0;
        mended = true;
      }
    }
    return mended;
  }
}
