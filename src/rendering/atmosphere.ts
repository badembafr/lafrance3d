import * as THREE from "three";
import { SunLight } from "three/addons/lights/SunLight.js";
import { SunLightShadow } from "three/addons/lights/SunLightShadow.js";
import { readTexture } from "../data/mesh.ts";
import { type Air, BACKSTAGE } from "./image-pipeline.ts";
import { applyLighting, PlaceLight, shared } from "./lighting.ts";
import { SETTINGS, type TimeOfDay } from "./times-of-day.ts";

export { applyLighting, shared, type TimeOfDay };

/** Precomputed sky (tools/sky): direction → azimuth and elevation, uncompressed color; the disc of the sun is added here. */
const FRAG = `
  uniform sampler2D sky;
  uniform vec3 sun, tint;
  uniform float disque, force;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float el = asin(clamp(d.y, 0., 1.)) / 1.5707963;
    vec2 u = vec2(atan(d.x, d.z) / 6.2831853, pow(max(el, 1e-5), .5882353));
    vec3 e = textureLod(sky, vec2(u.x, clamp(u.y, .004, .996)),
                        (3.6 + log2(float(textureSize(sky, 0).x) / 3072.)) * (1. - smoothstep(.015, .085, el)))
                 .rgb;
    e *= e;
    vec3 c = 1.2 * e / max(1. - e, .015) * force;
    float s = dot(d, sun);
    c += tint * disque * (smoothstep(.99990, .99996, s) * 90. + smoothstep(.9990, .99992, s) * 3.);
    if (d.y < 0.) c *= mix(1., .45, smoothstep(0., -.2, d.y));
    gl_FragColor = vec4(min(c, vec3(100.)), 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  }
`;
const skies: Partial<Record<TimeOfDay, THREE.Texture>> = {};
const underway = new Map<TimeOfDay, Promise<void>>();

/** Loads the sky of a time of day; only once, even if asked again. A phone has its own small pictures: opening a large one takes 64 MB, enough to lose the page. */
function loadSky(timeOfDay: TimeOfDay, lite: boolean) {
  const already = underway.get(timeOfDay);
  if (already) return already;
  const load = readTexture(`materials/sky-${timeOfDay}${lite ? "-small" : ""}.webp`, lite ? 3072 : 0).then((texture) => {
    texture.colorSpace = THREE.NoColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    skies[timeOfDay] = texture;
  });
  load.catch(() => underway.delete(timeOfDay)); // a network failure does not rule out this time of day: it can be tried again
  underway.set(timeOfDay, load);
  return load;
}

/** Gives back every other sky. */
function keepOnly(timeOfDay: TimeOfDay) {
  for (const m of Object.keys(skies) as TimeOfDay[]) {
    if (m === timeOfDay) continue;
    skies[m]?.dispose();
    delete skies[m];
    underway.delete(m);
  }
}

