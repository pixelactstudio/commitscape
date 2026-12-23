import { expect, test } from "vite-plus/test";
import {
  filesPerColumn,
  HEX_DX,
  HEX_DZ,
  layoutLand,
  scaleOf,
  shoreOf,
  type Land,
  type LandFile,
} from "./land";

const repo = (folders: Record<string, number>, regions = 3): LandFile[] => {
  let born = 0;
  return Object.entries(folders).flatMap(([folder, n]) =>
    Array.from({ length: n }, (_, i) => ({
      id: `${folder}/${i}`,
      folder,
      region: `r${(i * 7) % regions}`,
      lines: 40 + ((i * 37) % 600),
      born: born++,
    })),
  );
};

const placeOf = (land: Land, files: readonly LandFile[]) =>
  new Map(
    land.columns.flatMap((c) => c.files.map((i) => [files[i]!.id, `${c.row}:${c.col}`] as const)),
  );

const touching = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z) < 1.9;

const oneCellEach = (land: Land) =>
  expect(new Set(land.columns.map((c) => `${c.row}:${c.col}`)).size).toBe(land.columns.length);

test("nothing is an empty sea", () => {
  const land = layoutLand([]);
  expect(land.columns).toEqual([]);
  expect(land.islands).toEqual([]);
  expect(land.bounds).toEqual({ minX: 0, maxX: 0, minZ: 0, maxZ: 0 });
});

test("one file is one column on one island", () => {
  const land = layoutLand([{ id: "a", folder: "root", lines: 12 }]);
  expect(land.columns).toHaveLength(1);
  expect(land.islands).toMatchObject([{ name: "root", files: 1, columns: [0] }]);
  expect(land.columns[0]!.tall).toBeCloseTo(0.2);
});

test("a giant file is cut at the top of the scale and marked, and the rest stay low", () => {
  const files = repo({ a: 20 });
  files.push({ id: "a/huge", folder: "a", lines: 90_000, born: 1000 });
  const land = layoutLand(files);
  expect(land.scale).toBe(2_528);
  const cut = land.columns.filter((c) => c.cut);
  expect(cut.map((c) => [c.lines, c.tall])).toEqual([[90_000, 1]]);
  expect(land.columns.filter((c) => c.tall < 0.4)).toHaveLength(20);
});

test("the median column is a low slab and the longest reaches the top", () => {
  const lines = Array.from({ length: 400 }, (_, i) => Math.round(30 * Math.exp((i / 400) * 5)));
  const scale = scaleOf(lines);
  const sorted = [...lines].sort((a, b) => a - b);
  expect(sorted[200]! / scale).toBeLessThanOrEqual(0.2);
  expect(scale).toBe(sorted[399]);
  expect(scaleOf([])).toBe(40);
  expect(scaleOf([3, 4, 5])).toBe(40);
});

test("files all alike stand equally low and no two share a cell", () => {
  const files = Array.from({ length: 300 }, (_, i) => ({
    id: `x/${i}`,
    folder: `f${i % 6}`,
    lines: 100,
  }));
  const land = layoutLand(files);
  expect(new Set(land.columns.map((c) => c.tall))).toEqual(new Set([0.2]));
  expect(land.columns.some((c) => c.cut)).toBe(false);
  oneCellEach(land);
});

test("a shore of empty cells rings every island", () => {
  const land = layoutLand(repo({ a: 60, b: 30 }));
  const shore = shoreOf(land);
  const taken = new Set(land.columns.map((c) => `${c.x.toFixed(2)}:${c.z.toFixed(2)}`));
  expect(shore.length).toBeGreaterThan(20);
  for (const cell of shore) {
    expect(taken.has(`${cell.x.toFixed(2)}:${cell.z.toFixed(2)}`)).toBe(false);
    expect(land.columns.filter((c) => touching(c, cell)).length).toBeGreaterThanOrEqual(2);
  }
  expect(new Set(shore.map((c) => c.island))).toEqual(new Set([0, 1]));
  expect(shoreOf(land)).toBe(shore);
  expect(shoreOf(layoutLand([{ id: "a", folder: "x", lines: 9 }]))).toHaveLength(6);
});

