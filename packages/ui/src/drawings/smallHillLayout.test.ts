import { expect, test } from "vite-plus/test";
import { rests } from "./math";
import { layoutSmallHill } from "./smallHillLayout";

const options = { width: 300, height: 44, max: 20 };

test("a dotted line joins the stretches of work and stops at the first and the last", () => {
  const days = [
    ...Array<number>(60).fill(0),
    ...Array<number>(20).fill(3),
    ...Array<number>(100).fill(0),
    ...Array<number>(20).fill(4),
    ...Array<number>(60).fill(0),
  ];
  const layout = layoutSmallHill(days, options);
  const runs = layout.quiet.match(/M[\d.]+ [\d.]+H[\d.]+/g) ?? [];
  expect(runs).toHaveLength(1);
  const [from, base, to] = /M([\d.]+) ([\d.]+)H([\d.]+)/
    .exec(layout.quiet)!
    .slice(1)
    .map(Number) as [number, number, number];
  expect(base).toBe(layout.base);
  expect(from).toBeGreaterThan((60 / 259) * 300);
  expect(to).toBeLessThan((160 / 259) * 300 + 40);
  expect(to).toBeGreaterThan(from + 60);
});

test("one stretch and nothing at all have no dotted line", () => {
  expect(layoutSmallHill([0, 0, 5, 6, 7, 0, 0], options).quiet).toBe("");
  expect(layoutSmallHill(Array<number>(40).fill(0), options).quiet).toBe("");
});

test("the dotted line goes from the end of one hill to the start of the next, on the base", () => {
  const values = [0, 1, 2, 0, 0, 0, 3, 1, 0];
  const points = values.map((_, i) => [i * 10, 40 - values[i]!] as const);
  expect(rests(values, points, 40)).toBe("M20 40H60");
  expect(rests([0, 0, 0], points.slice(0, 3), 40)).toBe("");
  expect(rests([1, 0, 1], points.slice(0, 3), 40)).toBe("M0 40H20");
});
