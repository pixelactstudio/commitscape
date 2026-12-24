import { describe, expect, test } from "vite-plus/test";
import { GIT_FORMAT, type GitBranch, type GitBranches, type PersonRow } from "@commitscape/data";
import {
  branchesOf,
  changedLast,
  deleteCommand,
  forkNote,
  headline,
  note,
  since,
  silentBranches,
} from "./model";

const DAY = 86_400;
const NOW = 2_000 * DAY;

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
  baseAt: NOW - (days + 5) * DAY,
  merged: false,
  squashed: false,
  parent: null,
  shared: 0,
  ...more,
});

const read = (branches: GitBranch[]): GitBranches => ({
  v: GIT_FORMAT,
  builtAt: NOW,
  default: "main",
  head: "h",
  total: branches.length,
  inferred: false,
  branches,
  tags: [],
  tagsTotal: 0,
});

const person = (login: string, days: number): PersonRow => ({
  person: { id: 1, name: "Ana Vale", colour: null, login },
  commits: 1,
  co_authored: 0,
  active_days: 1,
  first: NOW - 900 * DAY,
  last: NOW - days * DAY,
  lines_added: null,
  lines_removed: null,
  areas: 0,
  identities: 1,
  state: null,
  last_commit: NOW - days * DAY,
  bulk: 0,
});

describe("branchesOf", () => {
  test("splits open from merged, drops the default and counts bots apart", () => {
    const got = branchesOf(
      read([
        branch("main", 0),
        branch("old", 200),
        branch("fresh", 1),
        branch("done", 4, { merged: true, squashed: true }),
        branch("moved", 5, { merged: true, rebased: true }),
        branch("robot", 1, { bot: true }),
      ]),
      "ANA",
    );
    expect(got.open.map((b) => [b.name, b.state, b.you, b.position])).toEqual([
      ["fresh", "flight", true, 2],
      ["old", "abandoned", true, 1],
    ]);
    expect(got.merged.map((b) => [b.name, b.how])).toEqual([
      ["done", "Squashed"],
      ["moved", "Rebased"],
    ]);
    expect(got.bots).toBe(1);
  });
});

describe("headline and note", () => {
  const of = (branches: GitBranch[]) => branchesOf(read(branches), null);

  test("says what has not moved, singular and plural", () => {
    expect(headline(of([branch("a", 1), branch("b", 100), branch("c", 100)]))).toBe(
      "2 of 3 branches have not moved in 90 days",
    );
    expect(headline(of([branch("a", 1), branch("b", 100)]))).toBe(
      "1 of 2 branches has not moved in 90 days",
    );
    expect(headline(of([branch("a", 2 / 24)]))).toBe("One branch, and it moved 2 hours ago");
    expect(headline(of([branch("main", 0)]))).toBe("No branch besides main");
    expect(headline(of([branch("a", 1), branch("b", 2)]))).toBe(
      "2 branches, and none has been left for 90 days",
    );
  });

  test("with many branches the note says what the old ones hold", () => {
    const branches = Array.from({ length: 41 }, (_, i) => branch(`b${i}`, i < 2 ? 100 : 1));
    expect(note(of(branches))).toContain("They hold 6 of the 123 commits");
  });
});

describe("since", () => {
  test("hours, days and years", () => {
    expect(since(NOW - 3600, NOW)).toBe("1 hour ago");
    expect(since(NOW - 60, NOW)).toBe("under an hour ago");
    expect(since(NOW - DAY, NOW)).toBe("yesterday");
    expect(since(NOW - 702 * DAY, NOW)).toBe("702 days ago");
    expect(since(NOW - 1461 * DAY, NOW)).toBe("4 years ago");
  });
});

describe("deleteCommand", () => {
  test("plain names stand as they are", () => {
    expect(deleteCommand(["a", "fix/redirect-loop"])).toBe(
      "git push origin --delete a fix/redirect-loop",
    );
  });

  test("a name the shell would act on is quoted", () => {
    expect(deleteCommand(["x;rm${IFS}-rf", "it's", "-n"])).toBe(
      "git push origin --delete -- 'x;rm${IFS}-rf' 'it'\\''s' '-n'",
    );
  });
});

describe("silentBranches", () => {
  const data = branchesOf(read([branch("a", 400), branch("b", 200, { ahead: 8 })]), null);

  test("an author seen lately is not silent", () => {
    expect(silentBranches(data, [person("ana", 3)])).toEqual([]);
  });

  test("else the newest sign of them decides, most commits first", () => {
    expect(silentBranches(data, []).map((b) => [b.name, b.presence])).toEqual([
      ["b", "quiet"],
      ["a", "gone"],
    ]);
  });
});

test("changedLast is the latest holder who is not the author", () => {
  const holder = (name: string, login: string, last: number) => ({
    name,
    login,
    files: 1,
    commits: 1,
    last,
    maintainer: false,
  });
  expect(
    changedLast(
      [holder("Ana Vale", "ana", 9), holder("Kim Roe", "kim", 5), holder("Lee Fox", "lee", 7)],
      { author: "Ana Vale", login: "ana" },
    ),
  ).toBe("Lee");
  expect(changedLast([], { author: "Ana Vale", login: null })).toBe(null);
});

test("forkNote", () => {
  expect(forkNote(39, "atlas", true)).toBe(
    "39 more open pull requests come from forks, so their branches are not in atlas.",
  );
  expect(forkNote(1, "atlas", false)).toBe(
    "1 open pull request comes from a fork, so its branch is not in atlas.",
  );
});