test("the same files give the same land, whatever order they arrive in", () => {
  const files = repo({ a: 80, b: 50, c: 20 });
  const reversed = [...files].reverse();
  const one = placeOf(layoutLand(files), files);
  const two = placeOf(layoutLand(reversed), reversed);
  expect(two).toEqual(one);
});

test("a new file moves no file that was there", () => {
  const before = repo({ a: 80, b: 50, c: 30 });
  const after = [...before, { id: "c/new", folder: "c", region: "r1", lines: 60, born: 10_000 }];
  const was = placeOf(layoutLand(before), before);
  const land = layoutLand(after);
  const is = placeOf(land, after);
  for (const [id, cell] of was) expect([id, is.get(id)]).toEqual([id, cell]);
  expect(is.size).toBe(was.size + 1);
  const fresh = land.columns.find((c) => c.files.includes(after.length - 1))!;
  const beside = land.columns.some(
    (c) => c !== fresh && c.region === fresh.region && touching(c, fresh),
  );
  expect(beside).toBe(true);
});

test("a deleted file keeps its cell and loses its height", () => {
  const files = repo({ a: 60, b: 40 });
  const gone = files.map((f, i) => (i === 5 ? { ...f, deleted: true } : f));
  const live = layoutLand(files);
  const after = layoutLand(gone);
  expect(placeOf(after, gone)).toEqual(placeOf(live, files));
  const column = after.columns.find((c) => c.files.includes(5))!;
  expect([column.deleted, column.tall]).toEqual([true, 0]);
  expect(after.islands[0]!.files).toBe(59);
});

test("a subfolder is one compact patch of its island, not a ring", () => {
  const land = layoutLand(repo({ a: 240 }, 4));
  for (const region of land.regions) {
    const cells = region.columns.map((i) => land.columns[i]!);
    const seen = new Set<number>();
    let largest = 0;
    cells.forEach((_, start) => {
      if (seen.has(start)) return;
      const queue = [start];
      seen.add(start);
      for (let q = 0; q < queue.length; q++) {
        cells.forEach((c, j) => {
          if (!seen.has(j) && touching(cells[queue[q]!]!, c)) {
            seen.add(j);
            queue.push(j);
          }
        });
      }
      largest = Math.max(largest, queue.length);
    });
    expect(largest / cells.length).toBeGreaterThan(0.85);
    const spread =
      cells.reduce((a, c) => a + Math.hypot(c.x - region.x, c.z - region.z), 0) / cells.length;
    expect(spread).toBeLessThan(Math.sqrt((cells.length * HEX_DX * HEX_DZ) / Math.PI));
  }
});

test("islands do not run into each other", () => {
  const land = layoutLand(repo({ a: 300, b: 250, c: 200, d: 90, e: 40, f: 10 }));
  oneCellEach(land);
  for (const a of land.columns) {
    for (const b of land.columns) {
      if (a.island < b.island) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(1.8);
    }
  }
});

test("a column is one file up to 5,000 and then a fixed number of them", () => {
  expect(filesPerColumn(1_906)).toBe(1);
  expect(filesPerColumn(5_000)).toBe(1);
  expect(filesPerColumn(5_001)).toBe(5);
  expect(filesPerColumn(20_000)).toBe(10);
  expect(filesPerColumn(80_000)).toBe(50);
});

test("twenty thousand files make about two thousand columns and lose none", () => {
  const files = repo({ a: 9_000, b: 6_000, c: 3_000, d: 2_000 });
  const land = layoutLand(files);
  expect(land.per).toBe(10);
  expect(land.columns.length).toBeLessThan(2_100);
  expect(land.columns.reduce((a, c) => a + c.files.length, 0)).toBe(20_000);
  expect(land.islands.reduce((a, i) => a + i.files, 0)).toBe(20_000);
  oneCellEach(land);
});

test("hundreds of folders are all placed", () => {
  const folders = Object.fromEntries(Array.from({ length: 220 }, (_, i) => [`p${i}`, 3]));
  const land = layoutLand(repo(folders, 1));
  expect(land.islands).toHaveLength(220);
  expect(land.columns).toHaveLength(660);
  oneCellEach(land);
});
