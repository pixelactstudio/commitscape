import { describe, expect, test } from "vite-plus/test";
import { layoutHotspots } from "./hotspotsLayout";

describe("layoutHotspots", () => {
  test("begins both axes under the smallest file drawn", () => {
    const file = (id: string, commits: number, lines: number) =>
      ({ id, name: id, commits, lines, state: "Active" }) as const;
    const { dots, plot, ticksX } = layoutHotspots(
      [file("a", 1, 40), file("b", 4, 200), file("c", 30, 6000)],
      { width: 600, height: 400 },
    );
    const at = (id: string) => dots.find((d) => d.file.id === id)!;
    expect(at("a").x).toBeGreaterThan(plot.x);
    expect(at("b").x).toBeGreaterThan(at("a").x + 50);
    expect(at("a").y).toBeLessThan(plot.y + plot.height);
    expect(at("b").y).toBeLessThan(at("a").y - 30);
    expect(ticksX[0]!.v).toBe(1);
  });
});
