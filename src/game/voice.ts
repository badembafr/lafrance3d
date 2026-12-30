import { readFile, readOptionalJSON } from "../data/reading.ts";

/** The recordings made by `tools/sounds/voices.py`: each file holds every sentence, one after the other. */
const FOLDER = "sounds/voices/";
const SPEAKERS = { women: ["woman-1", "woman-2", "woman-3", "woman-4"], men: ["man-1", "man-2", "man-3"] };
/** What is said in the street, and what is said once somebody stops to talk. */
const PARTS = ["street", "talk"];

/** Where each sentence is in its file: first byte, number of bytes. */
type Places = Record<string, Record<string, [number, number]>>;
let places: Promise<Places> | null = null;
const files = new Map<string, Promise<Blob>>();

const speakerOf = (who: number, woman: boolean) => {
  const speakers = woman ? SPEAKERS.women : SPEAKERS.men;
  return speakers[Math.abs(who) % speakers.length];
};
function kept(name: string) {
  const file = files.get(name) ?? readFile(`${FOLDER}${name}.mp3`);
  files.set(name, file);
  // A lost network: asked again next time.
  file.catch(() => files.delete(name));
  return file;
}
/** Nothing when this copy of the game has no recordings: what people say is written anyway. */
function known() {
  places ??= readOptionalJSON<Places>(`${FOLDER}voices.json`).then((found) => found ?? {});
  return places;
}

/** Gets a woman and a man ready, so that the first cry is not late; the others come the first time they speak. */
export async function warmVoices() {
  const all = await known();
  for (const name of [SPEAKERS.women[0], SPEAKERS.men[0]].map((speaker) => `${speaker}-street`)) if (all[name]) void kept(name).catch(() => {});
}

export interface Recording {
  sound: ArrayBuffer;
  /** A little faster and higher, or slower and lower: with a few recordings, everybody has their own voice. */
  rate: number;
}
/** What somebody says, or nothing when nobody recorded it. `who`: a number that stays theirs. */
export async function recordingOf(words: string, who: number, woman: boolean): Promise<Recording | null> {
  const speaker = speakerOf(who, woman);
  const all = await known();
  for (const part of PARTS) {
    const place = all[`${speaker}-${part}`]?.[words];
    if (!place) continue;
    const [start, length] = place;
    const sound = await (await kept(`${speaker}-${part}`)).slice(start, start + length).arrayBuffer();
    return { sound, rate: 0.95 + ((Math.abs(who) * 7) % 11) / 100 };
  }
  return null;
}
