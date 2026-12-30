import * as THREE from "three";
import { openCompressed } from "../data/compressed.ts";
import { OWN_LIMITS, readOwnModel, trianglesIn, UnreadableModel } from "../data/own-model.ts";
import { type Entry, frameOfEntry, linked, loadIndex, loadZone, type Zone } from "../data/zone.ts";
import { PROJECT } from "../project.ts";
import { Atmosphere, shared, type TimeOfDay } from "../rendering/atmosphere.ts";
import { free } from "../rendering/free.ts";
import type { Source } from "../rendering/glints.ts";
import { ImagePipeline, type Mobile as Moving, Probe } from "../rendering/image-pipeline.ts";
import { fineness } from "../rendering/lighting.ts";
import { Pace } from "../rendering/pace.ts";
import { Rescue, Resolution } from "../rendering/resolution.ts";
import { TIMES_OF_DAY } from "../rendering/times-of-day.ts";
import { type Box, touch } from "../shared/boxes.ts";
import type { V2 } from "../shared/coordinates.ts";
import { clamp, wrapAngle } from "../shared/geometry.ts";
import { atMost, between, cardReady, painted } from "../shared/pacing.ts";
import { screenRate } from "../shared/screen.ts";
import { storage } from "../shared/storage.ts";
import { Curtain } from "../ui/curtain.ts";
import { Dashboard, type Pedal } from "../ui/dashboard.ts";
import { FullMap } from "../ui/full-map.ts";
import { MiniMap } from "../ui/mini-map.ts";
import { PhotoMode } from "../ui/photo-mode.ts";
import { SettingsPanel } from "../ui/settings-panel.ts";
import { Shouts } from "../ui/shouts.ts";
import type { Why } from "../ui/words.ts";
import { Country } from "../world/country.ts";
import { finishOf } from "../world/life/cars/finishes.ts";
import { GARAGE, garage, type Model, modelOf, PLACES, park, unpark } from "../world/life/cars/garage.ts";
import { keepFit } from "../world/life/cars/own-body.ts";
import { PlayerCar } from "../world/life/cars/player-car.ts";
import { Clouds } from "../world/life/clouds.ts";
import { Crowd, type Someone, type Walker } from "../world/life/crowd.ts";
import { forgetPictures, morePeople } from "../world/life/human.ts";
import { PlayerOnFoot } from "../world/life/player-on-foot.ts";
import { Shards } from "../world/life/shards.ts";
import { findSidewalks } from "../world/life/sidewalks.ts";
import { Sparks } from "../world/life/sparks.ts";
import { MODULES } from "../world/life/tramset.ts";
import { loadMaterialMaps, MATERIAL_FILES } from "../world/material-maps.ts";
import { Spray } from "../world/nature/spray.ts";
import { sunDir } from "../world/nature/trees.ts";
import { buildScenery, illuminate, type Scenery } from "../world/scenery.ts";
import { Breakables } from "../world/street/breakables.ts";
import { type Breach, CrumblingWalls } from "../world/street/crumbling.ts";
import { closest, streets } from "../world/street/network.ts";
import { puddleAt } from "../world/street/puddles.ts";
import { Surroundings } from "../world/surroundings/surroundings.ts";
import { Bike, shadow } from "./bike.ts";
import { type Bookmark, remember } from "./bookmark.ts";
import { Brawl } from "./brawl.ts";
import { GameCamera } from "./camera.ts";
import { Canal } from "./canal.ts";
import { bump, driver, FLAT, newDriver } from "./car-driving.ts";
import { Controls } from "./controls.ts";
import { conversation } from "./dialogue.ts";
import { Encounters, type Offer } from "./encounters.ts";
import { Itinerary } from "./itinerary.ts";
import { Journey } from "./journey.ts";
import { keys } from "./keys.ts";
import { LeafBurst } from "./leaf-burst.ts";
import { Guide } from "./navigation.ts";
import { NightLights } from "./night-lights.ts";
import { Places } from "./places.ts";
import { Rides } from "./rides.ts";
import { type Circle, climb, fall, followCircuit, ride, type Terrain, walk } from "./riding.ts";
import { defaultSettings, keep, readSettings, type Settings, withQuality } from "./settings.ts";
import { Soundness } from "./soundness.ts";
import { Sounds } from "./sounds.ts";
import { planeOf, underWheels } from "./stance.ts";
import { lean, type Mode, newCyclist, newWalker, SEEDS, WHEELBASE } from "./state.ts";
import { Stations } from "./stations.ts";
import { TireMarks } from "./tire-marks.ts";
import { type DrivingCar, Traffic } from "./traffic.ts";
import { recordingOf, warmVoices } from "./voice.ts";

/** A frame that took more than a quarter of a second is a pause: lost time is not caught up. */
/** Longer than this, the page was asleep; a very slow machine must still be measured. */
const PAUSE_MS = 1500;
const MAX_STEP = 0.05;
const DASHBOARD_REFRESH_MS = 100;
/** The place of the player is written down this often, in case the phone closes the page. */
const NOTES_MS = 2500;
/** Behind the home page, long work stops this often to let the page move, in milliseconds. */
const LOADING_MS = 40;
/** In meters. */
const STREET_REACH = 30;
/** Farther than this from a district, its grass, its bushes and its gates are left alone. */
const CLOSE = 30;
/** Speed at which a cushion is comfortable, in m/s, how hard it brakes beyond, and how hard it shakes. */
const CUSHION = { pace: 6, brake: 3.2, shake: 6 };
/** How much brighter the cabin of the car is shown from its seat: eyes get used to the dark. */
const CABIN_LIGHT: Record<TimeOfDay, number> = { morning: 0.9, day: 0.15, golden: 1.2, night: 1.5 };
/** Parts of the loading bar, close to the time each one takes: the city, its assembly, its programs, then its first drawings. */
const BUILT = 0.6;
const ASSEMBLED = 0.65;
const COMPILED = 0.72;
/** Share of the work that a district takes before the graphics card receives it, when it joins a game that goes on. */
const BUILT_AWAY = 0.85;
/** The city is drawn for the first time in this many groups of objects. */
const FIRST_DRAWINGS = 24;
/** In milliseconds: the first drawings go on for `enough` when everything in sight is ready, and stop anyway after `most`; none is waited for longer than `wait`. */
const WARM_UP = { enough: 3000, most: 12_000, wait: 3000 };
/** Crash that people around cannot ignore, in m/s, and seconds before the next one frightens them. */
const HEARD_AROUND = { from: 7, again: 3 };
/** What is left is prepared during the game, one object out of so many images. */
const LATER = 4;
interface Drawn {
  object: THREE.Object3D;
  mask: number;
  material: string;
}
/** Size of the image while nobody sees it, in pixels. */
const TINY = [64, 64] as const;
/** Where nobody is in the way. */
const NOWHERE: V2 = [1e6, 1e6];
const HORIZON = { day: 0x8b877c, night: 0x1d1b20 };

const next = <T>(list: [T, string][], v: T) => list[(list.findIndex(([x]) => x === v) + 1) % list.length][0];
const nameOf = <T>(list: [T, string][], v: T) => list.find(([x]) => x === v)![1];
const remembered = <T extends string>(key: string, list: [T, string][], fallback: T) => {
  const v = storage.read(key) as T;
  return list.some(([x]) => x === v) ? v : fallback;
};

/** Loading progress, from 0 to 1. */
export type Progress = (part: number) => void;

/**
 * Loads and builds a district inside `root`, ready to start but still: `begin` starts the session.
 * `reopen` is called with the district id after a graphics card failure.
 */
export async function prepareSession(root: HTMLElement, zone: Zone, progress: Progress, reopen: (id: string) => void): Promise<Session> {
  const mobile = matchMedia("(pointer: coarse)").matches;
  fineness.lite = mobile;
  let session: Session | null = null;
  const dashboard = new Dashboard(zone, mobile, {
    mode: (m) => session?.pass(m),
    timeOfDay: () => session?.nextTimeOfDay(),
    settings: () => session?.openSettings(),
    sound: () => session?.toggleSound(),
    volume: (volume) => session?.configureSound(volume),
    photo: () => session?.photography(),
    toggleInterface: () => session?.toggleInterface(),
    map: () => session?.openMap(),
    spot: () => session?.bottomButton(),
    view: () => session?.switchView(),
    hop: () => session?.hop(),
    strike: () => session?.strike(),
    ringBell: (held) => session?.ringBell(held),
    flash: (held) => session?.flash(held),
    pedal: (pedal, held) => session?.press(pedal, held),
  });
  root.replaceChildren(dashboard.scene);

  const renderer = new THREE.WebGLRenderer({ canvas: dashboard.canvas, antialias: false, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  openCompressed(renderer, mobile);
  forgetPictures();
  const scene = new THREE.Scene();
  const lite = readSettings(mobile).textures === "lite";
  const atmosphere = new Atmosphere(scene, renderer, mobile, lite);
  const timeOfDay = remembered("timeOfDay", TIMES_OF_DAY, "golden");
  const links = linked(await loadIndex(), zone.id);
  const neighbors = links.flatMap((entry) => (entry.id === zone.id ? [] : (frameOfEntry(entry) ?? [])));
  const pace = () => LOADING_MS;
  const around = Surroundings.around(zone.frame, { origin: zone.origin, districts: [zone.frame, ...neighbors], lite: mobile }, pace);
  const [scenery, car] = await Promise.all([
    buildScenery(zone, atmosphere, timeOfDay, { mobile, lite, neighbors, around, pace }, (part) => progress(part * BUILT)),
    PlayerCar.load(lite, storage.read("car"), storage.read("finish")),
  ]).catch((e) => {
    renderer.dispose();
    renderer.forceContextLoss();
    throw e;
  });
  session = new Session(new Country(scene, atmosphere, scenery, await around), links, dashboard, renderer, scene, atmosphere, car, mobile);
  progress(ASSEMBLED);
  await painted();
  await session.prepare(timeOfDay, progress);
  if (renderer.getContext().isContextLost()) {
    session.lighten();
    session.stop();
    throw new Error("the graphics card gave up while the district was loading");
  }
  progress(1);
  void morePeople(mobile);
  const current = session;
  dashboard.canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    if (current.stopped) return;
    current.lighten();
    reopen(current.country.here.zone.id);
  });
  (window as unknown as { lafrance3d: Session }).lafrance3d = session; // to test it from the console, and for tools/look.ts
  return session;
}

/** Without a key for this long, in seconds, the player may have forgotten them. */
const IDLE = 5;
/** A workshop repairs cars that stop this close to it, in meters. */
const WORKSHOP = 18;
/** Damage from which a driver is shown the way to a garage, from 0 to 1. */
const LIMPS = 0.25;
/** Without a garage, a car is mended after this long without a blow, in seconds. */
const MENDS = 60;
/** One person in so many has something to say; then the street is silent for that long, in seconds, twice as long at most: less after a horn or a blow. */
const QUIET = { one: 6, usual: 50, honked: 9, blow: 2 };
/** Nobody farther than this makes the car brake by itself, in meters. */
const BRAKES_FOR = 40;
/** How much a lawn holds a car back: about 50 km/h at most. */
const LAWN = 0.045;
/** A voice that would start later than this stays silent, in milliseconds. */
const LATE_MS = 900;
/** Words said farther than this are not heard, in meters. */
const HEARD = 18;
/** A parked car stands like a wall below this speed, in m/s; above, it is pushed. */
const LOOSENS = 2.6;
/** What rolls faster than this throws the player to the ground, never at more than that, in m/s. */
const HITS = 1.6;
const THROWN = 7;
/** Time left to somebody who gets up beside a tram, in seconds. */
const SHIELD = 3;
/** A tram driver held up for this long, in seconds, stops ringing; then calls the tow truck for an empty car. */
const GONG = 9;
const TOWED = 22;
/** How the camera shows someone who does not walk: seen from the tram, from the tiller, from the wheelhouse of a barge, or at the surface. */
const SHOTS = {
  tram: { standoff: 11, height: 4.6, aimH: 1.7, advance: 0 },
  skiff: { standoff: 6.4, height: 2.7, aimH: 1.05, advance: 3 },
  barge: { standoff: 22, height: 9.5, aimH: 2.4, advance: 18 },
  water: { standoff: 4.2, height: 1.5, aimH: 0.35, advance: 1.2 },
  door: { standoff: 4.8, height: 1.9, aimH: 0.95, advance: 0.4 },
};
/** How much a bush slows down who goes through, per second. */
const HELD_BACK: Record<Mode, number> = { flyover: 0, tour: 0, car: 0.9, bike: 2, foot: 2.6 };

const at3 = ([x, z]: V2, y: number): [number, number, number] => [x, y, z];

