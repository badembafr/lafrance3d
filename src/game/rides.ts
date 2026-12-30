import * as THREE from "three";
import type { Box } from "../shared/boxes.ts";
import { wrapAngle } from "../shared/geometry.ts";
import type { Country } from "../world/country.ts";
import type { PlayerCar } from "../world/life/cars/player-car.ts";
import type { ParkedCar } from "../world/life/cars/traffic-cars.ts";
import type { Crowd, Walker } from "../world/life/crowd.ts";
import type { Posture } from "../world/life/player-on-foot.ts";
import type { Scenery as Street } from "../world/street/street.ts";
import { Boarding } from "./boarding.ts";
import { type Driver, newDriver } from "./car-driving.ts";
import type { Sounds } from "./sounds.ts";
import type { Mobile, Mode } from "./state.ts";
import { type DrivingCar, TERMINUS, type Traffic } from "./traffic.ts";

/** A car of the street can be taken from this close to its door, in meters; and one gets out of a car that is slower than this, in m/s. */
const TAKES = { moving: 2.4, parked: 1.8 };
const SLOW_ENOUGH = 3.5;
/** The step behind a refuse truck is within reach from this far, in meters; and how fast whoever stands there is thrown off, in m/s. */
const STEP = { reach: 1.7, thrown: 2.4 };
/** Districts whose parked cars are looked at, this far around the player, in meters. */
const AROUND = 30;

/** Floor of a bus above the street, in meters. */
const FLOOR = 0.36;
/** Rail in front of whoever stands on that step, in their own frame. */
const RAIL = new THREE.Vector3(0.34, 1.28, 0);

/** The truck that a place behind it belongs to. */
const truckOf = (place: THREE.Object3D) => place.parent!.parent!;

interface Host {
  scene: THREE.Scene;
  country: Country;
  crowd: Crowd;
  traffic: Traffic;
  sounds: Sounds;
  /** The car of the player, how it is driven, and the player on foot. */
  car: PlayerCar;
  driver: Driver;
  walker: Mobile;
  mode: () => Mode;
  pass: (mode: Mode) => void;
  show: () => void;
  announce: (text: string) => void;
  /** The player throws a hand forward. */
  push: () => void;
}

/** Getting in and out: of the player's own car, of those that wait in the street, and of those that somebody drives. */
export class Rides {
  /** Somebody gets in or out: nobody else moves the player meanwhile. */
  boarding: Boarding | null = null;
  /** The car taken in the street, whose place the player's own car has taken; and the one whose door is being opened. */
  taken: DrivingCar | null = null;
  private claimed: DrivingCar | null = null;
  /** Its driver, while they are pulled out. */
  private victim: Walker | null = null;

  /** Where the player stands, behind a refuse truck, and which way it was going at the last image. */
  hanging: THREE.Object3D | null = null;
  private was = 0;
  /** The bus that carries the player. */
  bus: DrivingCar | null = null;
  /** That bus, or the truck of `hanging`; it has reached the end of its line. */
  private carrier: DrivingCar | null = null;
  private arrived = false;

  constructor(private readonly host: Host) {}

  /** Both hands on the rail of the truck. */
  /** Something carries the player, who does not walk meanwhile. */
  get carried() {
    return !!(this.hanging || this.bus);
  }
  get grip(): Posture | null {
    if (this.bus) return { kind: "wheel", center: RAIL, radius: 0.24, turn: 0, on: this.bus.object };
    const on = this.hanging && truckOf(this.hanging);
    return on ? { kind: "wheel", center: RAIL, radius: 0.24, turn: 0, on } : null;
  }
  /** The truck carries the player. Returns how much it has turned, in radians. */
  hang(p: Mobile): number {
    const place = this.hanging;
    if (this.bus) {
      if (this.bus.halt === TERMINUS && !this.arrived) this.host.announce("Terminus, tout le monde descend.");
      this.arrived = this.bus.halt === TERMINUS;
      const { position, rotation } = this.bus.object;
      const turned = wrapAngle(-rotation.y - this.was);
      this.was = -rotation.y;
      Object.assign(p, { x: position.x, y: position.y + FLOOR, z: position.z, heading: this.was, v: 0, h: 0, vh: 0 });
      return turned;
    }
    if (!place) return 0;
    const at = place.getWorldPosition(new THREE.Vector3());
    const heading = -truckOf(place).rotation.y;
    const turned = wrapAngle(heading - this.was);
    this.was = heading;
    Object.assign(p, { x: at.x, y: at.y, z: at.z, heading, v: 0, h: 0, vh: 0 });
    return turned;
  }
  /** Behind a refuse truck: somebody to throw off, or their place to take. */
  private behindTruck(p: Mobile): { text: string; act: () => void } | null {
    const found = this.host.traffic.crewWithin([p.x, p.z], STEP.reach);
    if (!found) return null;
    const { who, truck } = found;
    if (who.visible) return { text: "Faire tomber l'éboueur", act: () => this.throwOff(who) };
    return {
      text: "Monter derrière le camion",
      act: () => {
        this.hanging = who;
        this.ridesOn(truck);
        this.was = p.heading = -truckOf(who).rotation.y;
      },
    };
  }
  private throwOff(who: THREE.Object3D) {
    const { crowd, walker: p, push, sounds } = this.host;
    const at = who.getWorldPosition(new THREE.Vector3());
    const m = crowd.driver(at.x, at.z, "worker");
    if (!m) return;
    push();
    sounds.thud(0.4);
    who.visible = false;
    const { group } = m.human;
    group.position.copy(at);
    who.getWorldQuaternion(group.quaternion);
    m.human.atWheel(RAIL, 0.24, 0, 0);
    // Backward, off the step, and a little toward whoever pulls.
    const back = new THREE.Vector3(-1, 0, 0).applyQuaternion(group.quaternion).multiplyScalar(STEP.thrown);
    const d = Math.hypot(p.x - at.x, p.z - at.z) || 1;
    crowd.throwOut(m, back.x + (p.x - at.x) / d, back.z + (p.z - at.z) / d, [p.x, p.z], "shoved");
  }

