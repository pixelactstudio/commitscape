import { expect, test } from "vite-plus/test";
import { ringAt, ringLayout, ringsOfYears, RING_DAYS, type RingYear } from "./rings-geometry";

const year = (at: number, per: number): RingYear => ({
  year: at,
  total: per * RING_DAYS,
  days: Array.from({ length: RING_DAYS }, () => per),
});

const thirteen = Array.from({ length: 13 }, (_, i) => year(2014 + i, 1 + (i % 4)));

test("no years draws nothing", () => {
  const layout = ringLayout([], 200);
  expect(layout.rings).toEqual([]);
  expect(ringAt(layout, 100, 100)).toBe(-1);
});

test("a first year is a ring that is still open, and an empty one only the dotted circle", () => {
  const days = Array.from({ length: RING_DAYS }, (_, i) => (i > 230 && i < 240 ? 1 : 0));
  const first = ringLayout([{ year: 2026, total: 9, days }], 140);
  expect(first.rings).toEqual([]);
  expect(first.first!.d).toMatch(/^M.*Z$/);
  const none = ringLayout([{ year: 2026, total: 0, days: [] }], 140);
  expect(none.first!.d).toBe("");
});

test("newest outside, painted first, and all inside the square", () => {
  const layout = ringLayout(thirteen, 200);
  expect(layout.rings.map((r) => r.index)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
  for (let i = 1; i < 13; i++) {
    expect(layout.radii[i]![0]).toBeGreaterThan(layout.radii[i - 1]![0]!);
  }
  const outer = Math.max(...layout.radii[12]!);
  expect(outer).toBeLessThanOrEqual(100);
});

test("years all alike make circles of one width", () => {
  const layout = ringLayout([year(1, 2), year(2, 2), year(3, 2)], 200);
  const widths = layout.radii.map((r, i) => r[0]! - (layout.radii[i - 1]?.[0] ?? 0));
  expect(widths[1]).toBeCloseTo(widths[2]!);
});

test("past thirty years two share a ring", () => {
  const many = Array.from({ length: 45 }, (_, i) => year(1980 + i, 1));
  const put = ringsOfYears(many);
  expect(put).toHaveLength(23);
  expect(put[put.length - 1]!.year).toBe(2024);
  expect(put.reduce((a, y) => a + y.total, 0)).toBe(45 * RING_DAYS);
});

test("under 40 pixels only every third year keeps its edge", () => {
  const layout = ringLayout(thirteen, 24);
  expect(layout.rings.map((r) => r.index)).toEqual([12, 9, 6, 3, 0]);
  expect(layout.edge).toBe(0);
});

test("a point finds its year, the middle the oldest and outside none", () => {
  const layout = ringLayout(thirteen, 300);
  const [cx, cy] = layout.centre;
  expect(ringAt(layout, cx, cy)).toBe(0);
  expect(ringAt(layout, cx + layout.radii[5]![45]! - 0.5, cy)).toBe(5);
  expect(ringAt(layout, cx + 500, cy)).toBe(-1);
});
