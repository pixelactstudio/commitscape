import { expect, test } from "vite-plus/test";
import { terraceLayout, type PackageLevel, type TerracePackage } from "./terraces-geometry";

const pack = (
  level: PackageLevel,
  count: number,
  over: Partial<TerracePackage> = {},
): TerracePackage[] =>
  Array.from({ length: count }, (_, i) => ({
    name: `${level}-${i}`,
    level,
    priority: "fine",
    production: i % 3 !== 0,
    days: level === "latest" ? 0 : 10 + i,
    ...over,
  }));

const atlas: TerracePackage[] = [
  ...pack("latest", 69),
  ...pack("latest", 1, { name: "mdx-press", priority: "act" }),
  ...pack("latest", 1, { name: "domlite", priority: "watch" }),
  ...pack("patch", 21),
  ...pack("patch", 1, { name: "certkit", priority: "act" }),
  ...pack("minor", 19),
  ...pack("major", 9, { priority: "watch" }),
  ...pack("majors", 4, { priority: "watch" }),
  ...pack("majors", 1, { name: "fetchline", priority: "plan" }),
];

test("no packages leaves five empty steps", () => {
  const layout = terraceLayout([], { width: 1200 });
  expect(layout.blocks).toEqual([]);
  expect(layout.steps.map((s) => s.count)).toEqual([0, 0, 0, 0, 0]);
});

test("one package on a phone comes down the steps towards you", () => {
  const layout = terraceLayout(pack("minor", 1), { width: 390 });
  expect(layout.stack).toBe(true);
  expect(layout.blocks).toHaveLength(1);
  const y = layout.steps.map((s) => s.y);
  expect([...y].sort((a, b) => a - b)).toEqual(y);
});

test("every package is one block and the needy stand taller with their names", () => {
  const layout = terraceLayout(atlas, { width: 1200 });
  expect(layout.blocks).toHaveLength(126);
  expect(new Set(layout.blocks.map((b) => b.index)).size).toBe(126);
  const tall = layout.blocks.filter((b) => b.tall).map((b) => atlas[b.index]!.priority);
  expect(tall).toHaveLength(atlas.filter((p) => p.priority !== "fine").length);
  const named = layout.labels.map((l) => atlas[l.index]!.name);
  expect(named).toContain("mdx-press");
  expect(named).toContain("certkit");
  expect(named).toContain("fetchline");
});

test("a single package still spreads the steps across the width", () => {
  const x = terraceLayout(pack("latest", 1), { width: 1200 }).steps.map((s) => s.x);
  expect(Math.abs(x[4]! - x[3]! - (x[3]! - x[2]!))).toBeLessThanOrEqual(1);
  expect(x[4]!).toBeGreaterThan(850);
});

test("the steps go down and the drawing stays inside the width", () => {
  const layout = terraceLayout(atlas, { width: 1200 });
  const y = layout.steps.map((s) => s.y);
  expect([...y].sort((a, b) => a - b)).toEqual(y);
  for (const block of layout.blocks) {
    for (const [x] of block.outline) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(1200);
    }
  }
});

test("names on one step do not meet", () => {
  const layout = terraceLayout(pack("latest", 30, { priority: "act" }), { width: 1200 });
  const xs = layout.labels.map((l) => l.x).sort((a, b) => a - b);
  xs.forEach((x, i) => i && expect(x - xs[i - 1]!).toBeGreaterThan(60));
});

test("thousands make small blocks and one name a step", () => {
  const many = [
    ...pack("latest", 1_204),
    ...pack("patch", 466),
    ...pack("minor", 402),
    ...pack("major", 221, { priority: "act" }),
    ...pack("majors", 125, { priority: "plan" }),
  ];
  const layout = terraceLayout(many, { width: 850 });
  expect(layout.blocks).toHaveLength(2_418);
  expect(layout.unit).toBeLessThan(8);
  expect(layout.labels.length).toBeLessThanOrEqual(5);
});

test("a long name takes the room of its neighbour, and the urgent one stays", () => {
  const long = [
    ...pack("latest", 1, { name: "@babel/plugin-proposal-object-rest-spread", priority: "watch" }),
    ...pack("latest", 1, { name: "@babel/plugin-proposal-optional-chaining", priority: "act" }),
    ...pack("latest", 40),
  ];
  const layout = terraceLayout(long, { width: 1200 });
  const names = layout.labels.map((l) => long[l.index]!.name);
  expect(names).toEqual(["@babel/plugin-proposal-optional-chaining"]);
});

test("every step keeps room for its caption", () => {
  const x = terraceLayout([...pack("latest", 66), ...pack("patch", 16), ...pack("minor", 200)], {
    width: 1180,
  }).steps.map((s) => s.x);
  expect(x[2]! - x[1]!).toBeGreaterThan(110);
});
