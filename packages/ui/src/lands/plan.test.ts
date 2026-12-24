import { expect, test } from "vite-plus/test";
import { flatOf, FLAT, shownOf } from "./paint";
import { planOf, stepTo, type SceneColumn } from "./plan";
import { coastPath, stageOf, viewOf } from "./view";
import { pathWords } from "./words";

const VIEW = { width: 1200, height: 500 };

const ISLANDS = [
  { id: "web", letters: 8 },
  { id: "nothing", letters: 8 },
  { id: "core", letters: 8 },
];

const COLUMNS: SceneColumn[] = [
  ...Array.from({ length: 60 }, (_, i) => ({
    island: 0,
    part: i < 40 ? "app" : "lib",
    lines: 10 + i * 20,
  })),
  { island: 2, lines: 400 },
  { island: 2, lines: 30 },
];

test("every column stands once, on its own island, and an island without columns is left out", () => {
  const plan = planOf(ISLANDS, COLUMNS, VIEW);
  expect(plan.islands.map((i) => [i.id, i.at])).toEqual([
    ["web", 0],
    ["core", 2],
  ]);
  expect([...plan.column].sort((a, b) => a - b)).toEqual(COLUMNS.map((_, i) => i));
  plan.column.forEach((c, rank) =>
    expect(plan.islands[plan.place.island[rank]!]!.at).toBe(COLUMNS[c]!.island),
  );
  const spots = Array.from(
    plan.place.x,
    (x, i) => `${x.toFixed(2)} ${plan.place.z[i]!.toFixed(2)}`,
  );
  expect(new Set(spots).size).toBe(COLUMNS.length);
});

test("more lines are always taller, and the tallest never more than eight times the lowest", () => {
  const { column, height } = planOf(ISLANDS, COLUMNS, VIEW);
  const order = [...column.keys()].sort(
    (a, b) => COLUMNS[column[a]!]!.lines - COLUMNS[column[b]!]!.lines,
  );
  order
    .slice(1)
    .forEach((rank, i) => expect(height[rank]!).toBeGreaterThanOrEqual(height[order[i]!]!));
  expect(Math.max(...height) / Math.min(...height)).toBeLessThanOrEqual(8.001);
});

test("the same land is laid out the same way again", () => {
  const a = planOf(ISLANDS, COLUMNS, VIEW);
  const b = planOf(ISLANDS, COLUMNS, VIEW);
  expect([...a.place.x]).toEqual([...b.place.x]);
  expect([...a.column]).toEqual([...b.column]);
});

test("a column that lies flat keeps its place and its colour is read by name", () => {
  const plan = planOf(ISLANDS, COLUMNS, VIEW);
  const shown = shownOf(
    plan,
    (c) => (c === 5 ? { tone: "status-act", flat: true } : { tone: "data-amount-4" }),
    (name) => (name === "status-act" ? "rgb(255, 0, 0)" : "rgb(0, 128, 0)"),
  );
  const rank = plan.column.indexOf(5);
  expect(shown.height[rank]).toBeCloseTo(FLAT);
  expect([...shown.colour.slice(rank * 4, rank * 4 + 3)]).toEqual([255, 0, 0]);
  const other = plan.column.indexOf(6);
  expect(shown.height[other]).toBe(plan.height[other]);
  expect([...shown.colour.slice(other * 4, other * 4 + 3)]).toEqual([0, 128, 0]);
});

test("the land in two dimensions has the same columns in the same places", () => {
  const plan = planOf(ISLANDS, COLUMNS, VIEW);
  const flat = flatOf(plan);
  expect(flat.columns).toHaveLength(COLUMNS.length);
  for (const c of flat.columns) {
    const rank = c.files[0]!;
    expect([c.x, c.z, c.island]).toEqual([
      plan.place.x[rank],
      plan.place.z[rank],
      plan.place.island[rank],
    ]);
  }
  expect(flat.islands.map((i) => i.files)).toEqual([60, 2]);
});

test("the coasts close, one around each island at least, and lie on the stage", () => {
  const path = coastPath(planOf(ISLANDS, COLUMNS, VIEW), stageOf(1200, 500));
  const coasts = path.split("z").filter(Boolean);
  expect(coasts.length).toBeGreaterThanOrEqual(2);
  for (const coast of coasts) {
    const [first = "", ...steps] = coast.slice(1).split("l");
    let [x, y] = first.split(" ").map(Number) as [number, number];
    for (const step of ["0 0", ...steps]) {
      const [dx, dy] = step.split(" ").map(Number) as [number, number];
      [x, y] = [x + dx, y + dy];
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1200);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(500);
    }
  }
});

test("a land turned aside is seen from farther, never from closer than its columns are on Terrain", () => {
  const plan = planOf(ISLANDS, COLUMNS, VIEW);
  const small = planOf([{ id: "one", letters: 0 }], [{ island: 0, lines: 1 }], VIEW);
  const stage = stageOf(1200, 500);
  expect(viewOf(plan, stage, 0.5).az).toBe(0.5);
  expect(viewOf(small, stage).dist).toBeGreaterThan(50);
});

test("the arrows go to the nearest spot on their side, and stay where there is none", () => {
  const spots = [
    [0, 0],
    [10, 1],
    [4, 9],
    [-3, 0],
  ] as const;
  expect(stepTo(spots, 0, "ArrowRight")).toBe(1);
  expect(stepTo(spots, 0, "ArrowDown")).toBe(2);
  expect(stepTo(spots, 0, "ArrowLeft")).toBe(3);
  expect(stepTo(spots, 0, "ArrowUp")).toBe(0);
});

test("a file is told by its name and the end of its folder", () => {
  expect(pathWords("README.md", ["3 lines"])).toEqual({ title: "README.md", lines: ["3 lines"] });
  expect(pathWords("src/a.ts", [])).toEqual({ title: "a.ts", lines: ["in src"] });
  expect(pathWords("apps/server/src/orchestration/deep/inside/a.ts", []).lines[0]).toBe(
    "in …/src/orchestration/deep/inside",
  );
});
