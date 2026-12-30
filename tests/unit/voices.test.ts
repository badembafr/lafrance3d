import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import test from "node:test";
import { isPlainSound } from "../../tools/checks/security.ts";
import { SENTENCES } from "../../tools/sounds/sentences.ts";

const FOLDER = "public/sounds/voices/";
type Places = Record<string, Record<string, [number, number]>>;

test("voices: everything that people say has been recorded by everybody", () => {
  const places: Places = JSON.parse(readFileSync(`${FOLDER}voices.json`, "utf8"));
  for (const [name, recorded] of Object.entries(places)) {
    const wanted = SENTENCES[name.endsWith("talk") ? "talk" : "street"].map(({ text }) => text);
    const missing = wanted.filter((text) => !recorded[text]);
    assert.deepEqual(missing, [], `${name}: run tools/sounds/voices.py`);
    const sound = readFileSync(`${FOLDER}${name}.mp3`);
    for (const [text, [start]] of Object.entries(recorded))
      assert.ok(sound[start] === 0xff && (sound[start + 1] & 0xe0) === 0xe0, `${name}: "${text}" does not start with a sound`);
    assert.ok(statSync(`${FOLDER}${name}.mp3`).size < 1_000_000, `${name} is too heavy for a phone`);
  }
});

test("sounds: a file that holds anything but sound is refused", () => {
  const sound = readFileSync(`${FOLDER}man-1-street.mp3`);
  assert.ok(isPlainSound(sound));
  const [before, after] = [Buffer.concat([Buffer.from("ID3"), sound]), Buffer.concat([sound, Buffer.from("something else")])];
  for (const altered of [before, after, sound.subarray(0, sound.length - 9), Buffer.from("text"), Buffer.alloc(0)]) assert.ok(!isPlainSound(altered));
});