/** The current game session: the player, everything that moves around them, and the display loop. */
export class Session {
  readonly camera = new THREE.PerspectiveCamera(50, 1, 0.25, 2500);
  readonly cyclist = newCyclist();
  readonly walker = newWalker();
  readonly driver = newDriver();
  readonly bike = new Bike();
  readonly pedestrian = new PlayerOnFoot();
  /** The guided tour of the map, and the map it was made for. */
  circuit: Itinerary;
  private toured: Zone;
  readonly traffic: Traffic;
  readonly crowd: Crowd;
  readonly encounters: Encounters;
  private readonly brawl: Brawl;
  private readonly rides: Rides;
  /** Boats, lock and swimming, if the district has a canal. */
  readonly canal: Canal | null;
  readonly image: ImagePipeline;
  readonly probe: Probe | null;
  readonly studio: PhotoMode;
  readonly sounds = new Sounds();
  readonly shouts = new Shouts();
  readonly view: GameCamera;
  readonly resolution: Resolution;
  readonly panel: SettingsPanel;
  settings: Settings;
  mode: Mode = "flyover";
  /** Test robots stop the loop and step through time themselves. */
  paused = false;
  /** Heavier or lighter image asked for by the player, while it is being prepared. */
  private wantedImage: Settings | null = null;

  private readonly terrain: Terrain;
  private readonly controls: Controls;
  private stations: Stations;
  private places: Places;
  private readonly map: MiniMap;
  private readonly fullMap: FullMap;
  private readonly lights: NightLights;
  readonly guide: Guide;
  readonly journey: Journey;
  private readonly rescue: Rescue;
  private readonly marks: TireMarks;
  /** What belongs to each open district: the furniture that falls, the lamps that shine at night. */
  private readonly breakables = new Map<Scenery, Breakables>();
  private readonly crumbling = new Map<Scenery, CrumblingWalls>();
  private readonly lamps = new Map<Scenery, Source[]>();
  private readonly torn = new LeafBurst();
  private readonly spray = new Spray();
  private readonly clouds = new Clouds();
  private readonly shards: Shards;
  private readonly sparks: Sparks;
  private readonly blocks: Shards;
  /** Puffs of a hurt motor still to come. */
  private fumes = 0;
  /** Turns of the wheels since the start, for the flap of an empty tire; time before the next splash of each front wheel. */
  private turned = 0;
  /** Seconds since the last blow. */
  private spared = 0;
  private readonly splashes = [0, 0];
  private readonly bikeShadow = shadow(2.1, 0.75, 0.55);
  private readonly carShadow = shadow(5.2, 2.7, 0.9);
  private readonly pedestrianShadow = shadow(0.9, 0.9, 0.5);
  private readonly end = new AbortController();
  private readonly frustum = new THREE.Frustum();
  private readonly projection = new THREE.Matrix4();
  private readonly ahead = new THREE.Vector3();
  private outOfReflections: THREE.Object3D[];
  private time = 0;
  private wantedTimeOfDay: TimeOfDay = "night";
  private tourStart = 0;
  private bikeReturned = false;
  private fullBeam = false;
  /** The keys were shown again since the player stopped. */
  private reminded = false;
  /** The player drives from the seat rather than from behind the car. */
  private inside = storage.read("view") === "cockpit";
  private lastFrame = 0;
  private readonly pace = new Pace();
  /** Ground under the front and rear axles at the last step, while driving. */
  private wheelHeights: [number, number] | null = null;
  private readonly sound = { car: new Soundness("car"), bike: new Soundness("bike"), body: new Soundness("walker") };
  private lastDashboard = 0;
  private lastStep = 0.016;
  private turn = 0;
  private size: ResizeObserver | null = null;

  constructor(
    readonly country: Country,
    /** The other districts of the same chain: the player may go there. */
    private readonly links: Entry[],
    private readonly dashboard: Dashboard,
    readonly renderer: THREE.WebGLRenderer,
    readonly scene: THREE.Scene,
    readonly atmosphere: Atmosphere,
    readonly car: PlayerCar,
    private readonly mobile: boolean,
  ) {
    const { zone, walls, ground, tram, here } = country;
    const { frame } = zone;
    this.settings = readSettings(mobile);
    const center: V2 = [(frame.x0 + frame.x1) / 2, (frame.z0 + frame.z1) / 2];
    this.bike.group.rotation.order = "YZX";
    scene.add(car.group, this.carShadow, this.bike.group, this.bikeShadow, this.pedestrian.group, this.pedestrianShadow);

    this.toured = zone;
    this.circuit = this.tourOf(zone, center);
    this.traffic = new Traffic(
      scene,
      {
        get zone() {
          return country.zone;
        },
        walls,
        ground: country.street,
        cushions: () => country.cushions(),
        lights: country.trafficLights,
        lightColor: country.lightColor,
        tramsets: () => tram.tramsets,
        pedestrians: () => this.crowd.walkers.map((m) => m.human.group.position),
        player: () => this.footprint(),
        left: () => this.rides.left,
        open: (x, z) => country.limits.has(x, z),
        road: country.road,
        honk: (car, calls, atPlayer) => this.honked(car, calls, atPlayer),
        crashed: (car) => {
          const { d } = this.hear(car.object.position);
          if (d > HEARD) return;
          this.speakUp(QUIET.honked, () => {
            const words = this.shouts.say("crashed", car.object, car.model.design.dimensions.height + 0.55);
            const who = Math.round(car.nerve * 1000);
            this.aloud(words, who, d, this.hear(car.object.position).side, who % 2 === 0);
          });
        },
      },
      mobile,
    );
    this.crowd = new Crowd(zone, scene, { walls, road: country.road, ground: country.street, trams: tram.lines, mobile }, here.spots, {
      bodies: () => this.bodies(),
      vehicles: () => this.traffic.vehicles(),
      rush: () => this.rush(),
      says: (m, why) => this.answer(m, why),
      struck: (m, speed) => {
        const { d } = this.hear(m.human.group.position);
        this.sounds.thud(clamp(speed / 12, 0.3, 1) * clamp(1.4 - d / 20, 0, 1));
      },
    });
    const screen = {
      announce: (text: string) => dashboard.announce(text),
      speak: (words: string, who?: Someone) => {
        dashboard.speak(words);
        if (who) this.aloud(words, who.seed, 1.5, 0, who.woman, 3 * LATE_MS);
      },
    };
    this.encounters = new Encounters(this.crowd, tram, screen, () =>
      conversation({
        street: this.places.street([this.walker.x, this.walker.z]),
        time: atmosphere.timeOfDay,
        tram: tram.tramsets.length > 0,
      }),
    );
    this.rides = new Rides({
      scene,
      country,
      crowd: this.crowd,
      traffic: this.traffic,
      sounds: this.sounds,
      car,
      driver: this.driver,
      walker: this.walker,
      mode: () => this.mode,
      pass: (mode) => this.pass(mode),
      show: () => this.showCar(true),
      announce: (text) => dashboard.announce(text),
      push: () => this.brawl.strike(),
    });
    this.brawl = new Brawl({
      crowd: this.crowd,
      says: (m, why) => this.answer(m, why),
      lands: (strength, [x, z]) => {
        this.sounds.thud(0.25 + 0.35 * strength);
        this.clouds.puff("plaster", x, this.walker.y + 1.35, z, 0.12, 0, 0.2, 0);
      },
      hit: ([x, z], falls) => {
        const { walker: p } = this;
        this.view.shaken = 1;
        if (!falls) return;
        const d = Math.hypot(p.x - x, p.z - z) || 1;
        this.pedestrian.fall(((p.x - x) / d) * 2.6, ((p.z - z) / d) * 2.6);
        dashboard.announce("KO ! Tu reprends tes esprits");
      },
    });
    this.image = new ImagePipeline(renderer, scene, this.camera);
    this.probe = mobile ? null : new Probe(256);
    const backdrop = { zone, trams: tram.lines, around: country.around };
    this.map = new MiniMap(dashboard.map, backdrop, mobile);
    this.fullMap = new FullMap(
      backdrop,
      (p, guided) => this.travel(p, guided),
      () => this.guide.stop(),
    );
    this.guide = new Guide(zone);
    dashboard.scene.append(this.fullMap.element);
    dashboard.canvas.after(this.shouts.element);
    this.stations = new Stations(here.street.station);
    this.places = new Places(zone, here.street.station);
    this.settle(here);
    this.terrain = {
      // Down in a car park, the player walks on its floor, not on the street above.
      ground: (x, z) => country.floor(x, z, this.player.y) ?? ground(x, z),
      ceiling: (x, z) => country.ceiling(x, z, this.player.y),
      walls,
      movers: () => this.movers(),
      limits: country.limits,
      most: (p) => this.journey.most(p),
      water: (p) => country.water(p) !== null,
      knock: (at, radius, vx, vz) => {
        if (walls.cellar(at.x, at.z)) return 0;
        if (this.mode === "car") {
          if (!this.settings.gentle) this.runInto(at, radius, vx, vz);
          if (Math.hypot(vx, vz) > LOOSENS) this.rides.loosen(at, radius);
        }
        const here = country.at(at.x, at.z)!;
        const things = this.breakables.get(here)?.knock(at, radius, vx, vz) ?? 0;
        return Math.hypot(things, this.crumbling.get(here)?.knock(at, radius, vx, vz) ?? 0);
      },
    };

    this.canal = this.openCanal();
    this.journey = new Journey(
      country,
      links,
      { open: (entry, progress) => this.grow(entry, progress), close: (d) => this.shrink(d), enter: (d) => this.enter(d) },
      mobile,
    );
    if (country.around) country.around.rehearse = (stage) => this.rehearse(stage);
    this.view = new GameCamera(
      this.camera,
      dashboard.canvas,
      // Over the canal, the camera may come down to the water.
      { ...this.terrain, ground: (x, z) => country.water([x, z]) ?? this.terrain.ground(x, z) },
      () => this.controls,
      (x, y, z) => this.obstructed(x, y, z),
    );
    this.controls = new Controls(
      dashboard.canvas,
      dashboard.stick,
      {
        mode: () => this.mode,
        inPhotoMode: () => this.studio.active,
        photo: () => this.photography(),
        nextTimeOfDay: () => this.nextTimeOfDay(),
        map: () => this.openMap(),
        settings: () => this.openSettings(),
        closePanel: () => {
          const { isOpen } = this.fullMap;
          const { element: panel } = this.panel;
          const open = isOpen || panel.open;
          if (isOpen) this.fullMap.close();
          else if (open) panel.close();
          return open;
        },
        act: (held) => this.act(held),
        flash: (held) => this.flash(held),
        lights: () => this.toggleLights(),
        behind: (held) => this.lookBehind(held),
        getOnOrOff: () => this.getOnOrOff(),
        car: () => this.pass(this.mode === "car" ? "bike" : "car"),
        switchCar: () => void this.switchCar(),
        switchView: () => this.switchView(),
        toggleInterface: () => this.toggleInterface(),
        interfaceHidden: () => this.dashboard.bare,
        mouse: (captured) => this.dashboard.mouse(captured),
        hop: () => this.hop(),
        strike: () => this.strike(),
        takeOver: () => this.pass("bike"),
        pose: (x, y) => this.dropInStreet(x, y),
      },
      () => this.time,
      this.end.signal,
    );
    this.resolution = new Resolution(
      dashboard.scene,
      renderer,
      this.image,
      this.settings,
      mobile,
      () => this.showMeasure(),
      (l, h) => this.view.reframe(l, h, this.mode),
    );
    this.panel = new SettingsPanel(
      {
        change: (r) => void this.choose(r),
        timeOfDay: (m) => this.chooseTimeOfDay(m),
        defaultSettings: () => void this.choose(defaultSettings(mobile)),
        garage: {
          now: () => ({ model: this.car.model, length: this.car.dimensions.length }),
          places: () => PLACES[this.machine],
          picture: (model) => this.car.picture(model),
          drive: (model) => this.drive(model),
          warns: async (file) => {
            const triangles = trianglesIn(await file.arrayBuffer());
            if (triangles <= OWN_LIMITS.easy[this.machine]) return null;
            return `Ta voiture a ${triangles.toLocaleString("fr-FR")} triangles, c'est beaucoup pour cet appareil. Le jeu risque de ralentir, ou de se fermer. Es-tu sûr de vouloir continuer ?`;
          },
          bring: (file) => this.bringCar(file),
          fit: (model, fit) => {
            keepFit(model, fit);
            this.car.ownChanged();
            return this.drive(model);
          },
          remove: async (model) => {
            await this.drive(GARAGE[0]);
            unpark(model.id);
          },
        },
      },
      mobile,
    );
    dashboard.scene.append(this.panel.element);
    this.rescue = new Rescue(renderer, this.image, this.resolution);
    this.lights = new NightLights(
      {
        lamps: () => country.districts.flatMap((d) => this.lamps.get(d) ?? []),
        traffic: this.traffic,
        tramsets: tram.tramsets,
        bike: this.bike,
        car: () => car,
        lights: (time) => country.districts.flatMap((d) => d.street.visibleLenses(time)),
      },
      mobile,
    );
    this.marks = new TireMarks(() => car.dimensions, this.terrain.ground, this.clouds, country.grass);
    this.shards = new Shards(mobile, country.street);
    this.sparks = new Sparks(mobile, country.street);
    this.blocks = new Shards(mobile, country.street, true);
    scene.add(
      this.lights.glints.mesh,
      this.marks.group,
      this.torn.mesh,
      this.spray.group,
      this.clouds.points,
      this.shards.mesh,
      this.sparks.mesh,
      this.blocks.mesh,
    );
    this.studio = this.preparePhoto();
    this.outOfReflections = this.objectsOutOfReflections();
    this.image.sun = atmosphere.sun;
    this.image.movers = this.movingObjects();
    // Districts are lit already; now everything that moves.
    for (const o of scene.children) if (o !== country.around?.group && !country.districts.some((d) => o === d.stage)) illuminate(o);
    this.placeAtStart();
    this.showCar(false);
    document.addEventListener("visibilitychange", () => this.sounds.hush(document.hidden), { signal: this.end.signal });
  }

