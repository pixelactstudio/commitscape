import { expect, test } from "vite-plus/test";
import type { CoupledRow } from "@commitscape/data";
import {
  arcsOf,
  churnTicks,
  churnTop,
  commitsOf,
  lineTicks,
  networkOf,
  pairKind,
  squarify,
} from "./model";

const pair = (first: string, second: string, degree: number): CoupledRow => ({
  first,
  second,
  first_role: "code",
  second_role: "code",
  cross_folder: false,
  kind: "pair",
  together: 6,
  first_commits: 12,
  second_commits: 12,
  degree,
  strength: "strong",
  first_given_second: 0.5,
  second_given_first: 0.5,
});

test("a treemap fills its box with areas in proportion to the values", () => {
  const cells = squarify([60, 30, 10], (v) => v, { x: 0, y: 0, w: 200, h: 100 });
  expect(cells.map((c) => c.item)).toEqual([60, 30, 10]);
  expect(cells.map((c) => Math.round(c.w * c.h))).toEqual([12000, 6000, 2000]);
  for (const c of cells) {
    expect(c.x + c.w).toBeLessThanOrEqual(200.001);
    expect(c.y + c.h).toBeLessThanOrEqual(100.001);
  }
});

test("a treemap leaves out what has no value", () => {
  expect(squarify([0, 5], (v) => v, { x: 0, y: 0, w: 10, h: 10 }).map((c) => c.item)).toEqual([5]);
});

test("arcs group their files by folder, the fullest folder first", () => {
  const { groups, arcs } = arcsOf([pair("a/x.ts", "a/y.ts", 0.6), pair("a/x.ts", "b/z.ts", 0.4)]);
  expect(groups.map((g) => [g.label, g.files.length])).toEqual([
    ["a", 2],
    ["b", 1],
  ]);
  expect(arcs.map((a) => a.across)).toEqual([false, true]);
});

test("two folders of one name are told apart by their parent", () => {
  const { groups } = arcsOf([pair("x/src/a.ts", "y/src/b.ts", 0.6)]);
  expect(groups.map((g) => g.label).sort()).toEqual(["x / src", "y / src"]);
});

test("the network splits folders between two columns of about as many rows", () => {
  const { rows, height } = networkOf(
    [
      { key: "a/", label: "a", files: ["a/1", "a/2", "a/3"] },
      { key: "b/", label: "b", files: ["b/1"] },
      { key: "c/", label: "c", files: ["c/1"] },
    ],
    20,
    10,
  );
  expect(rows.filter((r) => !r.file).map((r) => [r.label, r.side])).toEqual([
    ["a", 0],
    ["b", 1],
    ["c", 1],
  ]);
  expect(height).toBe(90);
});

test("a pair is a test and its source, one folder or across folders", () => {
  expect(pairKind({ ...pair("a/x.ts", "a/x.test.ts", 0.5), kind: "test_with_source" })).toBe(
    "test",
  );
  expect(pairKind({ ...pair("a/x.ts", "b/y.ts", 0.5), cross_folder: true })).toBe("across");
  expect(pairKind(pair("a/x.ts", "a/y.ts", 0.5))).toBe("folder");
});

test("a file's commits are read back from a pair it is in", () => {
  expect(
    commitsOf("a/x.ts", [{ ...pair("a/x.ts", "a/y.ts", 0.5), second_given_first: 0.25 }]),
  ).toBe(24);
  expect(commitsOf("a/z.ts", [pair("a/x.ts", "a/y.ts", 0.5)])).toBeNull();
});

test("ticks keep apart and stay under the top", () => {
  expect(churnTicks(80, 220)).toEqual([1, 5, 10, 20, 40, 80]);
  expect(churnTop(61)).toBe(80);
  expect(churnTop(14)).toBe(20);
  expect(lineTicks(10, 3000)).toEqual([10, 25, 50, 100, 250, 500, 1000, 2500]);
});

test("a folder's label goes as deep as it takes to tell it from the others", () => {
  const { groups } = arcsOf([
    pair("p/one/src/server/a.js", "p/two/src/server/a.js", 0.6),
    pair("p/one/src/server/a.js", "q/lib/b.js", 0.4),
  ]);
  expect(groups.map((g) => g.label).sort()).toEqual([
    "lib",
    "one / src / server",
    "two / src / server",
  ]);
});
