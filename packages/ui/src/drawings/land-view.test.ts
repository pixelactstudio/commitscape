import { expect, test } from "vite-plus/test";
import { layoutLand, SQUASH, type LandFile } from "./land";
import {
  fitLand,
  hitLand,
  indexLand,
  paintLand,
  placeNames,
  solidsOf,
  stepLand,
  veiledBy,
  type Box,
} from "./land-view";

const files: LandFile[] = Array.from({ length: 900 }, (_, i) => ({
  id: `${i}`,
  folder: ["render", "router", "server", "cli"][i % 4]!,
  region: `r${i % 3}`,
  lines: 20 + ((i * 31) % 500),
  deleted: i % 17 === 0,
  born: i,
}));

const land = layoutLand(files, { aspect: 1.45 });
const view = fitLand(land, { width: 800, height: 600 });
const solids = solidsOf(land, view);

test("the land stands inside its frame", () => {
  for (const s of solids) {
    expect(s.x).toBeGreaterThan(0);
    expect(s.x).toBeLessThan(800);
    expect(s.y).toBeLessThan(600);
    expect(s.y - s.h).toBeGreaterThan(-view.cell * 2);
  }
});

test("deleted files lie flat", () => {
  land.columns.forEach((c, i) => {
    if (c.deleted) expect(solids[i]!.h).toBe(0);
    else expect(solids[i]!.h).toBeGreaterThan(0);
  });
});

test("a phone's width makes a smaller land that still fits", () => {
  const narrow = fitLand(land, { width: 360, height: 480 });
  expect(narrow.cell).toBeLessThan(view.cell);
  for (const s of solidsOf(land, narrow)) {
    expect(s.x).toBeGreaterThan(0);
    expect(s.x).toBeLessThan(360);
  }
});

test("thousands of columns paint as a few hundred paths", () => {
  const layers = paintLand(land, solids, view, () => ({ fill: "data-amount-4" }));
  expect(layers.length).toBeLessThan(400);
  expect(layers[0]!.fill).toBe("data-shoal");
});

test("the top of a column points back to it, or to one standing in front", () => {
  const index = indexLand(land, solids);
  solids.forEach((s, i) => {
    const hit = hitLand(index, solids, view, s.x, s.y - s.h);
    if (hit !== i) expect(land.columns[hit]!.row).toBeGreaterThan(land.columns[i]!.row);
  });
  expect(hitLand(index, solids, view, -50, -50)).toBe(-1);
});

test("on flat land every column is pointed at exactly", () => {
  const flat = solidsOf(land, view, () => 0);
  const index = indexLand(land, flat);
  flat.forEach((s, i) => expect(hitLand(index, flat, view, s.x, s.y)).toBe(i));
});

test("arrow keys walk the land and stop at its edge", () => {
  const right = stepLand(solids, 0, "ArrowRight");
  expect(solids[right]!.x).toBeGreaterThan(solids[0]!.x);
  const edge = solids.reduce((a, s, i) => (s.x > solids[a]!.x ? i : a), 0);
  expect(stepLand(solids, edge, "ArrowRight")).toBe(edge);
  expect(stepLand([], -1, "ArrowRight")).toBe(-1);
});

test("a name stands in the water and on no other name", () => {
  const names = land.islands.map((_, island) => ({ island, width: 80 }));
  const places = placeNames(land, solids, view, names);
  const boxes: Box[] = places
    .filter((p) => p.clear)
    .map((p) => [p.x - 40, p.y, p.x + 40, p.y + 15]);
  expect(boxes.length).toBeGreaterThan(0);
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      expect(a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]).toBe(false);
    }
    land.columns.forEach((c, k) => {
      if (c.deleted) return;
      const s = solids[k]!;
      const onLand = s.x > a[0] && s.x < a[2] && s.y - s.h / 2 > a[1] && s.y - s.h / 2 < a[3];
      expect(onLand).toBe(false);
    });
  }
});

