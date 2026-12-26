import { describe, expect, test } from "vite-plus/test";
import type { VersusFull, VersusPerson } from "@commitscape/data";
import { busiest, isRead, score, sideDays, viewRows, winnerOf } from "./model";

const person = (login: string, over: Partial<VersusPerson> = {}): VersusPerson => ({
  identity: {
    login,
    githubId: 1,
    name: `${login[0]?.toUpperCase()}${login.slice(1)} Example`,
    avatar: "",
    bio: null,
    company: null,
    location: null,
    website: null,
    twitter: null,
    followers: 0,
    createdAt: "2020-01-01T00:00:00Z",
    kind: "user",
  },
  totals: {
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
  },
  surviving: null,
  lastYear: { firstDay: 100, days: [] },
  years: [],
  languages: [],
  archetypes: [],
  achievements: [],
  repositories: 0,
  read: { prs: 0, prsTotal: 0, complete: true },
  ...over,
});

const window = {
  contributions: 0,
  activeDays: 10,
  longestStreak: 3,
  prsMerged: 4,
  linesAdded: 100,
  hoursToMerge: 9,
};

const windows = { "30d": window, "90d": window, "1y": window };

const counted = (commits: number, reviews: number) => ({
  "30d": { commits, reviews },
  "90d": { commits, reviews },
  "1y": { commits, reviews },
});

const full = (a: VersusPerson, b: VersusPerson): VersusFull => ({
  a: { identity: a.identity, totals: a.totals, surviving: a.surviving },
  b: { identity: b.identity, totals: b.totals, surviving: b.surviving },
  rows: [],
  people: { a, b },
  shared: [],
  between: null,
});

describe("winnerOf", () => {
  test("the higher leads, the lower time to merge, and nothing without both", () => {
    expect(winnerOf(2, 1)).toBe("a");
    expect(winnerOf(2, 1, true)).toBe("b");
    expect(winnerOf(3, 3)).toBe("tie");
    expect(winnerOf(null, 3)).toBeNull();
    expect(winnerOf(0, 0)).toBeNull();
  });
});

describe("viewRows", () => {
  const a = person("ada", { windows, counted: counted(20, 1), surviving: 50 });
  const b = person("bo", {
    windows: { ...windows, "1y": { ...window, hoursToMerge: 2, activeDays: 30 } },
    counted: counted(5, 9),
    surviving: 500,
  });

  test("a Window counts that Window, and lines that still run count everything", () => {
    const rows = viewRows(full(a, b), "1y");
    expect(rows.map((r) => [r.id, r.winner])).toEqual([
      ["commits", "a"],
      ["activeDays", "b"],
      ["longestStreak", "tie"],
      ["hoursToMerge", "b"],
      ["prsMerged", "tie"],
      ["reviews", "b"],
      ["linesAdded", "tie"],
      ["surviving", "b"],
    ]);
  });

  test("the score names how many each leads and never a total", () => {
    const rows = viewRows(full(a, b), "1y");
    expect(score(rows, a, b, "a")).toBe("You lead one, Bo leads four");
    expect(score(rows, a, b, null)).toBe("Ada leads one, Bo leads four");
    expect(score(rows, a, b, "b")).toBe("Ada leads one, you lead four");
  });

  test("both are read only when neither side waits for more", () => {
    const partly = { prs: 0, prsTotal: 9, complete: false };
    const newer = { prs: 9, prsTotal: 9, complete: true, reading: true };
    expect(isRead(full(a, b))).toBe(true);
    expect(isRead(full({ ...a, read: partly }, b))).toBe(false);
    expect(isRead(full(a, { ...b, read: newer }))).toBe(true);
    expect(isRead(full(a, { ...b, read: newer, counted: undefined }))).toBe(false);
  });

  test("without counted commits the view says nothing", () => {
    const rows = viewRows(full(person("ada", { windows }), b), "1y");
    expect(rows[0]).toMatchObject({ a: null, b: 5, winner: null });
  });
});

describe("the days of a side", () => {
  test("are the last days up to today, empty where the calendar has none", () => {
    const days = sideDays(
      person("ada", { lastYear: { firstDay: 100, days: [1, 2, 3] } }),
      "30d",
      102,
    );
    expect(days).toHaveLength(30);
    expect(days.slice(-3)).toEqual([1, 2, 3]);
    expect(days[0]).toBe(0);
  });

  test("the busiest week is the latest of equals", () => {
    const days = new Array<number>(60).fill(0);
    days[5] = 3;
    days[30] = 3;
    expect(busiest(days, 20_000)).toBe(
      `busiest in the week to ${new Date((20_000 - 59 + 36) * 86_400_000).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" })}`,
    );
    expect(busiest(new Array<number>(30).fill(0), 20_000)).toBeNull();
  });
});