  /** A car within reach of the hand: the player's, or one that waits in the street. */
  offer(): { text: string; act: () => void } | null {
    const { driver: at, walker: p, car, traffic, country } = this.host;
    if (this.hanging) return { text: "Sauter du camion", act: () => this.jumpOff() };
    if (this.bus) return (this.bus.model.doors?.opening.value ?? 0) > 0.6 ? { text: "Descendre du bus", act: () => this.leaveBus() } : null;
    const here: [number, number] = [p.x, p.z];
    const bus = traffic.busWithin(here, 1.9);
    if (bus) return { text: "Monter dans le bus", act: () => this.takeBus(bus) };
    const truck = this.behindTruck(p);
    if (truck) return truck;
    const near = Math.hypot(at.x - p.x, at.z - p.z) < car.dimensions.length / 2 + 1.2 && Math.abs(at.y - p.y) < 2;
    if (car.group.visible && near) return { text: "Monter en voiture", act: () => this.board(null) };
    const other = traffic.within(here, TAKES.moving);
    if (other) return { text: other.empty ? "Monter dans cette voiture" : "Prendre cette voiture", act: () => this.board(other) };
    for (const { street } of country.near(p.x, p.z, AROUND)) {
      const parked = street.parked.within(here, TAKES.parked);
      if (parked) return { text: "Prendre cette voiture", act: () => this.steal(street.parked, parked) };
    }
    return null;
  }

  /** A parked car: it takes the place of the one that was drawn with all the others. */
  private steal(row: Street["parked"], parked: ParkedCar) {
    const car = this.loose(row, parked);
    if (car) this.board(car);
  }
  private loose(row: Street["parked"], parked: ParkedCar) {
    const { traffic, country } = this.host;
    const car = traffic.wake(parked);
    if (!car) return null;
    row.remove(parked);
    for (const disc of parked.discs ?? []) country.walls.removeDisc(disc);
    return car;
  }
  /** Hit hard enough, a parked car is no longer a wall: it moves like the others. */
  loosen(at: { x: number; z: number }, radius: number) {
    for (const { street } of this.host.country.near(at.x, at.z, AROUND)) {
      const parked = street.parked.touched(at, radius);
      if (parked) this.loose(street.parked, parked);
    }
  }

  /** The player walks to the driver's door and takes the wheel, of their own car or of `other`; whoever drove it ends up on the street. */
  board(other: DrivingCar | null) {
    const { car, traffic, country, pass } = this.host;
    const frame = other ? other.object : car.group;
    const door = (other ? other.model : car).door();
    if (!door) return;
    const inhabited = other && !other.empty;
    if (other) traffic.take(other);
    this.claimed = other;
    const { length } = other ? other.model.design.dimensions : car.dimensions;
    const scene = {
      noise: this.noise,
      ...(inhabited && {
        driver: (share: number, seat: THREE.Vector3, aside: THREE.Vector3) => this.pull(other, door.way.seat[1], share, seat, aside),
      }),
      done: () => {
        this.boarding = this.claimed = null;
        if (other) this.own(other);
        pass("car");
      },
    };
    this.boarding = new Boarding(frame, length / 2, door, "in", scene, country.ground);
  }
  private readonly noise = (shuts: boolean) => this.host.sounds.thud(shuts ? 0.7 : 0.22);

