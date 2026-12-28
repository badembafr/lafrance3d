/** Says a sentence with a French voice of the device itself: nothing to download, and nothing leaves it. The text is always on screen too. */
export function sayAloud(words: string, who: number, volume: number) {
  const voices = window.speechSynthesis;
  if (!voices) return;
  voices.cancel();
  // Some browsers also offer voices that send the text to a server: never those.
  const french = voices.getVoices().filter((v) => v.lang.startsWith("fr") && v.localService);
  if (!words || !volume || !french.length) return;
  const speech = new SpeechSynthesisUtterance(words);
  Object.assign(speech, {
    voice: french[who % french.length],
    lang: "fr-FR",
    pitch: 0.85 + ((who * 7) % 5) * 0.1,
    rate: 1.05,
    volume: Math.min(1, volume),
  });
  voices.speak(speech);
}
