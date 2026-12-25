import type { CarSound, MotorState } from "./electric-motor.ts";

export type Layout = "inline6" | "v8";
/** When each cylinder fires within two turns of the crankshaft, and the exhaust pipe it blows into. */
const FIRING: Record<Layout, { at: number; pipe: 0 | 1 }[]> = {
  // Evenly spaced: a clean howl.
  inline6: [0, 1, 2, 3, 4, 5].map((k) => ({ at: k / 6, pipe: k % 2 ? 1 : 0 })),
  // Evenly spaced too, but each pipe gets its pulses by pairs: the rumble of a V8.
  v8: [0, 1, 0, 0, 1, 0, 1, 1].map((pipe, k) => ({ at: k / 8, pipe: pipe as 0 | 1 })),
};
/** Character of each engine: length of both pipes in meters, resonances of the exhaust [Hz, width, strength], rasp, loudness of the bottom end. */
const VOICE: Record<Layout, { pipes: [number, number]; tones: [number, number, number][]; rasp: number; body: number; redline: number }> = {
  inline6: {
    pipes: [1.55, 1.6],
    tones: [
      [165, 80, 0.7],
      [460, 180, 1],
      [1250, 420, 1.1],
      [2600, 900, 0.8],
    ],
    rasp: 0.62,
    body: 0.8,
    redline: 7200,
  },
  v8: {
    pipes: [2.3, 2.62],
    tones: [
      [92, 50, 0.9],
      [270, 120, 1],
      [820, 320, 1],
      [1900, 700, 0.6],
    ],
    rasp: 0.5,
    body: 1.15,
    redline: 6800,
  },
};
const IDLE = 780;
/** Engine speeds at which the engine is "recorded"; between two of them, both recordings are mixed. */
const TAKES = [800, 1500, 2500, 3700, 5100, 6600];
const TURNS = 24;

/** Computes one steady recording: explosions, echoes in the pipes, resonances. It loops without a click. */
export function record(rate: number, layout: Layout, rpm: number, load: number): Float32Array<ArrayBuffer> {
  const { pipes, tones, rasp, body } = VOICE[layout];
  const cycle = 120 / rpm;
  const n = Math.round(rate * cycle * TURNS);
  const blow = [new Float32Array(n), new Float32Array(n)];
  let seed = rpm * 7 + (load ? 1 : 0);
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  // Each explosion is a short pressure wave, never twice the same, with the hiss of the gas inside it.
  const short = 0.00042 + 0.95 / rpm;
  for (let c = 0; c < TURNS; c++)
    for (const { at, pipe } of FIRING[layout]) {
      const start = Math.floor(((c + at + (random() - 0.5) * 0.006) / TURNS) * n);
      const force = (load ? 1 : 0.42) * (0.86 + random() * 0.28);
      const width = short * (load ? 1 : 1.5);
      const long = Math.floor(rate * width * 7);
      let hiss = 0;
      for (let i = 0; i < long; i++) {
        const t = i / rate / width;
        const wave = t * Math.exp(1 - t) - 0.34 * Math.max(0, t - 2.2) * Math.exp(2.6 - t);
        hiss += (random() * 2 - 1 - hiss) * 0.8;
        blow[pipe][(((start + i) % n) + n) % n] += force * (wave + hiss * rasp * (load ? 1 : 0.6) * Math.exp(-t * 0.8));
      }
    }
  const out = new Float32Array(n);
  blow.forEach((x, k) => {
    // The wave travels down the pipe, comes back upside down, and loses its highs on the way.
    const delay = Math.max(1, Math.round(((pipes[k] * 2) / 510) * rate));
    const line = new Float32Array(delay);
    const states = tones.map(() => [0, 0]);
    let soft = 0;
    // Twice around: the second time, the echoes of the end are already in the beginning.
    for (let i = 0; i < n * 2; i++) {
      const echo = line[i % delay];
      soft += (echo - soft) * 0.38;
      const y = x[i % n] - soft * 0.4;
      line[i % delay] = y;
      let v = y * 0.55;
      tones.forEach(([hz, wide, strength], j) => {
        // Two-pole resonance.
        const r = Math.exp((-Math.PI * wide) / rate);
        const s = states[j];
        const w = y + 2 * r * Math.cos((2 * Math.PI * hz) / rate) * s[0] - r * r * s[1];
        s[1] = s[0];
        s[0] = w;
        v += w * strength * (1 - r) * 1.7 * (j === 0 ? body : 1);
      });
      if (i >= n) out[i - n] += v * (k ? 0.93 : 1);
    }
  });
  let mean = 0;
  for (const v of out) mean += v / n;
  let power = 0;
  for (let i = 0; i < n; i++) {
    out[i] = Math.tanh((out[i] - mean) * (load ? 2.1 : 1.2));
    power += out[i] ** 2 / n;
  }
  const level = 0.24 / Math.sqrt(power);
  for (let i = 0; i < n; i++) out[i] *= level;
  return out;
}