  /** The driver of `v` is pulled out through the door, then thrown behind the player. */
  private pull({ object, model }: DrivingCar, cushion: number, share: number, seat: THREE.Vector3, aside: THREE.Vector3) {
    const { crowd } = this.host;
    if (!this.victim && share < 1) {
      this.victim = crowd.driver(seat.x, seat.z);
      model.occupied(false);
    }
    const { victim } = this;
    if (!victim) return;
    const { group } = victim.human;
    const out = aside.clone().sub(seat);
    const back = share * share * 0.7;
    const [c, s] = [Math.cos(object.rotation.y), -Math.sin(object.rotation.y)];
    group.position.copy(seat).addScaledVector(out, share);
    group.position.add({ x: -c * back, y: 0.02, z: -s * back });
    group.rotation.set(0, object.rotation.y + share * 0.5, 0);
    victim.human.board(1 - share * 0.75, cushion);
    victim.shadow.position.set(group.position.x, group.position.y + 0.03, group.position.z);
    if (share === 1)
      this.drop(
        out
          .normalize()
          .multiplyScalar(1.7)
          .add({ x: -c * 1.9, y: 0, z: -s * 1.9 }),
      );
  }
  private drop(push: THREE.Vector3) {
    const { crowd, walker: p } = this.host;
    if (this.victim) crowd.throwOut(this.victim, push.x, push.z, [p.x, p.z]);
    this.victim = null;
  }

  /** The player opens the door, stands up and shuts it behind them. */
  alight() {
    const { car, driver, country, pass, announce } = this.host;
    if (Math.abs(driver.v) > SLOW_ENOUGH) return announce("Ralentis pour descendre");
    pass("foot");
    const door = car.door();
    if (!door) return;
    this.taken?.model.occupied(false);
    const done = () => {
      this.boarding = null;
      car.sit(false);
    };
    this.boarding = new Boarding(car.group, car.dimensions.length / 2, door, "out", { noise: this.noise, done }, country.ground);
  }

  private takeBus(bus: DrivingCar) {
    this.bus = bus;
    this.ridesOn(bus);
    this.was = -bus.object.rotation.y;
    this.host.announce("Dans le bus. Descends au prochain arrêt.");
  }
  /** Through the middle door, on the side of the sidewalk. */
  private leaveBus() {
    const { walker: p, country } = this.host;
    const { object, model } = this.bus!;
    const [c, s] = [Math.cos(object.rotation.y), -Math.sin(object.rotation.y)];
    const [along, aside] = [0.74, model.wide + 0.75];
    Object.assign(p, { x: object.position.x + c * along - s * aside, z: object.position.z + s * along + c * aside });
    p.y = country.ground(p.x, p.z);
    this.release();
  }
  private ridesOn(v: DrivingCar) {
    this.carrier = v;
    this.host.traffic.carry(v);
    this.arrived = false;
  }
  /** The bus or the truck goes on without the player. */
  private release() {
    if (this.carrier) this.carrier.lineEnd = Infinity;
    this.carrier = this.hanging = this.bus = null;
  }
  private jumpOff() {
    const { walker: p } = this.host;
    p.x -= Math.cos(p.heading) * 0.9;
    p.z -= Math.sin(p.heading) * 0.9;
    this.release();
  }

  /** Something else was asked for in the middle of it: doors shut, and a car that was about to be taken stays there. */
  giveUp() {
    const { boarding, claimed } = this;
    this.boarding = this.claimed = null;
    this.release();
    boarding?.cancel();
    this.drop(new THREE.Vector3());
    if (!claimed) return;
    const { position, rotation } = claimed.object;
    this.host.traffic.leave(claimed, { x: position.x, y: position.y, z: position.z, heading: -rotation.y });
  }

  /** The car of the street that the player drives from now on; `null`: their own again. The one they had stays where it is. */
  own(next: DrivingCar | null) {
    const { taken } = this;
    const { car, driver, scene, traffic, show } = this.host;
    if (taken) {
      car.wear(null);
      scene.add(taken.object);
      traffic.leave(taken, driver);
    }
    this.taken = next;
    if (!next) return;
    const { position, rotation } = next.object;
    Object.assign(driver, newDriver(), { x: position.x, y: position.y, z: position.z, heading: -rotation.y });
    next.model.occupied(true);
    car.group.position.copy(position);
    car.group.rotation.set(0, rotation.y, 0);
    car.wear(next.model);
    show();
  }

  /** Space taken by the car that the player has left in the street, for the traffic then for those on foot. */
  get left(): Box | null {
    const { driver: d, car, mode } = this.host;
    if (mode() === "car" || !car.group.visible) return null;
    return { x: d.x, z: d.z, heading: d.heading, half: car.dimensions.length / 2, wide: 0.95 };
  }
  *circles(): Generator<[number, number, number]> {
    const { left } = this;
    if (left) for (const k of [-1.5, 0, 1.5]) yield [left.x + Math.cos(left.heading) * k, left.z + Math.sin(left.heading) * k, left.wide];
  }
}
