import { describe, expect, it } from "vite-plus/test";
import { examplesOf, heightOf, partOf, riseOf, scaleOf } from "./tall";

const ordinary = Array.from({ length: 1000 }, (_, i) => 5 + ((i * 37) % 400));

describe("how tall a column is", () => {
  it("keeps the order of the lines and never leaves one to eight", () => {
    const scale = scaleOf([...ordinary, 2000, 170_000]);
    const rise = riseOf(3000);
    const heights = [0, 1, 10, 60, 200, 900, 2000, 9000, 170_000].map((l) =>
      heightOf(l, scale, rise),
    );
    expect([...heights].sort((a, b) => a - b)).toEqual(heights);
    expect(new Set(heights).size).toBe(heights.length);
    expect(heights.at(-1)! / heights[0]!).toBeCloseTo(8);
  });

  it("shows ordinary files apart beside a very long one", () => {
    const scale = scaleOf([...ordinary, 170_000]);
    expect(partOf(200, scale) - partOf(60, scale)).toBeGreaterThan(0.2);
  });

  it("keeps a small land low and explains itself in round numbers", () => {
    expect(riseOf(20)).toBeLessThan(riseOf(3000));
    expect(examplesOf({ top: 2204, most: 29_504 })).toEqual([20, 200, 2000]);
    expect(examplesOf({ top: 60, most: 60 })[2]).toBe(50);
  });
});
