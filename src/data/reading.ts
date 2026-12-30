/** A phone loses its network in a tunnel and finds it back: a file that did not come is asked again after these waits, in seconds. */
const WAITS = [0.6, 1.5, 3.5];

/** Nothing comes any more for so many milliseconds: the network was lost without a word, as when a phone wakes up. It is asked again. */
const SILENCE = 12_000;

/** Reads a file to its end, and gives up as soon as nothing comes any more. */
async function whole(path: string, priority: RequestPriority): Promise<Response> {
  const quit = new AbortController();
  let silence = setTimeout(() => quit.abort(), SILENCE);
  try {
    const response = await fetch(path, { priority, signal: quit.signal });
    if (!response.ok || !response.body) return response;
    const pieces: Uint8Array<ArrayBuffer>[] = [];
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      pieces.push(value);
      clearTimeout(silence);
      silence = setTimeout(() => quit.abort(), SILENCE);
    }
    return new Response(new Blob(pieces, { type: response.headers.get("content-type") ?? "" }));
  } finally {
    clearTimeout(silence);
  }
}

/** Files of the game that this device has already read, never a program: a weak network or a busy server then stops nobody. A private window may refuse. */
const kept = () => (typeof caches === "undefined" ? Promise.resolve(null) : caches.open("lafrance3d-files").catch(() => null));
const copyOf = async (path: string) => (await (await kept())?.match(path)) ?? null;
/** Without an answer for that long, the copy of the device is used, in milliseconds. */
const PATIENCE = 5000;

/** The file that is online now, or the copy of this device when it does not come. A file that is gone is gone. */
async function fetched(path: string, priority: RequestPriority): Promise<Response> {
  const online = whole(path, priority).then(async (response) => {
    if (response.ok) await (await kept())?.put(path, response.clone()).catch(() => {}); // no room left
    return response;
  });
  const slow = new Promise<null>((resolve) => setTimeout(resolve, PATIENCE, null));
  const first = await Promise.race([online.catch(() => null), slow]);
  if (first?.ok || first?.status === 404) return first;
  return (await copyOf(path)) ?? online;
}

/** The only place in the project that reads files, always on this site: an outside address is refused. */
async function read(path: string, priority: RequestPriority = "auto"): Promise<Response> {
  if (!/^[a-z0-9][\w./-]*$/i.test(path) || path.includes("..")) throw new Error(`path refused: ${path}`);
  for (let k = 0; ; k++) {
    const response = await fetched(path, priority).catch((e) => {
      if (k === WAITS.length) throw e;
    });
    if (response?.ok) return response;
    // A file that does not exist will not come later; a busy server or a lost network may.
    if (response && ((response.status < 500 && response.status !== 429) || k === WAITS.length)) throw new Error(`${path} : ${response.status}`);
    await new Promise((resume) => setTimeout(resume, WAITS[k] * 1000));
  }
}

/** The page itself answers: the network is there. The browser then keeps the version that is online today. */
export const reachable = () =>
  fetch("./", { cache: "reload" }).then(
    (r) => r.ok,
    () => false,
  );

export const readJSON = async <T>(path: string): Promise<T> => (await read(path)).json();

/** Same thing for an optional file: `null` if it is missing or unreadable. */
export const readOptionalJSON = <T>(path: string): Promise<T | null> => readJSON<T>(path).catch(() => null);

export const readFile = async (path: string): Promise<Blob> => (await read(path)).blob();

/** Asks for files that will be needed soon, one after the other: the browser keeps them, and nobody waits. Not for those who save their data. */
export async function readEarly(paths: string[]) {
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  for (const path of paths)
    await read(path, "low")
      .then((r) => r.arrayBuffer())
      .catch(() => {});
}

/** Series of numbers stored as base64 in a JSON file. These are measurements, never code. */
export function bytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const r = new Uint8Array(binary.length);
  for (let k = 0; k < r.length; k++) r[k] = binary.charCodeAt(k);
  return r;
}
