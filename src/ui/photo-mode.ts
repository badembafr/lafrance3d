import * as THREE from "three";
import type { ImagePipeline } from "../rendering/image-pipeline.ts";
import { el } from "../shared/dom.ts";
import { clamp } from "../shared/geometry.ts";

/** What the photo mode asks the game session. */
export interface Studio {
  frame: HTMLElement;
  canvas: HTMLCanvasElement;
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  image: ImagePipeline;
  sun: THREE.Object3D;
  /** Direction of the sun. */
  dir: THREE.Vector3;
  draw: () => void;
  /** Distance of the subject, or null if nothing is in focus. */
  subject: () => number | null;
  /** Imposed fineness, in image pixels per page pixel; null gives control back to the normal setting. */
  fineness: (pixels: number | null) => void;
  name: () => string;
  mobile: boolean;
}

/** Number of images averaged for a photo. */
const POSES = 128;
/** Aperture radius of the lens, in meters. */
const BLURS: [number, string][] = [
  [0, "aucun"],
  [0.012, "léger"],
  [0.04, "strong"],
];
const GOLDEN_ANGLE = 2.3999632;
/** Half-diameter of the sun seen from the ground, in radians, slightly enlarged. */
const SUN_DISC = 0.0052;

const VERTICES = /* glsl */ `
varying vec2 u;
void main() {
  u = position.xy * .5 + .5;
  gl_Position = vec4(position.xy, 0., 1.);
}`;
const BLEND = /* glsl */ `
varying vec2 u;
uniform sampler2D a, b;
uniform float k;
void main() {
  gl_FragColor = vec4(mix(texture2D(a, u).rgb, texture2D(b, u).rgb, k), 1.);
}`;

/**
 * The scene is frozen and the image builds up exposure after exposure. Each one moves the lens a little inside its
 * aperture and the sun inside its disc: smooth edges, background blur and penumbras come from their average.
 */
export class PhotoMode {
  active = false;
  private apexes = 0;
  private averages: THREE.WebGLRenderTarget[] = [];
  private one: THREE.WebGLRenderTarget | null = null;
  private readonly position = new THREE.Vector3();
  private readonly orientation = new THREE.Quaternion();
  private fov = 50;
  private readonly returning = { position: new THREE.Vector3(), orientation: new THREE.Quaternion(), fov: 50 };
  /** Focus distance. */
  private distance = 20;
  private blur = 1;
  private readonly end = new AbortController();
  private readonly text = el("span");
  private readonly gauge = el("i");
  private readonly blurButton = el("button");
  private readonly bar: HTMLElement;
  private readonly uniforms = { a: { value: null as THREE.Texture | null }, b: { value: null as THREE.Texture | null }, k: { value: 1 } };
  private readonly plan = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      vertexShader: VERTICES,
      fragmentShader: BLEND,
      uniforms: this.uniforms,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  private readonly eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(
    private readonly studio: Studio,
    leave: () => void,
  ) {
    this.plan.frustumCulled = false;
    const save = el("button", {}, "Enregistrer");
    const resume = el("button", {}, "Reprendre");
    save.addEventListener("click", () => this.keep());
    resume.addEventListener("click", leave);
    this.blurButton.addEventListener("click", () => {
      this.blur = (this.blur + 1) % BLURS.length;
      this.title();
      this.restart();
    });
    this.bar = el("div", { class: "photo-bar", hidden: true }, el("p", {}, this.text, this.gauge), el("div", {}, save, this.blurButton, resume));
    studio.frame.append(this.bar);
    this.listenToGestures();
  }

  enter() {
    const { camera, image, subject, fineness, mobile, frame } = this.studio;
    this.active = true;
    this.position.copy(camera.position);
    this.orientation.copy(camera.quaternion);
    this.fov = camera.fov;
    this.returning.position.copy(camera.position);
    this.returning.orientation.copy(camera.quaternion);
    this.returning.fov = camera.fov;
    this.distance = subject() ?? clamp(image.distance(0.5, 0.42), 3, 400);
    this.restart();
    fineness(mobile ? Math.min(2, devicePixelRatio) : 2);
    frame.classList.add("photo");
    this.bar.hidden = false;
    this.title();
  }

  leave() {
    if (!this.active) return;
    this.active = false;
    const { camera, image, sun, dir, frame, fineness } = this.studio;
    camera.position.copy(this.returning.position);
    camera.quaternion.copy(this.returning.orientation);
    camera.fov = this.returning.fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    image.lens = null;
    image.output = null;
    sun.position.copy(dir);
    sun.updateMatrixWorld();
    frame.classList.remove("photo");
    frame.querySelector(".photo-view")?.remove();
    this.bar.hidden = true;
    this.free();
    fineness(null);
    image.cut();
  }

