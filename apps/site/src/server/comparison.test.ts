import { expect, test } from "vite-plus/test";
import { now, schema, seedIndex } from "@commitscape/server";
import { fakeEngine, packed, signedIn, testDeps } from "#/test/deps";
import { comparisonOf, releaseTide } from "./comparison";

const { pullRequests, pullReviews, repositories } = schema;

const DAY = 86_400;
const AT = now();
const sha = (n: number) => n.toString(16).padStart(40, "0");

const answers: Record<string, unknown> = {
  "/api/vitals": {
    status: "active",
    last_commit: AT - DAY,
    maintainers: [{}, {}],
    bus_factor: 1,
    code_lines: 900,
    releases: { in_year: 2, typical_gap_days: 6 },
    knowledge: { lines: 900, active_share: 0.75 },
  },
  "/api/people": {
    basis: { commits: 4, people: 2 },
    people: [
      { person: { id: 1, name: "Ada", login: "Ada" }, commits: 3, co_authored: 1 },
      { person: { id: 3, name: "Cy", login: null }, commits: 2, co_authored: 2 },
      { person: { id: 2, name: "Bo", login: null }, commits: 1 },
    ],
    bus_factor: { people: [{ person: { id: 1 }, commits: 3 }] },
  },
  "/api/ages": {
    by: "lines",
    years: [new Date(AT * 1000).getUTCFullYear(), 2019],
    lines: [700, 300],
  },
  "/api/outline": {
    language: { name: "Rust", share: 0.9 },
    year: { commits: 5 },
    weeks_start: AT - 156 * 7 * DAY,
    weeks: [...Array.from({ length: 155 }, () => 0), 5],
  },
};

async function setUp() {
  const deps = await testDeps({
    engine: fakeEngine(({ body }) => answers[body.path as string]),
  });
  const facts = {
    fullName: "acme/rocket",
    stars: 12,
    license: "MIT",
    description: "A rocket",
    languages: [
      { name: "Rust", bytes: 300 },
      { name: "Shell", bytes: 100 },
    ],
  };
  await deps.db.insert(repositories).values([
    {
      id: "acme/rocket",
      owner: "acme",
      name: "rocket",
      githubId: 1,
      status: "ok",
      facts: JSON.stringify(facts),
      factsAt: now(),
      reportKey: "reports/gh/acme/rocket/b1",
      reportAt: 500,
      pullsReadAt: AT,
      reportMeta: { name: "acme/rocket" } as never,
    },
    {
      id: "acme/secret",
      owner: "acme",
      name: "secret",
      githubId: 2,
      isPrivate: true,
      status: "private",
      installationId: 9,
      facts: JSON.stringify({ ...facts, fullName: "acme/secret", description: "Hidden" }),
      factsAt: now(),
      reportKey: "reports/gh/acme/secret/b1",
      reportAt: 500,
      reportMeta: { name: "acme/secret" } as never,
    },
  ]);
  const commit = (n: number, ago: number) => ({
    sha: sha(n),
    at: AT - ago * DAY,
    arrival: AT - ago * DAY,
    person: 1,
    files: [1],
    mainline: true,
  });
  const si = await seedIndex(deps.db, "acme/rocket", {
    anchor: AT,
    persons: [{ id: 1, name: "Ada", login: "Ada" }],
    files: [{ file: 1, path: "a.ts" }],
    commits: [commit(1, 400), commit(2, 30), commit(3, 20), commit(4, 10), commit(5, 1)],
    releases: {
      "v1.0.0": sha(1),
      "v1.1": sha(3),
      "v1.1.0": sha(3),
      v1: sha(3),
      "v1.1.0-rc.1": sha(2),
      nightly: sha(4),
    },
  });
  await packed(deps.db, si);
  await deps.db.insert(pullRequests).values({
    repoId: "acme/rocket",
    number: 1,
    author: "bo",
    state: "MERGED",
    title: "One",
    createdAt: AT - 10 * DAY,
    mergedAt: AT - 5 * DAY,
    updatedAt: AT - 5 * DAY,
    additions: 1,
    deletions: 0,
  });
  await deps.db.insert(pullReviews).values(
    [
      { reviewer: "ada", firstAt: AT - 10 * DAY + 3600 },
      { reviewer: "scanner[bot]", firstAt: AT - 10 * DAY + 60 },
    ].map((r) => ({ repoId: "acme/rocket", number: 1, reviews: 1, ...r })),
  );
  return { deps, si };
}

