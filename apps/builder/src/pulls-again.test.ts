import { expect, test } from "vite-plus/test";
import { MOST_PAUSE_SECONDS, runAgain, STALLED_RUNS } from "./pulls-again";

const run = (over: Partial<Parameters<typeof runAgain>[0]> = {}) =>
  runAgain({ attempt: 0, progress: false, wait: null, base: 60, ...over });

test("a run that kept something goes again after the usual pause, or after what GitHub asked for if longer", () => {
  expect(run({ progress: true })).toEqual({ attempt: 0, after: 60 });
  expect(run({ progress: true, wait: 900 })).toEqual({ attempt: 0, after: 900 });
  expect(run({ progress: true, wait: 10 })).toEqual({ attempt: 0, after: 60 });
});

test("runs that keep nothing wait twice as long each time, and stop after five", () => {
  const pauses: number[] = [];
  let attempt = 0;
  for (;;) {
    const next = run({ attempt });
    if (!next) break;
    pauses.push(next.after);
    attempt = next.attempt;
  }
  expect(pauses).toEqual([120, 240, 480, 960]);
  expect(attempt).toBe(STALLED_RUNS - 1);
  expect(run({ attempt: STALLED_RUNS - 1 })).toBeNull();
});

test("a run that keeps something starts the count again", () => {
  expect(run({ attempt: 3, progress: true })).toEqual({ attempt: 0, after: 60 });
});

test("no pause is longer than an hour, and a long one GitHub asked for stays within it", () => {
  expect(run({ attempt: 3, base: 600 })?.after).toBe(MOST_PAUSE_SECONDS);
  expect(run({ progress: true, wait: 90_000 })?.after).toBe(MOST_PAUSE_SECONDS);
});