/** Turbocharged engine: recordings mixed by engine speed and by throttle, the whistle and the sigh of the turbos, cracks when the throttle closes. */
export class CombustionEngine implements CarSound {
  private readonly output: GainNode;
  private readonly takes: { source: AudioBufferSourceNode; gain: GainNode; rpm: number; load: boolean }[] = [];
  private readonly tone: BiquadFilterNode;
  private readonly turbo: { whistle: OscillatorNode; gain: GainNode };
  private readonly intake: { source: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode };
  private readonly tires: { source: AudioBufferSourceNode; gain: GainNode };
  private readonly redline: number;
  private boost = 0;
  private before = { throttle: 0, gear: 0 };
  private cracks = 0;
  private stopped = false;

  constructor(
    private readonly audio: AudioContext,
    private readonly white: AudioBuffer,
    toward: AudioNode,
    layout: Layout,
  ) {
    this.redline = VOICE[layout].redline;
    const volume = (gain: number) => new GainNode(audio, { gain });
    this.output = volume(0);
    this.output.connect(toward);
    this.tone = new BiquadFilterNode(audio, { type: "lowpass", frequency: 1200, Q: 0.5 });
    const thump = new BiquadFilterNode(audio, { type: "lowshelf", frequency: 110, gain: 5 });
    this.tone.connect(thump).connect(this.output);

    const noise = (type: BiquadFilterType, frequency: number, Q: number) => {
      const source = new AudioBufferSourceNode(audio, { buffer: white, loop: true, loopStart: 0.05 });
      const filter = new BiquadFilterNode(audio, { type, frequency, Q });
      const gain = volume(0);
      source.connect(filter).connect(gain).connect(this.output);
      source.start(0, Math.random() * 3);
      return { source, filter, gain };
    };
    this.intake = noise("bandpass", 900, 0.9);
    this.tires = noise("bandpass", 1250, 3.5);
    const whistle = new OscillatorNode(audio, { type: "sine", frequency: 3000 });
    const gain = volume(0);
    whistle.connect(gain).connect(this.output);
    whistle.start();
    this.turbo = { whistle, gain };
    void this.prepare(layout);
  }

  /** One recording at a time, so that the image never stops; the most useful ones first. */
  private async prepare(layout: Layout) {
    for (const rpm of [...TAKES].sort((a, b) => Math.abs(a - 1500) - Math.abs(b - 1500)))
      for (const load of [true, false]) {
        await new Promise((r) => setTimeout(r, 0));
        if (this.stopped) return;
        const { audio } = this;
        const samples = record(audio.sampleRate, layout, rpm, load ? 1 : 0);
        const buffer = audio.createBuffer(1, samples.length, audio.sampleRate);
        buffer.copyToChannel(samples, 0);
        const source = new AudioBufferSourceNode(audio, { buffer, loop: true });
        const gain = new GainNode(audio, { gain: 0 });
        source.connect(gain).connect(this.tone);
        source.start();
        this.takes.push({ source, gain, rpm, load });
      }
  }

