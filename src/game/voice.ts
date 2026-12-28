/** Voices made for old screen readers: they sound like robots. The names are those of Apple, in English and in French. */
const ROBOTS = /^(eddy|flo|grand-?(ma|pa|mère|père)|reed|rocko|sandy|shelley|jacques|fred|ralph|zarvox|bubbles|trinoids|whisper)\b/i;
/** The best recordings that a device holds: they have to be asked for in its settings. */
const FINE = [/premium|neural|natur/i, /enhanced|amélior|siri/i];

/** French voices of this device, the most natural ones only: three people who sound right are better than ten robots. */
function naturalVoices() {
  // Some browsers also offer voices that send the text to a server: never those.
  const french = window.speechSynthesis.getVoices().filter((v) => v.lang.startsWith("fr") && v.localService);
  const human = french.filter((v) => !ROBOTS.test(v.name));
  for (const fine of FINE) {
    const best = human.filter((v) => fine.test(`${v.name} ${v.voiceURI}`));
    if (best.length) return best;
  }
  return human.length ? human : french;
}

/** Says a sentence with a French voice of the device itself: nothing to download, and nothing leaves it. The text is always on screen too. */
export function sayAloud(words: string, who: number, volume: number) {
  const voices = window.speechSynthesis;
  if (!voices) return;
  voices.cancel();
  if (!words || !volume) return;
  const natural = naturalVoices();
  if (!natural.length) return;
  const speech = new SpeechSynthesisUtterance(words);
  // A pitch far from the one of the recording is what makes a voice sound false.
  Object.assign(speech, {
    voice: natural[who % natural.length],
    lang: "fr-FR",
    pitch: 0.95 + ((who * 7) % 5) * 0.025,
    rate: 0.98 + ((who * 3) % 4) * 0.03,
    volume: Math.min(1, volume),
  });
  voices.speak(speech);
}
