import { expect, test } from "vite-plus/test";
import {
  DAY_STEP,
  firstOf,
  flatten,
  moreWords,
  shownOf,
  SPINE_DAYS,
  spineEnd,
  spineShown,
  type DayOf,
} from "./list";

const rows = (day: number, n: number) =>
  Array.from({ length: n }, (_, i) => ({ sha: `${day}-${i}` }));

const day = (d: number, n: number, over: Partial<DayOf<{ sha: string }>> = {}) => ({
  day: d,
  count: n,
  rows: rows(d, n),
  cut: false,
  ...over,
});

const none = { shut: new Set<number>(), opened: new Map<number, number>(), selected: null };

test("a short day shows whole, a long one a few, and a day of hundreds fewer", () => {
  expect(firstOf(1)).toBe(1);
  expect(firstOf(6)).toBe(6);
  expect(firstOf(7)).toBe(5);
  expect(firstOf(99)).toBe(5);
  expect(firstOf(100)).toBe(3);
  expect(firstOf(264)).toBe(3);
});

test("a day opens in steps and always as far as the picked commit", () => {
  expect(shownOf(264, 0, -1)).toBe(3);
  expect(shownOf(264, DAY_STEP, -1)).toBe(43);
  expect(shownOf(264, 0, 50)).toBe(51);
  expect(shownOf(10, 5000, -1)).toBe(10);
});

test("the button that opens more says how many are left", () => {
  expect(moreWords(259, 40)).toBe("Show 40 of 259 more");
  expect(moreWords(45, 40)).toBe("Show the other 45");
  expect(moreWords(12, 12)).toBe("Show the other 12");
});

test("each day is its heading, its first commits and a button for the rest", () => {
  const flat = flatten([day(10, 2), day(9, 264)], none);
  expect(flat.map((f) => f.kind)).toEqual([
    "day",
    "row",
    "row",
    "day",
    "row",
    "row",
    "row",
    "more",
  ]);
  const more = flat.at(-1);
  expect(more).toMatchObject({ kind: "more", day: 9, left: 261, step: DAY_STEP });
});

test("a folded day is only its heading", () => {
  const flat = flatten([day(10, 2), day(9, 3)], { ...none, shut: new Set([10]) });
  expect(flat.map((f) => f.kind)).toEqual(["day", "day", "row", "row", "row"]);
});

test("a day that is not read to its end counts the commits it holds, not the ones loaded", () => {
  const flat = flatten([day(9, 40, { count: 300, rows: rows(9, 40), cut: true })], none);
  expect(flat.at(-1)).toMatchObject({ kind: "more", left: 297 });
});

test("the picked commit is always shown, however far down its day", () => {
  const flat = flatten([day(9, 120)], { ...none, selected: "9-60" });
  const shown = flat.filter((f) => f.kind === "row");
  expect(shown).toHaveLength(61);
  expect(flat.at(-1)).toMatchObject({ kind: "more", left: 59 });
});

test("a day opened in steps shows each step and keeps what is left", () => {
  const flat = flatten([day(9, 120)], { ...none, opened: new Map([[9, DAY_STEP]]) });
  expect(flat.filter((f) => f.kind === "row")).toHaveLength(43);
  expect(flat.at(-1)).toMatchObject({ kind: "more", left: 77, step: DAY_STEP });
});

test("the strip stays while the list is inside its year and moves when the list leaves it", () => {
  const args = { newest: 5000, first: 0, end: 5000 };
  expect(spineEnd({ ...args, top: null })).toBe(5000);
  expect(spineEnd({ ...args, top: 4900 })).toBe(5000);
  const moved = spineEnd({ ...args, top: 4000 });
  expect(moved).toBeLessThan(5000);
  expect(moved - SPINE_DAYS + 1).toBeLessThanOrEqual(4000);
  expect(moved).toBeGreaterThanOrEqual(4000);
  expect(spineEnd({ ...args, end: moved, top: moved - 100 })).toBe(moved);
  expect(spineEnd({ newest: 5000, first: 0, end: moved, top: 4990 })).toBe(5000);
});

test("the strip never leaves the history and fits a short one", () => {
  expect(spineEnd({ newest: 100, first: 0, top: 50, end: null })).toBe(100);
  expect(spineEnd({ newest: 2000, first: 1000, top: 1001, end: 2000 })).toBe(1000 + SPINE_DAYS - 1);
  expect(spineEnd({ newest: 2000, first: 1000, top: 1999, end: 1500 })).toBe(2000);
});

test("the part of the strip the list shows is clipped to the year", () => {
  expect(spineShown([110, 100], 90, 364)).toEqual([10, 20]);
  expect(spineShown([10, 5], 90, 364)).toBeNull();
  expect(spineShown([500, 470], 90, 364)).toBeNull();
  expect(spineShown([460, 440], 90, 364)).toEqual([350, 363]);
  expect(spineShown(null, 90, 364)).toBeNull();
});
