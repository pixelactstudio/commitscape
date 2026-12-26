import { describe, expect, test } from "vite-plus/test";
import { dotPaths } from "./dots";

const dot = (x: number, look: string, r = 3) => ({ x, y: 10, r, look });

describe("dotPaths", () => {
  test("draws dots of one look that are apart with one path", () => {
    expect(dotPaths([dot(10, "a"), dot(20, "b"), dot(30.04, "a")])).toEqual([
      { look: "a", d: "M10 10h0M30 10h0" },
      { look: "b", d: "M20 10h0" },
    ]);
  });

  test("keeps a dot over the ones it covers", () => {
    expect(dotPaths([dot(10, "a"), dot(12, "b"), dot(14, "a"), dot(40, "b")])).toEqual([
      { look: "a", d: "M10 10h0" },
      { look: "b", d: "M40 10h0" },
      { look: "b", d: "M12 10h0" },
      { look: "a", d: "M14 10h0" },
    ]);
  });

  test("needs few paths for many dots", () => {
    const many = Array.from({ length: 400 }, (_, i) => ({
      x: (i * 97) % 640,
      y: (i * 61) % 380,
      r: 3,
      look: `look ${i % 3}`,
    }));
    const paths = dotPaths(many);
    expect(paths.length).toBeLessThan(40);
    expect(paths.map((p) => p.d.split("M").length - 1).reduce((a, b) => a + b, 0)).toBe(400);
  });
});
