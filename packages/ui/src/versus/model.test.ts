import { expect, test } from "vite-plus/test";
import { periodsOf, quartersOf, streakSpan, weekdays } from "./model";

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;

test("months cover the range, cut to it, the first and January with their year", () => {
  const p = periodsOf(day("2025-12-10"), day("2026-02-03"), "month");
  expect(p.map((x) => x.label)).toEqual(["Dec 2025", "Jan 2026", "Feb"]);
  expect(p[0]?.from).toBe(day("2025-12-10"));
  expect(p[0]?.to).toBe(day("2025-12-31"));
  expect(p[2]?.to).toBe(day("2026-02-03"));
});

test("weeks start on Monday and are cut to the range", () => {
  const p = periodsOf(day("2026-11-12"), day("2026-11-24"), "week");
  expect(p.map((x) => x.label)).toEqual(["9 Nov", "16 Nov", "23 Nov"]);
  expect(p[0]?.from).toBe(day("2026-11-12"));
});

test("four equal parts of a year are named by their months", () => {
  const q = quartersOf(day("2025-12-11"), day("2026-12-10"));
  expect(q).toHaveLength(4);
  expect(q[0]?.label).toBe("Dec–Mar");
  expect(q[3]?.to).toBe(day("2026-12-10"));
});

test("the longest streak, the latest of two as long, and none without work", () => {
  expect(streakSpan({ firstDay: 100, days: [1, 1, 0, 2, 3, 0, 1] })).toEqual({
    from: 103,
    to: 104,
  });
  expect(streakSpan({ firstDay: 0, days: [0, 0] })).toBeNull();
});

test("active days by weekday, Monday first", () => {
  expect(weekdays({ firstDay: day("2026-11-16"), days: [1, 0, 2, 0, 0, 0, 5, 1] })).toEqual([
    2, 0, 1, 0, 0, 0, 1,
  ]);
});
