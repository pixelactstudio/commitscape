import { describe, expect, it } from "vite-plus/test";
import { outline, placed } from "./names";

const stage = { width: 400, height: 300 };

describe("names on the land", () => {
  it("gives the weightier name the spot and moves or leaves out the other", () => {
    const spots = [[200, 100]] as const;
    const wanted = [
      { key: 1, width: 80, height: 20, weight: 1, spots: [...spots, [200, 160] as const] },
      { key: 2, width: 80, height: 20, weight: 9, spots },
      { key: 3, width: 80, height: 20, weight: 0, spots },
    ];
    const at = placed(wanted, stage, []);
    expect(at.get(2)).toEqual([160, 100]);
    expect(at.get(1)).toEqual([160, 160]);
    expect(at.has(3)).toBe(false);
  });

  it("keeps off the edge and off what is taken", () => {
    const name = { key: 1, width: 80, height: 20, weight: 1, spots: [[10, 100]] as const };
    expect(placed([name], stage, []).size).toBe(0);
    const free = { ...name, spots: [[200, 100]] as const };
    expect(placed([free], stage, [[150, 90, 250, 130]]).size).toBe(0);
  });

  it("goes round the outer points only", () => {
    const hull = outline([
      [0, 0],
      [4, 0],
      [4, 4],
      [0, 4],
      [2, 2],
      [2, 0],
    ]);
    expect(hull).toHaveLength(4);
    expect(hull).not.toContainEqual([2, 2]);
  });
});
