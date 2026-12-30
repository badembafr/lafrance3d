/** Two metal discs a third apart, tuned by the size of the vehicle. */
const HORNS = {
  small: { notes: [420, 512], tone: 2600 },
  big: { notes: [334, 421], tone: 2100 },
  truck: { notes: [208, 262, 311], tone: 1500 },
  /** A barge announces itself before a bridge or a lock. */
  ship: { notes: [104, 131, 156], tone: 620 },
};
export type HornKind = keyof typeof HORNS;
/** The horn of one vehicle: no two sound the same. */
export interface Horn {
  kind: HornKind;
  /** Multiplies the notes. */
  pitch: number;
  /** A cheap car has a single disc. */
  alone: boolean;
  loud: number;
}
/** Always the same one for the same number, from 0 to 1. */
export const hornOf = (kind: HornKind, seed: number): Horn => ({
  kind,
  pitch: 0.86 + ((seed * 7.31) % 1) * 0.3,
  alone: kind === "small" && (seed * 3.77) % 1 < 0.45,
  loud: 0.75 + ((seed * 5.13) % 1) * 0.6,
});
/** Shortest press that still sounds like a horn, in seconds. */
const TAP = 0.16;

/** A disc hits its stop at each swing: the wave is clipped flat, which gives the horn its bark. */
const clipped = Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 5));

/** Starts a horn and returns what stops it. `loudness`: 1 from the driver's seat. */
export function soundHorn(audio: AudioContext, toward: AudioNode, { kind, pitch, alone }: Omit<Horn, "loud">, loudness = 1, side = 0) {
  const { tone } = HORNS[kind];
  const notes = HORNS[kind].notes.slice(0, alone ? 1 : 3).map((note) => note * pitch);
  const start = audio.currentTime;
  const gain = new GainNode(audio, { gain: 0 });
  gain.gain.setTargetAtTime(0.3 * loudness, start, 0.008);
  const mouth = new BiquadFilterNode(audio, { type: "peaking", frequency: tone, Q: 0.9, gain: 9 });
  // Far away, only the low notes are left.
  const air = new BiquadFilterNode(audio, { type: "lowpass", frequency: 1400 + 5200 * loudness, Q: 0.3 });
  mouth
    .connect(air)
    .connect(gain)
    .connect(new StereoPannerNode(audio, { pan: side }))
    .connect(toward);
  const voices = notes.map((frequency) => {
    const disc = new OscillatorNode(audio, { type: "sawtooth", frequency: frequency * 0.97 });
    disc.frequency.setTargetAtTime(frequency, start, 0.02);
    const clip = new WaveShaperNode(audio, { curve: clipped });
    disc
      .connect(clip)
      .connect(new GainNode(audio, { gain: 1 / notes.length }))
      .connect(mouth);
    disc.start(start);
    return disc;
  });
  return () => {
    const end = Math.max(audio.currentTime, start + TAP);
    gain.gain.setTargetAtTime(0, end, 0.018);
    for (const v of voices) v.stop(end + 0.2);
  };
}
