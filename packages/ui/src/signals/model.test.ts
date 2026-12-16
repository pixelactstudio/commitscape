import { expect, test } from "vite-plus/test";
import { countAt, missing, monthly } from "./model";

const at = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 1000;

test("a count between two readings is drawn straight between them", () => {
  const points = [
    { at: 100, count: 1 },
    { at: 200, count: 101 },
  ];
  expect(countAt(points, 50)).toBe(0);
  expect(countAt(points, 100)).toBe(1);
  expect(countAt(points, 150)).toBe(51);
  expect(countAt(points, 300)).toBe(101);
});

test("a rising count is read at the end of each month up to today", () => {
  const points = [
    { at: at("2026-01-10"), count: 1 },
    { at: at("2026-03-10"), count: 3 },
    { at: at("2026-04-02"), count: 10 },
  ];
  const months = monthly(points, at("2026-04-02"));
  expect(months.map((m) => new Date(m.start * 1000).toISOString().slice(0, 7))).toEqual([
    "2026-01",
    "2026-02",
    "2026-03",
    "2026-04",
  ]);
  expect(months.at(-1)?.count).toBe(10);
  expect(months[0]?.count).toBe(2);
  expect(monthly([], 0)).toEqual([]);
});

test("a part not read says why", () => {
  const signals = {
    read_at: 1,
    scorecard: null,
    community: null,
    dependents: [],
    stars: null,
    forks: null,
    unavailable: [{ part: "scorecard" as const, reason: "Not scored" }],
  };
  expect(missing(signals, "scorecard")).toBe("Not scored");
  expect(missing(signals, "stars")).toBeNull();
});
