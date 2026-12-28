/** Refreshes per second of the screen; 60 until it has been listened to. */
let rate = 60;
export const screenRate = () => rate;

const LISTENED = 40;
/** Counts how often the screen refreshes, while nothing heavy is drawn yet: later, a slow machine would pass for a slow screen. */
export function listenToScreen() {
  const gaps: number[] = [];
  let last = 0;
  const tick = (instant: number) => {
    if (last) gaps.push(instant - last);
    last = instant;
    if (gaps.length < LISTENED) requestAnimationFrame(tick);
    else rate = rateOf(gaps);
  };
  requestAnimationFrame(tick);
}

/** A phone that turns sometimes leaves the whole page beside the screen, by the width of its camera: it is put back at once. */
export function holdPage() {
  const back = () => (scrollX || scrollY || visualViewport?.offsetLeft) && scrollTo(0, 0);
  for (const kind of ["resize", "orientationchange", "pageshow"])
    addEventListener(kind, () => {
      for (const ms of [0, 120, 500]) setTimeout(back, ms);
    });
}

/** The usual gap between two refreshes, whatever a few late ones say. */
export function rateOf(gaps: number[]) {
  const sorted = gaps.filter((ms) => ms > 2 && ms < 100).sort((a, b) => a - b);
  return sorted.length ? 1000 / sorted[Math.floor(sorted.length * 0.4)] : rate;
}