  follow({ rpm, gear, throttle, brake, slide }: MotorState) {
    const { audio, before } = this;
    const t = audio.currentTime;
    const turns = IDLE + rpm * (this.redline - IDLE);
    const ready = [...new Set(this.takes.map((k) => k.rpm))].sort((a, b) => a - b);
    const above = ready.findIndex((r) => r >= turns);
    const high = above < 0 ? ready.length - 1 : above;
    const low = Math.max(0, above < 0 ? high : high - 1);
    const mix = high === low ? 1 : Math.log(turns / ready[low]) / Math.log(ready[high] / ready[low]);
    for (const { source, gain, rpm: r, load } of this.takes) {
      const share =
        r === ready[high] ? Math.sin((Math.max(0, mix) * Math.PI) / 2) : r === ready[low] ? Math.cos((Math.max(0, mix) * Math.PI) / 2) : 0;
      const pushing = Math.sin((Math.min(1, 0.12 + throttle) * Math.PI) / 2);
      gain.gain.setTargetAtTime(share * (load ? pushing : Math.sqrt(1 - pushing * pushing) * 0.9), t, 0.03);
      source.playbackRate.setTargetAtTime(turns / r, t, 0.025);
    }
    this.tone.frequency.setTargetAtTime(700 + rpm * 2600 + throttle * (1600 + rpm * 5200), t, 0.05);
    this.output.gain.setTargetAtTime(0.42 + rpm * 0.28 + throttle * 0.3, t, 0.05);

    // Turbos: they need a moment to spin up, and sigh when the throttle closes.
    this.boost += (throttle * Math.min(1, rpm * 2.2) - this.boost) * 0.08;
    this.turbo.whistle.frequency.setTargetAtTime(2600 + this.boost * 5200 + rpm * 1500, t, 0.08);
    this.turbo.gain.gain.setTargetAtTime(this.boost * 0.011, t, 0.08);
    this.intake.gain.gain.setTargetAtTime(this.boost * 0.07 + throttle * rpm * 0.05, t, 0.06);
    this.intake.filter.frequency.setTargetAtTime(600 + rpm * 2200, t, 0.06);
    this.tires.gain.gain.setTargetAtTime(Math.min(0.2, slide * 0.2), t, 0.05);

    if (before.throttle > 0.6 && throttle < 0.25) {
      if (this.boost > 0.35) this.burst(2600, 0.5, 0.16 * this.boost, 0.28);
      if (rpm > 0.5) this.cracks = 2 + Math.floor(Math.random() * 4);
    }
    // Changing up under load: the ignition cuts for an instant, and the exhaust barks.
    if (gear > before.gear && throttle > 0.5) this.burst(420, 1.2, 0.5, 0.09);
    if (this.cracks > 0 && brake < 0.9 && Math.random() < 0.3) {
      this.cracks--;
      this.burst(500 + Math.random() * 900, 1.6, 0.3 + Math.random() * 0.3, 0.06);
    }
    this.before = { throttle, gear };
  }

  private burst(frequency: number, Q: number, force: number, duration: number) {
    const { audio } = this;
    const t = audio.currentTime + Math.random() * 0.03;
    const source = new AudioBufferSourceNode(audio, { buffer: this.white });
    const filter = new BiquadFilterNode(audio, { type: "bandpass", frequency, Q });
    const gain = new GainNode(audio, { gain: 0 });
    gain.gain.setValueAtTime(force, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    source.connect(filter).connect(gain).connect(this.output);
    source.start(t, Math.random() * 3, duration + 0.02);
  }

  stop() {
    this.stopped = true;
    const t = this.audio.currentTime;
    this.output.gain.setTargetAtTime(0, t, 0.14);
    for (const s of [...this.takes.map((k) => k.source), this.turbo.whistle, this.intake.source, this.tires.source]) s.stop(t + 0.9);
  }
}
