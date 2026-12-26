import { describe, expect, test } from "vite-plus/test";
import { schema, seedIndex, type Db } from "@commitscape/server";
import { testDb } from "#/test/deps";
import { movedTo } from "./listed-days";
import { personDaysOf } from "./person-days";
import { saveChoices } from "./people";
import type { ProfileViewer } from "./profiles";
import { togetherOf } from "./together";

const { personDays, profiles, pullRequests, pullReviews, repoPeople, repositories, user } = schema;

const DAY = 86_400;
const AT = Date.UTC(2026, 11, 20, 12) / 1000;
const TODAY = Math.floor(AT / DAY);
const sha = (n: number) => n.toString(16).padStart(40, "0");
const iso = (day: number) => new Date(day * DAY * 1000 + 8 * 3_600_000).toISOString();

type Given = { repo: string; private?: boolean; days: [number, number][] };

function github(
  commits: Given[],
  reviews: Given[] = [],
  busy?: (from: string, to: string) => boolean | "silent",
  before: { private: boolean; n: number }[] = [],
) {
  const counted = before.map((b) => ({
    repository: { isPrivate: b.private },
    contributions: { totalCount: b.n },
  }));
  const asked: { from: string; to: string }[] = [];
  const fetcher = (async (_url: string, init: RequestInit) => {
    const { query, variables } = JSON.parse(String(init.body)) as {
      query: string;
      variables: { from: string; to: string };
    };
    if (query.includes("totalCommitContributions"))
      return Response.json({
        data: {
          user: {
            days: {
              totalCommitContributions: 40,
              totalPullRequestContributions: 5,
              totalPullRequestReviewContributions: 7,
              commitContributionsByRepository: counted,
              pullRequestContributionsByRepository: [],
              pullRequestReviewContributionsByRepository: counted,
            },
          },
        },
      });
    asked.push({ from: variables.from, to: variables.to });
    const cut = busy?.(variables.from, variables.to) ?? false;
    if (cut === "silent") return new Response("", { status: 502 });
    const inside = (day: number) => iso(day) >= variables.from && iso(day) <= variables.to;
    const of = (list: Given[]) =>
      list.map((g) => ({
        repository: { nameWithOwner: g.repo, isPrivate: g.private ?? false },
        contributions: {
          pageInfo: { hasNextPage: cut },
          nodes: g.days
            .filter(([day]) => inside(day))
            .map(([day, commitCount]) => ({ occurredAt: iso(day), commitCount })),
        },
      }));
    return Response.json({
      data: {
        user: {
          days: {
            commitContributionsByRepository: of(commits),
            pullRequestContributionsByRepository: [],
            pullRequestReviewContributionsByRepository: of(reviews),
          },
        },
      },
    });
  }) as unknown as typeof fetch;
  return { asked, github: { api: "http://github.test", fetcher } };
}

const as = (login: string | null, sees: string[] = []): ProfileViewer => ({
  login: async () => login,
  token: async () => (login ? `ghu_${login}` : null),
  member: async () => login !== null,
  sees: async (owner, name) => sees.includes(`${owner}/${name}`.toLowerCase()),
});

async function repository(db: Db, name: string, isPrivate = false) {
  const id = `acme/${name}`;
  await db.insert(repositories).values({
    id,
    owner: "acme",
    name,
    isPrivate,
    status: isPrivate ? "private" : "ok",
    reportKey: `r/${name}`,
    reportAt: 300,
  });
  await db.insert(repoPeople).values([
    { repoId: id, reportKey: `r/${name}`, personId: 1, name: "Ada", login: "Ada", commits: 1 },
    { repoId: id, reportKey: `r/${name}`, personId: 2, name: "Bo", login: "bo", commits: 2 },
  ]);
  await seedIndex(db, id, {
    anchor: AT,
    persons: [
      { id: 1, name: "Ada", login: "Ada" },
      { id: 2, name: "Bo", login: "bo" },
    ],
    files: [
      { file: 1, path: "a.ts" },
      { file: 2, path: "b.ts" },
    ],
    commits: [
      { sha: sha(1), at: AT - DAY, person: 1, files: [1], mainline: true },
      { sha: sha(2), at: AT - DAY, person: 2, files: [1], mainline: true },
      { sha: sha(3), at: AT - 2 * DAY, person: 2, files: [1, 2], mainline: true },
    ],
  });
}

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

