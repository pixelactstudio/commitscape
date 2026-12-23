import { expect, test } from "vite-plus/test";
import { longestStreakOf, ringsOf } from "./person-days";

const DAY = 86_400;
const day = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 1000 / DAY;

const calendar = (from: number, to: number, on: number[]) => ({
  firstDay: from,
  days: Array.from({ length: to - from + 1 }, (_, i) => (on.includes(from + i) ? 2 : 0)),
});

test("a ring is the twelve months up to the last day, the ones before it whole years back, and every day is in one of them", () => {
  const c = calendar(day(2024, 11, 5), day(2026, 12, 23), [
    day(2024, 11, 5),
    day(2025, 12, 23),
    day(2025, 12, 24),
    day(2026, 12, 23),
  ]);
  const rings = ringsOf(c);
  expect(rings.map((r) => r.total)).toEqual([4, 2, 2]);
  expect(rings[0]).toMatchObject({
    from: day(2025, 12, 24) * DAY,
    to: day(2026, 12, 24) * DAY - 1,
  });
  expect(rings[0]?.months).toHaveLength(12);
  expect(rings[0]?.months[0]).toEqual({ start: day(2025, 12, 24) * DAY, total: 2 });
  expect(rings[0]?.months[11]?.total).toBe(2);
  expect(rings.reduce((n, r) => n + r.total, 0)).toBe(c.days.reduce((a, b) => a + b, 0));
  expect(ringsOf({ firstDay: 0, days: [] })).toEqual([]);
});

test("the end of a short month does not lose a day between two months of a ring", () => {
  const from = day(2025, 1, 1);
  const to = day(2026, 3, 30);
  const c = { firstDay: from, days: new Array<number>(to - from + 1).fill(1) };
  const [ring] = ringsOf(c);
  expect(ring?.total).toBe(365);
  expect(ring?.months.reduce((n, m) => n + m.total, 0)).toBe(365);
});

test("the longest streak says when it began and ended, the latest of two as long", () => {
  const from = day(2026, 1, 1);
  const c = calendar(from, from + 9, [from, from + 1, from + 4, from + 5, from + 7]);
  expect(longestStreakOf(c)).toEqual({ days: 2, from: (from + 4) * DAY, to: (from + 5) * DAY });
  expect(longestStreakOf(calendar(from, from + 2, []))).toBeNull();
});
