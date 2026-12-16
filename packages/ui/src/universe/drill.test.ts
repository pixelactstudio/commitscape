import { describe, expect, it } from "vite-plus/test";
import { levelOf, levelsIn, trailOf, type Tree } from "./drill";

const tree: Tree = {
  count: 10,
  folders: {
    parent: Int32Array.from([-1, 0, 1, 1, 2, 0]),
    from: Int32Array.from([0, 0, 0, 5, 0, 8]),
    to: Int32Array.from([10, 8, 5, 8, 5, 9]),
  },
  fileFolder: Int32Array.from([4, 4, 4, 4, 4, 3, 3, 3, 5, 0]),
};

describe("levelOf", () => {
  it("opens the top folder from the whole map", () => {
    expect(levelOf(tree, 0, null)).toBe(1);
  });

  it("opens the next folder down inside the one open", () => {
    expect(levelOf(tree, 0, 1)).toBe(2);
  });

  it("skips a folder that holds everything its parent does and opens the file", () => {
    expect(levelOf(tree, 0, 2)).toBe(-1);
  });

  it("opens a lone file and a file at the top directly", () => {
    expect(levelOf(tree, 8, null)).toBe(-1);
    expect(levelOf(tree, 9, null)).toBe(-1);
  });

  it("opens the sibling folder of a file outside the one open", () => {
    expect(levelOf(tree, 5, 2)).toBe(3);
  });
});

describe("trailOf and levelsIn", () => {
  it("lists the folders down to the open one", () => {
    expect(trailOf(tree, null)).toEqual([]);
    expect(trailOf(tree, 2)).toEqual([1, 2]);
    expect(trailOf(tree, 4)).toEqual([1, 2, 4]);
  });

  it("lists the folders one level down, biggest first", () => {
    expect(levelsIn(tree, null)).toEqual([1]);
    expect(levelsIn(tree, 1)).toEqual([2, 3]);
    expect(levelsIn(tree, 2)).toEqual([]);
  });
});
