import { describe, expect, it } from "vite-plus/test";
import { heatCap, heatFill } from "./chart";

describe("heatCap", () => {
  it("keeps ordinary days bright when one day is an outlier", () => {
    const days = [...Array.from({ length: 60 }, (_, i) => 8 + (i % 6)), 500, 0, 0];
    const cap = heatCap(days);
    expect(cap).toBeLessThan(20);
    expect(heatFill(10, cap)).not.toBe("var(--heat-1)");
    expect(heatFill(500, cap)).toBe("var(--heat-5)");
  });

  it("is 1 when nothing happened", () => {
    expect(heatCap([0, 0])).toBe(1);
  });
});
