/** The only place in the project that reads files, always on this site: an outside address is refused. */
async function read(path: string, priority: RequestPriority = "auto"): Promise<Response> {
  if (!/^[a-z0-9][\w./-]*$/i.test(path) || path.includes("..")) throw new Error(`path refused: ${path}`);
  const response = await fetch(path, { priority });
  if (!response.ok) throw new Error(`${path} : ${response.status}`);
  return response;
}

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
