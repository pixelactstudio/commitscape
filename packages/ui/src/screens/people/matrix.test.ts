import { expect, test } from "vite-plus/test";
import { matrixOf, OTHERS, strength } from "./matrix";

test("six readers are named and the rest are others, self reading left empty", () => {
  const people = Array.from({ length: 8 }, (_, i) => ({
    login: `p${i}`,
    opened: 1,
    merged: 1,
    reviewed: 80 - i * 10,
  }));
  const m = matrixOf({
    people,
    pairs: [
      { reviewer: "p0", author: "p1", pulls: 9 },
      { reviewer: "p6", author: "p7", pulls: 4 },
      { reviewer: "p7", author: "p0", pulls: 2 },
    ],
  });
  expect(m.who).toEqual(["p0", "p1", "p2", "p3", "p4", "p5", OTHERS]);
  expect(m.cells[0]?.[0]).toBeNull();
  expect(m.cells[0]?.[1]).toBe(9);
  expect(m.cells[6]?.[6]).toBe(28);
  expect(m.cells[6]?.[0]).toBe(2);
  expect(m.totals[6]).toBe(30);
  expect(m.cells[0]?.[6]).toBe(71);
  expect(m.totals[0]).toBe(80);
  expect([m.most, m.all]).toEqual([71, 360]);
  expect([strength(9, 9), strength(3, 9), strength(1, 9), strength(0, 9)]).toEqual([
    "bg-data-amount-3",
    "bg-data-amount-2",
    "bg-data-amount-1",
    "bg-surface-sunken",
  ]);
});

test("a row adds up to its total, also for a reviewer the list left out", () => {
  const m = matrixOf({
    people: [{ login: "ada", opened: 1, merged: 1, reviewed: 1 }],
    pairs: [{ reviewer: "zed", author: "ada", pulls: 2 }],
  });
  expect(m.who).toEqual(["ada", OTHERS]);
  expect(m.cells).toEqual([
    [null, 1],
    [2, 0],
  ]);
  expect(m.totals).toEqual([1, 2]);
});
