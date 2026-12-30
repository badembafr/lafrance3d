/** How somebody gets back on their feet. Points are in meters for a person of 1.80 m: ahead, up, to the right; leans are in radians, forward when negative. */
type Point = [number, number, number];
export interface Posture {
  /** Seconds to get there from the previous one. */
  lasts: number;
  pelvis: Point;
  /** From the pelvis to the head: pelvis, back, chest, neck, head. */
  leans: [number, number, number, number, number];
  /** Left, then right. `heel`: how much the foot stands on its toes; `knee`: where it points. */
  feet: [Foot, Foot];
  hands: [Hand, Hand];
}
interface Foot {
  at: Point;
  heel?: number;
  knee: Point;
}
interface Hand {
  at: Point;
  elbow: Point;
  fingers: Point;
}

/** On one knee, the weight on the other foot, both hands on the thigh. */
const KNEELS: Posture = {
  lasts: 0.75,
  pelvis: [-0.03, 0.5, 0.02],
  leans: [-0.25, -0.42, -0.5, -0.15, 0.1],
  feet: [
    { at: [0.3, 0, -0.13], knee: [1, 0.5, -0.15] },
    { at: [-0.4, 0.07, 0.14], heel: 1.1, knee: [0.6, -1, 0.05] },
  ],
  hands: [
    { at: [0.36, 0.6, -0.16], elbow: [-0.4, -0.3, -1], fingers: [0.6, -0.6, 0.3] },
    { at: [0.38, 0.62, -0.02], elbow: [-0.4, -0.3, 1], fingers: [0.5, -0.6, -0.5] },
  ],
};
/** Pushes on the thigh, the back still bent. */
const PUSHES: Posture = {
  lasts: 0.5,
  pelvis: [0.03, 0.78, 0],
  leans: [-0.3, -0.38, -0.42, -0.1, 0.12],
  feet: [
    { at: [0.24, 0, -0.12], knee: [1, 0.2, -0.12] },
    { at: [-0.26, 0.03, 0.13], heel: 0.6, knee: [1, 0, 0.1] },
  ],
  hands: [
    { at: [0.34, 0.68, -0.17], elbow: [-0.5, -0.2, -1], fingers: [0.5, -0.8, 0.2] },
    { at: [0.2, 0.62, 0.27], elbow: [-1, -0.2, 0.6], fingers: [0.2, -1, 0] },
  ],
};
/** Sits up, leaning on both hands behind the back, one leg already folded. */
const SITS: Posture = {
  lasts: 0.8,
  pelvis: [-0.02, 0.14, 0],
  leans: [0.42, 0.2, 0.05, -0.12, -0.18],
  feet: [
    { at: [0.42, 0, -0.14], knee: [0.3, 1, -0.12] },
    { at: [0.36, 0, 0.18], knee: [0.3, 1, 0.3] },
  ],
  hands: [
    { at: [-0.3, 0.05, -0.27], elbow: [-1, 0.2, -0.5], fingers: [-0.6, 0, -0.8] },
    { at: [-0.3, 0.05, 0.27], elbow: [-1, 0.2, 0.5], fingers: [-0.6, 0, 0.8] },
  ],
};
/** Pushes the chest off the ground, on hands and knees. */
const CRAWLS: Posture = {
  lasts: 0.8,
  pelvis: [-0.16, 0.5, 0],
  leans: [-1.12, -1.2, -1.25, -0.8, -0.35],
  feet: [
    { at: [-0.55, 0.06, -0.13], heel: 1.2, knee: [0.5, -1, 0] },
    { at: [-0.55, 0.06, 0.13], heel: 1.2, knee: [0.5, -1, 0] },
  ],
  hands: [
    { at: [0.36, 0.05, -0.2], elbow: [-0.6, 0, -1], fingers: [1, 0, 0] },
    { at: [0.36, 0.05, 0.2], elbow: [-0.6, 0, 1], fingers: [1, 0, 0] },
  ],
};
/** What comes between lying and standing: from the back one sits up first, from the belly one goes on hands and knees. */
export const risesFrom = (belly: boolean): Posture[] => [belly ? CRAWLS : SITS, KNEELS, PUSHES];
/** Seconds from the last push to standing straight. */
export const STRAIGHTENS = 0.6;
