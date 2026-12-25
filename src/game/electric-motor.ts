/** What the sound of a car depends on. */
export interface MotorState {
  /** In m/s. */
  speed: number;
  throttle: number;
  brake: number;
  /** Tire slip, from 0 to 1. */
  slide: number;
  /** Engine speed, from 0 (idle) to 1 (redline), and current gear. */
  rpm: number;
  gear: number;
}
/** Sound of a car, until `stop`. */
export interface CarSound {
  follow: (state: MotorState) => void;
  stop: () => void;
}
/** Voices of the motor: multiple of the base pitch, loudness, share that depends on the effort. */
const VOICES = [
  { ratio: 1, gain: 0.5, effort: 0.55 },
  { ratio: 2, gain: 0.3, effort: 0.8 },
  { ratio: 2.665, gain: 0.2, effort: 0.9 },
  { ratio: 5.01, gain: 0.09, effort: 1 },
];
/** Base pitch at standstill, and what each m/s adds to it, in hertz. */
const PITCH = { rest: 46, perSpeed: 27 };
/** Quiet chord that warns pedestrians at low speed, as the law requires of electric cars. */
const WARNING = { notes: [147, 220.5, 293], until: 7.5 };

/** Electric motor, made in the browser: a thin whine that rises with speed, the hiss of the inverter under load, and the tires. */
export class ElectricMotor implements CarSound {
  private readonly output: GainNode;
  private readonly voices: { source: OscillatorNode; gain: GainNode }[];
  private readonly inverter: { source: OscillatorNode; wobble: OscillatorNode; gain: GainNode };
  private readonly warning: { sources: OscillatorNode[]; gain: GainNode };
  private readonly road: { source: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode };
  private readonly tires: { source: AudioBufferSourceNode; gain: GainNode };
  private effort = 0;

  constructor(
    private readonly audio: AudioContext,
    white: AudioBuffer,
    toward: AudioNode,
  ) {
    const volume = (gain: number) => new GainNode(audio, { gain });
    const tone = (type: OscillatorType, frequency: number) => {
      const o = new OscillatorNode(audio, { type, frequency });
      o.start();
      return o;
    };
    this.output = volume(0.9);
    this.output.connect(toward);
    // A soft low-pass: the whine comes through the floor, not straight into the ear.
    const floor = new BiquadFilterNode(audio, { type: "lowpass", frequency: 3400, Q: 0.4 });
    floor.connect(this.output);
    this.voices = VOICES.map(({ ratio }, i) => {
      const source = tone(i === 0 ? "triangle" : "sine", PITCH.rest * ratio);
      const gain = volume(0);
      source.connect(gain).connect(floor);
      return { source, gain };
    });
    const inverter = tone("sine", 3150);
    const wobble = tone("sine", 11);
    const inverterGain = volume(0);
    wobble.connect(volume(26)).connect(inverter.frequency);
    inverter.connect(inverterGain).connect(this.output);
    this.inverter = { source: inverter, wobble, gain: inverterGain };
    const warningGain = volume(0);
    this.warning = {
      gain: warningGain,
      sources: WARNING.notes.map((f) => {
        const source = tone("triangle", f);
        source.connect(warningGain);
        return source;
      }),
    };
    warningGain.connect(new BiquadFilterNode(audio, { type: "lowpass", frequency: 620, Q: 0.6 })).connect(this.output);
    const noise = (filter: BiquadFilterNode) => {
      const source = new AudioBufferSourceNode(audio, { buffer: white, loop: true, loopStart: 0.05 });
      const gain = volume(0);
      source.connect(filter).connect(gain).connect(this.output);
      source.start(0, Math.random() * 3);
      return { source, filter, gain };
    };
    this.road = noise(new BiquadFilterNode(audio, { type: "lowpass", frequency: 240, Q: 0.5 }));
    this.tires = noise(new BiquadFilterNode(audio, { type: "bandpass", frequency: 1150, Q: 5 }));
  }

  follow({ speed, throttle, brake, slide }: MotorState) {
    const t = this.audio.currentTime;
    const v = Math.abs(speed);
    // The motor sings when it pulls, and also when it brakes: it gives the energy back.
    const wanted = v < 0.15 ? 0 : Math.max(throttle, brake * 0.75, 0.3);
    this.effort += (wanted - this.effort) * 0.22;
    const presence = Math.min(1, v / 3.5);
    const pitch = PITCH.rest + v * PITCH.perSpeed;
    this.voices.forEach(({ source, gain }, i) => {
      const { ratio, gain: loud, effort } = VOICES[i];
      const f = pitch * ratio;
      source.frequency.setTargetAtTime(f, t, 0.03);
      const fade = 1 / (1 + (f / 2100) ** 2);
      gain.gain.setTargetAtTime(loud * 0.17 * presence * fade * (1 - effort + effort * this.effort), t, 0.05);
    });
    this.inverter.source.frequency.setTargetAtTime(3150 + v * 9, t, 0.08);
    this.inverter.gain.gain.setTargetAtTime(0.0055 * this.effort * Math.max(0, 1 - v / 22), t, 0.06);
    this.warning.gain.gain.setTargetAtTime(0.022 * Math.max(0, 1 - v / WARNING.until) * (0.35 + Math.min(1, v / 2)), t, 0.12);
    this.road.filter.frequency.setTargetAtTime(180 + v * 21, t, 0.1);
    this.road.gain.gain.setTargetAtTime(Math.min(0.24, v * 0.0085), t, 0.1);
    this.tires.gain.gain.setTargetAtTime(Math.min(0.13, slide * 0.13), t, 0.05);
  }

  stop() {
    const t = this.audio.currentTime;
    this.output.gain.setTargetAtTime(0, t, 0.1);
    const sources = [
      ...this.voices.map((v) => v.source),
      this.inverter.source,
      this.inverter.wobble,
      ...this.warning.sources,
      this.road.source,
      this.tires.source,
    ];
    for (const s of sources) s.stop(t + 0.6);
  }
}
