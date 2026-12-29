/**
 * Nothing appears or disappears at once in the street. What moves dissolves grain by grain: right against the lens,
 * where it would hide everything, and far away, where it comes in and goes out of the scene. `userData.going`, from 0 to 1,
 * does the same for one thing alone: a car that leaves the map.
 */
export const VANISH = {
  /** Meters from the lens: gone, then whole again. */
  near: [0.45, 1.5],
  /** Meters: whole, then gone. */
  computer: [140, 172],
  phone: [84, 104],
} as const;

/** Distance from which nothing of what moves is drawn, in meters. */
export const goneAt = (lite: boolean) => VANISH[lite ? "phone" : "computer"][1];

export const dissolve = (lite: boolean) => {
  const [a, b] = VANISH.near;
  const [c, d] = VANISH[lite ? "phone" : "computer"];
  return `
    {
      float away = distance(vML, cameraPosition), whole = smoothstep(${a.toFixed(2)}, ${b.toFixed(2)}, away) * (1. - smoothstep(${c.toFixed(1)}, ${d.toFixed(1)}, away)) * (1. - going);
      if (whole < .999 && whole < igR(gl_FragCoord.xy + noiseT) + .001) discard;
    }
  `;
};
