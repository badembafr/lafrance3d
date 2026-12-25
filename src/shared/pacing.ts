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