test("one answer holds every number, word and drawing of each repository, and nothing of one the viewer cannot open", async () => {
  const { deps } = await setUp();
  const { sides } = await comparisonOf(
    deps,
    { ...signedIn(), login: async () => null },
    ["acme/rocket", "acme/secret"],
    AT,
  );
  const [rocket, secret] = sides;
  expect(rocket?.numbers).toEqual({
    maintainers: 2,
    busFactor: 1,
    people: 2,
    lines: 900,
    stars: 12,
    commits: 5,
    merged: 1,
    firstReview: 3600,
    releases: 2,
    withoutActiveOwner: 0.25,
    oldCode: 0.3,
    scorecard: null,
  });
  expect(rocket?.words).toMatchObject({
    status: "active",
    language: { name: "Rust", share: 0.9 },
    licence: "MIT",
  });
  expect(rocket?.people.map((p) => [p.name, p.held, p.you])).toEqual([
    ["Ada", true, false],
    ["Bo", false, false],
  ]);
  expect(rocket?.age[0]).toEqual({ year: 2019, lines: 300 });
  expect(rocket?.releaseGap).toBe(6);
  expect(rocket?.weeks?.commits).toHaveLength(156);
  expect(rocket?.weeks?.commits.reduce((a, b) => a + b, 0)).toBe(5);
  expect(rocket?.reviews).toEqual({ waits: [3600], pulls: 1, withinDay: 1 });
  expect(rocket?.yours).toBeNull();
  expect(secret?.lookup.status).toBe("not_found");
  expect(secret?.numbers.stars).toBeNull();
  expect(JSON.stringify(secret)).not.toContain("Hidden");
  await expect(
    comparisonOf(deps, { ...signedIn(), login: async () => null }, ["acme/rocket"], AT),
  ).rejects.toMatchObject({ status: 400 });
});

test("the language is the Report's, with GitHub's bytes only where it names none, and files are no lines", async () => {
  const { deps, si } = await setUp();
  await packed(deps.db, si, "packs/test/by-files/head-b1.pack");
  const ages = answers["/api/ages"];
  const outline = answers["/api/outline"];
  answers["/api/ages"] = { by: "files", years: [2019], lines: [300] };
  answers["/api/outline"] = { language: null };
  const { sides } = await comparisonOf(
    deps,
    { ...signedIn(), login: async () => null },
    ["acme/rocket", "acme/secret"],
    AT,
  );
  answers["/api/ages"] = ages;
  answers["/api/outline"] = outline;
  expect(sides[0]?.words.language).toEqual({ name: "Rust", share: 0.75 });
  expect(sides[0]?.numbers.commits).toBe(4);
  expect(sides[0]?.weeks).toBeNull();
  expect(sides[0]?.numbers.oldCode).toBeNull();
  expect(sides[0]?.age).toEqual([]);
});

test("one that turned private a moment ago shows a stranger none of its commits, reviews or releases", async () => {
  const { deps } = await setUp();
  await deps.db.update(repositories).set({ isPrivate: true });
  const { sides } = await comparisonOf(
    deps,
    { ...signedIn(), login: async () => null },
    ["acme/rocket", "acme/secret"],
    AT,
  );
  for (const side of sides) {
    expect(side.lookup.status).toBe("not_found");
    expect(side).toMatchObject({ weeks: null, reviews: null, tide: null, people: [] });
    expect(side.numbers.stars).toBeNull();
  }
});

test("the tide rises with each commit that lands and falls with each stable release, once for all its tags", async () => {
  const { deps, si } = await setUp();
  const tide = await releaseTide(deps.db, si, AT);
  const of = (ago: number) => tide?.waiting.at(-1 - ago);
  expect(tide?.waiting).toHaveLength(365);
  expect([of(31), of(30), of(20), of(10), of(1), of(0)]).toEqual([0, 1, 0, 1, 2, 2]);
  expect(tide?.releases).toEqual([{ name: "v1.1.0", at: AT - 20 * DAY, waited: 2 }]);
});

test("a repository that never released has no tide", async () => {
  const { deps } = await setUp();
  const si = await seedIndex(deps.db, "acme/secret", {
    anchor: AT,
    persons: [{ id: 1, name: "Ada", login: "Ada" }],
    files: [{ file: 1, path: "a.ts" }],
    commits: [{ sha: sha(9), at: AT - DAY, person: 1, files: [1], mainline: true }],
    releases: { nightly: sha(9) },
  });
  expect(await releaseTide(deps.db, si, AT)).toBeNull();
});
