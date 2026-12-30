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

/** First names that devices give to their French voices. */
const WOMEN =
  /am[ée]lie|audrey|aur[ée]lie|marie|virginie|chantal|hortense|julie|denise|[ée]lo[iï]se|c[ée]line|sylvie|caroline|charline|female|femme/i;
const MEN = /thomas|nicolas|daniel|jacques|paul|claude|henri|alain|antoine|jean|fabrice|gerard|male\b|homme/i;

/**
 * Says a sentence with a French voice of the device itself: nothing to download, and nothing leaves it. The text is always on screen too.
 * `who`: each person keeps the same voice, pitch and pace. `cuts`: whether it interrupts the one who speaks.
 */
export function sayAloud(words: string, who: number, volume: number, woman?: boolean, cuts = true) {
  const voices = window.speechSynthesis;
  if (!voices) return;
  if (!cuts && voices.speaking) return;
  voices.cancel();
  if (!words || !volume) return;
  const all = naturalVoices();
  if (!all.length) return;
  const alike = woman === undefined ? [] : all.filter((v) => (woman ? WOMEN : MEN).test(v.name));
  const natural = alike.length ? alike : all;
  // Without a voice of the right kind, the pitch does what it can.
  const shifted = woman === undefined || alike.length ? 0 : woman ? 0.18 : -0.2;
  const speech = new SpeechSynthesisUtterance(words);
  // A pitch too far from the one of the recording is what makes a voice sound false: a little is enough to tell two people apart.
  Object.assign(speech, {
    voice: natural[who % natural.length],
    lang: "fr-FR",
    pitch: 0.88 + ((who * 7) % 9) * 0.035 + shifted,
    rate: 0.94 + ((who * 5) % 7) * 0.035,
    volume: Math.min(1, volume),
  });
  voices.speak(speech);
}
