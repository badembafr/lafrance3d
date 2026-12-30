/** Everything that people say in the street, and how: read by `voices.py`, and by the test that looks for a missing recording. */
import { GOODBYE, GREETING, STORIES } from "../../src/game/dialogue.ts";
import { MOODS, type Mood, type Why, WORDS } from "../../src/ui/words.ts";

export interface Sentence {
  text: string;
  mood: Mood;
}

const street = (Object.entries(WORDS) as [Why, string[]][]).flatMap(([why, texts]) => texts.map((text): Sentence => ({ text, mood: MOODS[why] })));
const talk = [...Object.values(GREETING).flatMap((bag) => bag.all), ...STORIES.all.flat(), ...GOODBYE.all].map(
  (text): Sentence => ({ text, mood: "calm" }),
);
/** Each sentence once, in two files: a conversation is only loaded when somebody starts one. */
const once = (list: Sentence[]) => list.filter(({ text }, k) => list.findIndex((other) => other.text === text) === k);
export const SENTENCES = { street: once(street), talk: once(talk) };

if (process.argv[1]?.endsWith("sentences.ts")) console.log(JSON.stringify(SENTENCES));
