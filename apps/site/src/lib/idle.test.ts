import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { oncePainted } from "./idle";

let paint: () => void;
let paints: unknown[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  paints = [];
  paint = () => undefined;
  vi.stubGlobal(
    "PerformanceObserver",
    class {
      constructor(seen: () => void) {
        paint = seen;
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(performance, "getEntriesByType").mockImplementation(
    () => paints as PerformanceEntryList,
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const seen = (visibilityState: DocumentVisibilityState) =>
  vi.stubGlobal("document", { visibilityState });

test("work waits for the first paint, however late, and is done once", () => {
  seen("visible");
  const work = vi.fn();
  oncePainted(work);
  vi.advanceTimersByTime(500);
  expect(work).not.toHaveBeenCalled();
  paint();
  vi.advanceTimersByTime(1);
  expect(work).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(5000);
  expect(work).toHaveBeenCalledTimes(1);
});

test("work goes on at once on a painted page, and soon in a tab nobody sees", () => {
  seen("hidden");
  const work = vi.fn();
  oncePainted(work);
  vi.advanceTimersByTime(100);
  expect(work).toHaveBeenCalledTimes(1);
  paints = [{}];
  oncePainted(work);
  expect(work).toHaveBeenCalledTimes(2);
});

test("a page that is never painted is still taken over", () => {
  seen("visible");
  const work = vi.fn();
  oncePainted(work);
  vi.advanceTimersByTime(2000);
  expect(work).toHaveBeenCalledTimes(1);
});
