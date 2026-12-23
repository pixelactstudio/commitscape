import { expect, it } from "vite-plus/test";
import { coastOf } from "./coast";

it("measures how far the water is from the coast", () => {
  const c = coastOf([0], [0], 10);
  const at = (x: number, z: number) =>
    ((c.far[
      Math.floor((z - c.z) / (c.depth / c.rows)) * c.cols +
        Math.floor((x - c.x) / (c.width / c.cols))
    ] as number) *
      c.reach) /
    255;
  expect(at(0, 0)).toBe(0);
  expect(at(5, 0)).toBeGreaterThan(3.4);
  expect(at(5, 0)).toBeLessThan(4.7);
  expect(at(10, 10.5)).toBeCloseTo(10, 0);
});