/** Sun shadows: the near zone follows each frame, the far zone is redrawn from time to time. */
class CascadedShadows extends SunLightShadow {
  /** Photo mode: every zone redrawn at each exposure. */
  whole = false;
  /** The far zone is redrawn once every so many frames. */
  pace = 3;
  private n = 0;
  private hop = false;
  private requested = false;
  private range = 0;
  private here = new THREE.Vector3(1e9, 0, 0);
  private toward = new THREE.Vector3();
  /** Depths on 16 bits instead of 32, two millimeters apart: enough for a phone. */
  coarse = false;
  constructor() {
    super();
    // The renderer makes this image when it first needs it. Nobody reads its colors, which took as much room as the depths.
    let map = this.map;
    Object.defineProperty(this, "map", {
      get: () => map,
      set: (target: THREE.WebGLRenderTarget | null) => {
        map = target;
        if (!target) return;
        target.texture.format = THREE.RedFormat;
        const depth = Object.getOwnPropertyDescriptor(THREE.RenderTarget.prototype, "depthTexture");
        if (!this.coarse || !depth?.set) return;
        Object.defineProperty(target, "depthTexture", {
          get: () => depth.get!.call(target),
          set: (image: THREE.DepthTexture | null) => {
            if (image) image.type = THREE.UnsignedShortType;
            depth.set!.call(target, image);
          },
        });
      },
    });
  }
  /** Call it right before each frame. */
  prepare(cam: THREE.Camera) {
    const d = new THREE.Vector3();
    cam.getWorldDirection(d);
    const f = (this.camera as THREE.OrthographicCamera).far;
    const jump = f !== this.range || !this.map || this.here.distanceTo(cam.position) > 4 || d.dot(this.toward) < 0.97;
    this.hop = !this.whole && !jump && this.n % this.pace !== 0;
    this.n = jump ? 1 : this.n + 1;
    this.requested = this.autoUpdate;
    if (!this.hop) {
      this.here.copy(cam.position);
      this.toward.copy(d);
      this.range = f;
    }
  }
  getViewportCount() {
    const r = this.requested && this.hop ? 1 : 2;
    this.requested = false;
    return r;
  }
  updateMatrices(l: THREE.Light, camera?: THREE.Camera) {
    const s = this as unknown as {
      _cameras: THREE.OrthographicCamera[];
      _matrices: THREE.Matrix4[];
      _frustums: THREE.Frustum[];
      _cascadeData: THREE.Vector4[];
    };
    const g = this.hop ? ([s._cameras[1].clone(), s._matrices[1].clone(), s._frustums[1].clone(), s._cascadeData[1].clone()] as const) : null;
    (super.updateMatrices as (l: THREE.Light, camera?: THREE.Camera) => void)(l, camera);
    if (g) {
      s._cameras[1].copy(g[0]);
      s._matrices[1].copy(g[1]);
      s._frustums[1].copy(g[2]);
      s._cascadeData[1].copy(g[3]);
    }
    if (this.map) {
      const target = this.map as THREE.WebGLRenderTarget;
      target.scissorTest = this.hop;
      target.scissor.set(0, 0, this.mapSize.x, this.mapSize.y);
    }
  }
}

