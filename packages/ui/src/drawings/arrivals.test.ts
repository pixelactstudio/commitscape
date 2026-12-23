import { describe, expect, test } from "vite-plus/test";
import { layoutArrivals } from "./arrivalsLayout";

describe("layoutArrivals", () => {
  test("names a year where the whole label fits inside its layer, not at a spike", () => {
    const months = Array.from({ length: 60 }, (_, i) => (i === 5 ? 90 : i > 30 ? 20 : 0));
    const { labels, x } = layoutArrivals(
      [{ year: 2020, came: 90, here: 20, months }],
      "2020-01-01",
      { width: 300, height: 200, tableWidth: 0 },
    );
    expect(labels).toHaveLength(1);
    expect(labels[0]!.x).toBeGreaterThan(x(31));
  });
});
