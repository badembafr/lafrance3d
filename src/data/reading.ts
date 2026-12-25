/** The only place in the project that reads files, always on this site: an outside address is refused. */
async function read(path: string): Promise<Response> {
  if (!/^[a-z0-9][\w./-]*$/i.test(path) || path.includes("..")) throw new Error(`path refused: ${path}`);
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path} : ${response.status}`);
  return response;
}

export const readJSON = async <T>(path: string): Promise<T> => (await read(path)).json();

/** Same thing for an optional file: `null` if it is missing or unreadable. */
export const readOptionalJSON = <T>(path: string): Promise<T | null> => readJSON<T>(path).catch(() => null);

export const readFile = async (path: string): Promise<Blob> => (await read(path)).blob();

/** Series of numbers stored as base64 in a JSON file. These are measurements, never code. */
export function bytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const r = new Uint8Array(binary.length);
  for (let k = 0; k < r.length; k++) r[k] = binary.charCodeAt(k);
  return r;
}
