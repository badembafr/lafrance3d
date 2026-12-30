import * as THREE from "three";
import { type Attitude, Human, type Look } from "./human.ts";
import { lasts } from "./motions.ts";

/** Recordings that show an attitude; the others are computed. */
const PLAYS: Partial<Record<Attitude, string[]>> = {
  wait: ["idle", "idle2", "look", "leg", "wait"],
  poches: ["idle2", "idle", "face"],
  phone: ["text"],
  parle: ["talk", "talk2", "excited"],
  listening: ["listen", "agree", "laugh", "laugh2"],
  seated: ["sit", "sit2", "sitlook"],
  seatedPhone: ["sit2"],
};
const SITS = new Set<Attitude>(["seated", "seatedPhone"]);
const bakes = new Map<string, THREE.BufferGeometry[]>();

/** A person who stays there: a still body from afar, computed once; a living one from close. */
export class Frozen {
  readonly mesh: THREE.Mesh;
  readonly woman: boolean;
  private readonly shapes: THREE.BufferGeometry[];
  private readonly plays: string[];
  private body: Human | null = null;
  private clock: number;
  private turn: number;

  constructor(
    readonly name: string,
    private readonly a: Attitude,
    private readonly seat = 0.45,
    private readonly seed = 0,
    readonly look: Look = {},
  ) {
    this.plays = PLAYS[a] ?? [];
    this.turn = seed % Math.max(1, this.plays.length);
    const human = new Human(name, 1, look);
    this.woman = human.sex === "f";
    this.clock = ((seed * 1.37) % 1) * this.lasting(human);
    const key = `${name}|${a}|${seat}|${seed}`;
    let shapes = bakes.get(key);
    if (!shapes) {
      this.pose(human);
      shapes = [human.baked(1), human.baked(2)];
      bakes.set(key, shapes);
    }
    this.shapes = shapes;
    this.mesh = new THREE.Mesh(shapes[1], human.mesh.material);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.name = "frozen";
  }
  private lasting(human: Human) {
    const play = this.plays[this.turn];
    return play ? lasts(`${human.sex}.${play}`) : 1;
  }
  /** Puts another body in the same pose. */
  pose(human: Human) {
    const play = this.plays[this.turn];
    if (play) human.still(play, this.clock, SITS.has(this.a) ? this.seat : undefined);
    else human.hold(this.a, this.seat, this.seed);
  }
  far(yes: boolean) {
    const shape = this.shapes[yes ? 1 : 0];
    if (this.mesh.geometry !== shape) this.mesh.geometry = shape;
  }
  get living() {
    return this.body !== null;
  }
  /** Lends a body to this person, who starts moving exactly where the still one was; `null` takes it back. */
  live(body: Human | null) {
    if (body === this.body) return;
    this.body?.group.removeFromParent();
    this.body = body;
    this.mesh.visible = !body;
    if (!body || !this.mesh.parent) return;
    if (body.name !== this.name) body.become(this.name, this.look);
    body.group.position.copy(this.mesh.position);
    body.group.quaternion.copy(this.mesh.quaternion);
    body.group.scale.copy(this.mesh.scale);
    this.mesh.parent.add(body.group);
  }
  animate(dt: number) {
    const { body } = this;
    if (!body || !this.plays.length) return;
    this.clock += dt;
    if (this.clock > this.lasting(body)) {
      // The recordings of an attitude all start and end near the same pose.
      this.clock = 0;
      if (this.plays.length > 1) this.turn = (this.turn + 1) % this.plays.length;
    }
    this.pose(body);
  }
  dispose() {
    this.live(null);
    this.mesh.removeFromParent();
  }
}
