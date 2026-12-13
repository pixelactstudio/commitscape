import { expect, test } from "vite-plus/test";
import type { CoupledRow, MapBlock } from "@commitscape/data";
import {
  arcLayout,
  arcsOf,
  areasOf,
  churnTicks,
  leaveScale,
  lineTicks,
  placeLabels,
  rowHeights,
  rowsOf,
} from "./model";

const block = (path: string, lines: number, inside: MapBlock[] = [], file = false): MapBlock => ({
  name: path,
  path,
  file,
  role: null,
  lines,
  files: 1,
  complexity: 0,
  hotspots: 0,
  churn: 0,
  last_touched: 0,
  owner: null,
  owner_state: null,
  inside,
});

const pair = (first: string, second: string, degree: number): CoupledRow => ({
  first,
  second,
  first_role: "code",
  second_role: "code",
  cross_folder: false,
  kind: "pair",
  together: 6,
  degree,
  strength: "strong",
  first_given_second: 0.5,
  second_given_first: 0.5,
});

test("a folder holding most of the code is opened into the folders inside it", () => {
  const src = block("src/", 900, [
    block("src/a/", 500),
    block("src/b/", 300),
    block("src/x.ts", 100, [], true),
  ]);
  const areas = areasOf([src, block("docs/", 100), block("README.md", 50, [], true)]);
  expect(areas.map((a) => a.path)).toEqual(["src/a/", "src/b/", "docs/"]);
});

test("Areas go three, then five, then the rest on a row", () => {
  expect(rowsOf(2)).toEqual([2]);
  expect(rowsOf(6)).toEqual([3, 3]);
  expect(rowsOf(12)).toEqual([3, 5, 4]);
});

test("a row is never lower than it can be read, and the rows fill the height", () => {
  const h = rowHeights([900, 90, 10], 400, 72, 4);
  expect(Math.min(...h)).toBeGreaterThanOrEqual(71.9);
  expect(h.reduce((n, v) => n + v, 0)).toBeCloseTo(392);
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

test("a folder of one file takes the room its name needs, so names never run into each other", () => {
  const { spans, files } = arcLayout(
    [
      { key: "src/vanilla/", label: "src / vanilla", files: ["src/vanilla/a.ts"] },
      { key: "tests/", label: "tests", files: ["tests/a.ts", "tests/b.ts"] },
    ],
    1000,
  );
  const [a, b] = spans;
  expect(b && a && b.x0 - a.x1).toBeGreaterThanOrEqual(("src / vanilla".length * 7) / 2);
  expect(files.map((f) => f.path)).toEqual(["src/vanilla/a.ts", "tests/a.ts", "tests/b.ts"]);
});

test("ticks keep apart and stay under the top", () => {
  expect(churnTicks(60, 220)).toEqual([1, 5, 10, 20, 40, 60]);
  expect(lineTicks(10, 3000)).toEqual([10, 25, 50, 100, 250, 500, 1000, 2500]);
});

test("a label that would cover another moves to the left, then is left out", () => {
  const bounds = { x: 0, y: 0, w: 400, h: 200 };
  expect(
    placeLabels(
      [
        { x: 100, y: 50, r: 4, w: 60 },
        { x: 110, y: 52, r: 4, w: 60 },
        { x: 105, y: 51, r: 4, w: 60 },
      ],
      bounds,
    ),
  ).toEqual(["right", "left", null]);
});

test("the leaving scale covers today and the largest after, ten points at least", () => {
  expect(leaveScale(0.29, [0.43, 0.3])).toEqual([0.25, 0.45]);
  expect(leaveScale(0.5, [0.51])).toEqual([0.5, 0.6]);
});