  /** One more exposure. */
  pose() {
    const { camera, image, sun, dir, canvas, draw } = this.studio;
    if (this.apexes >= POSES) return;
    this.prepareTargets(canvas.width, canvas.height);
    // Vogel spiral: the aperture is covered evenly, whatever the number of exposures.
    const k = this.apexes;
    const angle = k * GOLDEN_ANGLE;
    const aperture = Math.sqrt((k + 0.5) / POSES) * BLURS[this.blur][0];
    const dx = Math.cos(angle) * aperture;
    const dy = Math.sin(angle) * aperture;
    camera.quaternion.copy(this.orientation);
    camera.fov = this.fov;
    camera.position.copy(this.position).add(new THREE.Vector3(dx, dy, 0).applyQuaternion(this.orientation));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    const sunAngle = angle * 1.618 + 1;
    const gap = Math.sqrt((k * 0.7548777) % 1) * SUN_DISC;
    sun.position.copy(dir).add(new THREE.Vector3(Math.cos(sunAngle) * gap, 0, Math.sin(sunAngle) * gap).cross(dir));
    sun.updateMatrixWorld();

    image.lens = { dx, dy, D: this.distance };
    image.output = this.one;
    if (!k) {
      image.cut();
      draw();
      draw();
    }
    draw();
    this.blend(this.averages[0].texture, this.one!.texture, 1 / (k + 1), this.averages[1]);
    this.averages.reverse();
    this.blend(this.averages[0].texture, this.averages[0].texture, 1, null);
    this.apexes++;

    const part = this.apexes / POSES;
    this.text.textContent = part < 1 ? `Photo en cours, ${Math.round(part * 100)}%` : "Photo prête";
    this.gauge.style.width = `${part * 100}%`;
  }

  destroy() {
    this.leave();
    this.end.abort();
    this.plan.geometry.dispose();
  }

  private restart() {
    this.apexes = 0;
  }

  private title() {
    this.blurButton.textContent = `Flou : ${BLURS[this.blur][1]}`;
  }

  private zoom(k: number) {
    this.fov = clamp(this.fov * k, 12, 85);
    this.restart();
  }

  /** Dragging turns the head, pinching zooms, tapping sets the focus. */
  private listenToGestures() {
    const { canvas, frame, image } = this.studio;
    const o = { signal: this.end.signal };
    const fingers = new Map<number, [number, number]>();
    let moves = 0;
    let gap = 0;
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        if (!this.active) return;
        fingers.set(e.pointerId, [e.clientX, e.clientY]);
        moves = gap = 0;
        canvas.setPointerCapture(e.pointerId);
      },
      o,
    );
    canvas.addEventListener(
      "pointermove",
      (e) => {
        const before = fingers.get(e.pointerId);
        if (!this.active || !before) return;
        const dx = e.clientX - before[0];
        const dy = e.clientY - before[1];
        fingers.set(e.pointerId, [e.clientX, e.clientY]);
        moves += Math.abs(dx) + Math.abs(dy);
        if (fingers.size === 2) {
          const [a, b] = [...fingers.values()];
          const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
          if (gap) this.zoom(gap / d);
          gap = d;
          return;
        }
        const angle = THREE.MathUtils.degToRad(this.fov / frame.clientHeight);
        const turn = (axis: THREE.Vector3, a: number) => new THREE.Quaternion().setFromAxisAngle(axis, a);
        this.orientation.premultiply(turn(new THREE.Vector3(0, 1, 0), dx * angle)).multiply(turn(new THREE.Vector3(1, 0, 0), dy * angle));
        this.restart();
      },
      o,
    );
    canvas.addEventListener(
      "pointerup",
      (e) => {
        if (!fingers.delete(e.pointerId) || !this.active || moves > 6) return;
        const r = canvas.getBoundingClientRect();
        this.distance = Math.max(0.6, image.distance((e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height));
        this.restart();
      },
      o,
    );
    canvas.addEventListener("pointercancel", (e) => fingers.delete(e.pointerId), o);
    canvas.addEventListener(
      "wheel",
      (e) => {
        if (!this.active) return;
        e.preventDefault();
        this.zoom(Math.exp(e.deltaY * 0.0012));
      },
      { ...o, passive: false },
    );
  }

  private prepareTargets(l: number, h: number) {
    if (this.one?.width === l && this.one.height === h) return;
    this.free();
    const target = (type: THREE.TextureDataType) =>
      new THREE.WebGLRenderTarget(l, h, { type, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.one = target(THREE.HalfFloatType);
    this.averages = [target(THREE.FloatType), target(THREE.FloatType)];
    this.restart();
  }

  private free() {
    for (const target of [...this.averages, this.one]) target?.dispose();
    this.averages = [];
    this.one = null;
  }

  /** Blends two images into `output`, or onto the screen, without touching the colors. */
  private blend(a: THREE.Texture, b: THREE.Texture, k: number, output: THREE.WebGLRenderTarget | null) {
    const { renderer } = this.studio;
    const before = { target: renderer.getRenderTarget(), curve: renderer.toneMapping, colors: renderer.outputColorSpace };
    this.uniforms.a.value = a;
    this.uniforms.b.value = b;
    this.uniforms.k.value = k;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.setRenderTarget(output);
    renderer.render(this.plan, this.eye);
    renderer.setRenderTarget(before.target);
    renderer.toneMapping = before.curve;
    renderer.outputColorSpace = before.colors;
  }

  /** Saves the image and shows it: on a phone, a long press keeps it. */
  private keep() {
    const { canvas, frame, name, mobile } = this.studio;
    if (!this.averages.length) return;
    this.blend(this.averages[0].texture, this.averages[0].texture, 1, null);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        if (!mobile) el("a", { href: url, download: `${name()}.jpg` }).click();
        const advice = mobile ? "Appui long sur l'image pour l'enregistrer." : "Si rien ne s'est téléchargé : clic droit, Enregistrer l'image.";
        const view = el(
          "figure",
          { class: "photo-view" },
          el("img", { src: url, alt: "Photo du quartier" }),
          el("figcaption", {}, `${advice} Touche pour fermer.`),
        );
        view.addEventListener("click", () => {
          view.remove();
          URL.revokeObjectURL(url);
        });
        frame.querySelector(".photo-view")?.remove();
        frame.append(view);
      },
      "image/jpeg",
      0.95,
    );
  }
}
