import { describe, expect, test } from "vite-plus/test";
import { areaUnder, band, crest, land, loop, mono, polygon, straight } from "./curve";
import { hill, type Point } from "./math";

type Drawn = { through: Point[]; commands: number };

/** Every place a path passes, read back from its text a hundredth of a step at a time. */
function drawn(d: string): Drawn {
  const through: Point[] = [];
  let [x, y] = [0, 0];
  let commands = 0;
  for (const [, command, rest] of d.matchAll(/([MlhvcZ])([^MlhvcZ]*)/g)) {
    const n = (rest!.match(/-?(?:\d+\.\d+|\.\d+|\d+)/g) ?? []).map(Number);
    const step = { M: 2, l: 2, h: 1, v: 1, c: 6, Z: 1 }[command!]!;
    for (let i = 0; i < n.length; i += step) {
      const [a, b, c, e, f, g] = n.slice(i, i + step) as [number, ...number[]];
      commands++;
      if (command === "M") [x, y] = [a, b!];
      else {
        const [dx, dy] =
          command === "h" ? [a, 0] : command === "v" ? [0, a] : command === "c" ? [f!, g!] : [a, b!];
        for (let k = 1; k <= 100; k++) {
          const t = k / 100;
          const u = 1 - t;
          const at = (p: number, q: number, r: number) =>
            3 * u * u * t * p + 3 * u * t * t * q + t * t * t * r;
          through.push(
            command === "c"
              ? [x + at(a, c!, f!), y + at(b!, e!, g!)]
              : [x + dx * t, y + dy * t],
          );
        }
        [x, y] = [x + dx, y + dy];
      }
      if (command === "M") through.push([x, y]);
    }
  }
  return { through, commands };
}

const far = (points: readonly Point[], d: string): number => {
  const { through } = drawn(d);
  return Math.max(
    ...points.map(([x, y]) => Math.min(...through.map(([a, b]) => Math.hypot(a - x, b - y)))),
  );
};

const wave = (n: number, wide = 800): Point[] =>
  Array.from({ length: n }, (_, i): Point => [
    (wide * i) / (n - 1),
    120 + 90 * Math.sin(i / 17) + 24 * Math.cos(i / 5),
  ]);

describe("mono", () => {
  test("passes every point within a quarter of a pixel, by far fewer of them", () => {
    const points = wave(400);
    const d = mono(points);
    expect(far(points, d)).toBeLessThan(0.25);
    expect(drawn(d).commands).toBeLessThan(120);
    expect(d.length).toBeLessThan(points.length * 6);
  });

  test("draws the hills of a year as they were", () => {
    const days = Array.from({ length: 364 }, (_, i) => (i % 7 < 5 ? (i * 31) % 11 : 0));
    const at = days.map((_, i) => i);
    const points = hill(days, at, 5).map((v, i): Point => [i * 2.2, 80 - v]);
    expect(far(points, mono(points))).toBeLessThan(0.25);
  });

  test("a flat line is one step", () => {
    expect(mono(Array.from({ length: 40 }, (_, i): Point => [i, 7]))).toBe("M0 7h39");
  });

  test("never goes past the highest and the lowest point", () => {
    const { through } = drawn(
      mono([
        [0, 10],
        [10, 0],
        [20, 0],
        [30, 10],
      ]),
    );
    const ys = through.map(([, y]) => y);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ys)).toBeLessThanOrEqual(10);
  });

  test("nothing and one point draw no curve", () => {
    expect(mono([])).toBe("");
    expect(mono([[3, 4]])).toBe("M3 4");
  });

  test("runs down the page when it is turned", () => {
    const points = wave(60, 100);
    const turned = points.map(([x, y]): Point => [y, x]);
    expect(far(turned, mono(points, true))).toBeLessThan(0.25);
  });
});

test("two bands meet on the line between them", () => {
  const [low, mid, top] = [0, 40, 95].map((up) =>
    wave(300).map(([x, y]): Point => [x, y - up + (up * x) / 900]),
  ) as [Point[], Point[], Point[]];
  const under = drawn(band(mid, low)).through;
  const over = drawn(band(top, mid)).through;
  const near = (from: Point[], [x, y]: Point) =>
    Math.min(...from.map(([a, b]) => Math.hypot(a - x, b - y)));
  for (const p of mid.filter((_, i) => i % 10 === 0))
    expect(Math.abs(near(under, p) - near(over, p))).toBeLessThan(0.03);
});

test("a hill closes down to its foot", () => {
  const points: Point[] = [
    [0, 10],
    [5, 2],
    [10, 10],
  ];
  expect(land(points, 20)).toMatch(/v10h-10Z$/);
  expect(areaUnder([], 0, 10, 20, 1)).toBe("");
});

test("a crest is drawn only where there is a hill", () => {
  const values = [0, 0, 1, 2, 1, 0, 0];
  const points = values.map((v, i): Point => [i, v]);
  expect(crest(values, points)).toMatch(/^M2 1/);
  expect(crest([0, 0, 0], points.slice(0, 3))).toBe("");
});

test("a loop comes back to where it began", () => {
  const ring = Array.from({ length: 180 }, (_, i): Point => {
    const t = (i / 180) * Math.PI * 2;
    const r = 200 + 14 * Math.sin(3 * t);
    return [310 + Math.cos(t) * r, 310 + Math.sin(t) * r];
  });
  const d = loop(ring);
  expect(far(ring, d)).toBeLessThan(0.3);
  expect(drawn(d).commands).toBeLessThan(60);
  const { through } = drawn(d);
  expect(Math.hypot(through.at(-1)![0] - 510, through.at(-1)![1] - 310)).toBeLessThan(0.1);
});

test("straight lines are written as short as they can be", () => {
  expect(
    polygon([
      [427.4, 126.3],
      [443.4, 126.3],
      [443.4, 120.9],
      [427.4, 120.9],
    ]),
  ).toBe("M427.4 126.3h16v-5.4h-16Z");
  expect(
    straight([
      [0, 5],
      [1, 5],
      [2, 5],
      [3, 5.5],
      [3.5, 6.2],
    ]),
  ).toBe("M0 5h2l1 .5.5.7");
});
