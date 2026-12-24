import { expect, test } from "vite-plus/test";
import { dayStep, yearFiles, yearIslands, type YearRepo } from "./year-islands";

const repo = (name: string, per: number, days = 10): YearRepo => ({
  name,
  days: Array.from({ length: 364 }, (_, i) => (i < days ? per : 0)),
});

test("a year with nothing has no island", () => {
  expect(yearIslands([repo("a", 0)])).toEqual([]);
  expect(yearFiles([]).files).toEqual([]);
});

test("past twelve repositories the rest share one island", () => {
  const islands = yearIslands(Array.from({ length: 223 }, (_, i) => repo(`r${i}`, 223 - i)));
  expect(islands).toHaveLength(12);
  expect(islands[11]!.name).toBe("212 more");
  expect(islands[0]!.name).toBe("r0");
});

test("a column a day somebody worked, the fullest first", () => {
  const { files, tallest } = yearFiles(
    yearIslands([{ name: "a", days: [0, 3, 0, 9] }, repo("b", 1, 2)]),
  );
  expect(files.map((f) => [f.folder, f.day, f.lines])).toEqual([
    ["a", 1, 3],
    ["a", 3, 9],
    ["b", 0, 1],
    ["b", 1, 1],
  ]);
  expect(tallest).toBe(9);
  expect(files[1]!.born).toBeLessThan(files[0]!.born!);
  expect(files[0]!.born).toBeLessThan(files[2]!.born!);
});

test("the ramp goes with the share of the fullest day", () => {
  expect([1, 9, 20, 40, 60, 100].map((v) => dayStep(v, 100))).toEqual([3, 4, 5, 6, 7, 7]);
});
