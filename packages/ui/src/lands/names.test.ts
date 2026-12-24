import { expect, test } from "vite-plus/test";
import type { Box, NameAsk } from "../terrain/lettering";
import { projector } from "../terrain/camera";
import { columnBoxes, placeNames } from "./names";
import { planOf } from "./plan";
import { stageOf, viewOf } from "./view";

const STAGE: Box = [0, 0, 1000, 500];

const ask = (key: string, over: Partial<NameAsk> = {}): NameAsk => ({
  key,
  left: 400,
  right: 500,
  y: 200,
  first: false,
  weight: 1,
  letters: 20,
  full: [180, 22],
  short: [128, 18],
  was: null,
  ...over,
});

const walls = (left: number, right: number): Box[] => [
  [0, 100, left, 300],
  [right, 100, 1000, 300],
];

const formOf = (columns: readonly Box[], over: Partial<NameAsk> = {}) =>
  placeNames([ask("a", over)], columns, [], STAGE).get("a")?.form;

test("a name is told in full, then alone, then cut, then not at all, as the water gets narrower", () => {
  expect(formOf([])).toBe("full");
  expect(formOf(walls(350, 550))).toBe("full");
  expect(formOf(walls(370, 530))).toBe("short");
  expect(formOf(walls(400, 500))).toBe("cut");
  expect(formOf(walls(420, 480))).toBeUndefined();
});

test("a cut name fills the water it has, keeps eight letters, and a short one is never cut", () => {
  const cut = placeNames([ask("a")], walls(400, 500), [], STAGE).get("a")!;
  expect(cut).toMatchObject({ form: "cut", x: 401, width: 98 });
  expect(formOf(walls(415, 480), { letters: 20 })).toBe("cut");
  expect(formOf(walls(418, 480), { letters: 20 })).toBeUndefined();
  expect(formOf(walls(415, 480), { letters: 9 })).toBeUndefined();
});

test("islands that need the reader come first, then the largest", () => {
  const roomForOne: Box = [0, 195, 1000, 500];
  const placed = (...asks: NameAsk[]) => [
    ...placeNames(asks, walls(350, 550), [], roomForOne).keys(),
  ];
  const small = ask("small", { weight: 5 });
  const large = ask("large", { weight: 50 });
  const nobody = ask("nobody", { first: true });
  expect(placed(small, large)).toEqual(["large"]);
  expect(placed(small, large, nobody)).toEqual(["nobody"]);
});

test("no name lies over a column, a pin or another name, and its middle stays under its island", () => {
  const columns: Box[] = Array.from({ length: 12 }, (_, i) => [i * 90, 215, i * 90 + 24, 260]);
  const pin: Box = [120, 190, 160, 208];
  const asks = Array.from({ length: 10 }, (_, i) =>
    ask(`i${i}`, { left: i * 95, right: i * 95 + 90, y: 200 + (i % 3) * 6, weight: i }),
  );
  const places = placeNames(asks, columns, [pin], STAGE);
  expect(places.size).toBeGreaterThan(3);
  const boxes = [...places].map(([key, p]): [string, Box] => {
    const a = asks.find((o) => o.key === key)!;
    const height = (p.form === "full" ? a.full : a.short)[1];
    expect(p.x + p.width / 2).toBeGreaterThanOrEqual(a.left);
    expect(p.x + p.width / 2).toBeLessThanOrEqual(a.right);
    return [key, [p.x, p.y, p.x + p.width, p.y + height]];
  });
  const apart = (a: Box, b: Box) => a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1];
  for (const [key, box] of boxes) {
    for (const c of [...columns, pin]) expect(apart(box, c)).toBe(true);
    for (const [other, o] of boxes) if (other !== key) expect(apart(box, o)).toBe(true);
  }
});

test("a name that stands keeps its form where a new one would just not fit", () => {
  expect(formOf(walls(359.5, 540.5))).toBe("short");
  expect(formOf(walls(359.5, 540.5), { was: "full" })).toBe("full");
});

test("a column covers the stage from its foot to its top", () => {
  const plan = planOf([{ id: "a", letters: 4 }], [{ island: 0, lines: 400 }], {
    width: 800,
    height: 400,
  });
  const cam = viewOf(plan, stageOf(800, 400));
  const at = projector(cam, 800, 400);
  const [low] = columnBoxes(plan.place, [0], at, cam);
  const [high] = columnBoxes(plan.place, [3], at, cam);
  const [x, y] = at(plan.place.x[0]!, 0, plan.place.z[0]!);
  expect(low![0]).toBeLessThan(x);
  expect(low![2]).toBeGreaterThan(x);
  expect(low![1]).toBeLessThan(y);
  expect(low![3]).toBeGreaterThan(y);
  expect(high![1]).toBeLessThan(low![1]);
  expect(high![3]).toBeGreaterThan(y);
});