  /** The open districts, as one. */
  get zone(): Zone {
    return this.country.zone;
  }
  /** What tests look at: the district where the player is, with the ground, the walls and the trams of all of them. */
  get scenery() {
    const { here, ground, walls, tram } = this.country;
    return { ...here, ground, walls, tram };
  }

  /** A district has just been opened: its furniture can fall, its lamps shine. */
  private settle(district: Scenery) {
    const { street, panels, walls, ground, city } = district;
    const { structures } = city;
    const drawn = structures ? [street.group, structures.group] : [street.group];
    const breakables = new Breakables(drawn, [...street.discs, ...(structures?.discs ?? [])], panels, walls, ground, (crash, x, z) => {
      const { d, side } = this.hear({ x, z });
      this.sounds.smash(crash.strength, crash.metal, d, side);
      const y = ground(x, z);
      const { v, heading } = this.driver;
      const [vx, vz] = [Math.cos(heading) * v * 0.5, Math.sin(heading) * v * 0.5];
      this.shards.burst(crash.metal ? "metal" : "wood", 6 + Math.round(crash.strength * 10), x, y + 0.4, z, vx, vz);
      for (let k = 0; k < 4; k++) this.clouds.puff("dust", x, y + 0.15, z, 0.5 + crash.strength * 0.5, vx * 0.4, 0.4, vz * 0.4);
    });
    const crumbling = new CrumblingWalls(city.standing, walls, ground, (breach) => this.collapse(breach));
    this.scene.add(breakables.group, crumbling.group);
    this.breakables.set(district, breakables);
    this.crumbling.set(district, crumbling);
    this.lamps.set(district, [
      ...street.lamps.map(([x, y, z]): Source => ({ x, y: y + 0.1, z, r: 0.62, c: [2.6, 1.95, 1.25], dy: -1 })),
      ...(city.structures?.lamps ?? []).map(({ x, z }): Source => ({ x, y: city.ground(x, z) + 4.2, z, r: 0.45, c: [1.7, 1.3, 0.85] })),
    ]);
  }

  /** Builds a district of the chain out of sight while the game goes on, then opens it. */
  private async grow(entry: Entry, progress: Progress) {
    const zone = await loadZone(entry.id);
    if (!zone || this.stopped) return;
    const { country, atmosphere, mobile } = this;
    const neighbors = [
      ...country.districts.map((d) => d.zone.frame),
      ...this.links.flatMap((e) => (e.id === entry.id ? [] : (frameOfEntry(e) ?? []))),
    ];
    const lite = this.settings.textures === "lite";
    const { around } = country;
    await around?.cover(zone.frame, this.journey.pace);
    const district = await buildScenery(
      zone,
      atmosphere,
      atmosphere.timeOfDay,
      { mobile, lite, neighbors, joins: true, around: Promise.resolve(around), pace: this.journey.pace },
      (part) => progress(part * BUILT_AWAY),
    );
    district.light.show(atmosphere.timeOfDay);
    await this.rehearse(district.stage);
    if (this.stopped) return;
    country.open(district);
    this.settle(district);
    const { crowd } = this;
    const lines = await between(findSidewalks(zone, crowd.place, country.zone.frame), this.journey.pace);
    if (this.stopped || !country.districts.includes(district)) return;
    crowd.grow(country.zone, lines, district.spots);
    this.spread();
  }

  private tourOf(zone: Zone, departure: V2) {
    return new Itinerary(zone, this.country.walls, { seed: SEEDS.tour, length: 6000, bike: true, margin: 12, departure });
  }

  /** The graphics card receives a district a few objects at a time, between two images. */
  private async rehearse(stage: THREE.Object3D) {
    const objects: { o: THREE.Object3D; mask: number }[] = [];
    stage.traverse((o) => {
      if ((o as THREE.Mesh).material) objects.push({ o, mask: o.layers.mask });
    });
    for (const { o } of objects) o.layers.mask = 0;
    this.scene.add(stage);
    for (let k = 0; k < objects.length && !this.stopped; ) {
      const start = performance.now();
      for (; k < objects.length && performance.now() - start < this.journey.pace(); k += 3)
        this.image.rehearse(objects.slice(k, k + 3).map(({ o }) => o));
      await painted();
    }
    for (const { o, mask } of objects) o.layers.mask = mask;
  }

  private shrink(district: Scenery) {
    const { country } = this;
    country.close(district);
    // Before its light goes, which forgets what its materials read.
    free(district.stage, this.scene, this.renderer);
    for (const list of [this.breakables, this.crumbling]) {
      list.get(district)?.group.removeFromParent();
      list.delete(district);
    }
    this.lamps.delete(district);
    this.atmosphere.forget(district.light);
    this.crowd.shrink(country.zone, district.zone.frame);
    this.spread();
  }

  private enter(district: Scenery) {
    this.country.enter(district);
    this.dashboard.enter(district.zone.place);
  }

  /** The map has grown or shrunk: streets, maps and names follow. */
  private spread() {
    const { country, zone } = this;
    const stations = country.districts.flatMap((d) => d.street.station);
    this.stations = new Stations(stations);
    this.places = new Places(zone, stations);
    this.guide.learn(zone);
    this.traffic.spread();
    const backdrop = { zone, trams: country.tram.lines, around: country.around };
    this.map.learn(backdrop);
    this.fullMap.learn(backdrop);
    this.outOfReflections = this.objectsOutOfReflections();
    this.image.movers = this.movingObjects();
  }

  private openCanal() {
    const { water, city } = this.country.here;
    if (!water) return null;
    const near = (at: V2) => this.hear({ x: at[0], z: at[1] });
    const canal = new Canal(water.way, water.lock, water.ladders, city, this.terrain, {
      announce: (text) => this.dashboard.announce(text),
      helm: (boat) => {
        if (boat) {
          this.view.yaw = boat.heading;
          this.dashboard.sound(this.sounds.startMotor(boat.kind.motor));
        } else this.sounds.stopMotor();
        this.dashboard.sailing(boat !== null);
        this.image.cut();
      },
      splash: ({ x, y, z, v, heading }, strength) => {
        this.spray.burst(x + Math.cos(heading) * 0.5, y, z + Math.sin(heading) * 0.5, strength, Math.cos(heading) * v, Math.sin(heading) * v);
        this.sounds.splash(strength);
      },
      bump: (at, hard) => {
        if (near(at).d < 60) this.sounds.thud(Math.min(1, hard / 3));
      },
      rush: (at, amount) => this.sounds.rush(near(at).d, amount),
      gate: (at) => this.sounds.gate(near(at).d),
    });
    this.scene.add(canal.group);
    return canal;
  }

  /** Sets up the image and prepares every graphics program. */
  async prepare(timeOfDay: TimeOfDay, progress: Progress) {
    this.configure(this.settings);
    await this.setTimeOfDay(timeOfDay);
    this.pass("flyover", false);
    this.frameDistrict();
    this.size = new ResizeObserver(() => {
      if (this.resolution.fit() && this.lastFrame) this.draw();
    });
    this.size.observe(this.dashboard.scene);
    await this.warmUp(progress);
  }

  /** Starts the session above the district: the player picks the street where they land, on a bike. */
  begin() {
    document.title = `${this.country.here.zone.name} en 3D - ${PROJECT.name}`;
    this.start();
    this.view.drift(true);
  }

  private start() {
    this.lastFrame = performance.now();
    this.renderer.setAnimationLoop((instant: number) => this.loop(instant));
    this.dashboard.ready();
  }

  get stopped() {
    return this.end.signal.aborted;
  }

  /** Reads again what the player may have chosen on the home page since the district was prepared. */
  async refresh() {
    this.car.paint(finishOf(storage.read("finish")));
    if (!this.rides.taken) await this.car.becomeOr(modelOf(storage.read("car")));
    const timeOfDay = remembered("timeOfDay", TIMES_OF_DAY, "golden");
    if (timeOfDay !== this.atmosphere.timeOfDay) await this.setTimeOfDay(timeOfDay);
    await this.adopt(readSettings(this.mobile));
  }

  /** What to find again after the district has been rebuilt. */
  bookmark(): Bookmark {
    const { x, z, heading } = this.player;
    return { mode: this.mode, x, z, heading, bare: this.dashboard.bare, panel: this.panel.element.open };
  }

  /** Starts exactly where another session stopped. */
  resume({ mode, x, z, heading, bare, panel }: Bookmark) {
    const y = this.country.ground(x, z);
    for (const m of [this.cyclist, this.walker, this.driver]) Object.assign(m, { x, z, y, heading });
    this.showCar(mode === "car");
    this.pass(mode, false);
    this.dashboard.bare = bare;
    if (panel) this.panel.toggle();
    this.start();
  }

  /** Switches to the lightest settings, for the next opening. */
  lighten() {
    keep(withQuality(this.settings, "low"));
  }