export class Atmosphere {
  timeOfDay: TimeOfDay = "day";
  readonly sun = new SunLight(0xffffff, 1);
  readonly shadows = new CascadedShadows();
  readonly air: Air = {
    veil: 0,
    haze: new THREE.Vector3(),
    sun: new THREE.Vector3(),
    dir: new THREE.Vector3(),
    density: 0,
    cap: 50,
    ground: 33,
    exposure: 1,
    halo: 0.05,
    view: 1,
    sky: null,
    rays: 0,
    glares: new THREE.Vector3(),
    key: 0.26,
    gain: 4,
    contrast: 1.42,
    satur: 1.34,
    local: 0.3,
    zone: new THREE.Vector4(-1e6, -1e6, 1e6, 1e6),
    standoff: 26,
    edge: new THREE.Vector3(),
  };
  private u;
  private pm: THREE.PMREMGenerator;
  private rs = new THREE.Scene();
  private target: THREE.WebGLRenderTarget | null = null;
  readonly skyDome: THREE.Mesh;
  readonly rain: THREE.LineSegments;
  readonly dir = new THREE.Vector3();
  constructor(
    private scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    private mobile: boolean,
    private lite: boolean,
  ) {
    this.u = {
      sky: { value: null as THREE.Texture | null },
      sun: { value: new THREE.Vector3() },
      tint: { value: new THREE.Vector3() },
      disque: { value: 0 },
      force: { value: 1 },
    };
    const dome = (without: boolean) => {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(1, 32, 24),
        new THREE.ShaderMaterial({
          side: THREE.BackSide,
          depthWrite: false,
          depthTest: false,
          fog: false,
          uniforms: without ? { ...this.u, disque: { value: 0 } } : this.u,
          fragmentShader: FRAG,
          vertexShader: `
            varying vec3 vDir;
            void main() {
              vDir = position;
              gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position * 50., 1.);
            }
          `,
        }),
      );
      mesh.frustumCulled = false;
      mesh.renderOrder = -10;
      return mesh;
    };
    const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x4a463f }));
    ground.position.y = -3;
    this.rs.add(dome(true), ground);
    this.pm = new THREE.PMREMGenerator(renderer);
    this.skyDome = dome(false);
    const s = this.sun;
    s.shadow = this.shadows as unknown as typeof s.shadow;
    this.shadows.coarse = mobile;
    s.castShadow = true;
    s.layers.enable(BACKSTAGE);
    s.shadow.camera.layers.enable(1);
    s.shadow.camera.layers.enable(3);
    s.shadow.mapSize.setScalar(mobile ? 1536 : 2048);
    s.shadow.camera.near = 1;
    s.shadow.camera.far = 130;
    s.shadow.bias = -0.00006;
    s.shadow.normalBias = 0.02;
    s.shadow.radius = mobile ? 0.9 : 2;
    scene.add(this.skyDome, s);
    const n = mobile ? 500 : 1400;
    const p = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const x = Math.random() * 24 - 12;
      const y = Math.random() * 12;
      const z = Math.random() * 24 - 12;
      p.set([x, y, z, x + 0.02, y + 0.62, z + 0.01], i * 6);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(p, 3));
    this.rain = new THREE.LineSegments(
      geometry,
      new THREE.LineBasicMaterial({ color: 0x9fb0cc, transparent: true, opacity: 0.075, depthWrite: false }),
    );
    this.rain.frustumCulled = false;
    scene.add(this.rain);
  }
  /** Await it before `apply`. */
  async prepare(m: TimeOfDay) {
    await Promise.all([loadSky(m, this.lite), ...[...this.places].map((place) => place.load(m))]);
  }
  /** Light of each open district; the one where the player is lights what moves. */
  private readonly places = new Set<PlaceLight>();
  private here: PlaceLight | null = null;
  /** `base`: folder of the district. */
  light(base: string) {
    const place = new PlaceLight(base);
    this.places.add(place);
    this.here ??= place;
    return place;
  }
  enter(place: PlaceLight) {
    this.here = place;
    place.follow();
  }
  forget(place: PlaceLight) {
    this.places.delete(place);
    place.dispose();
  }
  /** Switches to a time of day. Called without awaiting `prepare`, it shows a temporary sky. */
  configure(m: TimeOfDay) {
    // For a rehearsal, another sky already loaded will do.
    const sky = skies[m] ?? Object.values(skies)[0];
    if (!sky) return;
    this.timeOfDay = m;
    const r = SETTINGS[m];
    const u = this.u;
    const a = this.air;
    this.dir.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - r.el), THREE.MathUtils.degToRad(r.az));
    u.sky.value = shared.sky.value = sky;
    shared.skyStrength.value = r.sky;
    u.sun.value.copy(this.dir);
    u.tint.value.fromArray(r.sun);
    u.disque.value = r.disque * r.bright;
    u.force.value = r.sky;
    shared.night.value = r.night;
    shared.wet.value = r.rain;
    this.sun.color.setRGB(r.sun[0], r.sun[1], r.sun[2]);
    this.sun.intensity = r.force;
    this.sun.shadow.autoUpdate = r.force > 0.5;
    if (r.force > 0.5) this.sun.shadow.needsUpdate = true;
    this.sun.position.copy(this.dir);
    this.sun.updateMatrixWorld();
    shared.skyE.value.fromArray(m === "night" ? [0.085, 0.075, 0.11] : [0.9, 1.1, 1.4]);
    shared.sunE.value.fromArray(r.sun).multiplyScalar(r.force);
    for (const place of this.places) place.show(m);
    this.here?.follow();
    a.sky = sky;
    a.haze.fromArray(r.air[0]).multiplyScalar(r.sky);
    a.sun.fromArray(r.air[1]);
    a.density = r.air[2];
    a.cap = r.air[3];
    a.dir.copy(this.dir);
    a.exposure = r.exposure;
    a.halo = r.halo;
    a.rays = r.rays;
    a.veil = r.veil;
    a.glares.fromArray(r.glares).multiplyScalar(r.bright);
    a.key = r.key;
    a.gain = r.gain;
    a.contrast = r.contrast;
    a.satur = r.satur;
    a.local = r.local;
    a.edge.fromArray(r.edge);
    this.scene.environmentIntensity = r.env;
    const target = this.pm.fromScene(this.rs, 0, 0.5, 100, { size: 128 });
    this.scene.environment = target.texture;
    this.target?.dispose();
    this.target = target;
    // A phone keeps one time of day at once: the others come back in an instant from its own storage.
    this.rain.visible = r.rain > 0;
    if (!this.mobile || !skies[m]) return;
    keepOnly(m);
    for (const place of this.places) place.keepOnly(m);
  }
  /** Range of the sharp shadows: short in the street, long from the sky. */
  range(d0: number) {
    const d = this.mobile && d0 < 200 ? d0 * 0.62 : d0;
    const camera = this.sun.shadow.camera as THREE.OrthographicCamera;
    if (camera.far !== d) camera.far = d;
    return d;
  }
  animate(t: number, cam: THREE.Vector3) {
    shared.time.value = t;
    if (this.rain.visible) {
      this.rain.position.set(cam.x, cam.y - 5 - ((t * 11) % 3), cam.z);
    }
  }
}
