import { CombustionEngine, type Layout } from "./combustion-engine.ts";
import { type CarSound, ElectricMotor, type MotorState } from "./electric-motor.ts";
import { type Horn, type HornKind, soundHorn } from "./horn.ts";
import { Screech } from "./screech.ts";
import type { Motor } from "./settings.ts";
import type { Recording } from "./voice.ts";

/** Loudness of somebody who speaks beside the player, and distance from which nothing is heard, in meters. */
const VOICE = { loud: 1.5, gone: 20 };

/** Sounds made in the browser, without files: city hum, cars, wind, rain, tram and bell. Muted until asked for. */
export interface Listening {
  speed: number;
  night: number;
  rain: number;
  flyover: boolean;
  cars: { d: number; v: number; side: number }[];
  tram: { d: number; v: number; side: number };
}
export class Sounds {
  private motor: CarSound | null = null;
  private screech: Screech | null = null;
  /** Stops the horn of the player, while it sounds. */
  private release: (() => void) | null = null;
  private rang = 0;
  private white: AudioBuffer | null = null;
  /** The visitor muted the sound: nothing turns it back on without them asking. */
  private cut = false;
  private c: AudioContext | null = null;
  private output!: GainNode;
  private n: Record<string, { g: GainNode; f?: BiquadFilterNode; p?: StereoPannerNode }> = {};
  private chime = 0;
  private force = 0.55;
  active = false;
  private noise(audio: AudioContext, brown: boolean) {
    const L = audio.sampleRate * 4;
    const b = audio.createBuffer(1, L, audio.sampleRate);
    const d = b.getChannelData(0);
    let v = 0;
    for (let i = 0; i < L; i++) {
      const w = Math.random() * 2 - 1;
      v = brown ? (v + 0.02 * w) / 1.02 : w;
      d[i] = brown ? v * 3.2 : w * 0.6;
    }
    for (let i = 0; i < 2000; i++) {
      const k = i / 2000;
      d[i] = d[i] * k + d[L - 2000 + i] * (1 - k);
    }
    return b;
  }
  private create() {
    const audio = new AudioContext();
    this.c = audio;
    const white = this.noise(audio, false);
    this.white = white;
    const brown = this.noise(audio, true);
    this.output = audio.createGain();
    this.output.gain.value = this.force;
    this.output.connect(audio.destination);
    const sheet = (name: string, b: AudioBuffer, type: BiquadFilterType, f: number, q = 0.7) => {
      const s = audio.createBufferSource();
      const filter = audio.createBiquadFilter();
      const volume = audio.createGain();
      const p = audio.createStereoPanner();
      s.buffer = b;
      s.loop = true;
      s.loopStart = 0.05;
      filter.type = type;
      filter.frequency.value = f;
      filter.Q.value = q;
      volume.gain.value = 0;
      s.connect(filter).connect(volume).connect(p).connect(this.output);
      s.start(0, Math.random() * 3);
      this.n[name] = { g: volume, f: filter, p };
    };
    sheet("city", brown, "lowpass", 320);
    sheet("cars", brown, "bandpass", 520, 0.5);
    sheet("tires", white, "bandpass", 1500, 0.8);
    sheet("wind", white, "bandpass", 420, 0.6);
    sheet("rain", white, "highpass", 2600);
    sheet("tram", brown, "lowpass", 480);
    sheet("leaves", white, "bandpass", 3400, 0.6);
  }
  /** `volume` from 0 to 1. */
  setVolume(volume: number) {
    this.force = volume * 0.92;
    if (this.c) this.output.gain.setTargetAtTime(this.force, this.c.currentTime, 0.05);
  }
  get on() {
    return this.active;
  }
  toggle() {
    if (!this.c) this.create();
    this.active = !this.active;
    this.cut = !this.active;
    void (this.active ? this.c!.resume() : this.c!.suspend());
    return this.active;
  }
  /** Silence while the page is hidden. */
  hush(hidden: boolean) {
    if (this.c && this.active) void (hidden ? this.c.suspend() : this.c.resume());
  }
  private note(f: number, t: number, duration: number, force: number, type: OscillatorType = "sine", toward = f) {
    const audio = this.c!;
    const o = audio.createOscillator();
    const volume = audio.createGain();
    const d = audio.currentTime + t;
    o.type = type;
    o.frequency.setValueAtTime(f, d);
    o.frequency.exponentialRampToValueAtTime(toward, d + duration);
    volume.gain.setValueAtTime(0.0001, d);
    volume.gain.exponentialRampToValueAtTime(force, d + Math.min(0.02, duration * 0.3));
    volume.gain.exponentialRampToValueAtTime(0.0001, d + duration);
    o.connect(volume).connect(this.output);
    o.start(d);
    o.stop(d + duration + 0.02);
  }
  /** The bell works even when muted: it was asked for. */
  bikeBell() {
    if (!this.c) this.create();
    void this.c!.resume();
    for (const [f, t] of [
      [2100, 0],
      [2640, 0],
      [2100, 0.16],
      [2640, 0.16],
    ])
      this.note(f, t, 0.7, 0.16);
    if (!this.active)
      setTimeout(() => {
        if (!this.active) void this.c!.suspend();
      }, 1200);
  }
  /** Getting into a car turns the sound on, unless the visitor muted it. Returns true if the sound is on. */
  startMotor(kind: Exclude<Motor, "own"> | Layout) {
    if (!this.active && !this.cut) this.toggle();
    this.stopMotor();
    if (this.c && this.white) {
      this.motor =
        kind === "electric" ? new ElectricMotor(this.c, this.white, this.output) : new CombustionEngine(this.c, this.white, this.output, kind);
      this.screech = new Screech(this.c, this.white, this.output, kind);
    }
    return this.active;
  }
  stopMotor() {
    this.motor?.stop();
    this.screech?.stop();
    this.motor = this.screech = null;
    this.hornOff();
  }
  /** Every frame, so that the motor and the tires answer without delay. `slide`: tire slip, from 0 to 1. */
  updateMotor(state: MotorState, slide: number, wet: number) {
    if (!this.active) return;
    this.motor?.follow(state);
    this.screech?.follow({ slide, speed: Math.abs(state.speed), wet });
  }
  /** A sneaker on the ground, heavier when running. */
  step(v: number) {
    if (!this.active || !this.c || !this.white) return;
    const { c: audio } = this;
    const hit = audio.createBufferSource();
    const filter = audio.createBiquadFilter();
    const volume = audio.createGain();
    const now = audio.currentTime;
    const hard = Math.min(1, v / 6.5);
    hit.buffer = this.white;
    filter.type = "bandpass";
    filter.frequency.value = 330 + 500 * hard + Math.random() * 120;
    filter.Q.value = 0.7;
    volume.gain.setValueAtTime(0.0001, now);
    volume.gain.exponentialRampToValueAtTime(0.05 + 0.13 * hard, now + 0.008);
    volume.gain.exponentialRampToValueAtTime(0.0001, now + 0.09 + 0.05 * (1 - hard));
    hit.connect(filter).connect(volume).connect(this.output);
    hit.start(now, Math.random() * 3, 0.2);
  }
  /** A body meets the water, or a hand pulls on it: `strength` from 0 to 1. */
  splash(strength: number) {
    if (!this.active || !this.c || !this.white) return;
    const { c: audio } = this;
    const now = audio.currentTime;
    // The slap, then the drops that fall back.
    for (const [frequency, Q, delay, length, loud] of [
      [420, 0.6, 0, 0.3, 0.55],
      [1700, 0.7, 0.05, 0.75, 0.32],
      [3400, 0.9, 0.16, 0.9, 0.14],
    ]) {
      const hit = new AudioBufferSourceNode(audio, { buffer: this.white });
      const filter = new BiquadFilterNode(audio, { type: "bandpass", frequency: frequency * (0.85 + Math.random() * 0.3), Q });
      const volume = new GainNode(audio, { gain: 0.0001 });
      const at = now + delay;
      const last = length * (0.35 + 0.65 * strength);
      volume.gain.setValueAtTime(0.0001, at);
      volume.gain.exponentialRampToValueAtTime(Math.max(0.0002, loud * (0.12 + 0.88 * strength)), at + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.0001, at + last);
      hit.connect(filter).connect(volume).connect(this.output);
      hit.start(at, Math.random() * 3, last + 0.03);
    }
  }
  /** A tire gives up: a bang, then the air that leaves. */
  burst() {
    this.thud(1);
    this.splash(0.35);
  }
  /** The mechanic at work: a ratchet, then a tap on the bodywork. */
  wrench() {
    if (!this.active || !this.c) return;
    for (let k = 0; k < 7; k++) this.note(2300 + (k % 2) * 160, k * 0.07, 0.05, 0.06);
    for (const [f, t] of [
      [940, 0.62],
      [1410, 0.62],
      [940, 0.86],
      [1880, 0.86],
    ])
      this.note(f, t, 0.35, 0.09);
  }
  private falls: { gain: GainNode; source: AudioBufferSourceNode } | null = null;
  private lastFalls = 0;
  /** Water that rushes, `d` meters away: called as long as it flows, it dies by itself. */
  rush(d: number, amount: number) {
    if (!this.active || !this.c || !this.white) return;
    const { c: audio } = this;
    const now = audio.currentTime;
    if (!this.falls) {
      const source = new AudioBufferSourceNode(audio, { buffer: this.white, loop: true, loopStart: 0.05 });
      const filter = new BiquadFilterNode(audio, { type: "lowpass", frequency: 950, Q: 0.3 });
      const gain = new GainNode(audio, { gain: 0 });
      source.connect(filter).connect(gain).connect(this.output);
      source.start();
      this.falls = { gain, source };
    }
    if (now - this.lastFalls < 0.08) return;
    this.lastFalls = now;
    const { gain } = this.falls.gain;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime((amount * 0.42) / (1 + (d / 14) ** 2), now, 0.25);
    gain.setTargetAtTime(0, now + 0.4, 0.5);
  }
  /** Tires against a curb: `strength` from 0 to 1. */
  thud(strength: number) {
    if (!this.active || !this.c || !this.white) return;
    const { c: audio } = this;
    const [hit, filter, volume] = [audio.createBufferSource(), audio.createBiquadFilter(), audio.createGain()];
    const now = audio.currentTime;
    hit.buffer = this.white;
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(260, now);
    filter.frequency.exponentialRampToValueAtTime(70, now + 0.16);
    volume.gain.setValueAtTime(0.0001, now);
    volume.gain.exponentialRampToValueAtTime(0.12 + 0.55 * strength, now + 0.006);
    volume.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
    hit.connect(filter).connect(volume).connect(this.output);
    hit.start(now, Math.random() * 3, 0.24);
  }

