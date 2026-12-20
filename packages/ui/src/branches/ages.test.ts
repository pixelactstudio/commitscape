import { expect, test } from "vite-plus/test";
import { AGES, BANDS, ageColumn, median } from "./ages";

test("a branch falls in the column of the days since its last commit", () => {
  expect(ageColumn(0.2)).toBe(0);
  expect(ageColumn(2)).toBe(1);
  expect(ageColumn(30)).toBe(4);
  expect(ageColumn(31)).toBe(5);
  expect(ageColumn(91)).toBe(7);
  expect(ageColumn(5000)).toBe(AGES.length - 1);
});

test("the bands cover every column once, in order", () => {
  const covered = BANDS.flatMap((b) =>
    Array.from({ length: b.to - b.from + 1 }, (_, i) => b.from + i),
  );
  expect(covered).toEqual(AGES.map((_, i) => i));
});

test("the median is the middle value", () => {
  expect(median([5, 1, 3])).toBe(3);
  expect(median([1, 2, 3, 4])).toBe(2.5);
  expect(median([])).toBeNull();
});
