import { expect, test } from "vite-plus/test";
import { drawn } from "./drawn";
import {
  monthAt,
  ringAt,
  ringLayout,
  ringsOfYears,
  ringsSoftened,
  RING_DAYS,
  RING_MONTHS,
  type RingYear,
} from "./rings-geometry";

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

const STEPS = 180;
const total = (days: number[]) => days.reduce((a, b) => a + b, 0);
const shaped = (at: number, fill: (day: number) => number): RingYear => {
  const days = Array.from({ length: RING_DAYS }, (_, d) => fill(d));
  return { year: at, total: total(days), days };
};
const spike = (at: number, rest: number, big: number, from = 300): RingYear =>
  shaped(at, (d) => (d >= from && d < from + 30 ? big : rest));
const outerOf = (years: RingYear[], size: number) => ringLayout(years, size).radii.at(-1)!;
const steady = (n: number) => Array.from({ length: n }, (_, i) => year(2018 + i, 2));

test("a month at 100 times the rest leaves a calm, full shape round the middle", () => {
  const years = [year(2022, 1), year(2023, 1), spike(2024, 1, 100), spike(2025, 1, 100)];
  const layout = ringLayout(years, 420);
  const outer = layout.radii.at(-1)!;
  const widest = Math.max(...outer);
  expect(layout.centre).toEqual([210, 210]);
  expect(widest).toBeLessThanOrEqual(208);
  expect(Math.min(...outer) / widest).toBeGreaterThanOrEqual(0.5);
  const peak = outer.indexOf(widest);
  const turn = peak / STEPS;
  expect(turn).toBeGreaterThan(300 / RING_DAYS - 0.06);
  expect(turn).toBeLessThan(330 / RING_DAYS + 0.06);
  expect(widest).toBeGreaterThan(outer[(peak + STEPS / 2) % STEPS]!);
  for (let i = 0; i < STEPS; i++) {
    expect(Math.abs(outer[(i + 1) % STEPS]! - outer[i]!)).toBeLessThan(widest * 0.04);
  }
  expect(layout.rings.every((r) => !r.d.includes("NaN"))).toBe(true);
  expect(layout.softened).toBe(true);
});

test("a busier month always reaches further than a quieter one", () => {
  const days = (d: number) => (d < 60 ? 2 : d >= 200 && d < 260 ? 20 : 0);
  const outer = outerOf([year(2024, 1), shaped(2025, days)], 400);
  const at = (day: number) => outer[Math.round((day / RING_DAYS) * STEPS) % STEPS]!;
  expect(at(230)).toBeGreaterThan(at(30));
  expect(at(30)).toBeGreaterThan(at(130));
});

test("one single month, with nothing else all year, is still a full shape", () => {
  const only = shaped(2025, (d) => (d >= 150 && d < 180 ? 40 : 0));
  const layout = ringLayout([year(2024, 1), only], 300);
  const outer = layout.radii.at(-1)!;
  expect(Math.min(...outer) / Math.max(...outer)).toBeGreaterThanOrEqual(0.5);
  expect(layout.rings.some((r) => r.d.includes("NaN"))).toBe(false);
});

test("equal months make plain circles round the middle and say nothing was softened", () => {
  const layout = ringLayout([year(1, 3), year(2, 3), year(3, 3)], 240);
  for (const layer of layout.radii) {
    expect(Math.max(...layer) - Math.min(...layer)).toBeLessThan(0.01);
  }
  expect(layout.softened).toBe(false);
  expect(ringsSoftened([year(1, 3), year(2, 3)])).toBe(false);
});

test("an empty year is a thin ring of its own, not a hole or a NaN", () => {
  const empty: RingYear = { year: 2023, total: 0, days: [] };
  const layout = ringLayout([year(2022, 2), empty, year(2024, 2)], 300);
  expect(layout.rings).toHaveLength(3);
  expect(layout.rings.some((r) => r.d.includes("NaN"))).toBe(false);
  expect(layout.radii[1]![0]!).toBeGreaterThan(layout.radii[0]![0]!);
  expect(ringLayout([empty, { ...empty, year: 2024 }], 200).rings).toHaveLength(2);
});

test("one year is an open ring that stays inside its box, whatever one month holds", () => {
  const layout = ringLayout([spike(2026, 0, 100)], 160);
  const places = drawn(layout.first!.d).through.flat();
  expect(places.length).toBeGreaterThan(100);
  expect(places.every((n) => n >= 0 && n <= 160)).toBe(true);
  expect(layout.first!.d).not.toContain("NaN");
});

test("eight years are eight rings, every one visible all the way round", () => {
  const years = Array.from({ length: 8 }, (_, i) =>
    i === 7 ? spike(2026, 1, 100) : year(2019 + i, 1 + i * 3),
  );
  const layout = ringLayout(years, 420);
  for (let i = 1; i < 8; i++) {
    for (let j = 0; j < STEPS; j++) {
      expect(layout.radii[i]![j]! - layout.radii[i - 1]![j]!).toBeGreaterThan(2);
    }
  }
  expect(ringAt(layout, 210 + layout.radii[3]![45]! - 1, 210)).toBe(3);
});

test("month names stand outside the shape, never on it", () => {
  const years = [year(2023, 1), spike(2024, 1, 100, 20), spike(2025, 1, 100, 300)];
  const layout = ringLayout(years, 420);
  const outer = layout.radii.at(-1)!;
  for (const m of RING_MONTHS) {
    const [x, y] = monthAt(layout, m.turn, 13);
    const around = Array.from(
      { length: 17 },
      (_, j) => outer[(Math.round(m.turn * STEPS) + j - 8 + STEPS) % STEPS]!,
    );
    expect(Math.hypot(x - 210, y - 210)).toBeGreaterThan(Math.max(...around) + 12);
  }
});

test("the shape holds from three years to thirty", () => {
  for (const n of [3, 8, 13, 30, 45]) {
    const years = steady(n).map((y, i) => (i === n - 1 ? spike(y.year, 1, 100) : y));
    const outer = outerOf(years, 300);
    expect(Math.min(...outer) / Math.max(...outer)).toBeGreaterThanOrEqual(0.5);
  }
});
