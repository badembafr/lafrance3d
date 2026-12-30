/** Long work is cut into pieces, with these two pauses in between: the page keeps moving and answers clicks. */

const delay = (ms: number) => new Promise<void>((proceed) => setTimeout(proceed, ms));

/** A tab behind another one only gets one timer per second, then one per minute: messages are not slowed down, and the loading goes on. */
const soon = () =>
  new Promise<void>((proceed) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      proceed();
    };
    port2.postMessage(null);
  });

/** Lets the browser show what has just changed. A hidden tab shows nothing: it goes straight on. */
export function painted(): Promise<void> {
  if (document.hidden) return soon();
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

/** Waits for some work, but never longer than so many milliseconds: what is only useful must not block what is needed. */
export const atMost = (work: Promise<unknown>, ms: number) => Promise.race([work, delay(ms)]);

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
/** Waits for the graphics card to finish what it was given, without freezing the page, and never longer than `most` milliseconds. */
export async function cardReady(gl: WebGL2RenderingContext, most = LONGEST_WAIT) {
  const work = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!work || document.hidden) return soon();
  gl.flush();
  const start = performance.now();
  do await delay(8);
  while (gl.clientWaitSync(work, 0, 0) === gl.TIMEOUT_EXPIRED && performance.now() - start < most);
  gl.deleteSync(work);
}
