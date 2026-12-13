import { expect, test } from "vite-plus/test";
import type { ProfileRepo } from "./profile";
import {
  betweenOf,
  sharedRepositories,
  versusRows,
  windowRows,
  windowTotals,
  type VersusSide,
} from "./versus";

const totals = (over: Record<string, number | null>) => ({
  prsOpened: 0,
  prsMerged: 0,
  prsClosed: 0,
  prsOpen: 0,
  reviews: 0,
  commits: 0,
  issues: 0,
  hidden: 0,
  linesAdded: 0,
  linesRemoved: 0,
  hoursToMerge: null,
  activeDays: 0,
  longestStreak: 0,
  currentStreak: 0,
  contributions: 0,
  ...over,
});

const ada: VersusSide = {
  identity: { login: "ada", name: "Ada" },
  totals: totals({
    prsMerged: 40,
    reviews: 12,
    commits: 900,
    linesAdded: 10_000,
    activeDays: 200,
    longestStreak: 14,
    hoursToMerge: 3,
  }),
  surviving: 5_000,
};
const bo: VersusSide = {
  identity: { login: "bo", name: "Bo" },
  totals: totals({
    prsMerged: 55,
    reviews: 12,
    commits: 400,
    linesAdded: null,
    activeDays: 230,
    longestStreak: 9,
    hoursToMerge: 1.5,
  }),
  surviving: null,
};

test("a winner per view, worked out by hand: the higher number, the lower time to merge, ties, and no winner when either is unknown", () => {
  expect(versusRows(ada, bo).map((r) => [r.view, r.a, r.b, r.winner])).toEqual([
    ["surviving", 5_000, null, null],
    ["prsMerged", 40, 55, "b"],
    ["reviews", 12, 12, "tie"],
    ["commits", 900, 400, "a"],
    ["linesAdded", 10_000, null, null],
    ["activeDays", 200, 230, "b"],
    ["longestStreak", 14, 9, "a"],
    ["hoursToMerge", 3, 1.5, "b"],
  ]);
});

const repo = (owner: string, name: string, over: Partial<ProfileRepo> = {}): ProfileRepo => ({
  owner,
  name,
  private: false,
  stars: 10,
  language: "Rust",
  colour: "#dea584",
  commits: 0,
  prsOpened: 0,
  prsMerged: 0,
  reviews: 0,
  linesAdded: 0,
  linesRemoved: 0,
  first: null,
  last: null,
  ...over,
});

test("shared repositories: public ones both worked in, whatever the case of the name, the one where the lesser did most first", () => {
  const mine = [
    repo("acme", "big", { prsMerged: 50 }),
    repo("acme", "small", { commits: 3 }),
    repo("acme", "secret", { private: true, commits: 9 }),
    repo("acme", "solo", { commits: 40 }),
    repo("acme", "idle"),
  ];
  const theirs = [
    repo("ACME", "Big", { commits: 1, stars: 99 }),
    repo("acme", "small", { reviews: 6 }),
    repo("acme", "secret", { commits: 9 }),
    repo("acme", "idle", { commits: 5 }),
  ];
  const shared = sharedRepositories(mine, theirs);
  expect(
    shared.map((r) => [r.name, r.stars, r.a.prsMerged + r.a.commits, r.b.commits + r.b.reviews]),
  ).toEqual([
    ["small", 10, 3, 6],
    ["big", 99, 50, 1],
  ]);
});

test("between two people: each one's reviews of the other, from either Profile, or none", () => {
  const ada = {
    identity: { login: "ada" },
    partners: [{ login: "Bo", avatar: "", reviewedTheirs: 4, reviewedYours: 1 }],
  };
  const bo = {
    identity: { login: "bo" },
    partners: [{ login: "ada", avatar: "", reviewedTheirs: 3, reviewedYours: 2 }],
  };
  expect(betweenOf(ada as never, bo as never)).toEqual({ aReviewedB: 4, bReviewedA: 3 });
  expect(betweenOf(ada as never, { identity: { login: "cy" }, partners: [] } as never)).toBeNull();
});

test("a Window's totals, worked out by hand: the calendar's days in it, the longest run of them, and the pull requests merged in it", () => {
  const at = 20_010 * 86_400 + 3600;
  const pr = (merged: string, created: string, additions: number) => ({
    repo: "a/b",
    number: 1,
    title: "",
    state: "MERGED" as const,
    createdAt: created,
    mergedAt: merged,
    additions,
    deletions: 0,
    private: false,
    stars: 0,
  });
  const day = (d: number, h = 12) => new Date((d * 86_400 + h * 3600) * 1000).toISOString();
  const p = {
    calendar: { firstDay: 20_000, days: [5, 0, 1, 1, 1, 0, 2, 3, 0, 0, 4] },
    prs: [
      pr(day(20_009), day(20_009, 2), 10),
      pr(day(20_008), day(20_007), 30),
      pr(day(20_001), day(20_000), 99),
    ],
    read: { prs: 3, prsTotal: 3, requests: 0, complete: true },
  };
  expect(windowTotals(p, 5, at)).toEqual({
    contributions: 9,
    activeDays: 3,
    longestStreak: 2,
    prsMerged: 2,
    linesAdded: 40,
    hoursToMerge: 17,
  });
  expect(
    windowTotals({ ...p, prs: [], read: { ...p.read, complete: false } }, 5, at).prsMerged,
  ).toBeNull();
  expect(windowRows(windowTotals(p, 5, at), windowTotals(p, 11, at)).map((r) => r.winner)).toEqual([
    "b",
    "b",
    "b",
    "b",
    "b",
    "a",
  ]);
});
