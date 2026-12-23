import { expect, test } from "vite-plus/test";
import type { Life } from "@commitscape/data";
import { firstRows, januaries, weeksOf } from "./lines";

const life = (id: number, first: number): Life => ({
  person: { id, name: `p${id}`, colour: null, login: null },
  state: "active",
  first,
  last: first,
  commits: 1,
  in_window: 0,
  share: 0,
  from: 0,
  counts: [1],
  folders: [],
});

test("a Life is padded to the weeks of the drawing and never runs past them", () => {
  expect(weeksOf({ from: 2, counts: [3, 4, 5] }, 4)).toEqual([0, 0, 3, 4]);
});

test("a long history labels only some of its years", () => {
  const start = Date.UTC(2000, 0, 3) / 1000;
  const years = januaries(start, 52 * 26).map((j) => j.year);
  expect(years.length).toBeLessThanOrEqual(10);
  expect(years.at(-1)).toBe(2025);
});

test("the first rows are the busiest and the reader, by first commit", () => {
  const all = Array.from({ length: 20 }, (_, i) => life(i, 100 - i));
  const byId = new Map(all.map((l) => [l.person.id, l]));
  const rows = firstRows(
    byId,
    all.map((l) => l.person.id),
    byId.get(19) ?? null,
  );
  expect(rows).toHaveLength(13);
  expect(rows[0]?.person.id).toBe(19);
  expect(rows.map((l) => l.first)).toEqual([...rows.map((l) => l.first)].sort((a, b) => a - b));
});
