import type { Motor } from "./settings.ts";

/** What the tires are doing. */
export interface Grip {
  /** From 0, rolling, to 1, sliding. */
  slide: number;
  /** In m/s. */
  speed: number;
  /** 0: dry road, 1: soaked. */
  wet: number;
}

/** Tires of each car: how low they scream, and how rough. A heavy and powerful one tears its rubber off, a small one only chirps. */
const RUBBER: Partial<Record<Motor, { pitch: number; rough: number }>> = {
  v8: { pitch: 0.8, rough: 3.4 },
  inline6: { pitch: 0.88, rough: 2.8 },
  straight6: { pitch: 0.92, rough: 2.6 },
  boxer4: { pitch: 0.96, rough: 2.4 },
};
const USUAL = { pitch: 1, rough: 1.7 };
/** Notes on which a block of rubber rings when it slips: pitch and width in hertz, loudness. */
const RINGS = [
  [960, 210, 1],
  [1980, 340, 0.72],
  [3250, 560, 0.42],
];
/** Rubber sticks and slips this many times per second; the two rear tires never agree. */
const SLIPS = [690, 742];
const LASTS = 2.6;
const JOIN = 0.25;
/** Below this slip the tire only scrubs; above, it howls. */
const HOWL = 0.22;

/** A swing that never repeats, between -1 and 1: `rate` changes of mind per second. */
function drift(rate: number) {
  const steps = Array.from({ length: Math.ceil((LASTS + 1) * rate) + 2 }, () => Math.random() * 2 - 1);
  return (t: number) => {
    const k = Math.floor(t * rate);
    const u = t * rate - k;
    return steps[k] + (steps[k + 1] - steps[k]) * u * u * (3 - 2 * u);
  };
}

/** The scream, computed once: each slip is a small shock, never as strong nor as regular as the previous one. That is what a pure note lacks. */
function scream(rate: number, rough: number) {
  const n = Math.floor((LASTS + JOIN) * rate);
  const sound = new Float32Array(n);
  for (const slips of SLIPS) {
    const [pitch, force] = [drift(6), drift(9)];
    for (let t = 0; t < LASTS + JOIN - 0.01; ) {
      const strength = Math.random() < 0.05 ? 0 : (0.5 + Math.random() * 0.5) * (0.72 + 0.28 * force(t));
      const start = Math.floor(t * rate);
      for (const [note, width, loud] of RINGS) {
        const turn = (2 * Math.PI * note * (0.98 + Math.random() * 0.04)) / rate;
        const fade = Math.exp((-Math.PI * width) / rate);
        let amplitude = strength * loud;
        for (let i = 0; amplitude > 0.02 && start + i < n; i++) {
          sound[start + i] += amplitude * Math.sin(turn * i);
          amplitude *= fade;
        }
      }
      t += (1 + (Math.random() + Math.random() - 1) * 0.07) / (slips * (1 + 0.055 * pitch(t)));
    }
  }
  const [length, join] = [Math.floor(LASTS * rate), Math.floor(JOIN * rate)];
  for (let i = 0; i < n; i++) sound[i] = Math.tanh((sound[i] + (Math.random() - 0.5) * 0.5) * rough * 0.5);
  for (let i = 0; i < join; i++) sound[i] = sound[i] * (i / join) + sound[length + i] * (1 - i / join);
  return sound.subarray(0, length);
}

/** Tires losing their grip: a dry road makes them scream, a wet one makes them hiss. */
export class Screech {
  private readonly output: GainNode;
  private readonly howl: { source: AudioBufferSourceNode; tone: BiquadFilterNode; gain: GainNode };
  private readonly scrub: { gain: GainNode; filter: BiquadFilterNode };
  private readonly spray: GainNode;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly rubber: typeof USUAL;
  /** Where the howl is now: it rises fast and dies slowly, like hot rubber. */
  private force = 0;

  constructor(
    private readonly audio: AudioContext,
    white: AudioBuffer,
    toward: AudioNode,
    motor: string,
  ) {
    this.rubber = RUBBER[motor as Motor] ?? USUAL;
    const volume = (gain: number) => new GainNode(audio, { gain });
    this.output = volume(1);
    this.output.connect(toward);
    const noise = (filter: BiquadFilterNode, gain: GainNode) => {
      const source = new AudioBufferSourceNode(audio, { buffer: white, loop: true, loopStart: 0.05 });
      source.connect(filter).connect(gain).connect(this.output);
      source.start(0, Math.random() * 3);
      this.sources.push(source);
    };

    const samples = scream(audio.sampleRate, this.rubber.rough);
    const buffer = audio.createBuffer(1, samples.length, audio.sampleRate);
    buffer.copyToChannel(samples, 0);
    const source = new AudioBufferSourceNode(audio, { buffer, loop: true });
    this.howl = { source, tone: new BiquadFilterNode(audio, { type: "lowpass", frequency: 1800, Q: 0.6 }), gain: volume(0) };
    source.connect(this.howl.tone).connect(this.howl.gain).connect(this.output);
    source.start();
    this.sources.push(source);

    this.scrub = { filter: new BiquadFilterNode(audio, { type: "bandpass", frequency: 700, Q: 0.7 }), gain: volume(0) };
    noise(this.scrub.filter, this.scrub.gain);
    this.spray = volume(0);
    noise(new BiquadFilterNode(audio, { type: "highpass", frequency: 2300, Q: 0.5 }), this.spray);
  }

  follow({ slide, speed, wet }: Grip) {
    const t = this.audio.currentTime;
    const fast = Math.min(1, speed / 9);
    const wanted = Math.min(1, Math.max(0, (slide - HOWL) / (0.85 - HOWL))) * fast;
    this.force += (wanted - this.force) * (wanted > this.force ? 0.4 : 0.12);
    const { howl, scrub, force } = this;
    howl.gain.gain.setTargetAtTime(force * (1 - wet * 0.85) * 0.4, t, 0.03);
    howl.source.playbackRate.setTargetAtTime(this.rubber.pitch * (0.84 + 0.2 * force + Math.min(28, speed) * 0.006), t, 0.07);
    howl.tone.frequency.setTargetAtTime(1500 + 5600 * force, t, 0.05);
    scrub.gain.gain.setTargetAtTime(Math.min(1, slide * 1.6) * fast * 0.34, t, 0.04);
    scrub.filter.frequency.setTargetAtTime(380 + speed * 24, t, 0.08);
    this.spray.gain.setTargetAtTime(slide * fast * wet * 0.3, t, 0.05);
  }

  stop() {
    const t = this.audio.currentTime;
    this.output.gain.setTargetAtTime(0, t, 0.06);
    for (const s of this.sources) s.stop(t + 0.5);
  }
}
