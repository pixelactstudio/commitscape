import { describe, expect, test } from "vite-plus/test";
import {
  circleUnit,
  layoutIsle,
  layoutLayers,
  layoutPile,
  packCircles,
  shapeSize,
  waitDensity,
} from "./duoLayout";

const BOX = { width: 412, height: 168 };
const DAY = 86_400;

describe("circles", () => {
  const commits = [612, 540, 410, 120, 96, 40, 12, 3, 1, 1];

  test("all fit the box without touching, at one scale", () => {
    const unit = circleUnit(commits, BOX);
    const circles = packCircles(commits, { ...BOX, unit });
    expect(circles).toHaveLength(commits.length);
    for (const a of circles) {
      expect(a.x - a.r).toBeGreaterThanOrEqual(-0.5);
      expect(a.x + a.r).toBeLessThanOrEqual(BOX.width + 0.5);
      expect(a.y - a.r).toBeGreaterThanOrEqual(0);
      expect(a.y + a.r).toBeLessThanOrEqual(BOX.height);
      for (const b of circles)
        if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r);
    }
  });

  test("many circles of mixed sizes are placed without touching", () => {
    const many = Array.from({ length: 120 }, (_, i) => Math.round(900 / (i + 1)) + (i % 3));
    const unit = circleUnit(many, BOX);
    const circles = packCircles(many, { ...BOX, unit });
    expect(circles).toHaveLength(many.length);
    for (const [at, a] of circles.entries())
      for (const b of circles.slice(at + 1))
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r + 1.1);
  });

  test("a very large side shrinks the scale for both", () => {
    const large = Array.from({ length: 120 }, (_, i) => 5_000 - i * 30);
    expect(circleUnit(large, BOX)).toBeLessThan(circleUnit(commits, BOX));
  });
});

test("the land is cut so that the flat part is the share nobody looks after", () => {
  const shape = layoutIsle(1_000, 0.24, { ...BOX, unit: 30, seed: 12 });
  const whole = shapeSize(shape.flat) + shapeSize(shape.side);
  expect(shapeSize(shape.flat) / whole).toBeCloseTo(0.24, 1);
  expect(layoutIsle(1_000, 0, { ...BOX, unit: 30, seed: 12 }).flat).toEqual([]);
  expect(layoutIsle(1_000, 1, { ...BOX, unit: 30, seed: 12 }).side).toEqual([]);
});

test("each layer is as thick as its share of the lines", () => {
  const { cuts } = layoutLayers([10, 30, 60], { width: 200, height: 100 });
  expect(cuts).toEqual([0, 10, 40, 100]);
});

test("first reviews spread over a log axis of time add up to one", () => {
  const density = waitDensity([600, 3_600, 3_600, 90_000]);
  expect(density.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  expect(Math.max(...density)).toBeLessThan(1);
});

test("what waits falls at each release", () => {
  const waiting = [1, 2, 0, 3];
  const pile = layoutPile(waiting, [{ name: "v1", at: 102 * DAY + 60, waited: 4 }], 100, {
    width: 30,
    height: 106,
    max: 4,
  });
  expect(pile.releases).toEqual([expect.objectContaining({ name: "v1", day: 2, x: 20, y: 6 })]);
  expect(pile.line).toBe("M0 81l10-25 10-50v100l10-75");
});
