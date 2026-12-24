import { expect, test } from "vite-plus/test";
import { GIT_FORMAT, type GitBranch, type GitBranches } from "@commitscape/data";
import {
  authorKey,
  axisOf,
  branchesOf,
  inPiece,
  PIECES_MAX,
  piecesOf,
  prefixOf,
  thicknessOf,
} from "./model";

const DAY = 86_400;
const NOW = 5_000 * DAY;

const branch = (name: string, days: number, more: Partial<GitBranch> = {}): GitBranch => ({
  name,
  sha: name,
  at: NOW - days * DAY,
  author: "Ana Vale",
  login: "ana",
  subject: "",
  ahead: 3,
  behind: 9,
  base: "base",
  baseAt: NOW - (days + 1) * DAY,
  merged: false,
  squashed: false,
  parent: null,
  shared: 0,
  ...more,
});

const rowsOf = (branches: GitBranch[], viewer: string | null = null) => {
  const data: GitBranches = {
    v: GIT_FORMAT,
    builtAt: NOW,
    default: "main",
    head: "h",
    total: branches.length,
    inferred: false,
    branches,
    tags: [],
    tagsTotal: 0,
  };
  return branchesOf(data, viewer, NOW).open;
};

const many = (n: number, days: (i: number) => number, who: (i: number) => string) =>
  rowsOf(
    Array.from({ length: n }, (_, i) =>
      branch(`topic/${i}`, days(i), { author: who(i), login: who(i).toLowerCase(), ahead: 1 + i }),
    ),
  );

test("a few branches are each a piece, the newest first", () => {
  const pieces = piecesOf(rowsOf([branch("old", 40), branch("new", 0.1), branch("mid", 3)]));
  expect(pieces.map((p) => p.title)).toEqual(["new", "mid", "old"]);
  expect(pieces.every((p) => p.kind === "branch" && p.open === p.title)).toBe(true);
});

test("never more pieces than the limit, whatever the number of branches", () => {
  for (const n of [3, 30, 300, 3000]) {
    const rows = many(
      n,
      (i) => (i % 17) * 0.4 + 0.01,
      (i) => `person${i % 45}`,
    );
    const pieces = piecesOf(rows);
    expect(pieces.length).toBeLessThanOrEqual(PIECES_MAX);
    expect(pieces.reduce((s, p) => s + p.count, 0)).toBe(n);
  }
});

test("many branches of one person in one state are one piece that says how many", () => {
  const rows = many(
    120,
    (i) => i * 0.01,
    (i) => (i % 3 === 0 ? "Maria Ricks" : `Person ${i}`),
  );
  const pieces = piecesOf(rows);
  const maria = pieces.find((p) => p.title === "Maria Ricks");
  expect(maria?.kind).toBe("group");
  expect(maria?.count).toBe(40);
  expect(maria?.note).toBe("40 branches");
  expect(maria?.filter).toEqual({ author: "maria ricks", state: "flight" });
  expect(maria?.newest).toBeCloseTo(0);
  expect(maria?.oldest).toBeCloseTo(1.17);
});

test("a group says the commits its branches hold once each, and no number when they were not counted", () => {
  const rows = rowsOf([branch("a/1", 1), branch("a/2", 2), branch("a/3", 3)]);
  const sets = { names: ["a/1", "a/2", "a/3"], sets: [{ commits: 4, in: [0, 1, 2] }] };
  expect(piecesOf(rows, 1, sets)[0]?.ahead).toBe(4);
  expect(piecesOf(rows, 1)[0]?.ahead).toBeNull();
});

test("a person's branches in two states are two pieces", () => {
  const rows = rowsOf([
    ...Array.from({ length: 12 }, (_, i) => branch(`a/${i}`, 1 + i)),
    ...Array.from({ length: 12 }, (_, i) => branch(`b/${i}`, 400 + i)),
  ]);
  const pieces = piecesOf(rows, 10);
  expect(pieces.map((p) => `${p.state}:${p.count}`).sort()).toEqual(["abandoned:12", "flight:12"]);
});

test("what does not fit is put together last as the others, with how many", () => {
  const rows = many(
    60,
    (i) => i * 0.5,
    (i) => `person${i}`,
  );
  const pieces = piecesOf(rows, 10);
  expect(pieces).toHaveLength(10);
  const last = pieces.at(-1)!;
  expect(last.kind).toBe("rest");
  expect(last.count).toBe(51);
  expect(last.note).toBe("51 branches by 51 people");
  expect(last.filter).toBeNull();
  expect(pieces.slice(0, -1).every((p) => p.kind !== "rest")).toBe(true);
});

test("a click on a group names the branches it stands for", () => {
  const rows = many(
    40,
    (i) => i,
    (i) => (i < 25 ? "Ana Vale" : "Kim Roe"),
  );
  const [group] = piecesOf(rows).filter((p) => p.kind === "group" && p.title === "Ana Vale");
  const inside = rows.filter((b) => inPiece(b, group!.filter!));
  expect(inside).toHaveLength(25);
  expect(new Set(inside.map((b) => b.name))).toEqual(new Set(group!.names));
});

test("you are called You, and a branch's author is its login when it has one", () => {
  const rows = rowsOf([branch("x", 1)], "ANA");
  expect(piecesOf(rows)[0]?.note).toBe("You");
  expect(authorKey({ login: null, author: "Ana Vale" })).toBe("ana vale");
  expect(authorKey({ login: "Ana", author: "Ana Vale" })).toBe("ana");
});

test("the start the names share is said when it is worth saying", () => {
  expect(prefixOf(["t3/e2e-mac-52977-6-race", "t3/e2e-mac-52977-6-end"])).toBe(
    "t3/e2e-mac-52977-6-",
  );
  expect(prefixOf(["feat/a", "feat/b", "fix/c"])).toBe("feat/");
  expect(prefixOf(["alpha", "beta"])).toBeNull();
  expect(prefixOf(["fix-a", "fixes-b"])).toBeNull();
  expect(prefixOf(["only"])).toBeNull();
});

test("the axis shows hours when everything is young", () => {
  const axis = axisOf([{ oldest: 0.8 }, { oldest: 0.02 }]);
  expect(axis.ticks[0]).toEqual({ at: 0, label: "Now" });
  expect(axis.ticks.slice(1).every((t) => /hour/.test(t.label))).toBe(true);
  expect(axis.ticks.length).toBeGreaterThan(2);
  expect(axis.at(0)).toBe(0);
  expect(axis.at(0.8 * 1.06)).toBeCloseTo(1);
});

test("the axis shows years when the branches are old, and every tick is further along", () => {
  const axis = axisOf([{ oldest: 1500 }, { oldest: 3 }]);
  const labels = axis.ticks.map((t) => t.label);
  expect(labels).toContain("1 year");
  expect(labels).toContain("30 days");
  expect(axis.ticks.every((t, i, all) => i === 0 || t.at - all[i - 1]!.at >= 0.09)).toBe(true);
  expect(axis.ticks.at(-1)!.at).toBeLessThanOrEqual(0.95);
  expect(axis.at(1500)).toBeLessThan(1);
  expect(axis.at(10)).toBeLessThan(axis.at(100));
  expect(axis.at(-5)).toBe(0);
});

test("a branch with more commits is thicker, within a band", () => {
  expect(thicknessOf(0)).toBe(8);
  expect(thicknessOf(1)).toBeLessThan(thicknessOf(30));
  expect(thicknessOf(1_000_000)).toBe(18);
});
