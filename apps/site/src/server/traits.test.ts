import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { ARCHETYPES, type Profile } from "@commitscape/data";
import { now, schema } from "@commitscape/server";
import { testDb } from "#/test/deps";
import { STORED_ONLY } from "./profiles";
import { traitsOf } from "./traits";

test("CONTEXT.md states every Archetype's rule as the code does", () => {
  const glossary = readFileSync(new URL("../../../../CONTEXT.md", import.meta.url), "utf8");
  for (const a of ARCHETYPES)
    expect(glossary).toContain(
      `- **${a.title}**: ${a.rule.charAt(0).toLowerCase()}${a.rule.slice(1)}`,
    );
});

test("a person reads the same Archetype of themselves as everyone does, whatever their private work adds", async () => {
  const db = await testDb();
  const profile = (scope: Profile["scope"], reviews: number): Profile => ({
    identity: {
      login: "ada",
      githubId: 1,
      name: "Ada",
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
    scope,
    totals: {
      prsOpened: 30,
      prsMerged: 30,
      prsClosed: 0,
      prsOpen: 0,
      reviews,
      commits: 100,
      issues: 0,
      hidden: 0,
      linesAdded: 900,
      linesRemoved: 100,
      hoursToMerge: 1,
      activeDays: 10,
      longestStreak: 3,
      currentStreak: 0,
      contributions: 200,
    },
    years: [],
    months: [],
    calendar: { firstDay: 0, days: [] },
    repositories: [],
    partners: [],
    prs: [],
    read: { prs: 0, prsTotal: 0, requests: 0, complete: true },
  });
  for (const p of [profile("public", 5), profile("self", 1_200)])
    await db.insert(schema.profiles).values({
      login: "ada",
      scope: p.scope,
      identity: JSON.stringify(p.identity),
      identityAt: now(),
      data: JSON.stringify(p),
      fetchedAt: now(),
    });
  const deps = { db, github: { api: "http://github.test" } };
  const own = await traitsOf(deps, { ...STORED_ONLY, login: async () => "ada" }, "ada");
  const others = await traitsOf(deps, STORED_ONLY, "ada");
  expect(own.archetypes.map((a) => a.id)).toEqual(["builder"]);
  expect(own.archetypes).toEqual(others.archetypes);
  expect(own.checks).toEqual(others.checks);
  const reached = (of: typeof own) =>
    of.achievements.find((a) => a.id === "reviews-1000")?.earned ?? false;
  expect([reached(own), reached(others)]).toEqual([true, false]);
});
