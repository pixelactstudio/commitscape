import { expect, test } from "vite-plus/test";
import { CURVE } from "./constants";
import { eased } from "./ease";

test("a curve starts at nothing, ends whole and never turns back", () => {
  for (const curve of Object.values(CURVE)) {
    const steps = Array.from({ length: 101 }, (_, i) => eased(curve, i / 100));
    expect(steps[0]).toBe(0);
    expect(steps[100]).toBe(1);
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThanOrEqual(steps[i - 1]!);
  }
});

test("a curve is where CSS puts it: a straight one is the time itself, a symmetrical one is half way at half time", () => {
  expect(eased([0, 0, 1, 1], 0.3)).toBeCloseTo(0.3, 5);
  expect(eased(CURVE.change, 0.5)).toBeCloseTo(0.5, 5);
  expect(eased([0.42, 0, 1, 1], 0.5)).toBeCloseTo(0.3154, 3);
});
