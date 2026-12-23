import { describe, expect, it } from "vite-plus/test";
import { bordersOf, centreOf, clearBetween, EMPTY, gridOf, hitOf, SQRT3 } from "./grid";

const spots: [number, number][] = [];
for (let row = -4; row <= 4; row++)
  for (let col = -4; col <= 4; col++) spots.push([(col + (row & 1) / 2) * SQRT3, row * 1.5]);
const x = spots.map((s) => s[0]);
const z = spots.map((s) => s[1]);
const middle = spots.findIndex(([a, b]) => a === 0 && b === 0);

describe("the grid of the land", () => {
  it("finds every file at its own centre and nothing beyond the coast", () => {
    const g = gridOf(x, z);
    expect(g.cellOf.length).toBe(spots.length);
    spots.forEach((_, i) => expect(g.rankAt[g.cellOf[i] as number]).toBe(i));
    expect(new Set(g.cellOf).size).toBe(spots.length);
  });

  it("knows the hexagon a point falls in", () => {
    for (const [a, b] of spots) {
      const [cx, cz] = centreOf(a + 0.5, b - 0.4);
      expect(cx).toBeCloseTo(a);
      expect(cz).toBeCloseTo(b);
    }
  });

  it("marks the sides that look at another region", () => {
    const g = gridOf(x, z);
    const region = spots.map(([a]) => (a > 0.1 ? 1 : 0));
    const bits = bordersOf(g, x, z, region)[middle] as number;
    expect(bits & 1).toBe(1);
    expect(bits & 8).toBe(0);
  });

  it("meets the tall file in front before the one behind it", () => {
    const g = gridOf(x, z);
    const height = Float32Array.from(spots, () => 0.5);
    const straight = hitOf(g, height, 0.5, [0, 40, 0], [0, -1, 0]);
    expect(straight).toBe(middle);
    height[middle] = 6;
    expect(hitOf(g, height, 6, [0, 7, 12], [0, -0.5, -1])).toBe(middle);
    expect(hitOf(g, height, 6, [0, 7, 60], [0, 0.5, -1])).toBe(-1);
    height.fill(EMPTY);
    expect(hitOf(g, height, 1, [0, 40, 0], [0, -1, 0])).toBe(-1);
  });

  it("sees whether something stands between two points", () => {
    const g = gridOf(x, z);
    const height = Float32Array.from(spots, () => 0.5);
    expect(clearBetween(g, height, 0.5, [0, 0.6, -6], [0, 3, 12])).toBe(true);
    height[middle] = 6;
    expect(clearBetween(g, height, 6, [0, 0.6, -6], [0, 3, 12])).toBe(false);
  });
});
