/** Long work is cut into pieces, with these two pauses in between: the page keeps moving and answers clicks. */

const delay = (ms: number) => new Promise<void>((proceed) => setTimeout(proceed, ms));

/** Lets the browser show what has just changed. A hidden tab shows nothing and slows timers down: it goes straight on. */
export function painted(): Promise<void> {
  if (document.hidden) return delay(0);
  return new Promise((proceed) => {
    const late = setTimeout(proceed, 200); // the tab may be hidden in between
    requestAnimationFrame(() => {
      clearTimeout(late);
      setTimeout(proceed, 0);
    });
  });
}

/** Long work written as a generator: it yields where it may be interrupted, and returns its result. */
export type Work<T> = Generator<void, T, void>;

/** Does it all now. */
export function atOnce<T>(work: Work<T>): T {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

/** Milliseconds that long work may take at a time: it changes when the player is in a hurry. */
export type Pace = () => number;

/** Does it between two images, for a few milliseconds each time. */
export async function between<T>(work: Work<T>, pace: Pace): Promise<T> {
  let start = performance.now();
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
    if (performance.now() - start < pace()) continue;
    await painted();
    start = performance.now();
  }
}

const LONGEST_WAIT = 10_000;
/** Waits for the graphics card to finish what it was given, without freezing the page. */
export async function cardReady(gl: WebGL2RenderingContext) {
  const work = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!work || document.hidden) return delay(0);
  gl.flush();
  const start = performance.now();
  do await delay(8);
  while (gl.clientWaitSync(work, 0, 0) === gl.TIMEOUT_EXPIRED && performance.now() - start < LONGEST_WAIT);
  gl.deleteSync(work);
}
