import type { CarSound, MotorState } from "./electric-motor.ts";

export type Layout = "inline6" | "straight6" | "boxer4" | "v8" | "outboard" | "diesel";
/** When each cylinder fires within two turns of the crankshaft, and the exhaust pipe it blows into. */
const FIRING: Record<Layout, { at: number; pipe: 0 | 1 }[]> = {
  // Evenly spaced: a clean howl.
  inline6: [0, 1, 2, 3, 4, 5].map((k) => ({ at: k / 6, pipe: k % 2 ? 1 : 0 })),
  // The same six, breathing through one large pipe: higher, and smoother.
  straight6: [0, 1, 2, 3, 4, 5].map((k) => ({ at: k / 6, pipe: 0 })),
  // Two by two, facing each other, with pipes of unequal lengths: the uneven rumble of the rally cars.
  boxer4: [0, 1, 1, 0].map((pipe, k) => ({ at: k / 4 + (k % 2 ? 0.035 : 0), pipe: pipe as 0 | 1 })),
  // Evenly spaced too, but each pipe gets its pulses by pairs: the rumble of a V8.
  v8: [0, 1, 0, 0, 1, 0, 1, 1].map((pipe, k) => ({ at: k / 8, pipe: pipe as 0 | 1 })),
  // Three small cylinders that breathe out under the water.
  outboard: [0, 1, 2].map((k) => ({ at: k / 3, pipe: 0 })),
  // Six big slow ones: each of them is heard.
  diesel: [0, 1, 2, 3, 4, 5].map((k) => ({ at: k / 6 + (k % 2 ? 0.012 : 0), pipe: k % 2 ? 1 : 0 })),
};
interface Voice {
  /** Length of both pipes in meters, and resonances of the exhaust [Hz, width, strength]. */
  pipes: [number, number];
  tones: [number, number, number][];
  /** Hiss of the gas, and loudness of the bottom end. */
  rasp: number;
  body: number;
  idle: number;
  redline: number;
  /** Engine speeds at which the engine is "recorded"; between two of them, both recordings are mixed. */
  takes: number[];
  /** Cycles in one recording: fewer for a slow engine, so that it stays short. */
  cycles: number;
  /** Whistle, sigh and cracks of a sports car. */
  sporty: boolean;
  /** Turbos, from 0 to 1: how much they whistle; and how they breathe out when the throttle closes. */
  turbo?: { whistle: number; pitch: number; breath: "flutter" | "valve" };
}
const SPORTY = { idle: 780, takes: [800, 1500, 2500, 3700, 5100, 6600], cycles: 24, sporty: true };
/** Character of each engine. */
const VOICE: Record<Layout, Voice> = {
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
    turbo: { whistle: 0.8, pitch: 1, breath: "flutter" },
    ...SPORTY,
  },
  straight6: {
    pipes: [1.25, 1.25],
    tones: [
      [190, 90, 0.6],
      [560, 200, 1.1],
      [1480, 460, 1.3],
      [3100, 1000, 0.9],
    ],
    rasp: 0.56,
    body: 0.7,
    redline: 8000,
    turbo: { whistle: 1, pitch: 1.18, breath: "valve" },
    ...SPORTY,
  },
  boxer4: {
    pipes: [1.5, 2.35],
    tones: [
      [118, 55, 1],
      [310, 130, 1.1],
      [900, 340, 0.8],
      [2200, 800, 0.5],
    ],
    rasp: 0.6,
    body: 1.2,
    redline: 7000,
    turbo: { whistle: 0.9, pitch: 0.86, breath: "flutter" },
    ...SPORTY,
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
    ...SPORTY,
  },
  outboard: {
    pipes: [0.9, 0.9],
    tones: [
      [130, 60, 0.9],
      [340, 150, 0.8],
      [880, 320, 0.4],
    ],
    rasp: 0.3,
    body: 0.9,
    idle: 900,
    redline: 5400,
    takes: [900, 1700, 2800, 4000, 5300],
    cycles: 20,
    sporty: false,
  },
  diesel: {
    pipes: [3.4, 3.7],
    tones: [
      [58, 32, 1],
      [135, 60, 0.9],
      [410, 170, 0.55],
      [1500, 600, 0.3],
    ],
    rasp: 0.42,
    body: 1.4,
    idle: 390,
    redline: 1300,
    takes: [390, 620, 900, 1250],
    cycles: 9,
    sporty: false,
  },
};

