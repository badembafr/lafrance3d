import type * as THREE from "three";
import type { Settings } from "../game/settings.ts";
import type { ImagePipeline } from "./image-pipeline.ts";

/** Frames counted before judging smoothness. */
const BATCH = 45;
const MIN_FINENESS = 0.7;
/** In performance mode, half the pixels on each side are enough: the previous images give back the rest. */
const BOOSTED = { start: 0.77, min: 0.5 };
/** A drop in sharpness that gains less than this share of frames is useless: something else holds the machine, often the screen itself. */
const WORTH = 1.05;
/** Half-resolution passes line up when the sides are multiples of four. */
const multipleOf4 = (v: number) => Math.max(8, 4 * Math.round(v / 4));

/** Number of pixels computed: it adapts to the machine to stay smooth, going down in steps below 60 frames per second. */
export class Resolution {
  ips = 0;
  private fineness = 1;
  private drops = 0;
  private calm = 0;
  private images = 0;
  private duration = 0;
  /** Frames per second before the last drop, and sharpness to go back to if it was useless. */
  private before: { ips: number; fineness: number } | null = null;
  private settled = false;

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
    this.fineness = settings.fineness ?? this.full();
    const { contact: occ, blur } = settings;
    const simple = settings.quality === "low";
    this.image.level = simple ? { occ, taa: false, msaa: 4 } : { occ, taa: true, msaa: 0, effects: true, blur, quick: settings.boost };
    this.drops = this.calm = 0;
    this.before = null;
    this.settled = false;
    this.forget();
    this.fit();
  }

  /** Forces a fineness, for the photo mode. */
  force(fineness: number) {
    this.fineness = fineness;
    this.fit();
  }

  fit() {
    const l = this.frame.clientWidth;
    const h = this.frame.clientHeight;
    if (!l || !h) return;
    const { fineness, image, renderer } = this;
    const shown = Math.max(fineness, Math.min(devicePixelRatio, this.settings.quality === "high" || this.settings.boost ? 2 : 1.6));
    const output = image.level.taa && shown / fineness > 1.02 ? shown : fineness;
    const [L, H] = [multipleOf4(l * output), multipleOf4(h * output)];
    renderer.setPixelRatio(1);
    renderer.setSize(L, H, false);
    image.size(multipleOf4(l * fineness), multipleOf4(h * fineness), L, H);
    this.onSize(l, h);
  }

  /** Duration of the last frame, in milliseconds. */
  measure(ms: number) {
    this.duration += ms;
    if (++this.images < BATCH) return;
    this.ips = (1000 * BATCH) / this.duration;
    this.forget();
    this.onMeasure();
    if (this.settings.fineness !== null) return; // the player has chosen
    if (this.settings.boost) return this.race();
    const aimed = Math.min(60, Number(this.settings.ips) || 60);
    if (this.ips < aimed * 0.9 && this.fineness > MIN_FINENESS) {
      this.fineness = Math.max(MIN_FINENESS, this.fineness * (this.ips < aimed / 2 ? 0.75 : 0.88));
      this.drops++;
      this.fit();
    } else if (this.ips > aimed * 0.96 && this.fineness < this.cap() && this.drops < 3 && ++this.calm > 6) {
      this.fineness = Math.min(this.cap(), this.fineness * 1.12);
      this.calm = 0;
      this.fit();
    }
  }

  /** Performance mode: trades sharpness for frames as long as it brings some, up to what the screen can show. */
  private race() {
    const { before, ips } = this;
    if (before && ips < before.ips * WORTH) {
      this.fineness = before.fineness;
      this.settled = true;
      this.before = null;
      return this.fit();
    }
    this.before = null;
    const wanted = Number(this.settings.ips) || 120;
    // Once settled, only a real slowdown starts the search again.
    if (ips >= (this.settled ? 50 : wanted * 0.92) || this.fineness <= BOOSTED.min) return;
    this.before = { ips, fineness: this.fineness };
    this.fineness = Math.max(BOOSTED.min, this.fineness * 0.86);
    this.fit();
  }

  /** Minimum duration of a frame, in milliseconds, from the chosen limit. */
  get interval() {
    const limit = Number(this.settings.ips);
    return limit ? 1000 / limit : 0;
  }

  /** Starts from zero after a pause. */
  forget() {
    this.images = this.duration = 0;
  }

  /** A comfortable machine goes beyond the starting fineness. */
  private cap() {
    return this.settings.quality === "medium" && !this.mobile ? Math.min(devicePixelRatio, 1.6) : this.full();
  }

  private full() {
    const { quality, boost } = this.settings;
    if (boost) return BOOSTED.start * Math.min(devicePixelRatio, 1.5);
    const max = quality === "low" ? (this.mobile ? 1.5 : 1) : quality === "medium" ? 1.15 : 1.6;
    return Math.min(devicePixelRatio, max);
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
