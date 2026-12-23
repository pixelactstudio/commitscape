import { expect, test } from "vite-plus/test";
import { driftLayout, type DriftBranch, type DriftState } from "./drift-geometry";

const branch = (name: string, ahead: number, days: number, state: DriftState): DriftBranch => ({
  name,
  ahead,
  days,
  state,
});

const atlas: DriftBranch[] = [
  branch("nested-forms", 11, 1 / 24, "flight"),
  branch("stream-errors", 7, 3 / 24, "flight"),
  branch("node-18-shims", 4, 5 / 24, "flight"),
  branch("i18n-dutch", 3, 1, "flight"),
  branch("viewport-prefetch", 6, 5 / 24, "flight"),
  branch("cookie-sessions", 9, 6, "flight"),
  branch("route-tree", 14, 9, "flight"),
  branch("manifest-reader", 22, 3, "flight"),
  branch("docs-search", 5, 45, "waiting"),
  branch("plural-compiler", 26, 210, "abandoned"),
  branch("deno-edge", 44, 236, "abandoned"),
  branch("devtools-v2", 38, 640, "abandoned"),
];

test("no branches is water with the coast and no pieces", () => {
  const layout = driftLayout([], { width: 1200, height: 460 });
  expect(layout.pieces).toEqual([]);
  expect(layout.heads).toEqual([]);
  expect(layout.coast).toHaveLength(3);
});

test("one branch stands inside the drawing with its name", () => {
  const layout = driftLayout([atlas[0]!], { width: 390, height: 440, down: true, zones: true });
  expect(layout.heads.map((h) => [h.state, h.count])).toEqual([
    ["flight", 1],
    ["waiting", 0],
    ["abandoned", 0],
  ]);
  const [piece] = layout.pieces;
  expect(piece!.x).toBeGreaterThan(0);
  expect(piece!.x).toBeLessThan(390);
  expect(piece!.label).toBeDefined();
});

test("the longer nobody commits, the further out a branch lies", () => {
  const { pieces } = driftLayout(atlas, { width: 1200, height: 460 });
  const x = (name: string) => pieces.find((p) => atlas[p.index]!.name === name)!.x;
  expect(x("cookie-sessions")).toBeLessThan(x("docs-search"));
  expect(x("docs-search")).toBeLessThan(x("plural-compiler"));
  expect(x("plural-compiler")).toBeLessThan(x("devtools-v2"));
});

test("twelve branches all stay in the drawing, apart, with their names", () => {
  const { pieces } = driftLayout(atlas, { width: 1200, height: 460 });
  expect(pieces).toHaveLength(12);
  for (const p of pieces) {
    expect(p.x - p.r).toBeGreaterThan(70);
    expect(p.x + p.r).toBeLessThan(1200);
    expect(p.y - p.r).toBeGreaterThan(0);
    expect(p.y + p.r).toBeLessThan(460);
    expect(p.label).toBeDefined();
  }
  for (const a of pieces) {
    for (const b of pieces) {
      if (a.index < b.index) {
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r);
      }
    }
  }
});

test("abandoned land lies flat and grey, in flight stands up", () => {
  const { pieces } = driftLayout(atlas, { width: 1200, height: 460 });
  const of = (name: string) => pieces.find((p) => atlas[p.index]!.name === name)!;
  expect([of("deno-edge").up, of("deno-edge").tone]).toEqual([0, "data-held"]);
  expect(of("docs-search").up).toBe(3);
  expect(of("nested-forms").up).toBeGreaterThan(3);
});

test("one giant branch does not swallow the others", () => {
  const { pieces } = driftLayout([...atlas, branch("giant", 40_000, 2, "flight")], {
    width: 1200,
    height: 460,
  });
  const giant = pieces.find((p) => p.index === 12)!;
  expect(Math.PI * giant.r * giant.r).toBeLessThan(0.13 * 1200 * 460);
});

test("branches all alike get different places", () => {
  const same = Array.from({ length: 40 }, (_, i) => branch(`b${i}`, 5, 20, "flight"));
  const { pieces } = driftLayout(same, { width: 1200, height: 460 });
  expect(new Set(pieces.map((p) => `${Math.round(p.x)}:${Math.round(p.y)}`)).size).toBe(40);
  expect(Math.max(...pieces.map((p) => p.x))).toBeLessThan(660);
});

test("thousands keep their pieces and name only the largest", () => {
  const many = Array.from({ length: 3_906 }, (_, i) => {
    const state: DriftState = i % 6 === 0 ? "flight" : i % 6 === 1 ? "waiting" : "abandoned";
    const days = state === "flight" ? i % 30 : state === "waiting" ? 30 + (i % 60) : 90 + i;
    return branch(`b${i}`, 1 + (i % 37), days, state);
  });
  const layout = driftLayout(many, { width: 850, height: 420, seed: 4 });
  expect(layout.pieces).toHaveLength(3_906);
  expect(layout.pieces.filter((p) => p.label).length).toBeLessThanOrEqual(9);
  expect(layout.flats.length).toBeGreaterThan(0);
  for (const p of layout.pieces) {
    expect(p.x).toBeGreaterThan(0);
    expect(p.x).toBeLessThan(850);
    expect(p.y).toBeGreaterThan(0);
    expect(p.y).toBeLessThan(420);
  }
});

test("the same branches give the same picture", () => {
  const one = driftLayout(atlas, { width: 1200, height: 460 });
  const two = driftLayout(atlas, { width: 1200, height: 460 });
  expect(two).toEqual(one);
});
