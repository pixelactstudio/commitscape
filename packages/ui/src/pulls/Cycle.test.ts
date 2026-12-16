import { expect, test } from "vite-plus/test";
import { cycleBars } from "./Cycle";

test("each month stacks its stages' medians in hours, a stage without data as nothing", () => {
  const bars = cycleBars({
    from: Date.UTC(2025, 11, 1) / 1000,
    merged: [2, 0],
    medians: {
      coding: [7200, null],
      pickup: [3600, null],
      review: [null, null],
      merge: [1800, null],
    },
  });
  expect(bars.map((b) => [b.at, b.value])).toEqual([
    [Date.UTC(2025, 11, 1) / 1000, 3.5],
    [Date.UTC(2026, 0, 1) / 1000, 0],
  ]);
  expect(bars[0]?.parts.map((p) => p.value)).toEqual([2, 1, 0, 0.5]);
});
