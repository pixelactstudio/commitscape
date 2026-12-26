import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { oncePainted } from "./idle";

let frames: (() => void)[] = [];
let paints: unknown[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  frames = [];
  paints = [];
  vi.stubGlobal("requestAnimationFrame", (frame: () => void) => frames.push(frame));
  vi.spyOn(performance, "getEntriesByType").mockImplementation(
    () => paints as PerformanceEntryList,
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("work waits for the first paint, and is done once", () => {
  const work = vi.fn();
  oncePainted(work);
  expect(work).not.toHaveBeenCalled();
  frames[0]!();
  vi.advanceTimersByTime(1);
  expect(work).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1000);
  expect(work).toHaveBeenCalledTimes(1);
});

test("work goes on at once on a painted page, and in time where nothing is painted", () => {
  const work = vi.fn();
  oncePainted(work);
  vi.advanceTimersByTime(100);
  expect(work).toHaveBeenCalledTimes(1);
  paints = [{}];
  oncePainted(work);
  expect(work).toHaveBeenCalledTimes(2);
});
