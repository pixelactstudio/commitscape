import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { painted } from "./painted";

let paints: unknown[] = [];
let paint = () => {};

beforeEach(() => {
  vi.useFakeTimers();
  paints = [];
  vi.spyOn(performance, "getEntriesByType").mockImplementation(
    () => paints as PerformanceEntryList,
  );
  vi.stubGlobal(
    "PerformanceObserver",
    class {
      constructor(told: () => void) {
        paint = told;
      }
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settled = async (promise: Promise<void>) => {
  const done = vi.fn();
  void promise.then(done);
  await vi.advanceTimersByTimeAsync(0);
  return done;
};

test("waits for the first paint", async () => {
  const done = await settled(painted());
  expect(done).not.toHaveBeenCalled();
  paint();
  await vi.advanceTimersByTimeAsync(0);
  expect(done).toHaveBeenCalledTimes(1);
});

test("does not wait on a painted page, nor for ever where nothing is painted", async () => {
  const late = await settled(painted());
  await vi.advanceTimersByTimeAsync(500);
  expect(late).toHaveBeenCalledTimes(1);
  paints = [{}];
  expect(await settled(painted())).toHaveBeenCalledTimes(1);
});