describe("a year of a person's days", () => {
  test("is read by repository from GitHub once a day, the busiest first, with their place where the Site has a Report", async () => {
    const db = await testDb();
    await repository(db, "rocket");
    const gh = github(
      [
        {
          repo: "acme/Rocket",
          days: [
            [TODAY, 3],
            [TODAY - 200, 2],
          ],
        },
        { repo: "ada/notes", days: [[TODAY - 1, 1]] },
      ],
      [{ repo: "acme/Rocket", days: [[TODAY - 3, 1]] }],
    );
    const deps = { db, github: gh.github };
    const days = await personDaysOf(deps, as("cy"), "Ada", AT);
    expect(days).toMatchObject({
      login: "ada",
      scope: "public",
      source: "github",
      firstDay: TODAY - 364,
      before: { made: 45, reviewed: 7 },
      others: { repositories: 0 },
      unnamed: { repositories: 0 },
    });
    expect(days.repositories.map((r) => [r.name, r.total, r.place])).toEqual([
      ["Rocket", 6, { place: 2, of: 2 }],
      ["notes", 1, null],
    ]);
    expect(days.repositories[0]?.made.at(-1)).toBe(3);
    expect(days.repositories[0]?.reviewed.at(-4)).toBe(1);
    expect([sum(days.made), sum(days.reviewed)]).toEqual([6, 1]);
    const before = gh.asked.length;
    await personDaysOf(deps, as("cy"), "ada", AT + 60);
    expect(gh.asked).toHaveLength(before);
  });

  test("halves a range GitHub cannot list in one go, and counts nothing twice", async () => {
    const long = (from: string, to: string) => Date.parse(to) - Date.parse(from) > 60 * DAY * 1000;
    const gh = github(
      [
        {
          repo: "acme/rocket",
          days: [
            [TODAY, 1],
            [TODAY - 50, 2],
          ],
        },
      ],
      [],
      long,
    );
    const days = await personDaysOf({ db: await testDb(), github: gh.github }, as("cy"), "ada", AT);
    expect(sum(days.made)).toBe(3);
    expect(gh.asked.length).toBeGreaterThan(8);
  });

  test("asks for less when GitHub does not answer for a range", async () => {
    const silent = (from: string, to: string) =>
      Date.parse(to) - Date.parse(from) > 30 * DAY * 1000 && ("silent" as const);
    const notes: Given = {
      repo: "ada/notes",
      days: [
        [TODAY, 1],
        [TODAY - 50, 2],
      ],
    };
    const gh = github([notes], [], silent);
    const days = await personDaysOf({ db: await testDb(), github: gh.github }, as("cy"), "ada", AT);
    expect(days.source).toBe("github");
    expect(sum(days.made)).toBe(3);
  }, 15_000);

  test("private work GitHub names nowhere is counted for the person, and for others only when they chose so", async () => {
    const db = await testDb();
    await db.insert(user).values({ id: "u1", name: "Ada", email: "ada@example.com" });
    const calendar = {
      firstDay: TODAY - 364,
      days: Array.from({ length: 365 }, (_, i) => (i === 364 ? 10 : 0)),
    };
    await db.insert(profiles).values({
      login: "ada",
      scope: "self",
      identity: "{}",
      identityAt: AT,
      data: JSON.stringify({ calendar, years: [{ year: 2026, hidden: 6 }], repositories: [] }),
      fetchedAt: AT,
    });
    const deps = { db, github: github([{ repo: "ada/notes", days: [[TODAY, 1]] }]).github };
    expect((await personDaysOf(deps, as("ada"), "ada", AT)).inPrivate).toBe(6);
    const seen = await personDaysOf(deps, as("cy"), "ada", AT);
    expect([seen.inPrivate, seen.unnamed.made]).toEqual([undefined, 0]);
    await saveChoices({ db }, "u1", "ada", { privateShow: "counts" });
    expect((await personDaysOf(deps, as("cy"), "ada", AT)).unnamed.made).toBe(6);
  });

  test("never gives away private work: not to others by default, counted or named only as chosen, and named only to who could open it", async () => {
    const db = await testDb();
    await db.insert(user).values({ id: "u1", name: "Ada", email: "ada@example.com" });
    await repository(db, "secret", true);
    const work = [
      { repo: "acme/secret", private: true, days: [[TODAY, 4]] as [number, number][] },
      { repo: "ada/notes", days: [[TODAY, 1]] as [number, number][] },
    ];
    const deps = { db, github: github(work).github };
    const own = await personDaysOf(deps, as("ada", ["acme/secret"]), "ada", AT);
    expect(own.repositories.map((r) => r.name)).toEqual(["secret", "notes"]);
    expect(own.inPrivate).toBe(4);
    const seenBy = (viewer: ProfileViewer) => personDaysOf(deps, viewer, "ada", AT);
    const nobody = { repositories: 0, made: 0, reviewed: 0 };

    const hidden = await seenBy(as("cy", ["acme/secret"]));
    expect(JSON.stringify(hidden)).not.toContain("secret");
    expect([hidden.unnamed, sum(hidden.made)]).toEqual([nobody, 1]);

    await saveChoices({ db }, "u1", "ada", { privateShow: "counts" });
    const counted = await seenBy(as("cy", ["acme/secret"]));
    expect(JSON.stringify(counted)).not.toContain("secret");
    expect(counted.unnamed).toEqual({ repositories: 1, made: 4, reviewed: 0 });

    await saveChoices({ db }, "u1", "ada", { privateShow: "named" });
    const stranger = await seenBy(as("cy"));
    expect(JSON.stringify(stranger)).not.toContain("secret");
    expect(stranger.unnamed.made).toBe(4);
    const colleague = await seenBy(as("cy", ["acme/secret"]));
    expect(colleague.repositories.map((r) => [r.name, r.private])).toEqual([
      ["secret", true],
      ["notes", false],
    ]);
    expect(colleague.unnamed).toEqual(nobody);
  });

  test("the year before counts nothing done in private, whoever's token read it, except for the person", async () => {
    const db = await testDb();
    const before = [
      { private: true, n: 6 },
      { private: false, n: 30 },
    ];
    const deps = { db, github: github([], [], undefined, before).github };
    expect((await personDaysOf(deps, as("cy"), "ada", AT)).before).toEqual({
      made: 39,
      reviewed: 1,
    });
    expect((await personDaysOf(deps, as("ada"), "ada", AT)).before).toEqual({
      made: 45,
      reviewed: 7,
    });
  });

  test("leaves out a repository that was public when it was read and is private now", async () => {
    const db = await testDb();
    const gh = github([{ repo: "acme/secret", days: [[TODAY, 4]] }]);
    const deps = { db, github: gh.github };
    expect((await personDaysOf(deps, as("cy"), "ada", AT)).repositories).toHaveLength(1);
    await repository(db, "secret", true);
    expect((await personDaysOf(deps, as("cy"), "ada", AT)).repositories).toEqual([]);
  });

  test("leaves out a repository the Site never read that closed since", async () => {
    const db = await testDb();
    const gh = github([{ repo: "acme/dust", days: [[TODAY, 4]] }]);
    const deps = { db, github: gh.github };
    expect((await personDaysOf(deps, as("cy"), "ada", AT)).repositories).toHaveLength(1);
    await db.insert(schema.closings).values({ key: "name:acme/dust", at: AT + 1 });
    expect((await personDaysOf(deps, as("cy"), "ada", AT)).repositories).toEqual([]);
  });

  test("comes from what is stored when nobody is signed in or GitHub does not answer", async () => {
    const db = await testDb();
    await repository(db, "rocket");
    await repository(db, "secret", true);
    await db.insert(pullRequests).values({
      repoId: "acme/rocket",
      number: 1,
      author: "ada",
      state: "OPEN",
      title: "One",
      createdAt: AT - DAY,
      updatedAt: AT,
      additions: 1,
      deletions: 0,
    });
    const fetcher = (async () => new Response("", { status: 500 })) as unknown as typeof fetch;
    const deps = { db, github: { api: "http://github.test", fetcher } };
    for (const viewer of [as(null), as("cy")]) {
      const days = await personDaysOf(deps, viewer, "ada", AT);
      expect(days.source).toBe("stored");
      expect(days.repositories.map((r) => [r.name, r.made.at(-2), sum(r.opened ?? [])])).toEqual([
        ["rocket", 2, 1],
      ]);
    }
    expect(await db.select().from(personDays)).toEqual([]);
  });

  test("for a page that does not wait comes as it is stored, and is read once behind it", async () => {
    const db = await testDb();
    const gh = github([{ repo: "ada/notes", days: [[TODAY, 1]] }]);
    const deps = { db, github: gh.github };
    const look = (at = AT) => personDaysOf(deps, as("cy"), "ada", at, false);
    const [first, second] = await Promise.all([look(), look()]);
    for (const d of [first, second]) expect([d.reading, d.repositories]).toEqual([true, []]);
    await expect.poll(async () => (await look()).reading).toBeUndefined();
    const read = await look();
    expect([sum(read.made), read.source]).toEqual([1, "github"]);
    const asked = gh.asked.length;
    expect(asked).toBe(4);
    const later = await look(AT + DAY + 1);
    expect([later.reading, sum(later.made)]).toEqual([true, 1]);
    await expect.poll(async () => (await look(AT + DAY + 1)).reading).toBeUndefined();
    expect(gh.asked).toHaveLength(asked * 2);
  });

  test("for a page that does not wait comes from what the Site read when GitHub does not answer", async () => {
    const db = await testDb();
    await repository(db, "rocket");
    const fetcher = (async () => new Response("", { status: 500 })) as unknown as typeof fetch;
    const deps = { db, github: { api: "http://github.test", fetcher } };
    const look = () => personDaysOf(deps, as("cy"), "bo", AT, false);
    expect((await look()).reading).toBe(true);
    await expect.poll(async () => (await look()).reading, { timeout: 15_000 }).toBeUndefined();
    const days = await look();
    expect([days.source, days.repositories.map((r) => r.name)]).toEqual(["stored", ["rocket"]]);
  }, 20_000);

  test("a copy from some days ago moves on to today", () => {
    const made = Array.from({ length: 365 }, (_, i) => (i === 0 || i === 364 ? 1 : 0));
    const read = {
      firstDay: 10,
      before: null,
      repositories: [
        {
          owner: "a",
          name: "b",
          private: false,
          made,
          reviewed: made.map(() => 0),
          opened: made,
        },
      ],
    };
    const moved = movedTo(read, 12);
    expect(moved.firstDay).toBe(12);
    expect(moved.repositories[0]?.made).toHaveLength(365);
    expect(moved.repositories[0]?.made[362]).toBe(1);
    expect(sum(moved.repositories[0]?.made ?? [])).toBe(1);
    expect(moved.repositories[0]?.opened).toEqual(moved.repositories[0]?.made);
  });
});

