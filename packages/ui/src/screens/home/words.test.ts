import { expect, test } from "vite-plus/test";
import type { LatelyEvent, MyRepository, NeedItem, PersonDays } from "@commitscape/data";
import {
  age,
  feedHref,
  feedText,
  needWords,
  waitNote,
  waitTitle,
  weekWords,
  yearTotals,
  yourRepositories,
} from "./words";

const DAY = 86_400;

test("an age fits a column", () => {
  expect(age(0, 90)).toBe("2m");
  expect(age(0, 3 * 3600)).toBe("3h");
  expect(age(0, 2 * DAY)).toBe("2d");
  expect(age(0, 630 * DAY)).toBe("21mo");
  expect(age(null, 5)).toBe("");
});

test("what waits says why it is yours and names nobody it does not know", () => {
  const review = {
    kind: "review",
    title: "Typed search params",
    url: "u",
    who: null,
    files: 3,
    additions: 40,
    deletions: 8,
    checks: null,
    approvers: [],
  } as unknown as NeedItem;
  expect(needWords(review).reason).toBe("Your review was asked for. 3 files, 48 lines.");
  const hotspot = {
    kind: "hotspot",
    repo: "a/b",
    path: "src/x y.ts",
    owner: "Tom",
    yours: 6,
    commits: 22,
  } as unknown as NeedItem;
  expect(needWords(hotspot).href).toBe("/gh/a/b?screen=code&code=src%2Fx%20y.ts");
  expect(waitTitle(0)).toBe("Nothing waits for you");
  expect(waitTitle(1)).toBe("One thing waits for you");
  expect(waitTitle(6)).toBe("Six things wait for you");
  expect(waitNote(1, "2m ago")).toBe(
    "Pull requests from all of GitHub, the rest from 1 repository with a Report, checked 2m ago.",
  );
  expect(waitNote(3, null)).toBe(
    "Pull requests from all of GitHub, the rest from 3 repositories with a Report.",
  );
  expect(waitNote(0, null)).toBe("Pull requests from all of GitHub.");
});

test("a fix says how large the upgrade is when the version in use is known", () => {
  const vulnerable = {
    kind: "vulnerable",
    repo: "a/b",
    name: "pad",
    version: "1.2.0",
    severity: "high",
    fixed: "1.4.1",
    advisories: 1,
  } as unknown as NeedItem;
  expect(needWords(vulnerable).reason).toBe("High severity. 1.4.1 fixes it, a minor upgrade.");
  expect(needWords({ ...vulnerable, version: "^1.2.0" } as NeedItem).reason).toBe(
    "High severity. 1.4.1 fixes it.",
  );
  expect(needWords(vulnerable).action).toBe("See the fix");
  expect(needWords({ ...vulnerable, fixed: null } as NeedItem).action).toBe("See it");
});

test("a release says how many commits it holds and opens by its tag, whatever its name", () => {
  const release = {
    kind: "release",
    repo: "northwind/atlas",
    title: "Typed links",
    tag: "v3.1.0",
    count: 316,
    yourCommits: 13,
  } as unknown as LatelyEvent;
  expect(feedText(release)).toBe(
    "atlas Typed links was released with 316 commits, 13 of them yours",
  );
  expect(feedText({ ...release, count: 1, yourCommits: 1 })).toBe(
    "atlas Typed links was released with 1 commit, all yours",
  );
  expect(feedText({ ...release, count: null })).toBe("atlas Typed links was released");
  expect(feedHref(release)).toBe("/gh/northwind/atlas?screen=releases&tag=v3.1.0");
});

test("a week in a repository", () => {
  const repo = {
    state: "ready",
    yours: [0, 0, 0, 0, 0, 1, 1],
    week: { commits: 2, bots: 0, people: 1, merged: 0, newcomers: 0 },
  } as unknown as MyRepository;
  expect(weekWords(repo)).toBe("2 commits, all yours");
  expect(weekWords({ ...repo, week: { ...repo.week!, commits: 9, people: 3, bots: 4 } })).toBe(
    "9 commits by 3 people, 4 by bots",
  );
  expect(weekWords({ ...repo, week: null })).toBe("Not read");
});

const days = {
  made: [10, 8],
  reviewed: [2, 0],
  before: { made: 8, reviewed: 2 },
  repositories: [
    { owner: "a", name: "big", made: [9, 8], reviewed: [2, 0], total: 19 },
    { owner: "a", name: "small", made: [1, 0], reviewed: [0, 0], total: 1 },
  ],
  others: { repositories: 3, made: 4, reviewed: 0 },
} as unknown as PersonDays;

test("the year beside the one before, and where it went", () => {
  expect(yearTotals(days).title).toBe(
    "20 contributions in 12 months, 100% more than the year before",
  );
  const found = yourRepositories([], days, 1);
  expect(found.rows.map((r) => r.id)).toEqual(["a/big"]);
  expect(found.rows[0]!.days).toEqual([11, 8]);
  expect(found.rest).toBe(4);
  expect(found.restContributions).toBe(5);
});
