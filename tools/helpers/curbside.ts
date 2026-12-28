import type { Page } from "playwright-core";

export interface Astray {
  what: string;
  x: number;
  z: number;
}
/**
 * Between the road and the walls: a trunk in the middle of the carriageway, a parked car half on the curb, a shop that nothing opens.
 * `hide` moves trees and cars on purpose first, for the trial: the places it returns must all be found.
 */
export const curbside = (page: Page, hide = 0): Promise<{ found: Astray[]; hidden: Astray[] }> =>
  page.evaluate((hide) => {
    // biome-ignore lint/suspicious/noExplicitAny: the session is only exposed to tests
    const { scenery, zone } = (window as any).lafrance3d;
    const { city } = scenery;
    const { x0, z0, x1, z1 } = zone.frame;
    const inside = (x: number, z: number) => x > x0 + 3 && x < x1 - 3 && z > z0 + 3 && z < z1 - 3;
    const onRoad = (x: number, z: number) => city.road(x, z) > 0.7;
    const at = (what: string, x: number, z: number): Astray => ({ what, x: Math.round(x), z: Math.round(z) });
    const trees = (scenery.trees as number[][]).filter(([x, , z]) => inside(x, z)).map(([x, , z]) => [x, z]);
    const cars = (city.cars as number[][]).filter(([x, z]) => inside(x, z)).map(([x, z, heading]) => [x, z, heading]);
    const hidden: Astray[] = [];
    /** The first place around where the carriageway answers `wanted`. */
    const nearest = ([x, z]: number[], wanted: (x: number, z: number) => boolean) => {
      for (let d = 0.5; d < 14; d += 0.5)
        for (let a = 0; a < 6.28; a += 0.4) if (wanted(x + Math.cos(a) * d, z + Math.sin(a) * d)) return [x + Math.cos(a) * d, z + Math.sin(a) * d];
      return null;
    };
    const middle = (x: number, z: number) => [0, 1, 2, 3, 4, 5].every((k) => onRoad(x + Math.cos(k) * 1.2, z + Math.sin(k) * 1.2));
    for (let i = 0; i < hide; i++) {
      const tree = trees[Math.floor(((i + 0.5) * trees.length) / hide)];
      const spot = nearest(tree, middle);
      if (spot) {
        [tree[0], tree[1]] = spot;
        hidden.push(at("tree on the road", spot[0], spot[1]));
      }
      const car = cars[Math.floor(((i + 0.5) * cars.length) / hide)];
      // Its middle exactly above a curb, along it or across it.
      const curb = nearest(car, (x, z) => onRoad(x, z) !== onRoad(x + 0.3, z));
      if (curb) {
        [car[0], car[1]] = curb;
        hidden.push(at("car astride a curb", curb[0], curb[1]));
      }
    }
    const found: Astray[] = [];
    for (const [x, z] of trees) {
      let on = 0;
      for (let k = 0; k < 12; k++) if (onRoad(x + Math.cos(k * 0.5236) * 0.45, z + Math.sin(k * 0.5236) * 0.45)) on++;
      if (on > 5) found.push(at("tree on the road", x, z));
    }
    for (const [x, z, heading] of cars) {
      const [c, s] = [Math.cos(heading), Math.sin(heading)];
      const wheels = [-1.4, 1.4].flatMap((u) => [-0.8, 0.8].map((v) => onRoad(x + c * u - s * v, z + s * u + c * v)));
      if (wheels.some((w) => w) && wheels.some((w) => !w)) found.push(at("car astride a curb", x, z));
    }
    for (const { q, front } of city.shops as { q: number[]; front: unknown }[]) if (!front) found.push(at("shop without a door", q[0], q[1]));
    return { found, hidden };
  }, hide);
