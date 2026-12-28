import assert from "node:assert/strict";
import test from "node:test";
import { every, Ladder, Pace } from "../../src/rendering/pace.ts";
import { rungs } from "../../src/rendering/resolution.ts";
import { rateOf } from "../../src/shared/screen.ts";

const BATCH = 45;
interface Machine {
  screen: number;
  limit?: number;
  best?: number;
  /** Milliseconds needed for one image, from its pixels and the time already played. */
  work: (pixels: number, second: number) => number;
  seconds?: number;
}
/** Plays on an invented machine: the next image starts at the first refresh that follows the end of the previous one. */
function play({ screen, limit = 0, best = 1, work, seconds = 60 }: Machine) {
  const steps = rungs(best, true, 0.8);
  const ladder = new Ladder(
    steps.length - 1,
    steps.findIndex((r) => r.fineness < 1.25),
  );
  const pace = new Pace();
  const aimed = Math.min(60, screen / every(screen, limit));
  let [free, last, images, changes, turn] = [0, 0, 0, 0, 1];
  let batch: number[] = [];
  const total = seconds * screen;
  for (let k = 1; k < total; k++) {
    turn = (turn * 16807) % 2147483647; // repeatable chance
    const instant = (k * 1000) / screen + ((turn % 1000) / 1000 - 0.5) * 3;
    if ((k * 1000) / screen < free || !pace.due(instant, screen, limit)) continue;
    const second = k / screen;
    free = (k * 1000) / screen + work(steps[ladder.rung].fineness ** 2 * (steps[ladder.rung].contact ? 1 : 0.85), second);
    batch.push(instant - last);
    last = instant;
    if (second > seconds - 10) images++;
    if (batch.length < BATCH) continue;
    const usual = batch.sort((a, b) => a - b).slice(0, BATCH - 3);
    if (ladder.judge((1000 * usual.length) / usual.reduce((a, b) => a + b, 0), aimed)) changes++;
    batch = [];
  }
  return { ips: images / 10, rung: ladder.rung, last: steps.length - 1, sharp: steps[ladder.rung].fineness, changes };
}

test("pace: a fast machine follows its screen, and its image stays sharp", () => {
  for (const screen of [50, 60, 75, 90, 100, 120, 144, 165, 240]) {
    const { ips, rung } = play({ screen, work: () => 3 });
    assert.ok(Math.abs(ips - screen) < 1.5, `${screen} Hz: ${ips}`);
    assert.equal(rung, 0);
  }
});

test("pace: a limit never halves the pace of an unusual screen, nor costs any sharpness", () => {
  const expected = { 60: 60, 75: 75, 90: 90, 100: 50, 120: 60, 144: 72, 165: 55, 240: 60 };
  for (const [screen, wanted] of Object.entries(expected)) {
    const { ips, rung } = play({ screen: Number(screen), limit: 60, work: () => 3 });
    assert.ok(Math.abs(ips - wanted) < 1.5, `${screen} Hz: ${ips} instead of ${wanted}`);
    assert.equal(rung, 0);
  }
});

test("pace: a slow graphics card gets a lighter image, only as light as needed", () => {
  const { ips, sharp } = play({ screen: 60, best: 1.6, work: (pixels) => 11 * pixels });
  assert.ok(ips > 54, `${ips}`);
  assert.ok(sharp >= 1, `${sharp}`);
});

test("pace: when a lighter image does not help, it stays sharp", () => {
  const { sharp, changes } = play({ screen: 60, work: () => 25, seconds: 120 });
  assert.equal(sharp, 1);
  assert.ok(changes < 12, `${changes} changes`);
});

test("pace: what a passing slowdown took comes back", () => {
  const heavy = (pixels: number, second: number) => (second > 20 && second < 40 ? 26 : 9) * pixels;
  assert.equal(play({ screen: 60, work: heavy, seconds: 45 }).rung > 0, true);
  assert.equal(play({ screen: 60, work: heavy, seconds: 90 }).rung, 0);
});

test("pace: a hiccup now and then changes nothing", () => {
  const { rung, changes } = play({ screen: 75, work: (_, second) => (second % 5 < 0.02 ? 220 : 5) });
  assert.deepEqual([rung, changes], [0, 0]);
});

test("pace: a screen is measured in spite of late refreshes", () => {
  const gaps = Array.from({ length: 40 }, (_, k) => 1000 / 75 + (k % 9 === 0 ? 14 : (k % 3) - 1));
  assert.ok(Math.abs(rateOf(gaps) - 75) < 4);
});