  stop() {
    this.end.abort();
    this.renderer.setAnimationLoop(null);
    this.studio.destroy();
    this.size?.disconnect();
    this.view.orbit.dispose();
    this.sounds.close();
    this.image.free();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  /** Ground under somebody whose feet are at height `y`: down in a car park, its floor. */
  private level(x: number, z: number, y: number) {
    return this.country.floor(x, z, y) ?? this.country.ground(x, z);
  }

  // What the player can ask for

  pass(mode: Mode, animate = true) {
    this.rides.giveUp();
    this.brawl.stop();
    this.pedestrian.stands();
    const { cyclist: c, walker: p, canal } = this;
    const { ground } = this.country;
    const front = this.mode;
    if (mode !== "foot" && canal) {
      if (canal.wet) {
        // Nobody rides out of the water: first back to the bank.
        const [x, z] = canal.shore([p.x, p.z]);
        Object.assign(p, { x, z, y: ground(x, z), h: 0, vh: 0 });
      }
      canal.stop();
    }
    if (mode === "bike" && front === "tour") c.v = 5;
    if (this.bikeReturned) {
      this.bikeReturned = mode === "foot" || mode === "flyover";
      this.showBike(!this.bikeReturned);
    }
    if (mode === "car" && front !== "car") this.takeWheel(this.player);
    if (front === "car" && mode !== "car") this.leaveWheel(mode === "foot");
    if (mode === "bike" && front === "foot" && Math.hypot(p.x - c.x, p.z - c.z, p.y - c.y) > 2.5)
      Object.assign(c, { x: p.x, z: p.z, y: p.y, heading: p.heading, v: 0 });
    if (mode === "foot" && front !== "foot") {
      const [x, z] = this.clear(c.x - Math.sin(c.heading) * 0.95, c.z + Math.cos(c.heading) * 0.95);
      Object.assign(p, { x, z, y: this.level(x, z, c.y), heading: c.heading, v: 0, h: 0, vh: 0 });
      c.v = c.h = 0;
    }
    if (mode === "tour") {
      if (this.toured !== this.zone) this.circuit = this.tourOf(this.zone, [c.x, c.z]);
      this.toured = this.zone;
      c.chainage = this.circuit.chainage([c.x, c.z]);
      this.tourStart = this.time;
    }
    if (mode === "flyover") this.controls.free();
    if (mode !== "foot") this.encounters.stop();
    this.view.change(front, mode, front === "foot" ? p : mode === "car" ? this.driver : c, animate);
    this.mode = mode;
    this.wheelHeights = null;
    this.bike.mount(mode !== "foot");
    this.pedestrian.group.visible = this.pedestrianShadow.visible = mode === "foot";
    this.dashboard.mode(mode);
    this.takeSeat();
  }

  /** The car arrives in the nearest street, unless it is already waiting nearby. */
  private takeWheel(d: { x: number; z: number; heading: number }) {
    const { car, driver: at } = this;
    this.showBike(false);
    if (!car.group.visible || Math.hypot(at.x - d.x, at.z - d.z) > 5 || Math.abs(at.y - this.player.y) > 2) {
      this.rides.own(null);
      const nearest = this.street([d.x, d.z]);
      const heading = !nearest ? d.heading : Math.cos(nearest.heading - d.heading) >= 0 ? nearest.heading : nearest.heading + Math.PI;
      const [x, z] = this.clear(...(nearest?.q ?? ([d.x, d.z] as V2)), 1.1);
      Object.assign(at, newDriver(), { x, z, heading, y: this.country.ground(x, z) });
    }
    this.showCar(true);
    this.dashboard.sound(this.sounds.startMotor(this.car.motor));
  }

  /** You get out on the left; the car stays parked there. `onFoot`: the bike stays away until it is asked for. */
  private leaveWheel(onFoot: boolean) {
    const { driver: at, cyclist: c } = this;
    const [x, z] = this.clear(at.x + Math.sin(at.heading) * 1.9, at.z - Math.cos(at.heading) * 1.9);
    Object.assign(c, { x, z, y: this.level(x, z, at.y), heading: at.heading, v: 0, steering: 0, h: 0, vh: 0 });
    at.v = at.drift = at.spin = at.throttle = 0;
    this.sounds.stopMotor();
    this.bikeReturned = onFoot;
    this.showBike(!onFoot);
  }

  /** Next car of the garage, in the same place. */
  async switchCar() {
    if (this.mode !== "car" || this.rides.taken) return;
    const all = garage();
    const next = all[(all.indexOf(this.car.model) + 1) % all.length];
    await this.drive(next).catch((e) => {
      console.warn("Own car:", e);
      this.dashboard.announce("Ta voiture n'a pas pu être lue");
      return this.drive(GARAGE[0]);
    });
    if (!this.stopped) this.dashboard.announce(this.car.model.name);
  }

  /** The player brings a car of theirs: it is read here, and never sent. */
  private async bringCar(file: File) {
    const [most, triangles] = [OWN_LIMITS.bytes[this.machine], OWN_LIMITS.triangles[this.machine]];
    if (file.size > most) throw new UnreadableModel(`Fichier trop lourd : ${most / 1e6} Mo au plus`);
    const bytes = await file.arrayBuffer();
    // Read once before it enters the garage: a file that cannot be used changes nothing.
    readOwnModel(bytes, triangles);
    const model = park(file.name, bytes);
    await this.drive(model).catch(async (e) => {
      unpark(model.id);
      await this.drive(GARAGE[0]);
      throw e;
    });
  }
  private get machine() {
    return this.mobile ? "phone" : "computer";
  }

  /** Another car takes the place of this one. */
  private async drive(next: Model) {
    await this.car.become(next);
    storage.write("car", next.id);
    if (this.stopped) return;
    // Another car, without the blows of the first one.
    this.driver.damage = this.driver.bent = 0;
    this.driver.worn = [0, 0, 0, 0];
    this.configure(this.settings);
    this.takeSeat();
  }

  /** From the driver's seat, or from behind the car. */
  switchView() {
    if (this.mode !== "car") return;
    this.inside = !this.inside;
    storage.write("view", this.inside ? "cockpit" : "outside");
    this.takeSeat();
  }

  private takeSeat() {
    const inside = this.inside && this.mode === "car";
    this.car.sit(inside, CABIN_LIGHT[this.atmosphere.timeOfDay]);
    this.view.seat = inside ? this.car.eye : null;
    this.view.tall = this.car.dimensions.height;
    this.dashboard.view(this.inside);
    this.image.cut();
  }

  private getOnOrOff() {
    if (this.rides.boarding) return;
    if (this.mode === "car") return this.rides.alight();
    const offer = this.offer();
    if (offer && !offer.talks) return offer.act();
    if (this.encounters.aboard || this.rides.bus) return this.dashboard.announce("Attends l'arrêt pour descendre");
    if (this.canal?.boat) return this.dashboard.announce("Ralentis près d'un quai bas ou d'une échelle, ou plonge avec Espace");
    if (this.canal?.wet) return this.dashboard.announce("Nage jusqu'à un bord bas ou une échelle");
    if (this.station()) return this.useStation();
    this.pass(this.mode !== "foot" ? "foot" : "bike");
  }

  /** One key to speak, act or honk: what is right here comes first. */
  private act(held: boolean) {
    if (!held) return this.ringBell(false);
    if (this.workshop()) return this.getRepaired();
    if (this.limps()) return this.toWorkshop();
    if (this.mode !== "foot" || this.canal?.boat) return this.ringBell(true);
    this.offer()?.act();
  }

  ringBell(held: boolean) {
    if (!held) return this.sounds.hornOff();
    const boat = this.canal?.boat;
    if (boat) this.sounds.horn(boat.kind.id === "barge" ? "ship" : "small");
    else if (this.mode === "car") this.sounds.horn("big");
    else this.sounds.bikeBell();
    this.warn();
  }

  private lookBehind(yes: boolean) {
    if (this.view.behind === yes) return;
    this.view.behind = yes;
    this.image.cut();
  }

  /** Full beam until asked again; the usual lights come on by themselves at night. */
  private toggleLights() {
    if (this.mode !== "car") return;
    this.fullBeam = !this.fullBeam;
    this.car.flashing = this.fullBeam;
    this.dashboard.announce(this.fullBeam ? "Pleins phares" : "Feux normaux");
  }

  /** Full beam: seen by those in front, by day as by night. */
  flash(held: boolean) {
    const asked = held && this.mode === "car";
    const now = asked || (this.fullBeam && this.mode === "car");
    if (asked) this.warn();
    this.car.flashing = now;
  }

  /** The horn, the bell and the headlights say the same thing to everybody ahead: here I come. */
  private warn() {
    if (this.mode === "flyover") return;
    this.traffic.warn(this.player, this.time);
    this.crowd.warn(this.player);
  }

  /** Touch pedals. */
  press(pedal: Pedal, held: boolean) {
    this.controls.pedals[pedal] = held && this.mode === "car";
  }

  toggleInterface() {
    this.dashboard.bare = !this.dashboard.bare;
    if (!this.dashboard.bare) this.controls.free();
  }

  openMap() {
    this.dashboard.bare = false;
    this.controls.free();
    this.fullMap.toggle(this.player, this.guide.line);
  }

  openSettings() {
    this.dashboard.bare = false;
    this.controls.free();
    this.panel.toggle();
  }

  /** A place chosen on the map: from the sky, the player lands there; otherwise the GPS can show the way. */
  private travel(p: V2, guided: boolean) {
    if (!guided || this.mode === "flyover") return this.goTo(p);
    const { x, z } = this.player;
    this.guide.start([x, z], closest(p, streets(this.zone)).q, this.mode === "car");
    this.dashboard.announce("GPS : suis la ligne bleue");
  }

  /** Puts the bike in the street nearest to `p`, facing `look` if given. */
  goTo(requested: V2, look?: { x: number; z: number }) {
    const p = this.terrain.limits.hold(...requested);
    // Never in a closed yard: far from every street, the nearest path that people use.
    const nearest = this.street(p) ?? closest(p, streets(this.zone));
    const sameDirection = !look || Math.cos(nearest.heading) * look.x + Math.sin(nearest.heading) * look.z >= 0;
    const heading = nearest.heading + (sameDirection ? 0 : Math.PI);
    // On the right side of the street.
    const right = Math.max(0.9, nearest.r.l * 0.25);
    const [qx, qz] = nearest.q;
    const [x, z] = this.clear(qx - Math.sin(heading) * right, qz + Math.cos(heading) * right, 0.6);
    Object.assign(this.cyclist, { x, z, y: this.country.ground(x, z), heading, v: 0, steering: 0, h: 0, vh: 0 });
    this.view.hop();
    this.image.cut();
    if (this.mode === "car") {
      Object.assign(this.driver, newDriver(), { x, z, y: this.cyclist.y, heading });
      this.view.change("car", "car", this.driver, false);
      return;
    }
    if (this.mode === "foot") this.mode = "bike";
    this.pass("bike");
  }

  strike() {
    if (this.mode === "foot" && !this.rides.boarding && !this.rides.carried && !this.encounters.aboard && !this.canal?.wet && !this.pedestrian.fallen)
      this.brawl.strike();
  }

  hop() {
    const m = this.player;
    if (this.mode === "foot" && this.canal?.wet) {
      if (!this.canal.dive(this.walker)) this.canal.offer(this.walker)?.act();
      return;
    }
    if (this.mode === "foot" && climb(this.walker, this.terrain)) return;
    if (m.h <= 0.001 && this.mode !== "car") m.vh = this.mode === "foot" ? 3.6 : 3.1;
  }

  /** The bottom button is for the bike station, or for switching cars. */
  bottomButton() {
    if (this.workshop()) return this.getRepaired();
    if (this.limps()) return this.toWorkshop();
    if (this.mode === "car") return this.rides.taken ? this.rides.alight() : void this.switchCar();
    const offer = this.offer();
    if (offer) offer.act();
    else this.useStation();
  }

  /** What there is to do with the people or the tram next to the player. */
  private offer(): Offer | null {
    if (this.mode !== "foot" || this.rides.boarding) return null;
    const onWater = () => this.canal?.offer(this.walker) ?? null;
    if (this.canal?.wet) return onWater();
    const leave = (at: V2) => {
      const [x, z] = this.clear(...at);
      Object.assign(this.walker, { x, z, y: this.country.ground(x, z) });
      this.image.cut();
    };
    if (this.rides.carried) return this.rides.offer();
    return this.encounters.offer(this.walker, leave, () => onWater() ?? this.rides.offer());
  }

  /** Returns the bike to the station, or takes another one. */
  useStation() {
    const nearest = this.station();
    if (!nearest) return;
    const { place, name } = nearest;
    const { cyclist: c, walker: p } = this;
    const { ground } = this.country;
    const standoff = (d: number): V2 => [place.p[0] - Math.cos(place.heading) * d, place.p[1] - Math.sin(place.heading) * d];
    const take = this.mode === "foot";
    const [x, z] = take ? standoff(1.9) : place.p;
    const heading = take ? place.heading + Math.PI : place.heading;
    if (!take) this.pass("foot");
    Object.assign(c, { x, z, y: ground(x, z), heading, v: 0, steering: 0, h: 0, vh: 0 });
    place.display(!take);
    this.bikeReturned = true;
    if (take) {
      this.pass("bike");
      this.dashboard.announce("Vélo pris");
      return;
    }
    this.showBike(false);
    [p.x, p.z] = this.clear(...standoff(1.7));
    p.heading = place.heading + Math.PI;
    p.y = ground(p.x, p.z);
    this.dashboard.announce(`Vélo rendu, station « ${name} »`);
  }

  nextTimeOfDay() {
    this.chooseTimeOfDay(next(TIMES_OF_DAY, this.wantedTimeOfDay));
  }

  // Only what the player chooses is remembered: a district that finishes loading must not undo a choice made meanwhile in the menu.
  private chooseTimeOfDay(timeOfDay: TimeOfDay) {
    storage.write("timeOfDay", timeOfDay);
    void this.setTimeOfDay(timeOfDay);
  }
  /** A light change applies at once. A heavy one takes a second or two: the choice shows right away, then a curtain hides the preparation. */
  private async choose(settings: Settings) {
    keep(settings);
    if (!this.wantedImage && !this.heavy(settings)) {
      this.configure(settings);
      return this.draw();
    }
    const busy = this.wantedImage !== null;
    this.wantedImage = settings;
    this.panel.show(settings, this.atmosphere.timeOfDay);
    if (busy) return; // the preparation under way will end with this one
    const curtain = new Curtain("On change les graphismes");
    this.end.signal.addEventListener("abort", () => curtain.remove()); // the district closed meanwhile
    await painted();
    for (let last: Settings | null = null; last !== this.wantedImage && !this.stopped; ) {
      last = this.wantedImage;
      await this.adopt(last, (part) => curtain.advance(part));
    }
    this.wantedImage = null;
    this.lastFrame = performance.now();
    this.image.cut();
    curtain.open();
  }

  /** Other textures, or another way to smooth edges: every graphics program has to be prepared again. */
  private heavy({ textures, quality }: Settings) {
    return textures !== this.settings.textures || (quality === "low") !== (this.settings.quality === "low");
  }

  /** Applies settings and comes back once the image is ready to be shown smoothly. */
  private async adopt(settings: Settings, progress: Progress = () => {}) {
    const before = this.settings;
    const heavy = this.heavy(settings);
    this.configure(settings);
    if (!heavy) return;
    if (settings.textures !== before.textures) {
      let files = 0;
      const loaded = () => {
        progress((0.4 * ++files) / MATERIAL_FILES);
        return painted();
      };
      await loadMaterialMaps(settings.textures === "lite", loaded).catch(() =>
        this.dashboard.announce("Textures indisponibles : vérifie ta connexion"),
      );
    }
    await this.drawByParts((part) => progress(0.4 + 0.6 * part));
  }

  /** Changes the time of day. The sky loads first; if another time was asked for meanwhile, only the last one counts. */
  async setTimeOfDay(timeOfDay: TimeOfDay) {
    this.wantedTimeOfDay = timeOfDay;
    this.dashboard.timeOfDay(nameOf(TIMES_OF_DAY, timeOfDay), timeOfDay === "night");
    await this.atmosphere.prepare(timeOfDay).catch(() => this.dashboard.announce("Ciel indisponible : vérifie ta connexion"));
    if (this.wantedTimeOfDay !== timeOfDay || this.end.signal.aborted) return;
    this.atmosphere.configure(timeOfDay);
    this.country.sky(timeOfDay);
    this.car.sit(this.view.seat !== null, CABIN_LIGHT[timeOfDay]);
    sunDir.value.copy(this.atmosphere.dir);
    this.country.horizon.material.color.set(shared.night.value > 0.5 ? HORIZON.night : HORIZON.day);
    this.panel.show(this.settings, timeOfDay);
  }

  configure(settings: Settings) {
    this.settings = settings;
    const motor = settings.motor === "own" ? this.car.model.motor : settings.motor;
    if (motor !== this.car.motor && this.mode === "car" && this.sounds.active) this.sounds.startMotor(motor);
    this.car.motor = motor;
    this.resolution.configure(settings);
    this.sounds.setVolume(settings.volume);
    this.dashboard.placeVolume(settings.volume);
    this.controls.sensitivity = settings.look;
    if (!settings.reflections) this.probe?.forget();
    this.panel.show(settings, this.atmosphere.timeOfDay);
    this.showMeasure();
  }

  private showMeasure() {
    this.crowd.fit(this.resolution.easy, this.resolution.thrifty);
    this.panel.ips(this.resolution.ips);
    this.dashboard.measure(this.settings.counter ? this.resolution.ips : 0);
  }

  /** From the top slider: only the volume changes, the image does not move. */
  configureSound(volume: number) {
    this.settings = { ...this.settings, volume };
    keep(this.settings);
    this.sounds.setVolume(volume);
    this.panel.show(this.settings, this.atmosphere.timeOfDay);
  }

  toggleSound() {
    this.dashboard.sound(this.sounds.toggle());
  }

  /** Freezes the scene and builds a clean image, exposure after exposure. */
  photography() {
    if (this.image.direct || this.view.flying) return;
    this.dashboard.bare = false;
    if (this.studio.active) {
      this.studio.leave();
      this.view.orbit.enabled = this.mode === "flyover";
      return;
    }
    this.view.orbit.enabled = false;
    this.studio.enter();
  }

  // The loop

  /** `instant`: when the screen shows this image. More regular than the clock, so that nothing jerks. */
  private loop(instant: number) {
    if (this.paused || this.wantedImage || !this.pace.due(instant, screenRate(), Number(this.settings.limit))) return;
    if (this.studio.active) {
      this.studio.pose();
      this.lastFrame = instant;
      this.resolution.forget();
      return;
    }
    if (instant - this.lastFrame > PAUSE_MS) {
      this.lastFrame = instant;
      this.resolution.forget();
    }
    const duration = Math.max(0, instant - this.lastFrame);
    this.lastFrame = instant;
    this.advance(Math.min(MAX_STEP, duration / 1000));
    // A new size empties the screen: it is only changed right before drawing, or the player would see black until the next image.
    this.resolution.measure(duration);
    this.draw();
    this.rescue.monitor();
    if (this.unprepared.length && ++this.images % LATER === 0) this.rehearseOne();
    if (instant - this.lastDashboard < DASHBOARD_REFRESH_MS) return;
    this.lastDashboard = instant;
    const { target } = this.view.orbit;
    this.journey.watch(this.mode === "flyover" ? [target.x, target.z] : [this.player.x, this.player.z], this.time);
    if (this.mode !== "flyover") this.show();
    this.listening();
    if (instant - this.noted < NOTES_MS) return;
    this.noted = instant;
    // Whoever rides, sails or swims comes back on foot, on the nearest ground.
    if (this.mode !== "flyover" && this.mode !== "tour" && !this.elsewhere) remember(this.country.here.zone.id, this.bookmark());
  }
  /** Last time the place of the player was written down. */
  private noted = 0;

  /** Lets `dt` seconds go by in the city. */
  advance(dt: number) {
    const { cyclist: c, walker: p, mode } = this;
    const { country } = this;
    const { tram } = country;
    this.lastStep = dt;
    this.time += dt;
    country.level(this.canal?.level ?? (this.player.y || 99));
    let pedal = c.v > 0.5;
    if (mode === "bike") pedal = ride(c, this.controls.read(), dt, this.terrain);
    else if (mode === "tour") followCircuit(c, this.circuit, dt, this.time, this.terrain);
    else c.v = 0;
    if (mode === "car") {
      this.sound.car.check(this.driver);
      this.rollOn(dt);
      if (this.sound.car.check(this.driver)) this.wheelHeights = null;
    }
    this.sound.bike.check(c);
    this.sound.body.check(p);
    this.marks.animate(mode === "car" ? this.driver : null, dt);
    const { aboard } = this.encounters;
    this.view.yaw += this.rides.hang(p);
    const steps = mode === "foot" && !this.rides.boarding && !this.rides.carried && !this.pedestrian.fallen ? this.controls.read() : null;
    this.canal?.flow(dt, this.time, steps);
    const carried = steps && !aboard && this.canal?.carry(p, steps, dt, this.view.yaw);
    if (steps && !aboard && !carried) walk(p, steps, dt, this.terrain, this.view.yaw);
    if (steps && this.crowd.topple(p)) {
      p.v *= 0.35;
      this.view.shaken = 0.5;
    }
    fall(c, dt);
    fall(p, dt);
    this.rides.boarding?.animate(dt, p, (x, z) => this.clear(x, z, 0.28));
    if (mode === "foot") this.brawl.animate(dt, p, (x, z) => this.clear(x, z, 0.28));
    this.placeBike(dt, pedal);
    if (mode === "foot") this.placePedestrian(dt);
    else if (mode === "car") this.seatDriver(dt);

    this.crossLeaves(dt);
    this.spray.animate(dt);
    this.clouds.animate(dt);
    this.shards.animate(dt);
    this.sparks.animate(dt);
    this.blocks.animate(dt);
    const { x, z } = this.player;
    for (const list of [this.breakables, this.crumbling]) for (const b of list.values()) b.animate(dt, this.player);
    for (const { gates } of country.near(x, z, CLOSE)) {
      const opening = gates.animate(dt, this.player, this.mode === "car" || this.mode === "bike");
      if (opening) this.sounds.gate(Math.hypot(opening[0] - x, opening[1] - z));
    }
    this.getHit();
    tram.advance(dt, this.onTracks());
    if (tram.tramsets.some((t) => t.held > TOWED)) this.freeTrack();
    if (mode === "foot") this.encounters.advance(p);
    const { boarding } = this.rides;
    const { target: foe } = this.brawl;
    // Whoever the player fights stays in the picture, unless they look elsewhere.
    if (mode === "foot" && foe && !this.controls.lookingManually && Math.abs(p.v) < 1)
      this.view.yaw += wrapAngle(Math.atan2(foe[1] - p.z, foe[0] - p.x) - this.view.yaw) * Math.min(1, dt * 2.6);
    if (boarding && !this.controls.lookingManually) this.view.yaw += wrapAngle(boarding.shownFrom - this.view.yaw) * Math.min(1, dt * 3.5);
    this.view.shot = aboard || this.rides.bus ? SHOTS.tram : boarding ? SHOTS.door : mode === "foot" ? this.onWater(dt) : null;
    for (const { railway } of country.districts) railway.advance(dt);
    const { target } = this.view.orbit;
    const focus: V2 = mode === "flyover" ? [target.x, target.z] : [x, z];
    this.traffic.advance(dt, this.time, this.camera.position, this.frustum, focus);
    this.crowd.animate(dt, focus, [x, z], this.camera.position, this.frustum);
    this.view.advance(dt, mode, this.player, this.time, this.tourStart);
    for (const { street } of country.districts) street.animate(this.time, shared.night.value);
    this.atmosphere.animate(this.time, this.camera.position);
  }

  /** The engine under the hand, the view that turns with the hull. Returns how the camera shows it. */
  private onWater(dt: number) {
    const { canal } = this;
    const boat = canal?.boat;
    if (!canal || !boat) return canal?.wet && !canal.swimmer.climbs ? SHOTS.water : null;
    this.view.yaw += boat.spin * dt;
    const effort = Math.abs(boat.throttle);
    this.sounds.updateMotor(
      { speed: boat.along, throttle: effort, brake: 0, gear: 1, rpm: clamp(effort * 0.8 + Math.abs(boat.along) * 0.02, 0, 1) },
      0,
      0,
    );
    return SHOTS[boat.kind.id];
  }

  /** Nobody meets the player on the pavement: they fly, ride the tram, sail or swim. */
  private get elsewhere() {
    return this.mode === "flyover" || this.encounters.aboard || !!this.rides.bus || (this.mode === "foot" && !!this.canal?.wet);
  }

  /** Bushes let the player through: they bend, rustle, lose leaves, and hold back. */
  private crossLeaves(dt: number) {
    const { mode, player } = this;
    const free = this.elsewhere;
    let deep = 0;
    for (const { wood } of this.country.near(player.x, player.z, CLOSE))
      deep = Math.max(deep, wood.part(free ? { x: NOWHERE[0], z: NOWHERE[1] } : player, mode === "car" ? 1.5 : 0.45, dt));
    player.v *= Math.exp(-dt * deep * HELD_BACK[mode]);
    this.torn.animate(dt, player.h > 1 ? 0 : deep, player.v, player);
    this.sounds.rustle(deep, player.v);
  }

  /** Space taken by the player: a car, a bike or someone on foot; nothing from the sky. */
  private footprint(): Box {
    const { x, z, heading } = this.player;
    if (this.elsewhere) return { x: NOWHERE[0], z: NOWHERE[1], heading, half: 0, wide: 0 };
    if (this.mode === "car") return { x, z, heading, half: this.car.dimensions.length / 2, wide: 0.95 };
    return { x, z, heading, half: this.mode === "foot" ? 0.3 : 0.95, wide: 0.35 };
  }

  /** What people must get out of the way of. */
  private rush() {
    const { mode } = this;
    if (mode !== "car" && mode !== "bike" && mode !== "tour") return null;
    const { x, z, half, wide } = this.footprint();
    if (mode !== "car") return { x, z, half, wide, heading: this.cyclist.heading, v: this.cyclist.v };
    // Sliding sideways, the car goes where it slides, not where it points.
    const { heading, v, drift } = this.driver;
    const slides = Math.abs(drift) > 1.5;
    return {
      x,
      z,
      half,
      wide: slides ? half : wide,
      heading: slides ? heading + Math.atan2(drift, v) : heading,
      v: slides ? Math.hypot(v, drift) : v,
    };
  }

  /** The tram has waited long enough: an empty car is towed to the nearest street, a driver is asked to move. */
  private freeTrack() {
    for (const t of this.country.tram.tramsets) if (t.held > TOWED) t.held = GONG;
    if (this.mode === "car") return this.dashboard.announce("Le tram attend : libère la voie");
    const { driver: d, car } = this;
    const onTrack = (p: V2) => this.country.tram.lines.some((l) => l.chainage(p).d < 3);
    if (!car.group.visible || !onTrack([d.x, d.z])) return;
    for (let far = 6; far < 60; far += 6)
      for (let k = 0; k < 8; k++) {
        const near: V2 = [d.x + Math.cos((k * Math.PI) / 4) * far, d.z + Math.sin((k * Math.PI) / 4) * far];
        const street = this.street(near);
        if (!street || onTrack(street.q)) continue;
        const aside = Math.max(0, street.r.l / 2 - 1.1);
        const p: V2 = [street.q[0] - Math.sin(street.heading) * aside, street.q[1] + Math.cos(street.heading) * aside];
        if (onTrack(p) || this.country.walls.pushOut({ x: p[0], z: p[1] }, 1.2).hit) continue;
        Object.assign(d, newDriver(), { x: p[0], z: p[1], heading: street.heading, damage: d.damage, y: this.country.ground(...p) });
        this.showCar(true);
        return this.dashboard.announce("La dépanneuse a déplacé ta voiture : elle bloquait le tram");
      }
  }

  /** What a tram stops for: the player, and the car or the bike they left on the track. */
  private *onTracks(): Generator<Circle> {
    const { mode, car, driver: d, cyclist: c, walker: p } = this;
    if (car.group.visible) for (const k of [-1.4, 0, 1.4]) yield [d.x + Math.cos(d.heading) * k, d.z + Math.sin(d.heading) * k, 0.95];
    if (this.bike.group.visible) yield [c.x, c.z, 0.6];
    if (mode === "foot" && !this.elsewhere) yield [p.x, p.z, 0.3];
  }

  /** The car hits somebody, on foot or on a bike: it slows down, and hardly suffers. */
  private runInto(at: { x: number; z: number }, radius: number, vx: number, vz: number) {
    const pace = Math.hypot(vx, vz);
    let spent = this.crowd.knock(at, radius, vx, vz);
    const rider = this.traffic.unseat(at, radius, vx, vz);
    if (rider) {
      this.crowd.unseated(rider.who, rider.at, rider.heading, rider.v, vx, vz);
      this.sounds.crash(Math.min(0.6, pace / 22));
      spent = Math.max(spent, pace * 0.12);
    }
    if (!spent) return;
    const kept = Math.sqrt(Math.max(0, 1 - (spent / pace) ** 2));
    this.driver.v *= kept;
    this.driver.drift *= kept;
    this.driver.impact = Math.max(this.driver.impact, Math.min(3, spent * 0.6));
  }
  /** Nobody is hit twice before they have had the time to walk away. */
  private shielded = 0;
  /** A tram or a car that does not stop in time throws the player to the ground. */
  private getHit() {
    const { mode, walker: p, cyclist: c } = this;
    if ((mode !== "foot" && mode !== "bike") || this.elsewhere || this.rides.boarding) return;
    if (this.pedestrian.fallen) this.shielded = this.time + SHIELD;
    if (this.time < this.shielded) return;
    const me = this.footprint();
    for (const o of this.traffic.vehicles()) {
      if (Math.abs(o.v) < HITS || Math.abs(o.x - me.x) > 12 || Math.abs(o.z - me.z) > 12 || !touch(o, me, 0.12)) continue;
      const [cx, cz] = [Math.cos(o.heading) * Math.sign(o.v), Math.sin(o.heading) * Math.sign(o.v)];
      const [dx, dz] = [me.x - o.x, me.z - o.z];
      // Walking against its side is nobody's fault.
      if (dx * cx + dz * cz < o.half - 0.8) continue;
      const side = Math.sign(dz * cx - dx * cz) || 1;
      const pace = Math.min(Math.abs(o.v), THROWN);
      if (mode === "bike") {
        const { x, z } = c;
        this.pass("foot");
        Object.assign(p, { x, z });
      }
      this.brawl.stop();
      this.pedestrian.group.position.set(p.x, p.y, p.z);
      this.pedestrian.fall(cx * pace * 0.8 - cz * side * 4, cz * pace * 0.8 + cx * side * 4);
      this.view.shaken = 1.6;
      this.sounds.thud(1);
      this.sounds.crash(0.35);
      this.dashboard.announce("Aïe ! Regarde des deux côtés avant de traverser");
      return;
    }
  }

  /** What the player cannot go through. In a car, people have leapt aside already, and the car brakes for them. */
  private *movers(): Generator<Circle> {
    yield* this.traffic.circles();
    if (this.mode === "car") return;
    yield* this.rides.circles();
    for (const [x, z] of this.crowd.shove(this.player, 0.55)) yield [x, z, 0.27];
  }

  /** Someone speaks to the player, if they are close enough to be heard. */
  private answer(m: Walker, why: Why) {
    const { position } = m.human.group;
    if (this.mode === "flyover" || Math.hypot(position.x - this.player.x, position.z - this.player.z) > HEARD) return;
    // Nobody waits for an empty street, nor thanks someone who is not there.
    if (why === "waits" && this.mode !== "car") return;
    const who = this.crowd.walkers.indexOf(m);
    // In a real street most people say nothing, and nobody speaks to someone who comes from behind.
    const loud =
      why === "hurt" ||
      why === "shocked" ||
      why === "robbed" ||
      why === "shoved" ||
      why === "bumped" ||
      why === "hit" ||
      why === "fights" ||
      why === "beaten";
    if (!loud && ((why !== "honked" && who % QUIET.one) || !this.crowd.sees(m, this.player))) return;
    this.speakUp(loud ? QUIET.blow : why === "honked" ? QUIET.honked : QUIET.usual, () => {
      const words = this.shouts.say(why, m.human.group, 1.95);
      const { d, side } = this.hear(position);
      this.aloud(words, who, d, side, m.human.sex === "f");
    });
  }
  /** The same words with a voice, softer from afar; it never cuts somebody who speaks. */
  private aloud(words: string, who: number, d: number, side: number, woman: boolean, patience = LATE_MS) {
    if (!words || !this.sounds.on || !this.settings.voices || this.sounds.spoken > 0.3) return;
    const asked = performance.now();
    recordingOf(words, who, woman)
      .then((said) => {
        // The first one may still be on its way: a cry that comes too late is worse than none.
        if (said && performance.now() - asked < patience) return this.sounds.speak(said, d, side, this.view.seat !== null);
      })
      .catch(() => {});
  }

  /** One voice at a time in the street, then a silence, in seconds. */
  private speakUp(silence: number, say: () => void) {
    const now = performance.now() / 1000;
    if (now < this.silent) return;
    this.silent = now + silence * (1 + Math.random());
    say();
  }
  private silent = 0;

  private honked(car: DrivingCar, calls: number[], atPlayer: boolean) {
    const { position: p } = car.object;
    const { d, side } = this.hear(p);
    this.sounds.honk(car.horn, calls, d, side);
    const { length: long, height } = car.model.design.dimensions;
    if (atPlayer && d < 24) this.speakUp(QUIET.usual, () => this.shouts.say(long > 9 ? "bus" : "blocked", car.object, height + 0.55));
  }

  /** The player and everything that moves, as pedestrians walk around them. */
  private *bodies(): Generator<Circle> {
    const { x, z, heading, half, wide } = this.footprint();
    // Nobody steps aside in advance for someone who walks up to them: they walk around a player who stands still, and give way when touched.
    const walksUp = this.mode === "foot" && Math.abs(this.player.v) > 0.4;
    const n = walksUp ? 0 : Math.max(1, Math.ceil(half / Math.max(0.1, wide)));
    for (let k = 0; k < n; k++) {
      const at = n > 1 ? (half - wide) * ((2 * k) / (n - 1) - 1) : 0;
      yield [x + Math.cos(heading) * at, z + Math.sin(heading) * at, wide];
    }
    yield* this.rides.circles();
    yield* this.traffic.circles();
  }

  /** Those for whom the car brakes by itself, if the player has asked for it. */
  private inTheWay() {
    if (!this.settings.gentle) return [];
    const { walkers, standing } = this.crowd;
    const moving = walkers.filter((m) => m.human.group.visible);
    const { x, z } = this.driver;
    // Someone behind a wall or a fence is in nobody's way: the car would stop for no reason that its driver can see.
    return [...moving.map((m) => m.human.group.position), ...standing].filter(
      (p) => Math.hypot(p.x - x, p.z - z) < BRAKES_FOR && this.country.walls.isFree([x, z], [p.x, p.z]),
    );
  }

  /** Nobody around jumps again before this moment. */
  private startled = 0;
  private rollOn(dt: number) {
    const { driver: a, car, carShadow } = this;
    const { ground } = this.terrain;
    const unhurt = a.impact;
    // It does not rain in a car park.
    const wet = this.country.floor(a.x, a.z, a.y) === undefined ? shared.wet.value : 0;
    // Fast in a puddle, the tires float.
    const floats = wet && a.v > 13 ? 0.5 * puddleAt(a.x, a.z) : 0;
    const before = a.worn.filter((w) => w >= FLAT).length;
    // Tires sink and slip on a lawn: less grip, and no way to go as fast as on the road.
    // A cushion shakes whoever comes too fast, and costs them that speed.
    if (this.country.cushion(a.x, a.z) > 0.02 && Math.abs(a.v) > CUSHION.pace) {
      const late = Math.abs(a.v) - CUSHION.pace;
      a.v -= Math.sign(a.v) * late * Math.min(1, dt * CUSHION.brake);
      a.heaveSpeed += Math.min(late, 10) * CUSHION.shake * dt * (Math.sin(a.x * 9 + a.z * 7) > 0 ? 1 : -0.4);
    }
    const lawn = clamp(this.country.grass(a.x, a.z), 0, 1);
    driver(a, this.controls.read(), dt, this.terrain, this.inTheWay(), car.handling, Math.min(1, wet + floats + lawn * 0.45));
    a.v *= Math.exp(-dt * lawn * LAWN * Math.max(0, Math.abs(a.v) - 4));
    this.spared = a.impact > unhurt + 0.5 ? 0 : this.spared + dt;
    if (!this.settings.damage) this.heal();
    else if (this.settings.mends && this.spared > MENDS && a.damage) {
      this.heal();
      this.dashboard.announce("Ta voiture est comme neuve");
    }
    for (const { speed, ...blow } of a.blows) {
      const hard = clamp((speed - 3) / 20, 0, 1);
      if (this.settings.damage) car.dent({ ...blow, hard });
      this.scatter(blow, hard);
    }
    if (a.impact > unhurt + 1.2) this.sounds.crash(Math.min(1, a.impact / 14));
    const worst = Math.max(0, ...a.blows.map(({ speed }) => speed));
    if (worst > HEARD_AROUND.from && this.time > this.startled) {
      this.startled = this.time + HEARD_AROUND.again;
      this.crowd.crash([a.x, a.z], clamp((worst - HEARD_AROUND.from) / 12, 0.2, 1));
    }
    const under = underWheels(ground, a, car.dimensions);
    const flat = a.worn.map((w) => Number(w >= FLAT));
    flat.forEach((yes, i) => {
      under[i] -= yes * 0.045;
    });
    const plane = planeOf(under, car.dimensions);
    const [ahead, behind] = [(under[0] + under[1]) / 2, (under[2] + under[3]) / 2];
    const tilt = (under[0] + under[2] - under[1] - under[3]) / 2;
    // What the slope does not explain is an edge that the wheels have just met.
    const heights: [number, number] = [ahead, behind];
    if (this.wheelHeights) {
      const expected = Math.tan(a.slope) * a.v * dt;
      const calm = a.impact;
      heights.forEach((h, k) => {
        bump(a, h - this.wheelHeights![k] - expected, (k === 0) === a.v > 0, tilt);
      });
      if (a.impact > calm + 0.1) this.sounds.thud(Math.min(1, a.impact / 4));
    }
    this.roadNoises(dt, before, wet);
    this.wheelHeights = heights;
    a.y += (plane.y - a.y) * (a.y ? Math.min(1, dt * 14) : 1);
    a.slope += (plane.slope - a.slope) * Math.min(1, dt * 10);
    const camber = car.group.rotation.x + (plane.camber - car.group.rotation.x) * Math.min(1, dt * 10);
    car.group.position.set(a.x, a.y + a.heave, a.z);
    car.group.rotation.set(camber, -a.heading, a.slope);
    car.rest(under, { y: a.y + a.heave, slope: a.slope, camber }, dt, flat);
    car.animate(a.v * dt, a.steering, a.bodyRoll, a.pitch, a.brake);
    carShadow.position.set(a.x, a.y + 0.025, a.z);
    carShadow.rotation.set(0, -a.heading, a.slope, "YZX");
    this.sounds.updateMotor({ speed: a.v, rpm: a.rpm, gear: a.gear, throttle: a.throttle, brake: a.brake }, Math.max(...a.slip), wet);
  }

  /** An empty tire flaps, puddles fly, a hurt motor smokes. `empty`: flat tires at the last step. */
  private roadNoises(dt: number, empty: number, wet: number) {
    const { driver: a, car } = this;
    const now = a.worn.filter((w) => w >= FLAT).length;
    if (now > empty) {
      this.sounds.burst();
      this.dashboard.announce("Pneu crevé : roule doucement jusqu'à un garage");
    }
    const { radius, front, track } = car.dimensions;
    const turns = this.turned + (Math.abs(a.v) * dt) / (2 * Math.PI * radius);
    if (now && Math.floor(turns) !== Math.floor(this.turned)) this.sounds.thud(0.1 + 0.02 * Math.min(8, Math.abs(a.v)));
    this.turned = turns;
    const [c, s] = [Math.cos(a.heading), Math.sin(a.heading)];
    this.ahead.set(a.x + c * front * 0.9, a.y + 0.85, a.z + s * front * 0.9);
    const fumes = a.damage > LIMPS ? clamp((a.damage - LIMPS) * 1.6, 0.2, 1) : 0;
    for (this.fumes += fumes * 11 * dt; this.fumes >= 1; this.fumes--)
      this.clouds.puff("motor", this.ahead.x, this.ahead.y, this.ahead.z, fumes, c * a.v * 0.25, 0.4, s * a.v * 0.25);
    if (wet < 0.3) return;
    for (const k of [0, 1]) {
      this.splashes[k] -= dt;
      const side = k ? 1 : -1;
      const [x, z] = [a.x + c * front - s * track * side, a.z + s * front + c * track * side];
      const pace = Math.abs(a.v);
      const deep = pace > 3 && this.splashes[k] <= 0 ? puddleAt(x, z) * wet : 0;
      if (deep < 0.35) continue;
      const strength = clamp(pace / 20, 0.1, 1) * deep;
      const out = side * (1.5 + pace * 0.35);
      this.spray.burst(x, this.country.ground(x, z), z, strength * 0.7, -s * out * 2 + c * a.v * 0.5, c * out * 2 + s * a.v * 0.5, false);
      this.sounds.splash(strength * 0.4);
      this.splashes[k] = 0.09;
    }
  }

  /** What a blow throws off: glass, plastic and dust; against a tree, bark, and leaves that keep falling. */
  private scatter({ x, z, dx, dz, narrow }: { x: number; z: number; dx: number; dz: number; narrow?: boolean }, hard: number) {
    const { driver: a, shards, clouds } = this;
    const [c, s] = [Math.cos(a.heading), Math.sin(a.heading)];
    const at: V2 = [a.x + c * x - s * z, a.z + s * x + c * z];
    const y = a.y + 0.55;
    // Bits fly back from what was hit, and along the car.
    const [vx, vz] = [(c * dx - s * dz) * (1 + 5 * hard), (s * dx + c * dz) * (1 + 5 * hard)];
    const many = (n: number) => Math.round(n * (0.25 + hard));
    if (hard > 0.12) shards.burst("glass", many(16), ...at3(at, y + 0.1), vx, vz);
    shards.burst("plastic", many(12), ...at3(at, y), vx, vz);
    if (hard > 0.12) this.sparks.burst(many(narrow ? 60 : 110), ...at3(at, y - 0.1), vx * 1.3, vz * 1.3);
    // A big one tears pieces off, bursts the radiator, and is felt in the whole view.
    if (hard > 0.4) {
      const { color } = this.car;
      shards.burst("metal", many(16), ...at3(at, y), vx * 1.2, vz * 1.2);
      shards.burst("panel", Math.round(hard * 5), ...at3(at, y), vx, vz);
      shards.burst("panel", Math.round(hard * 4), ...at3(at, y), vx, vz, color);
      for (let k = 0; k < 5 + hard * 9; k++)
        clouds.puff("rubber", at[0], y + Math.random() * 0.4, at[1], 0.6 + hard, vx * 0.3, 0.9 + Math.random(), vz * 0.3);
      this.view.shaken = Math.max(this.view.shaken, hard * 2.2);
    }
    const tree = narrow ? this.treeAt([at[0] - (c * dx - s * dz) * 0.4, at[1] - (s * dx + c * dz) * 0.4]) : null;
    if (tree) {
      const [tx, ty, tz, tall, radius] = tree;
      shards.burst("bark", many(16), ...at3(at, y + 0.1), vx, vz);
      shards.leaves(many(70), tx, ty + tall * 0.45, tz, radius * 0.8, tall * 0.4);
    } else shards.burst("plaster", many(10), ...at3(at, y), vx, vz);
    for (let k = 0; k < 2 + Math.round(hard * 6); k++)
      clouds.puff(tree ? "soil" : "plaster", at[0], y - 0.3 + Math.random() * 0.5, at[1], 0.4 + hard, vx * 0.5, 0.3, vz * 0.5);
  }
  /** A garden wall falls: its blocks fly ahead of the car, and dust hides the gap for a moment. */
  private collapse({ strength, tall, stone, from, to }: Breach) {
    const { v, heading } = this.driver;
    const [vx, vz] = [Math.cos(heading) * v, Math.sin(heading) * v];
    const { d, side } = this.hear({ x: from[0], z: from[1] });
    this.sounds.smash(Math.min(1, strength + 0.3), false, d, side);
    this.sounds.thud(1);
    const many = this.mobile ? 5 : 9;
    for (let k = 0; k < many; k++) {
      const t = (k + 0.5) / many;
      const [x, z] = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
      const [y, high] = [this.country.ground(x, z), tall * (0.2 + 0.7 * Math.random())];
      this.blocks.burst("block", 7, x, y + high, z, vx * 0.35, vz * 0.35, stone);
      this.shards.burst("plaster", 6, x, y + high, z, vx * 0.5, vz * 0.5);
      this.clouds.puff("plaster", x, y + high * 0.6, z, 0.7 + strength, vx * 0.16, 0.5, vz * 0.16);
    }
  }
  /** The tree whose trunk stands there. */
  private treeAt(p: V2) {
    return this.country.at(...p)?.trees.find((t) => Math.hypot(t[0] - p[0], t[2] - p[1]) < 1.1) ?? null;
  }

  /** As new: bodywork, lamps, tires, motor. */
  private heal() {
    const { driver: a } = this;
    if (!a.damage && a.worn.every((w) => !w)) return;
    a.damage = a.bent = 0;
    a.worn = [0, 0, 0, 0];
    this.car.repair();
  }

  /** Every garage of the districts that are open. */
  private workshops() {
    return this.country.districts.flatMap((d) => d.workshops);
  }

  /** The workshop next to a stopped car that needs it. */
  private workshop() {
    const { driver: a } = this;
    if (this.mode !== "car" || Math.abs(a.v) > 3 || (a.damage < 0.01 && a.worn.every((w) => w < 0.2))) return false;
    return this.workshops().some((p) => Math.hypot(p[0] - a.x, p[1] - a.z) < WORKSHOP);
  }

  /** A car in bad shape, whose driver has not been told the way to a garage yet. */
  private limps() {
    return this.mode === "car" && this.driver.damage > LIMPS && !this.guide.goal && this.workshops().length > 0;
  }

  /** The GPS leads to the closest garage. */
  private toWorkshop() {
    const { x, z } = this.driver;
    const [nearest] = this.workshops().sort((p, q) => Math.hypot(p[0] - x, p[1] - z) - Math.hypot(q[0] - x, q[1] - z));
    this.guide.start([x, z], nearest, true);
    this.dashboard.announce("GPS : le garage le plus proche");
  }

  private getRepaired() {
    this.heal();
    this.sounds.wrench();
    this.dashboard.announce("Voiture réparée, comme neuve");
  }

  draw() {
    const { camera, atmosphere, bike, car, ahead } = this;
    const { country } = this;
    const { position } = camera;
    country.watch([position.x, position.z], this.lastStep, this.time, this.journey.pace);
    const height = position.y - country.ground(position.x, position.z);

    const carrier = car.group.visible && !bike.group.visible ? car : bike;
    carrier.group.updateWorldMatrix(true, true);
    const headlight = shared.beamP.value.setFromMatrixPosition(carrier.headlight.matrixWorld);
    shared.beamD.value.setFromMatrixPosition(carrier.aim.matrixWorld).sub(headlight).normalize();
    // Headlights come on by themselves at night, and down in a car park.
    const { x, y, z } = this.player;
    const under = country.floor(x, z, y) !== undefined;
    const dark = shared.night.value > 0.5 ? 1 : under ? 0.05 : 0;
    shared.beamF.value =
      (carrier === car ? car.beam : 1) * (carrier === car && car.flashing ? 5200 : carrier.group.visible ? dark * (carrier === car ? 2200 : 60) : 0);
    atmosphere.rain.visible = shared.wet.value > 0 && country.floor(position.x, position.z, position.y - 1) === undefined;

    const range = atmosphere.range(clamp(120 + (height - 9) * 11, 120, 950));
    camera.getWorldDirection(ahead);
    const stride = (this.mobile ? 3.5 : 5.5) / (Math.hypot(ahead.x, ahead.z) || 1);
    for (const { carpet } of country.near(position.x, position.z, CLOSE))
      carpet.follow(position.x + ahead.x * stride, position.z + ahead.z * stride, height);
    for (const { wood, city } of country.districts) {
      wood.watch(camera, position, range);
      city.shadows(position);
    }
    atmosphere.shadows.pace = this.resolution.thrifty ? 6 : 3;
    atmosphere.shadows.prepare(camera);
    this.lights.animate(this.time, position);
    this.look();
    for (const { street, rooms } of country.districts) {
      street.watch(position, this.frustum);
      rooms.watch(position, this.frustum);
    }
    this.image.render(atmosphere.air, this.lastStep);
    this.shouts.place(camera, this.dashboard.canvas, this.time);

    if (!this.probe || !this.settings.reflections) return;
    this.turn++;
    const gap = this.resolution.thrifty ? 3 : 1;
    if (this.turn % gap) return;
    const phase = this.studio.active ? 0 : Math.floor(this.turn / gap) & 1;
    this.probe.render(this.renderer, this.scene, position, this.outOfReflections, phase, this.country.ground(position.x, position.z));
  }

  /** What the camera sees, which tells the traffic where it can move a car out of sight. Tools that let time go by without drawing call it too. */
  look() {
    const { camera } = this;
    camera.updateMatrixWorld();
    return this.frustum.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  }

  /** Updates the mini-map, the speed, the street and the places. */
  show() {
    const { x, z, heading } = this.player;
    const { dashboard } = this;
    const street = this.places.street([x, z]);
    dashboard.rollOn(this.canal?.boat?.along ?? (this.mode === "car" ? this.driver.v : this.cyclist.v), this.mode === "car", street);
    if (this.guide.advance([x, z], this.mode === "car")) dashboard.announce("Tu es arrivé");
    dashboard.guide(this.guide.left);
    const station = this.station();
    const offer = this.offer();
    if (this.workshop()) dashboard.spot("Réparer la voiture", keys.name("act"), true);
    else if (this.limps()) dashboard.spot("Voiture abîmée : aller au garage", keys.name("act"), true);
    else if (this.mode === "car") dashboard.spot(this.rides.taken ? null : "Changer de voiture", keys.name("switchCar"));
    else if (offer) dashboard.spot(offer.text, keys.name(offer.talks ? "act" : "ride"), matchMedia("(pointer: coarse)").matches);
    else dashboard.spot(station && (this.mode === "foot" ? "Prendre un vélo" : "Rendre le vélo"), keys.name("ride"));
    this.remind();
    dashboard.pass(this.places.here([x, z]));
    const tramsets = this.country.tram.tramsets.filter((r) => r.modules[2].visible).map((r) => r.modules[2].position);
    this.map.draw(
      x,
      z,
      heading,
      [
        ...tramsets.map((p): [number, number, string] => [p.x, p.z, "#8f8821"]),
        ...this.traffic.cars.map(({ object: { position: p } }): [number, number, string] => [p.x, p.z, "#5b646b"]),
        ...(this.driver.damage > LIMPS ? this.workshops().map(([a, b]): [number, number, string] => [a, b, "#ffb454"]) : []),
      ],
      this.guide.line,
    );
    if (!this.view.seat) return;
    const { v, throttle, brake } = this.driver;
    this.car.instruments.show({ speed: v, effort: throttle - brake, moving: Math.abs(v) > 0.3 || throttle > 0, street, map: dashboard.map });
  }

  /** Whoever stops for a while sees the keys again, until they move. */
  private remind() {
    const v = this.canal?.boat?.along ?? this.player.v;
    const still = Math.abs(v) < 0.1 && this.controls.idle > IDLE && !this.panel.element.open && !this.fullMap.isOpen && !this.encounters.aboard;
    if (still === this.reminded) return;
    this.reminded = still;
    this.dashboard.remind(this.mode, still);
  }

  // Details

  get player() {
    if (this.mode === "car") return this.driver;
    return this.mode === "foot" ? this.walker : this.cyclist;
  }

  private station() {
    if (this.mode === "flyover" || this.mode === "car" || Math.abs(this.cyclist.v) >= 6) return null;
    return this.stations.nearest([this.player.x, this.player.z], this.mode === "foot");
  }

  private showCar(yes: boolean) {
    this.car.group.visible = this.carShadow.visible = yes;
  }

  private showBike(yes: boolean) {
    this.bike.group.visible = this.bikeShadow.visible = yes;
  }

  /** Closest free point, away from walls. */
  /** Nearest carriageway, unless it is too far to be the street the player means. */
  private street(p: V2) {
    const nearest = closest(
      p,
      streets(this.zone).filter((r) => r.road),
    );
    return Math.hypot(nearest.q[0] - p[0], nearest.q[1] - p[1]) < STREET_REACH ? nearest : null;
  }

  private clear(x: number, z: number, radius = 0.5): V2 {
    const p = this.country.walls.pushOut({ x, z }, radius);
    return [x + p.x, z + p.z];
  }

  private obstructed(x: number, y: number, z: number) {
    const car = this.traffic.cars.some(({ object: { position: p } }) => Math.hypot(p.x - x, p.z - z) < 3.4);
    return car || this.country.leafy(x, y, z);
  }

  private placeBike(dt: number, pedal: boolean) {
    const c = this.cyclist;
    const { ground } = this.terrain;
    const [dx, dz] = [Math.cos(c.heading), Math.sin(c.heading)];
    const front = ground(c.x + dx * 0.57, c.z + dz * 0.57);
    const rear = ground(c.x - dx * 0.52, c.z - dz * 0.52);
    // A bike loses more on a high edge than on a low curb.
    const rise = (front + rear) / 2 - c.y;
    if (c.y && rise > 0.05 && rise < 0.6 && c.h <= 0) c.v *= Math.exp(-dt * rise * 14);
    c.y += rise * (c.y ? Math.min(1, dt * 12) : 1);
    c.pitch += (Math.atan2(front - rear, WHEELBASE) - c.pitch) * Math.min(1, dt * 8);
    // During a wheelie, the bike pivots around the rear axle.
    const standoff = (1 - Math.cos(c.wheelie)) * 0.52;
    const { group } = this.bike;
    group.position.set(c.x - dx * standoff, c.y + c.h + Math.sin(c.wheelie) * 0.52, c.z - dz * standoff);
    group.rotation.set(0, -c.heading, c.pitch + c.wheelie + c.vh * 0.035);
    const onKickstand = this.mode === "foot";
    const tilted = onKickstand ? -0.16 : clamp(lean(c.v, c.steering), -0.5, 0.5);
    this.bike.animate(c.v, onKickstand ? 0.35 : c.steering, tilted, dt, pedal);
    this.bikeShadow.position.set(c.x, c.y + 0.03, c.z);
    this.bikeShadow.rotation.y = -c.heading;
  }

  /** Through clear windows, one sees who drives. */
  private seatDriver(dt: number) {
    const { driving } = this.car;
    this.pedestrian.group.visible = driving !== null;
    if (driving) this.pedestrian.place(this.walker, dt, driving);
  }

  private placePedestrian(dt: number) {
    const p = this.walker;
    const wet = this.canal?.wet ?? false;
    const pose = this.rides.boarding?.pose ?? this.rides.grip;
    if (!this.encounters.aboard && !wet && !pose) p.y += (this.terrain.ground(p.x, p.z) - p.y) * Math.min(1, dt * 14);
    if (this.pedestrian.fallen)
      this.pedestrian.tumble(p, dt, { ground: this.terrain.ground, push: (at, radius) => this.country.walls.pushOut(at, radius, true) });
    else this.pedestrian.place(p, dt, pose ?? this.canal?.posture(p), this.brawl.stance);
    if (this.pedestrian.stepped() && p.h <= 0 && p.v > 0.4 && !wet) this.sounds.step(p.v);
    this.pedestrianShadow.visible = !wet;
    this.pedestrianShadow.position.set(p.x, p.y + 0.03, p.z);
  }

  /** In aerial view, a click puts the bike in the nearest street, facing the direction of the look. */
  private dropInStreet(screenX: number, screenY: number) {
    if (this.view.flying) return;
    const { ground } = this.country;
    const { limits } = this.terrain;
    const radius = new THREE.Vector3(screenX, screenY, 0.5).unproject(this.camera).sub(this.camera.position).normalize();
    if (radius.y > -0.03) return;
    const p = this.camera.position.clone();
    for (let k = 0; k < 900 && p.y > ground(p.x, p.z); k++) p.addScaledVector(radius, 0.8);
    if (!limits.has(p.x, p.z)) return;
    this.goTo([p.x, p.z], radius);
  }

  /** Overview, from the sky. */
  private frameDistrict() {
    const { x0, z0, x1, z1 } = this.zone.frame;
    const center = new THREE.Vector3((x0 + x1) / 2, 0, (z0 + z1) / 2);
    center.y = this.country.ground(center.x, center.z) + 6;
    this.view.hover(center, new THREE.Vector3(-128, 47, 108));
  }

  private placeAtStart() {
    const c = this.cyclist;
    if (this.circuit.length) {
      const { x, z, heading } = this.circuit.en(c.chainage);
      Object.assign(c, { x, z, heading });
      return;
    }
    const { x0, z0, x1, z1 } = this.zone.frame;
    Object.assign(c, { x: (x0 + x1) / 2, z: (z0 + z1) / 2 });
  }

  /** Distance to the ear, and side: -1 on the left, 1 on the right. */
  private hear({ x, z }: { x: number; z: number }) {
    const { position: p, matrixWorld } = this.camera;
    const [dx, dz] = [x - p.x, z - p.z];
    const d = Math.hypot(dx, dz, this.mode === "flyover" ? p.y - this.country.ground(p.x, p.z) : 0);
    return { d, side: (dx * matrixWorld.elements[0] + dz * matrixWorld.elements[2]) / Math.max(4, d) };
  }

  /** Sounds of the moment: traffic and tram, louder when close and on the right side. */
  private warmed = false;
  private listening() {
    if (!this.sounds.active) return;
    const inFlyover = this.mode === "flyover";
    if (!inFlyover && this.settings.voices && !this.warmed) {
      this.warmed = true;
      void warmVoices();
    }
    let tram = { d: 999, v: 0, side: 0 };
    for (const tramset of this.country.tram.tramsets) {
      for (const m of tramset.modules) {
        const sound = this.hear(m.position);
        if (m.visible && sound.d < tram.d) tram = { ...sound, v: tramset.v };
      }
      if (tramset.rings && tramset.held < GONG) this.sounds.gong(this.hear(tramset.modules[0].position).d);
    }
    this.sounds.follow({
      speed: this.mode === "foot" || inFlyover ? 0 : this.player.v,
      night: shared.night.value,
      rain: shared.wet.value,
      flyover: inFlyover,
      cars: this.traffic.cars.map((v) => ({ ...this.hear(v.object.position), v: v.v })),
      tram,
    });
  }

  private preparePhoto() {
    const { image, resolution, camera, ahead } = { ...this, image: this.image, resolution: this.resolution };
    let level = image.level;
    return new PhotoMode(
      {
        frame: this.dashboard.scene,
        canvas: this.dashboard.canvas,
        renderer: this.renderer,
        camera,
        image,
        sun: this.atmosphere.sun,
        dir: this.atmosphere.dir,
        mobile: this.mobile,
        draw: () => this.draw(),
        name: () => `lafrance3d-${this.zone.id.split("/").slice(1).join("-")}-${this.atmosphere.timeOfDay}`,
        subject: () => {
          if (this.mode === "flyover") return null;
          const { x, y, z } = this.player;
          camera.getWorldDirection(ahead);
          return Math.max(1, ahead.dot(new THREE.Vector3(x, y + 1, z).sub(camera.position)));
        },
        fineness: (pixels) => {
          this.atmosphere.shadows.whole = pixels !== null;
          if (pixels === null) {
            image.level = level;
            resolution.configure(this.settings);
            return;
          }
          level = image.level;
          image.level = { occ: true, taa: true, msaa: 0, effects: true };
          resolution.force(pixels);
        },
      },
      () => this.photography(),
    );
  }

  /** Objects left out of distant reflections: they move, or would cost too much. */
  private objectsOutOfReflections() {
    const { districts, horizon, tram } = this.country;
    const { skyDome, rain } = this.atmosphere;
    return [
      this.lights.glints.mesh,
      this.marks.group,
      this.torn.mesh,
      this.spray.group,
      this.clouds.points,
      this.sparks.mesh,
      this.shards.mesh,
      this.blocks.mesh,
      skyDome,
      rain,
      horizon,
      this.bikeShadow,
      this.carShadow,
      this.pedestrianShadow,
      this.car.group,
      this.bike.group,
      this.pedestrian.group,
      ...districts.flatMap((d) => [d.carpet.group, ...d.wood.fineness, d.tracks.group, d.street.group]),
      tram.group,
      ...this.traffic.cars.flatMap((v) => [v.object, v.shadow]),
      ...this.traffic.cyclists.flatMap((c) => [c.bike.group, c.shadow]),
      ...this.crowd.walkers.flatMap((m) => [m.human.group, m.shadow]),
      ...this.crowd.frozen.map((f) => f.frozen.mesh),
    ];
  }

  /** Boxes of everything that moves: they give the speed of each pixel, for motion blur. */
  private movingObjects(): Moving[] {
    const box = (o: THREE.Object3D, L: number, H: number, l: number): Moving => ({
      o,
      c: new THREE.Vector3(0, H / 2, 0),
      h: new THREE.Vector3(L / 2 + 0.12, H / 2 + 0.12, l / 2 + 0.12),
    });
    return [
      box(this.bike.group, 2, 2, 0.8),
      box(this.car.group, 4.9, 1.6, 2.2),
      box(this.pedestrian.group, 1.2, 2, 1.2),
      ...this.traffic.cars.map((v) => box(v.object, v.model.design.dimensions.length, 2.4, 2.1)),
      ...this.traffic.cyclists.map((c) => box(c.bike.group, 2, 2, 0.8)),
      ...this.country.tram.tramsets.flatMap((r) => r.modules.map((m, i) => box(m, MODULES[i] + 0.5, 4.2, 2.7))),
      ...this.crowd.walkers.map((m) => box(m.human.group, 1.2, 2, 1.2)),
      ...(this.canal?.boats ?? []).map(({ model, kind }) => box(model.group, kind.length, kind.id === "barge" ? 4.6 : 1.3, kind.half * 2)),
    ];
  }

  /** Prepares the graphics programs and shows each time of day once, out of sight: nothing is left to freeze the game later. */
  private async warmUp(progress: Progress) {
    await this.unseen(() =>
      atMost(
        this.image.compile().catch(() => {}),
        WARM_UP.most,
      ),
    );
    progress(COMPILED);
    // Sun shadows on one side, rain and lamps on the other: without this rehearsal, changing the time of day would freeze the image.
    const timeOfDay = this.atmosphere.timeOfDay;
    this.atmosphere.configure("golden");
    this.advance(0.016);
    const left = await this.drawByParts((part) => progress(COMPILED + (0.97 - COMPILED) * part));
    this.image.size(...TINY);
    for (const m of ["night", timeOfDay] as const) {
      this.atmosphere.configure(m);
      this.advance(0.016);
      this.draw();
      await cardReady(this.gl, WARM_UP.wait);
    }
    this.resolution.fit();
    this.image.cut();
    this.probe?.forget();
    this.unprepared = left.reverse();
  }
  /** What the graphics card has not drawn yet: see `rehearseOne`. */
  private unprepared: THREE.Object3D[] = [];
  private images = 0;

  /**
   * Draws the whole city once, a few objects at a time: the graphics card prepares them without freezing the page.
   * What shows at the start comes first. When that has taken long enough, the player enters; what is left is returned, for later.
   */
  private async drawByParts(progress: Progress) {
    const start = performance.now();
    const spent = () => performance.now() - start;
    const frustum = this.look();
    const shown: Drawn[] = [];
    const others: Drawn[] = [];
    const visit = (object: THREE.Object3D, visible: boolean) => {
      visible &&= object.visible;
      const { material, geometry } = object as THREE.Mesh;
      if (material) {
        const seen = visible && (!object.frustumCulled || !geometry?.boundingSphere || frustum.intersectsObject(object));
        (seen ? shown : others).push({ object, mask: object.layers.mask, material: [material].flat()[0].uuid });
      }
      for (const child of object.children) visit(child, visible);
    };
    visit(this.scene, true);
    // One preparation per material.
    for (const list of [shown, others]) list.sort((a, b) => a.material.localeCompare(b.material));
    const drawn = [...shown, ...others];
    let k = 0;
    await this.unseen(async () => {
      for (const { object } of drawn) object.layers.mask = 0;
      const size = Math.ceil(drawn.length / FIRST_DRAWINGS);
      while (k < drawn.length && !this.stopped && spent() < (k < shown.length ? WARM_UP.most : WARM_UP.enough)) {
        const part = drawn.slice(k, k + size);
        for (const { object, mask } of part) object.layers.mask = mask;
        this.draw();
        for (const { object } of part) object.layers.mask = 0;
        await cardReady(this.gl, WARM_UP.wait);
        k += size;
        progress(Math.min(1, Math.max(k / drawn.length, spent() / WARM_UP.most)));
        await painted();
      }
      for (const { object, mask } of drawn) object.layers.mask = mask;
    });
    const ready = new Set(drawn.slice(0, k).map((d) => d.material));
    const later: THREE.Object3D[] = [];
    for (const { object, material } of drawn.slice(k)) {
      if (!ready.has(material)) later.push(object);
      ready.add(material);
    }
    return later;
  }

  /** Hands one more object to the graphics card, out of sight, while the player already plays: tiny pauses rather than a long wait. */
  private rehearseOne() {
    const object = this.unprepared.pop();
    if (!object) return;
    const hidden: THREE.Object3D[] = [];
    for (let o: THREE.Object3D | null = object; o; o = o.parent) if (!o.visible) hidden.push(o);
    for (const o of hidden) o.visible = true;
    this.image.rehearse([object]);
    for (const o of hidden) o.visible = false;
  }

  /** Runs `work` with every object shown, even hidden or behind the camera, on a tiny image: what is prepared does not depend on its size. */
  private async unseen(work: () => Promise<unknown>) {
    const discarded: THREE.Object3D[] = [];
    const caches: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (o.frustumCulled) discarded.push(o);
      if (!o.visible) caches.push(o);
    });
    for (const o of discarded) o.frustumCulled = false;
    for (const o of caches) o.visible = true;
    this.image.size(...TINY);
    await work();
    if (!this.stopped) this.resolution.fit();
    for (const o of caches) o.visible = false;
    for (const o of discarded) o.frustumCulled = true;
  }

  private get gl() {
    return this.renderer.getContext() as WebGL2RenderingContext;
  }
}