describe("what two people made together", () => {
  test("is their commits where both have some and their reviews of each other, in public only", async () => {
    const db = await testDb();
    await db.insert(user).values({ id: "u2", name: "Bo", email: "bo@example.com" });
    await repository(db, "rocket");
    await repository(db, "secret", true);
    const pull = (repoId: string, number: number, author: string) => ({
      repoId,
      number,
      author,
      state: "MERGED",
      title: "x",
      createdAt: AT - 10 * DAY,
      updatedAt: AT,
      additions: 1,
      deletions: 0,
    });
    const review = (repoId: string, number: number, reviewer: string, wait: number) => ({
      repoId,
      number,
      reviewer,
      reviews: 1,
      firstAt: AT - 10 * DAY + wait,
    });
    await db
      .insert(pullRequests)
      .values([
        pull("acme/rocket", 1, "bo"),
        pull("acme/rocket", 2, "bo"),
        pull("acme/rocket", 3, "ada"),
        pull("acme/secret", 1, "bo"),
      ]);
    await db
      .insert(pullReviews)
      .values([
        review("acme/rocket", 1, "ada", 100),
        review("acme/rocket", 2, "ada", 300),
        review("acme/rocket", 3, "cy", 1),
        review("acme/secret", 1, "ada", 1),
      ]);
    const viewer = { login: async () => "ada" };
    const both = await togetherOf({ db }, viewer, "Ada", "Bo", AT);
    expect(both).toMatchObject({
      repositories: [{ owner: "acme", name: "rocket", a: 1, b: 2 }],
      files: { owner: "acme", name: "rocket", a: 1, b: 2, both: 1 },
      reviews: { a: { pulls: 2, median: 200 }, b: { pulls: 0, median: null } },
      read: 1,
    });
    await saveChoices({ db }, "u2", "bo", { versus: false });
    expect(await togetherOf({ db }, viewer, "ada", "bo", AT)).toMatchObject({ read: 1 });
    await expect(
      togetherOf({ db }, { login: async () => "cy" }, "ada", "bo", AT),
    ).rejects.toMatchObject({ status: 404 });
    await saveChoices({ db }, "u2", "bo", { hidden: true });
    await expect(togetherOf({ db }, viewer, "ada", "bo", AT)).rejects.toMatchObject({
      status: 404,
    });
    await expect(togetherOf({ db }, viewer, "ada", "Ada", AT)).rejects.toMatchObject({
      status: 400,
    });
  });
});