  /** Bodywork against something hard: a blow, then sheet metal that rings. */
  crash(strength: number) {
    this.thud(Math.min(1, strength * 1.4));
    if (!this.active || !this.c || !this.white) return;
    const { c: audio } = this;
    const now = audio.currentTime;
    for (const [frequency, Q, length, loud] of [
      [1900, 0.8, 0.12, 0.5],
      [720, 5, 0.3, 0.7],
      [1330, 9, 0.42, 0.5],
    ]) {
      const hit = new AudioBufferSourceNode(audio, { buffer: this.white });
      const filter = new BiquadFilterNode(audio, { type: "bandpass", frequency: frequency * (0.9 + Math.random() * 0.2), Q });
      const volume = new GainNode(audio, { gain: 0.0001 });
      volume.gain.exponentialRampToValueAtTime(loud * strength, now + 0.005);
      volume.gain.exponentialRampToValueAtTime(0.0001, now + length);
      hit.connect(filter).connect(volume).connect(this.output);
      hit.start(now, Math.random() * 3, length + 0.02);
    }
    if (strength > 0.4) this.wreckage(audio, strength);
  }

  /** A big one: a blow felt in the chest, sheet metal that folds in several times, and glass that rains long after. */
  private wreckage(audio: AudioContext, strength: number) {
    const now = audio.currentTime;
    const blow = new OscillatorNode(audio, { type: "sine", frequency: 74 });
    blow.frequency.exponentialRampToValueAtTime(27, now + 0.42);
    const chest = new GainNode(audio, { gain: 0.95 * strength });
    chest.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);
    blow.connect(chest).connect(this.output);
    blow.start(now);
    blow.stop(now + 0.65);
    const grain = (at: number, frequency: number, Q: number, length: number, loud: number) => {
      const bit = new AudioBufferSourceNode(audio, { buffer: this.white, playbackRate: 0.7 + Math.random() * 0.6 });
      const filter = new BiquadFilterNode(audio, { type: "bandpass", frequency, Q });
      const volume = new GainNode(audio, { gain: 0.0001 });
      volume.gain.setValueAtTime(0.0001, now + at);
      volume.gain.exponentialRampToValueAtTime(loud * strength, now + at + 0.004);
      volume.gain.exponentialRampToValueAtTime(0.0001, now + at + length);
      bit.connect(filter).connect(volume).connect(this.output);
      bit.start(now + at, Math.random() * 3, length + 0.02);
    };
    for (let k = 0; k < 9; k++)
      grain(0.02 + Math.random() ** 1.6 * 0.5, 260 + Math.random() * 1500, 3 + Math.random() * 6, 0.06 + Math.random() * 0.16, 0.75 - k * 0.05);
    for (let k = 0; k < 16; k++) grain(0.12 + Math.random() * 1.1, 4200 + Math.random() * 5200, 14, 0.03 + Math.random() * 0.07, 0.3 * Math.random());
  }

  /** A gate starts to move, `d` meters away: the click of its lock, then the hum of its motor. */
  gate(d: number) {
    if (!this.active || !this.c || d > 25) return;
    const { c: audio } = this;
    const now = audio.currentTime;
    const loud = 0.09 / (1 + d / 7);
    const volume = new GainNode(audio, { gain: 0.0001 });
    const filter = new BiquadFilterNode(audio, { type: "lowpass", frequency: 620 });
    filter.connect(volume).connect(this.output);
    volume.gain.setValueAtTime(loud * 1.6, now);
    volume.gain.exponentialRampToValueAtTime(loud * 0.5, now + 0.09);
    volume.gain.setValueAtTime(loud * 0.5, now + 0.95);
    volume.gain.exponentialRampToValueAtTime(0.0001, now + 1.3);
    for (const frequency of [96, 143]) {
      const motor = new OscillatorNode(audio, { type: "sawtooth", frequency });
      motor.frequency.linearRampToValueAtTime(frequency * 1.12, now + 0.3);
      motor.connect(filter);
      motor.start(now);
      motor.stop(now + 1.35);
    }
  }

  /** Something falls in the street: a post rings, a bin tumbles. `strength` from 0 to 1, `d` meters away. */
  smash(strength: number, metal: boolean, d: number, side: number) {
    if (!this.active || !this.c || !this.white) return;
    const { c: audio } = this;
    const now = audio.currentTime;
    const loud = (0.35 + 0.65 * strength) / (1 + d / 14);
    const pan = new StereoPannerNode(audio, { pan: Math.max(-0.8, Math.min(0.8, side)) });
    pan.connect(this.output);
    // The blow, then what it does to the object, then its fall on the ground.
    const blows = metal
      ? [
          [0, 420, 1.2, 0.16, 0.8],
          [0.01, 1650, 14, 0.7, 0.55],
          [0.02, 2740, 18, 0.5, 0.3],
          [0.62, 980, 9, 0.45, 0.4],
          [0.86, 1240, 11, 0.3, 0.2],
        ]
      : [
          [0, 260, 1, 0.14, 0.9],
          [0.12, 520, 2, 0.1, 0.5],
          [0.3, 340, 1.4, 0.12, 0.6],
          [0.5, 610, 2.4, 0.08, 0.3],
        ];
    for (const [late, frequency, Q, length, share] of blows) {
      const hit = new AudioBufferSourceNode(audio, { buffer: this.white });
      const filter = new BiquadFilterNode(audio, { type: "bandpass", frequency: frequency * (0.92 + Math.random() * 0.16), Q });
      const volume = new GainNode(audio, { gain: 0.0001 });
      const at = now + late;
      volume.gain.setValueAtTime(0.0001, at);
      volume.gain.exponentialRampToValueAtTime(Math.max(0.0002, loud * share), at + 0.004);
      volume.gain.exponentialRampToValueAtTime(0.0001, at + length);
      hit.connect(filter).connect(volume).connect(pan);
      hit.start(at, Math.random() * 3, length + 0.02);
    }
  }

  /** The horn works even when muted: it was asked for. It lasts until `hornOff`. */
  horn(kind: HornKind) {
    if (!this.c) this.create();
    void this.c!.resume();
    this.release?.();
    this.release = soundHorn(this.c!, this.output, { kind, pitch: 1, alone: false });
  }
  hornOff() {
    this.release?.();
    this.release = null;
  }
  /** Branches against the bodywork or the legs: `deep` from 0 to 1. */
  rustle(deep: number, v: number) {
    if (!this.active || !this.c) return;
    const { g, f } = this.n.leaves;
    const t = this.c.currentTime;
    // Twigs come one after the other.
    g.gain.setTargetAtTime(deep * Math.min(1, Math.abs(v) / 5) * (0.1 + Math.random() * 0.22), t, 0.025);
    f!.frequency.setTargetAtTime(2600 + Math.random() * 2400, t, 0.03);
  }
  private speaking = 0;
  /** Seconds during which nobody else may speak. */
  get spoken() {
    return this.c ? Math.max(0, this.speaking - this.c.currentTime) : 0;
  }
  /** Somebody speaks `d` meters away: softer and duller with the distance, then nothing. `shut`: heard from a closed car. */
  async speak({ sound, rate }: Recording, d: number, side: number, shut = false) {
    const { c: audio } = this;
    if (!this.active || !audio) return;
    const near = (1 / (1 + (Math.max(0, d - 1.5) / 4.5) ** 2)) * Math.max(0, Math.min(1, (VOICE.gone - d) / 6));
    if (near < 0.01) return;
    const buffer = await audio.decodeAudioData(sound);
    if (!this.active || this.c !== audio) return;
    const voice = new AudioBufferSourceNode(audio, { buffer, playbackRate: rate });
    voice
      .connect(new BiquadFilterNode(audio, { type: "lowpass", frequency: shut ? 1500 : 1800 + 9000 * near, Q: 0.4 }))
      .connect(new GainNode(audio, { gain: VOICE.loud * near * (shut ? 0.55 : 1) }))
      .connect(new StereoPannerNode(audio, { pan: Math.max(-0.75, Math.min(0.75, side)) }))
      .connect(this.output);
    voice.start();
    this.speaking = audio.currentTime + buffer.duration / rate;
  }
  /** Someone else's horn, `d` meters away. The driver presses, waits, presses again: seconds, in turn. */
  honk(horn: Horn, [press, pause, ...then]: number[], d: number, side: number) {
    if (!this.active || !this.c) return;
    const loud = (0.62 * horn.loud) / (1 + (d / 14) ** 1.5);
    const stop = soundHorn(this.c, this.output, horn, loud, Math.max(-0.8, Math.min(0.8, side)));
    setTimeout(stop, press * 1000);
    if (then.length) setTimeout(() => this.honk(horn, then, d, side), (press + pause) * 1000);
  }
  /** The tram rings for someone standing on its track. */
  gong(d: number) {
    if (!this.active || !this.c || this.c.currentTime < this.rang) return;
    this.rang = this.c.currentTime + 1.5;
    const loud = 1 / (1 + (d / 18) ** 2);
    for (const k of [0, 0.22, 0.44])
      for (const [f, g] of [
        [1180, 0.2],
        [2360, 0.1],
        [3150, 0.05],
      ])
        this.note(f, k, 0.9, g * loud);
  }
  follow(e: Listening) {
    if (!this.active || !this.c) return;
    const t = this.c.currentTime;
    const goTo = (name: string, g: number, f?: number, p?: number) => {
      const q = this.n[name];
      q.g.gain.setTargetAtTime(g, t, 0.18);
      if (f && q.f) q.f.frequency.setTargetAtTime(f, t, 0.2);
      if (p !== undefined && q.p) q.p.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, p)), t, 0.1);
    };
    let a = 0;
    let pa = 0;
    for (const q of e.cars) {
      const k = Math.min(1, (q.v / 8) * (30 / (30 + q.d * q.d)));
      a += k;
      pa += k * q.side;
    }
    const v = Math.abs(e.speed);
    goTo("city", e.flyover ? 0.16 : 0.09 * (1 - e.night * 0.4));
    goTo("cars", Math.min(0.5, a * 0.8), 420 + a * 260, a > 0 ? pa / a : 0);
    goTo("tires", Math.min(0.02, v * 0.0026));
    goTo("wind", Math.min(0.05, v * v * 0.0007) + (e.flyover ? 0.012 : 0), 260 + v * 70);
    goTo("rain", e.rain * 0.045);
    goTo("tram", Math.min(0.5, (0.15 + e.tram.v / 9) * (90 / (90 + e.tram.d * e.tram.d))), 260 + e.tram.v * 30, e.tram.side);
    if (e.tram.d < 26 && e.tram.v > 2 && t > this.chime) {
      this.chime = t + 16;
      for (const k of [0, 0.34])
        for (const [f, g] of [
          [1180, 0.07],
          [2360, 0.035],
          [3150, 0.015],
        ])
          this.note(f, k, 1.1, g);
    }
  }
  close() {
    this.motor = this.screech = this.release = null;
    void this.c?.close();
    this.c = null;
    this.active = false;
  }
}
