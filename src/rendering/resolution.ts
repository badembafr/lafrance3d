import type * as THREE from "three";
import type { Settings } from "../game/settings.ts";
import { screenRate } from "../shared/screen.ts";
import type { ImagePipeline } from "./image-pipeline.ts";
import { every, Ladder } from "./pace.ts";

/** Smoothness is judged on this many frames, or on this many milliseconds when the machine is slow. */
const BATCH = { frames: 45, ms: 1600, least: 5 };
/** Share of the longest frames left out: a hiccup says nothing of the image. */
const HICCUPS = 1 / 15;
/** More frames than this are welcome, but never paid with sharpness. */
const SMOOTH = 60;
/** Half-resolution passes line up when the sides are multiples of four. */
const multipleOf4 = (v: number) => Math.max(8, 4 * Math.round(v / 4));

/** What the machine draws, from the most beautiful to the lightest. */
interface Rung {
  /** Pixels computed per page pixel. */
  fineness: number;
  /** Shadows of the sky, reflections and light in the air are drawn less often, or left out. */
  thrifty: boolean;
  contact: boolean;
}

/** First fewer pixels than the screen can show, then what nobody notices, and only at the end fewer pixels than the page has. */
export function rungs(best: number, contact: boolean, floor: number): Rung[] {
  const list: Rung[] = [];
  for (let fineness = best; fineness > 1.06; fineness /= 1.15) list.push({ fineness, thrifty: false, contact });
  const sharp = Math.min(best, 1);
  list.push({ fineness: sharp, thrifty: false, contact }, { fineness: sharp, thrifty: true, contact });
  if (contact) list.push({ fineness: sharp, thrifty: true, contact: false });
  for (let fineness = sharp * 0.9; fineness > floor - 0.01; fineness *= 0.9) list.push({ fineness, thrifty: true, contact: false });
  return list;
}

/** Richness of the image: it adapts to the machine to stay smooth, and gives back what it took as soon as it can. */
export class Resolution {
  ips = 0;
  private rungs: Rung[] = [];
  private ladder = new Ladder(0, 0);
  private forced: number | null = null;
  private readonly durations: number[] = [];
  private elapsed = 0;
  /** The last measurement was as fast as wanted. */
  private steady = false;
  private sized = "";

  constructor(
    private readonly frame: HTMLElement,
    private readonly renderer: THREE.WebGLRenderer,
    private readonly image: ImagePipeline,
    private settings: Settings,
    private readonly mobile: boolean,
    /** Called at each new measurement. */
    private readonly onMeasure: () => void,
    /** Called with the displayed size, in page pixels. */
    private readonly onSize: (l: number, h: number) => void,
  ) {}

  configure(settings: Settings) {
    this.settings = settings;
    const { fineness, contact, quality } = settings;
    this.rungs = fineness === null ? rungs(this.best(), contact, this.mobile ? 0.72 : 0.9) : [{ fineness, thrifty: false, contact }];
    // A screen with many pixels starts lighter, and climbs within a few seconds if the machine can.
    const start = this.rungs.findIndex((r) => fineness !== null || r.fineness < 1.25);
    this.ladder = new Ladder(this.rungs.length - 1, start);
    this.image.level =
      quality === "low" ? { occ: contact, taa: false, msaa: 4 } : { occ: contact, taa: true, msaa: 0, effects: true, blur: settings.blur };
    this.forced = null;
    this.sized = "";
    this.forget();
    this.apply();
  }

  private get rung() {
    return this.rungs[this.ladder.rung];
  }

  /** The most beautiful image, and still as smooth as wanted: the machine has time to spare. */
  get easy() {
    return this.forced === null && this.ladder.rung === 0 && this.steady;
  }

  get thrifty() {
    return this.rung?.thrifty ?? false;
  }

  /** Forces a fineness, for the photo mode; `configure` gives back the one of the machine. */
  force(fineness: number) {
    this.forced = fineness;
    this.fit();
  }