/** Computes one steady recording: explosions, echoes in the pipes, resonances. It loops without a click. */
export function record(rate: number, layout: Layout, rpm: number, load: number): Float32Array<ArrayBuffer> {
  const { pipes, tones, rasp, body, cycles } = VOICE[layout];
  const cycle = 120 / rpm;
  const n = Math.round(rate * cycle * cycles);
  const blow = [new Float32Array(n), new Float32Array(n)];
  let seed = rpm * 7 + (load ? 1 : 0);
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  // Each explosion is a short pressure wave, never twice the same, with the hiss of the gas inside it.
  const short = 0.00042 + 0.95 / rpm;
  for (let c = 0; c < cycles; c++)
    for (const { at, pipe } of FIRING[layout]) {
      const start = Math.floor(((c + at + (random() - 0.5) * 0.006) / cycles) * n);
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

/** Engine of a car or of a boat: recordings mixed by engine speed and by throttle; in a sports car, the whistle and the sigh of the turbos, cracks when the throttle closes. */
export class CombustionEngine implements CarSound {
  private readonly output: GainNode;
  private readonly takes: { source: AudioBufferSourceNode; gain: GainNode; rpm: number; load: boolean }[] = [];
  private readonly tone: BiquadFilterNode;
  private readonly turbo: { whistle: OscillatorNode; gain: GainNode };
  private readonly intake: { source: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode };
  private readonly voice: Voice;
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
    this.voice = VOICE[layout];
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
    const whistle = new OscillatorNode(audio, { type: "sine", frequency: 3000 });
    const gain = volume(0);
    whistle.connect(gain).connect(this.output);
    whistle.start();
    this.turbo = { whistle, gain };
    void this.prepare(layout);
  }

  /** One recording at a time, so that the image never stops; the most useful ones first. */
  private async prepare(layout: Layout) {
    const { takes, sporty } = this.voice;
    const first = sporty ? 1500 : takes[0];
    for (const rpm of [...takes].sort((a, b) => Math.abs(a - first) - Math.abs(b - first)))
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

  follow({ rpm, gear, throttle, brake }: MotorState) {
    const { audio, before } = this;
    const t = audio.currentTime;
    const { idle, redline, sporty } = this.voice;
    const turns = idle + rpm * (redline - idle);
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
    // Under the water or deep in a hull, the high notes stay inside.
    this.tone.frequency.setTargetAtTime(sporty ? 700 + rpm * 2600 + throttle * (1600 + rpm * 5200) : 420 + rpm * 1100 + throttle * 700, t, 0.05);
    this.output.gain.setTargetAtTime(sporty ? 0.42 + rpm * 0.28 + throttle * 0.3 : 0.34 + rpm * 0.2 + throttle * 0.16, t, 0.05);
    if (!sporty) return;

    // Turbos: they need a moment to spin up, and breathe out when the throttle closes.
    const { turbo } = this.voice;
    this.boost += (throttle * Math.min(1, rpm * 2.2) - this.boost) * (throttle > 0.5 ? 0.045 : 0.08);
    this.turbo.whistle.frequency.setTargetAtTime((1900 + this.boost * 5400 + rpm * 1700) * (turbo?.pitch ?? 1), t, 0.08);
    this.turbo.gain.gain.setTargetAtTime(this.boost ** 1.5 * 0.04 * (turbo?.whistle ?? 0), t, 0.08);
    this.intake.gain.gain.setTargetAtTime(this.boost * 0.07 + throttle * rpm * 0.05, t, 0.06);
    this.intake.filter.frequency.setTargetAtTime(600 + rpm * 2200, t, 0.06);

    if (before.throttle > 0.6 && throttle < 0.25) {
      if (turbo && this.boost > 0.3) this.breathesOut(this.boost, turbo);
      if (rpm > 0.5) this.cracks = 2 + Math.floor(Math.random() * 4);
    }
    // Changing up under load: the ignition cuts for an instant, and the exhaust barks.
    if (gear > before.gear && throttle > 0.5) {
      this.burst(420, 1.2, 0.5, 0.09);
      if (turbo && this.boost > 0.5) this.breathesOut(this.boost * 0.45, turbo);
    }
    if (this.cracks > 0 && brake < 0.9 && Math.random() < 0.3) {
      this.cracks--;
      this.burst(500 + Math.random() * 900, 1.6, 0.3 + Math.random() * 0.3, 0.06);
    }
    this.before = { throttle, gear };
  }

  /**
   * The throttle closes and the turbos still push: their air has to go somewhere.
   * Through a valve, it is one long gust. Without one, it runs back through the blades and stops, again and again, slower and slower: tu-tu-tu-tu.
   */
  private breathesOut(boost: number, { breath, pitch }: { breath: "flutter" | "valve"; pitch: number }) {
    const { audio } = this;
    const t = audio.currentTime + 0.02;
    const source = new AudioBufferSourceNode(audio, { buffer: this.white });
    const gain = new GainNode(audio, { gain: 0 });
    let lasts = 0.35 + 0.35 * boost;
    const filter = new BiquadFilterNode(audio, { type: "bandpass", frequency: 4200 * pitch, Q: 1.1 });
    if (breath === "valve") {
      filter.frequency.setValueAtTime(5200 * pitch, t);
      filter.frequency.exponentialRampToValueAtTime(900, t + lasts);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.exponentialRampToValueAtTime(2 * boost, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + lasts);
    } else {
      filter.Q.value = 2.4;
      const pulses = Math.round(3 + 12 * boost);
      // The blades themselves ring at each stop.
      const chirp = new OscillatorNode(audio, { type: "triangle" });
      const ring = new GainNode(audio, { gain: 0 });
      chirp.connect(ring).connect(this.output);
      let at = t;
      for (let k = 0; k < pulses; k++) {
        const done = k / pulses;
        const gap = (0.046 + 0.05 * done ** 1.4) * (0.95 + Math.random() * 0.1);
        const force = boost ** 0.7 * (1 - done * 0.8);
        // Each one falls in pitch as the air slows down, then all is quiet until the next.
        filter.frequency.setValueAtTime((2500 - 900 * done) * pitch, at);
        filter.frequency.exponentialRampToValueAtTime((760 - 200 * done) * pitch, at + gap * 0.7);
        gain.gain.setValueAtTime(0.001, at);
        gain.gain.exponentialRampToValueAtTime(4.6 * force, at + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.001, at + gap * 0.72);
        chirp.frequency.setValueAtTime((1350 - 450 * done) * pitch, at);
        chirp.frequency.exponentialRampToValueAtTime((520 - 120 * done) * pitch, at + gap * 0.6);
        ring.gain.setValueAtTime(0.001, at);
        ring.gain.exponentialRampToValueAtTime(0.3 * force, at + 0.004);
        ring.gain.exponentialRampToValueAtTime(0.001, at + gap * 0.6);
        at += gap;
      }
      lasts = at - t;
      chirp.start(t);
      chirp.stop(at + 0.05);
    }
    source.connect(filter).connect(gain).connect(this.output);
    source.start(t, Math.random() * 2, lasts + 0.05);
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
    for (const s of [...this.takes.map((k) => k.source), this.turbo.whistle, this.intake.source]) s.stop(t + 0.9);
  }
}