test("a name that must be read is shown, on no other name", () => {
  const names = land.islands.map((_, island) => ({ island, width: 220, must: true }));
  const places = placeNames(land, solids, view, names);
  expect(places.every((p) => p.clear)).toBe(true);
  for (const [i, a] of places.entries()) {
    for (const b of places.slice(i + 1)) {
      expect(Math.abs(a.x - b.x) < 220 && Math.abs(a.y - b.y) < 15).toBe(false);
    }
  }
});

test("a name stands nearer its own island than any other", () => {
  const names = land.islands.map((_, island) => ({ island, width: 80 }));
  placeNames(land, solids, view, names).forEach((p, island) => {
    if (!p.clear) return;
    const far = (other: boolean) =>
      Math.min(
        ...solids
          .filter((_, i) => (land.columns[i]!.island !== island) === other)
          .map((s) => {
            const half = view.cell * SQUASH;
            const dx = Math.max(0, s.x - view.cell - (p.x + 40), p.x - 40 - (s.x + view.cell));
            const dy = Math.max(0, s.y - s.h - half - (p.y + 15), p.y - (s.y + half));
            return Math.hypot(dx, dy);
          }),
      );
    expect(far(true)).toBeGreaterThanOrEqual(far(false));
  });
});

test("the land fills its frame one way or the other", () => {
  const xs = solids.map((s) => s.x);
  const wide = Math.max(...xs) - Math.min(...xs) > 800 - view.cell * 6 - 12;
  const tall =
    Math.max(...solids.map((s) => s.y)) - Math.min(...solids.map((s) => s.y - s.h)) >
    600 - view.cell * 6;
  expect(wide || tall || view.cell === 16).toBe(true);
});

test("a tall column in front of one to keep in sight is drawn see-through", () => {
  const behind = land.columns.findIndex(
    (c, i) =>
      !c.deleted &&
      land.columns.some(
        (d, j) =>
          !d.deleted && d.row === c.row + 1 && Math.abs(solids[j]!.x - solids[i]!.x) < view.cell,
      ),
  );
  const raised = solids.map((s, i) =>
    land.columns[i]!.row === land.columns[behind]!.row + 1 &&
    Math.abs(s.x - solids[behind]!.x) < view.cell
      ? { ...s, h: s.h + view.cell * 3 }
      : { ...s, h: i === behind ? 0 : s.h },
  );
  const veiled = veiledBy(land, raised, view, (i) => i === behind);
  expect(veiled.size).toBeGreaterThan(0);
  for (const j of veiled) expect(land.columns[j]!.row).toBeGreaterThan(land.columns[behind]!.row);
  expect([...veiled].some((j) => land.columns[j]!.row === land.columns[behind]!.row + 1)).toBe(
    true,
  );
  expect(veiledBy(land, raised, view, () => false).size).toBe(0);
  const layers = paintLand(land, raised, view, (i) => ({
    fill: "data-ground",
    keep: i === behind,
  }));
  expect(layers.some((l) => l.opacity !== undefined && l.opacity < 1)).toBe(true);
});

test("a column cut at the top of the scale has two gaps under its top", () => {
  const giant: LandFile[] = [
    ...files.slice(0, 200),
    { id: "giant", folder: "render", lines: 500_000, born: 5000 },
  ];
  const cutLand = layoutLand(giant, { aspect: 1.45 });
  const cutView = fitLand(cutLand, { width: 800, height: 600 });
  const layers = paintLand(cutLand, solidsOf(cutLand, cutView), cutView, () => ({
    fill: "data-ground",
  }));
  const gaps = layers.filter((l) => !l.fill && l.stroke === "surface-sheet");
  expect(cutLand.columns.filter((c) => c.cut)).toHaveLength(1);
  expect(gaps).toHaveLength(1);
  expect(gaps[0]!.d.match(/M/g)).toHaveLength(2);
});