  private apply() {
    const { contact, thrifty } = this.rung;
    Object.assign(this.image.level, { occ: contact, quick: thrifty });
    this.fit();
  }

  /** Returns true when the size has changed: the screen is then empty, and has to be drawn again at once. */
  fit(): boolean {
    const l = this.frame.clientWidth;
    const h = this.frame.clientHeight;
    if (!l || !h) return false;
    const { image, renderer } = this;
    const fineness = this.forced ?? this.rung.fineness;
    const shown = Math.max(fineness, Math.min(devicePixelRatio, this.settings.quality === "high" ? 2 : 1.6));
    const output = image.level.taa && shown / fineness > 1.02 ? shown : fineness;
    const sizes = [multipleOf4(l * fineness), multipleOf4(h * fineness), multipleOf4(l * output), multipleOf4(h * output)] as const;
    // The images are only made again when their size changes: the previous one would be lost for nothing.
    const sized = `${sizes},${l},${h},${image.level.taa},${image.level.msaa}`;
    // What is prepared out of sight is drawn on a tiny image: it must not stay tiny.
    if (sized === this.sized && image.isSized(sizes[0], sizes[1])) return false;
    this.sized = sized;
    renderer.setPixelRatio(1);
    renderer.setSize(sizes[2], sizes[3], false);
    image.size(...sizes);
    this.onSize(l, h);
    return true;
  }

  /** Duration of the last frame, in milliseconds. */
  measure(ms: number) {
    const { durations } = this;
    durations.push(ms);
    this.elapsed += ms;
    if (durations.length < (this.elapsed > BATCH.ms ? BATCH.least : BATCH.frames)) return;
    this.ips = (1000 * durations.length) / this.elapsed;
    const usual = durations.sort((a, b) => a - b).slice(0, Math.ceil(durations.length * (1 - HICCUPS)));
    const pace = (1000 * usual.length) / usual.reduce((a, b) => a + b, 0);
    this.forget();
    const screen = screenRate();
    const aimed = Math.min(SMOOTH, screen / every(screen, Number(this.settings.limit)));
    this.steady = pace > aimed * 0.96;
    this.onMeasure();
    if (this.ladder.judge(pace, aimed)) this.apply();
  }

  /** Starts from zero after a pause. */
  forget() {
    this.durations.length = this.elapsed = 0;
  }

  /** The finest image worth computing on this screen. */
  private best() {
    const { quality } = this.settings;
    return Math.min(devicePixelRatio, quality === "low" ? (this.mobile ? 1.5 : 1.4) : this.mobile && quality === "medium" ? 1.3 : 1.6);
  }
}

const CHECK_POINTS = [
  [0.5, 0.5],
  [0.2, 0.3],
  [0.8, 0.3],
  [0.3, 0.8],
  [0.7, 0.85],
];

/** Black screen: some drivers refuse an image pass. A few points are read back and the rendering is simplified until an image comes back. */
export class Rescue {
  private views = 0;
  private landings = 0;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly image: ImagePipeline,
    private readonly resolution: Resolution,
  ) {}

  /** Call it after each displayed frame. */
  monitor() {
    this.views++;
    if ((this.views !== 6 && this.views !== 40) || this.landings > 2 || !this.allBlack()) return;
    this.landings++;
    if (this.landings === 1) this.image.level = { occ: false, taa: false, msaa: 0 };
    else this.image.direct = true;
    this.views = 0;
    this.resolution.fit();
  }

  private allBlack() {
    const gl = this.renderer.getContext();
    const pixel = new Uint8Array(4);
    return CHECK_POINTS.every(([x, y]) => {
      gl.readPixels(Math.floor(gl.drawingBufferWidth * x), Math.floor(gl.drawingBufferHeight * y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return Math.max(pixel[0], pixel[1], pixel[2]) <= 3;
    });
  }
}
