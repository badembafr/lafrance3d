/** What the tires are doing. */
export interface Grip {
  /** From 0, rolling, to 1, sliding. */
  slide: number;
  /** In m/s. */
  speed: number;
  /** 0: dry road, 1: soaked. */
  wet: number;
}

/** Rubber sings on several notes at once: multiple of the base pitch, loudness, detuning speed in hertz. */
const NOTES = [
  { ratio: 1, gain: 0.5, wobble: 5.3 },
  { ratio: 1.34, gain: 0.34, wobble: 7.9 },
  { ratio: 2.03, gain: 0.22, wobble: 6.4 },
];
/** Below this slip the tire only scrubs; above, it howls. */
const HOWL = 0.22;

/** Tires losing their grip: a dry road makes them howl, a wet one makes them hiss. */
export class Screech {
  private readonly output: GainNode;
  private readonly howl: GainNode;
  private readonly body: BiquadFilterNode;
  private readonly notes: OscillatorNode[];
  private readonly scrub: { gain: GainNode; filter: BiquadFilterNode };
  private readonly spray: GainNode;
  private readonly sources: AudioScheduledSourceNode[] = [];
  /** Where the howl is now: it rises fast and dies slowly, like hot rubber. */
  private force = 0;

  constructor(
    private readonly audio: AudioContext,
    white: AudioBuffer,
    toward: AudioNode,
  ) {
    const volume = (gain: number) => new GainNode(audio, { gain });
    this.output = volume(1);
    this.output.connect(toward);
    const noise = (filter: BiquadFilterNode, gain: GainNode) => {
      const source = new AudioBufferSourceNode(audio, { buffer: white, loop: true, loopStart: 0.05 });
      source.connect(filter).connect(gain);
      source.start(0, Math.random() * 3);
      this.sources.push(source);
    };

    this.howl = volume(0);
    this.body = new BiquadFilterNode(audio, { type: "bandpass", frequency: 1150, Q: 0.9 });
    this.body.connect(this.howl).connect(this.output);
    // The pitch never holds still: slow swings, and the grain of the road.
    const grain = volume(75);
    noise(new BiquadFilterNode(audio, { type: "lowpass", frequency: 38, Q: 0.4 }), grain);
    this.notes = NOTES.map(({ ratio, gain, wobble }) => {
      const note = new OscillatorNode(audio, { type: "sawtooth", frequency: 760 * ratio });
      const swing = new OscillatorNode(audio, { type: "sine", frequency: wobble });
      swing.connect(volume(16 * ratio)).connect(note.frequency);
      grain.connect(note.detune);
      note.connect(volume(gain)).connect(this.body);
      for (const o of [note, swing]) o.start();
      this.sources.push(note, swing);
      return note;
    });

    const filter = new BiquadFilterNode(audio, { type: "bandpass", frequency: 900, Q: 0.8 });
    this.scrub = { filter, gain: volume(0) };
    noise(filter, this.scrub.gain);
    this.scrub.gain.connect(this.output);
    this.spray = volume(0);
    noise(new BiquadFilterNode(audio, { type: "highpass", frequency: 2300, Q: 0.5 }), this.spray);
    this.spray.connect(this.output);
  }

  follow({ slide, speed, wet }: Grip) {
    const t = this.audio.currentTime;
    const fast = Math.min(1, speed / 9);
    const wanted = Math.min(1, Math.max(0, (slide - HOWL) / (0.85 - HOWL))) * fast;
    this.force += (wanted - this.force) * (wanted > this.force ? 0.4 : 0.12);
    const dry = 1 - wet * 0.85;
    this.howl.gain.setTargetAtTime(this.force * dry * 0.42, t, 0.03);
    const pitch = 640 + 210 * this.force + Math.min(28, speed) * 9;
    this.notes.forEach((note, i) => {
      note.frequency.setTargetAtTime(pitch * NOTES[i].ratio, t, 0.06);
    });
    this.body.frequency.setTargetAtTime(pitch * 1.5, t, 0.08);
    this.scrub.gain.gain.setTargetAtTime(Math.min(1, slide * 1.6) * fast * 0.32, t, 0.04);
    this.scrub.filter.frequency.setTargetAtTime(620 + speed * 28, t, 0.08);
    this.spray.gain.setTargetAtTime(slide * fast * wet * 0.3, t, 0.05);
  }

  stop() {
    const t = this.audio.currentTime;
    this.output.gain.setTargetAtTime(0, t, 0.06);
    for (const s of this.sources) s.stop(t + 0.5);
  }
}
