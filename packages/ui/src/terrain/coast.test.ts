import { expect, it } from "vite-plus/test";
import { coastOf } from "./coast";

const farAt = (c: ReturnType<typeof coastOf>, x: number, z: number) =>
  ((c.far[
    Math.floor((z - c.z) / (c.depth / c.rows)) * c.cols +
      Math.floor((x - c.x) / (c.width / c.cols))
  ] as number) *
    c.reach) /
  255;

it("measures how far the water is from the coast", () => {
  const c = coastOf([0], [0], 10);
  const at = (x: number, z: number) => farAt(c, x, z);
  expect(at(0, 0)).toBe(0);
  expect(at(5, 0)).toBeGreaterThan(3.4);
  expect(at(5, 0)).toBeLessThan(4.7);
  expect(at(10, 10.5)).toBeCloseTo(10, 0);
});

it("draws the coast only around the files that stand, in a picture of the same size", () => {
  const all = coastOf([0, 30], [0, 0], 10);
  const one = coastOf([0, 30], [0, 0], 10, (i) => i === 0);
  expect([one.cols, one.rows, one.x, one.width]).toEqual([all.cols, all.rows, all.x, all.width]);
  expect(farAt(all, 30, 0)).toBe(0);
  expect(farAt(one, 30, 0)).toBeCloseTo(10, 0);
  expect(farAt(one, 0, 0)).toBe(0);
});
