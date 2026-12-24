import { describe, expect, test } from "vite-plus/test";
import type { Profile } from "@commitscape/data";
import { now, schema } from "@commitscape/server";
import { testDb } from "#/test/deps";
import { saveChoices } from "./people";
import { personOf, versusFullOf, versusOf } from "./versus";

const totals = (over: Partial<Profile["totals"]>): Profile["totals"] => ({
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

function profile(
  login: string,
  t: Partial<Profile["totals"]>,
  months: Profile["months"] = [],
  over: Partial<Profile> = {},
): Profile {
  return {
    identity: {
      login,
      githubId: login.length,
      name: login.toUpperCase(),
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
    fetchedAt: now(),
    scope: "public",
    totals: totals(t),
    years: [],
    months,
    calendar: { firstDay: 0, days: [] },
    repositories: [],
    partners: [],
    prs: [],
    read: { prs: 0, prsTotal: 0, requests: 0, complete: true },
    ...over,
  };
}

const month = new Date().toISOString().slice(0, 7);

async function seeded() {
  const db = await testDb();
  const deps = { db, github: { api: "http://github.test" } };
  for (const p of [
    profile(
      "ada",
      {
        prsMerged: 40,
        reviews: 12,
        commits: 900,
        linesAdded: 10_000,
        activeDays: 200,
        longestStreak: 14,
        hoursToMerge: 3,
      },
      [{ month, contributions: 61, prsMerged: 4 }],
    ),
    profile(
      "bo",
      {
        prsMerged: 55,
        reviews: 12,
        commits: 400,
        linesAdded: 8_000,
        activeDays: 230,
        longestStreak: 9,
        hoursToMerge: 1.5,
      },
      [{ month, contributions: 40, prsMerged: 7 }],
    ),
    profile("cy", { commits: 3 }),
    profile("di", { commits: 120, contributions: 140 }, [], {
      years: [
        {
          year: 2025,
          commits: 100,
          prs: 10,
          reviews: 5,
          issues: 3,
          hidden: 2,
          languages: [
            { name: "Rust", colour: "#dea584", commits: 80 },
            { name: "Go", colour: "#00ADD8", commits: 20 },
          ],
        },
        {
          year: 2026,
          commits: 20,
          prs: 0,
          reviews: 0,
          issues: 0,
          hidden: 0,
          languages: [{ name: "Go", colour: "#00ADD8", commits: 20 }],
        },
      ],
      calendar: { firstDay: 20_000, days: Array.from({ length: 500 }, (_, i) => i % 3) },
      repositories: [
        {
          owner: "acme",
          name: "tool",
          private: false,
          stars: 5,
          language: "Rust",
          colour: null,
          commits: 9,
          prsOpened: 0,
          prsMerged: 2,
          reviews: 0,
          linesAdded: 0,
          linesRemoved: 0,
          first: null,
          last: null,
        },
      ],
      partners: [{ login: "ada", avatar: "", reviewedTheirs: 2, reviewedYours: 0 }],
    }),
  ]) {
    await db.insert(schema.profiles).values({
      login: p.identity.login,
      scope: "public",
      identity: JSON.stringify(p.identity),
      identityAt: now(),
      data: JSON.stringify(p),
      fetchedAt: now(),
    });
  }
  await db.insert(schema.user).values([
    { id: "u-ada", name: "Ada", email: "ada@example.com", login: "ada" },
    { id: "u-bo", name: "Bo", email: "bo@example.com", login: "bo" },
  ]);
  return deps;
}

describe("Versus", () => {
  test("two stored Profiles give the winners worked out by hand, and no overall winner", async () => {
    const deps = await seeded();
    const v = await versusOf(deps, "ada", "BO");
    expect(v.rows.map((r) => [r.view, r.winner])).toEqual([
      ["surviving", null],
      ["prsMerged", "b"],
      ["reviews", "tie"],
      ["commits", "a"],
      ["linesAdded", "a"],
      ["activeDays", "b"],
      ["longestStreak", "a"],
      ["hoursToMerge", "b"],
    ]);
    expect(Object.keys(v)).toEqual(["a", "b", "rows"]);
  });

  test("in full: each person's last year, years, languages and traits, the repositories they share, and their reviews of each other", async () => {
    const deps = await seeded();
    const v = await versusFullOf(deps, "di", "ada");
    expect(v.rows.find((r) => r.view === "commits")?.winner).toBe("b");
    const di = v.people.a;
    expect(di.lastYear.days.length).toBeLessThanOrEqual(371);
    expect(di.lastYear.firstDay + di.lastYear.days.length).toBe(20_500);
    expect(di.years.map((y) => [y.year, y.contributions])).toEqual([
      [2025, 120],
      [2026, 20],
    ]);
    expect(di.languages.map((l) => [l.name, l.commits])).toEqual([
      ["Rust", 80],
      ["Go", 40],
    ]);
    expect(di.achievements.length).toBeGreaterThan(0);
    expect(v.shared).toEqual([]);
    expect(v.between).toEqual({ aReviewedB: 2, bReviewedA: 0 });
    await expect(versusFullOf(deps, "di", "DI")).rejects.toThrow("two different people");
  });

  test("a hidden Profile is refused, and so is a person against themselves", async () => {
    const deps = await seeded();
    await saveChoices(deps, "u-bo", "bo", { hidden: true });
    await expect(versusOf(deps, "ada", "bo")).rejects.toThrow(
      "@bo has chosen to stay out of comparisons",
    );
    await expect(versusOf(deps, "bo", "ada")).rejects.toThrow("stay out");
    await expect(versusOf(deps, "ada", "ADA")).rejects.toThrow("two different people");
  });
});

test("the pull requests each person merged in their last year, with lines added and hours to merge, or none when not read", () => {
  const iso = (day: number, hour = 0) => new Date((day * 24 + hour) * 3_600_000).toISOString();
  const pr = (created: number, merged: number | null, additions: number) => ({
    repo: "o/r",
    number: created,
    title: "t",
    state: merged === null ? ("OPEN" as const) : ("MERGED" as const),
    createdAt: iso(created),
    mergedAt: merged === null ? null : iso(merged, 6),
    additions,
    deletions: 0,
    private: false,
    stars: 0,
  });
  const p = profile("cy", {}, [], {
    calendar: { firstDay: 20_000, days: Array.from({ length: 500 }, () => 1) },
    prs: [pr(20_400, 20_401, 12), pr(20_010, 20_011, 5), pr(20_450, null, 3)],
  });
  const at = 20_500 * 86_400;
  expect(personOf(p, null, at).merged).toEqual([{ day: 20_401, added: 12, hours: 30 }]);
  const unread = { ...p, prs: [], read: { prs: 0, prsTotal: 4, requests: 0, complete: false } };
  expect(personOf(unread, null, at).merged).toBeNull();
});

test("the commits and reviews of each Window come from the days GitHub listed, and are left unsaid when it listed none", () => {
  const listed = profile("cy", {}, [], {
    year: {
      firstDay: 20_136,
      commits: Array.from({ length: 365 }, () => 1),
      reviews: Array.from({ length: 365 }, (_, i) => (i >= 335 ? 2 : 0)),
    },
  });
  const at = 20_500 * 86_400;
  expect(personOf(listed, null, at).counted).toEqual({
    "30d": { commits: 30, reviews: 60 },
    "90d": { commits: 90, reviews: 60 },
    "1y": { commits: 365, reviews: 60 },
  });
  expect(personOf(profile("cy", {}), null, at).counted).toBeUndefined();
});
