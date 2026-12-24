import { expect, test } from "vite-plus/test";
import type { Fall, Falls, Land } from "@commitscape/data";
import {
  bareGround,
  change,
  choices,
  dealt,
  groundOf,
  headline,
  heldIn,
  narrowFalls,
  narrowLand,
  shareWords,
  standingOf,
  whoNext,
  whoseOf,
} from "./model";

const fall = (id: number, lines: number, over: Partial<Fall> = {}): Fall => ({
  person: { id, name: id === 1 ? "Jordan Ellis" : `Person ${id}`, colour: null, login: `p${id}` },
  lines,
  files: 1,
  share: lines / 100,
  nobody_after: (24 + lines) / 100,
  by_folder: [lines, 0],
  parts: [],
  parts_total: 10,
  lost: [],
  next: { person: { id: 2, name: "Priya Nair", colour: null, login: null }, parts: 9, lines: 5 },
  ...over,
});

const falls: Falls = {
  lines: 100,
  nobody: 24,
  folders: [
    { path: "core/", lines: 60, nobody: 4 },
    { path: "web/", lines: 40, nobody: 20 },
  ],
  people: [fall(1, 26), fall(2, 20), fall(3, 10), fall(4, 5), fall(5, 4), fall(6, 1)],
  people_total: 6,
};

test("the finding says in words how much code would be left without an owner", () => {
  const jordan = falls.people[0]!;
  expect(headline(falls, jordan, false)).toBe(
    "Without Jordan, half the code would have no Active owner",
  );
  expect(headline(falls, jordan, true)).toBe(
    "Without you, half the code would have no Active owner",
  );
  expect(headline(falls, null, false)).toBe("A quarter of the code has no Active owner");
  expect(headline({ ...falls, nobody: 0 }, null, false)).toBe(
    "Every line of code has an Active owner",
  );
  expect(shareWords(0.41)).toBe("41% of the code");
});

test("who would know the parts next is named", () => {
  expect(whoNext(falls, falls.people[0]!, false)).toBe(
    "Priya knows 9 of Jordan’s 10 parts best after them.",
  );
  expect(whoNext(falls, null, false)).toBeNull();
});

test("the reader and the chosen person are always among the choices", () => {
  const ids = (chosen: Fall | null, viewer: string | null) =>
    choices(falls.people, chosen, viewer, new Map()).map((p) => p.person.id);
  expect(ids(null, null)).toEqual([1, 2, 3, 4]);
  expect(ids(falls.people[4]!, null)).toEqual([1, 2, 3, 5]);
  expect(ids(falls.people[4]!, "P6")).toEqual([1, 2, 5, 6]);
});

const LAND: Land = {
  window: "1y",
  files: 12,
  lines: 100,
  commits: 1,
  land: [
    { path: "core/a.rs", lines: 20, commits: 1, person: 1, state: "active" },
    { path: "web/ui/b.rs", lines: 10, commits: 1, person: 7, state: "gone" },
  ],
  rest: [
    { folder: "core/", files: 40, lines: 40, commits: 0 },
    { folder: "web/", files: 60, lines: 30, commits: 0 },
  ],
  people: [],
};

test("the land has the longest files by name and the smaller ones of each folder as columns of their average", () => {
  const ground = groundOf(LAND, falls);
  expect(ground.folders.map((f) => [f.name, f.pieces, f.smaller])).toEqual([
    ["core", 40, 40],
    ["web", 60, 60],
  ]);
  expect(ground.columns.slice(0, 2).map((c) => [c.path, c.part, c.folder])).toEqual([
    ["core/a.rs", "", 0],
    ["web/ui/b.rs", "ui", 1],
  ]);
  const smaller = ground.columns.filter((c) => c.path === null && c.folder === 1);
  expect(smaller).toHaveLength(60);
  expect(new Set(smaller.map((c) => c.lines))).toEqual(new Set([0.5]));
});

test("a change of person moves no column, and says of each folder what it holds", () => {
  const ground = groundOf(LAND, falls);
  const count = (folder: number, stands: string, standing: readonly string[]) =>
    ground.columns.filter(
      (c, i) => c.path === null && c.folder === folder && standing[i] === stands,
    ).length;
  const now = standingOf(ground, falls, null);
  expect([count(0, "stays", now), count(0, "goes", now), count(0, "none", now)]).toEqual([
    36, 0, 4,
  ]);
  const gone = standingOf(ground, falls, falls.people[0]!);
  expect(gone[0]).toBe("goes");
  expect(gone[1]).toBe("none");
  expect([count(0, "stays", gone), count(0, "goes", gone), count(0, "none", gone)]).toEqual([
    30, 6, 4,
  ]);
  expect([count(1, "stays", gone), count(1, "goes", gone), count(1, "none", gone)]).toEqual([
    40, 0, 20,
  ]);
});

test("the files of somebody who is not Active are theirs, not nobody's", () => {
  const ground = groundOf(LAND, falls);
  const whose = whoseOf(ground, fall(7, 20, { by_folder: [0, 20] }), false);
  expect(whose[1]).toBe("theirs");
  const web = whose.filter((_, i) => i > 1 && ground.columns[i]!.folder === 1);
  expect(web.filter((w) => w === "none")).toHaveLength(0);
  expect(web.filter((w) => w === "theirs")).toHaveLength(20);
});

test("a Report without what falls draws its longest files only", () => {
  const ground = bareGround(LAND);
  expect(ground.columns.map((c) => c.path)).toEqual(["core/a.rs", "web/ui/b.rs"]);
  expect(standingOf(ground, null, null)).toEqual(["stays", "none"]);
});

test("pieces are dealt by weight, and none is forgotten while there are enough", () => {
  expect(dealt(10, [1, 1])).toEqual([5, 5]);
  expect(dealt(10, [1_000, 1, 0])).toEqual([9, 1, 0]);
  expect(dealt(1, [3, 2, 1]).reduce((a, b) => a + b)).toBe(1);
  expect(dealt(4, [0, 0])).toEqual([4, 0]);
});

test("the change says what it is a share of", () => {
  expect(change(falls, falls.people[0]!)).toBe(
    "Now 24% of the code has no Active owner, then it would be 50%.",
  );
  expect(change(falls, null)).toBeNull();
});

test("a folder without code is left out, and what a person holds stays with its folder", () => {
  const ground = groundOf(
    { ...LAND, rest: [{ folder: "docs/", files: 3, lines: 90, commits: 0 }, ...LAND.rest] },
    { ...falls, folders: [{ path: "docs/", lines: 0, nobody: 0 }, ...falls.folders] },
  );
  expect(ground.folders.map((f) => f.name)).toEqual(["core", "web"]);
  expect(heldIn(fall(1, 26, { by_folder: [0, 26, 0] }), ground.folders)).toEqual([26, 0]);
});

test("a Focus on a folder narrows what falls and the land to it", () => {
  const only = narrowFalls(falls, "web/")!;
  expect([only.lines, only.nobody, only.folders.length]).toEqual([40, 20, 1]);
  expect(narrowFalls(falls, "web/ui/")).toBeNull();
  const people = narrowFalls({ ...falls, people: [fall(1, 26, { by_folder: [6, 20] })] }, "web/")!;
  expect([people.people[0]!.lines, people.people[0]!.nobody_after]).toEqual([20, 1]);
  const land = narrowLand(LAND, "web/");
  expect([land.land.map((f) => f.path), land.files, land.lines]).toEqual([
    ["web/ui/b.rs"],
    61,
    40,
  ]);
});
