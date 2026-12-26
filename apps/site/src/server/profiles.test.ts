import { eq } from "drizzle-orm";
import { describe, expect, test } from "vite-plus/test";
import { noteClosed, now, schema } from "@commitscape/server";
import { TOKEN_LOST } from "#/lib/token-lost";
import { testDb } from "#/test/deps";
import { keepDays } from "./listed-days";
import { upgraded } from "./kept-profiles";
import {
  asShown,
  assemble,
  lookupProfile,
  NotRead,
  PROFILE_FOR,
  profileNow,
  promotionsAmong,
  readProfile,
  STORED_ONLY,
  type ProfileViewer,
} from "./profiles";

const repo = (nameWithOwner: string, isPrivate = false, language = "Rust") => ({
  nameWithOwner,
  isPrivate,
  stargazerCount: 10,
  primaryLanguage: { name: language, color: "#dea584" },
});
const who = (login: string, type = "User") => ({
  __typename: type,
  login,
  avatarUrl: `https://a/${login}`,
});

const owner = {
  __typename: "User",
  login: "Alice",
  databaseId: 7,
  name: "Alice Example",
  avatarUrl: "https://a/alice",
  bio: "Builds things",
  company: null,
  location: "Leeds",
  websiteUrl: "",
  twitterUsername: null,
  createdAt: "2020-03-01T00:00:00Z",
  followers: { totalCount: 3 },
  contributionsCollection: { contributionYears: [2026, 2025] },
  merged: { totalCount: 3 },
  open: { totalCount: 1 },
  closed: { totalCount: 1 },
};

const days = (list: [string, number][]) => ({
  weeks: [
    { contributionDays: list.map(([date, contributionCount]) => ({ date, contributionCount })) },
  ],
});

const years = {
  y2026: {
    totalCommitContributions: 10,
    totalPullRequestContributions: 3,
    totalPullRequestReviewContributions: 4,
    totalIssueContributions: 1,
    restrictedContributionsCount: 5,
    contributionCalendar: days([
      ["2026-10-01", 2],
      ["2026-10-02", 1],
      ["2026-10-03", 0],
      ["2026-10-04", 4],
    ]),
    commitContributionsByRepository: [
      {
        repository: repo("acme/rocket"),
        contributions: { totalCount: 7 },
        latest: { nodes: [{ occurredAt: "2026-10-04T10:00:00Z" }] },
        earliest: { nodes: [{ occurredAt: "2026-01-02T10:00:00Z" }] },
      },
      {
        repository: repo("acme/secret", true, "Go"),
        contributions: { totalCount: 3 },
        latest: { nodes: [] },
        earliest: { nodes: [] },
      },
    ],
    pullRequestReviewContributionsByRepository: [
      {
        repository: repo("acme/rocket"),
        contributions: {
          totalCount: 3,
          nodes: [
            { pullRequest: { author: who("bob") } },
            { pullRequest: { author: who("bob") } },
            { pullRequest: { author: who("renovate[bot]", "Bot") } },
          ],
        },
      },
      {
        repository: repo("acme/secret", true),
        contributions: { totalCount: 1, nodes: [{ pullRequest: { author: who("carol") } }] },
      },
    ],
    pullRequestContributionsByRepository: [
      { repository: repo("acme/rocket"), contributions: { totalCount: 4 } },
      { repository: repo("acme/secret", true), contributions: { totalCount: 1 } },
    ],
  },
  y2025: {
    totalCommitContributions: 2,
    totalPullRequestContributions: 0,
    totalPullRequestReviewContributions: 0,
    totalIssueContributions: 0,
    restrictedContributionsCount: 0,
    contributionCalendar: days([
      ["2025-12-30", 1],
      ["2025-12-31", 1],
    ]),
    commitContributionsByRepository: [
      {
        repository: repo("alice/dots", false, "Shell"),
        contributions: { totalCount: 2 },
        latest: { nodes: [{ occurredAt: "2025-12-31T10:00:00Z" }] },
        earliest: { nodes: [{ occurredAt: "2025-12-30T10:00:00Z" }] },
      },
    ],
    pullRequestReviewContributionsByRepository: [],
  },
};

const pr = (
  number: number,
  state: string,
  nameWithOwner: string,
  created: string,
  merged: string | null,
  additions: number,
  deletions: number,
  reviewers: string[] = [],
  isPrivate = false,
) => ({
  number,
  title: `change ${number}`,
  state,
  createdAt: created,
  mergedAt: merged,
  additions,
  deletions,
  repository: repo(nameWithOwner, isPrivate),
  reviews: { nodes: reviewers.map((r) => ({ author: who(r) })) },
});

const prs = [
  pr(4, "OPEN", "acme/rocket", "2026-10-03T00:00:00Z", null, 50, 0),
  pr(3, "MERGED", "acme/rocket", "2026-09-01T00:00:00Z", "2026-09-01T02:00:00Z", 100, 10, ["bob"]),
  pr(
    2,
    "MERGED",
    "acme/secret",
    "2026-08-01T00:00:00Z",
    "2026-08-01T06:00:00Z",
    30,
    5,
    ["carol"],
    true,
  ),
  pr(1, "MERGED", "acme/rocket", "2026-07-01T00:00:00Z", "2026-07-02T00:00:00Z", 20, 20, [
    "bob",
    "Alice",
  ]),
  pr(5, "CLOSED", "acme/rocket", "2026-06-01T00:00:00Z", null, 9, 9),
];

const COMMITTED: [name: string, isPrivate: boolean, days: [string, number][]][] = [
  [
    "acme/secret",
    true,
    [
      ["2026-10-01", 1],
      ["2026-10-04", 2],
    ],
  ],
  [
    "acme/rocket",
    false,
    [
      ["2026-10-01", 1],
      ["2026-10-04", 2],
    ],
  ],
  [
    "alice/dots",
    false,
    [
      ["2025-12-30", 1],
      ["2025-12-31", 1],
    ],
  ],
];

function listedBetween(from: string, to: string) {
  const of = (list: typeof COMMITTED) =>
    list.map(([nameWithOwner, isPrivate, on]) => ({
      repository: { nameWithOwner, isPrivate },
      contributions: {
        pageInfo: { hasNextPage: false },
        nodes: on
          .map(([day, commitCount]) => ({ occurredAt: `${day}T07:00:00Z`, commitCount }))
          .filter((n) => n.occurredAt >= from && n.occurredAt <= to),
      },
    }));
  return {
    commitContributionsByRepository: of(COMMITTED),
    pullRequestReviewContributionsByRepository: of([["acme/secret", true, [["2026-10-03", 1]]]]),
  };
}

function fakeGitHub(answers: { owner?: unknown; searchFails?: number } = {}) {
  let searchFails = answers.searchFails ?? 0;
  const asked: string[] = [];
  const tokens: (string | null)[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    if (url.includes("/search/commits")) asked.push("clock");
    const body = JSON.parse(String(init.body)) as {
      query: string;
      variables: { after?: string | null; q?: string; from: string; to: string; merged?: string };
    };
    tokens.push(new Headers(init.headers).get("authorization"));
    if (body.query.includes("repositoryOwner")) {
      asked.push("owner");
      return Response.json({
        data: { repositoryOwner: "owner" in answers ? answers.owner : owner },
      });
    }
    if (body.query.includes("closed: search(")) {
      asked.push("pulls");
      expect(body.variables).toMatchObject({ merged: "author:Alice is:pr is:public is:merged" });
      const count = (state: string) => ({
        issueCount: prs.filter((p) => p.state === state && !p.repository.isPrivate).length,
      });
      return Response.json({
        data: { merged: count("MERGED"), open: count("OPEN"), closed: count("CLOSED") },
      });
    }
    if (body.query.includes("days: contributionsCollection(")) {
      asked.push("days");
      const { from, to } = body.variables;
      const before = body.query.includes("totalCommitContributions");
      return Response.json({ data: { user: { days: before ? null : listedBetween(from, to) } } });
    }
    if (body.query.includes("pullRequests(first: 100")) {
      asked.push("reviewers");
      return Response.json({
        data: {
          user: {
            pullRequests: {
              nodes: prs.map((p) => ({ repository: p.repository, reviews: p.reviews })),
            },
          },
        },
      });
    }
    if (body.query.includes("search(query") && searchFails > 0) {
      searchFails--;
      asked.push("prs:502");
      return new Response("Bad gateway", { status: 502 });
    }
    if (body.query.includes("search(query")) {
      const [, from = "", to = ""] = /created:(\S+)\.\.(\S+)/.exec(body.variables.q ?? "") ?? [];
      const open = body.variables.q?.includes("is:public");
      expect(body.variables.q).toBe(
        `author:Alice is:pr ${open ? "is:public " : ""}created:${from}..${to}`,
      );
      const all = prs.filter(
        (p) =>
          p.createdAt.slice(0, 10) >= from &&
          p.createdAt.slice(0, 10) <= to &&
          !(open && p.repository.isPrivate),
      );
      const page = body.variables.after ? all.slice(2) : all.slice(0, 2);
      asked.push(`prs:${from}..${to}:${body.variables.after ?? "first"}`);
      return Response.json({
        data: {
          search: {
            issueCount: all.length,
            pageInfo: { hasNextPage: !body.variables.after && all.length > 2, endCursor: "c1" },
            nodes: [...page, {}],
          },
        },
      });
    }
    const month = /m(\d{4})_01: contributionsCollection/.exec(body.query);
    if (month) {
      asked.push(`months:${month[1]}`);
      const kinds = {
        totalCommitContributions: 3,
        totalPullRequestContributions: 2,
        totalPullRequestReviewContributions: 1,
        totalIssueContributions: 0,
        restrictedContributionsCount: 0,
      };
      return Response.json({ data: { user: month[1] === "2026" ? { m2026_03: kinds } : {} } });
    }
    const wanted = Object.fromEntries(
      Object.entries(years).filter(([k]) => body.query.includes(`${k}: contributionsCollection`)),
    );
    asked.push(`years:${Object.keys(wanted).join(",")}`);
    return Response.json({ data: { user: wanted } });
  }) as unknown as typeof fetch;
  return { asked, tokens, fetcher };
}

const member: ProfileViewer = {
  login: async () => null,
  token: async () => "ghu_member",
  member: async () => true,
};
const visitor: ProfileViewer = { login: async () => null, token: async () => null };
const as = (login: string, token: string): ProfileViewer => ({
  login: async () => login,
  token: async () => token,
});

describe("a Profile from GitHub", () => {
  test("its totals, worked out by hand from public work only, whoever's token reads them", async () => {
    const gh = fakeGitHub();
    const deps = {
      db: await testDb(),
      github: { api: "http://github.test", token: "site", fetcher: gh.fetcher },
    };
    const quick = await readProfile(deps, member, "alice");
    expect(quick.read.complete).toBe(false);
    expect(quick.totals).toMatchObject({
      prsMerged: 2,
      reviews: 3,
      commits: 9,
      linesAdded: null,
      hoursToMerge: null,
    });
    expect(quick.repositories.find((r) => r.name === "rocket")).toMatchObject({
      prsOpened: 4,
      prsMerged: 0,
    });
    expect([...new Set(gh.asked)].sort()).toEqual([
      "days",
      "owner",
      "pulls",
      "reviewers",
      "years:y2025",
      "years:y2026",
    ]);
    expect(quick.partners.find((x) => x.login === "bob")?.reviewedYours).toBe(2);
    expect(quick.read.reviewed).toBe(4);
    const p = await readProfile(deps, member, "alice", true);
    expect(p.read.complete).toBe(true);
    expect(p.months.find((m) => m.month === "2026-03")?.kinds).toEqual({
      commits: 3,
      prs: 2,
      reviews: 1,
      issues: 0,
      hidden: 0,
    });
    expect(p.scope).toBe("public");
    expect(p.totals).toMatchObject({
      prsOpened: 4,
      prsMerged: 2,
      prsClosed: 1,
      prsOpen: 1,
      reviews: 3,
      commits: 9,
      issues: 1,
      hidden: 0,
      linesAdded: 120,
      linesRemoved: 30,
      activeDays: 4,
      contributions: 5,
    });
    expect(p.totals.hoursToMerge).toBe(13);
    expect(p.totals.longestStreak).toBe(2);
    expect(p.repositories.map((r) => `${r.owner}/${r.name}`)).toEqual([
      "acme/rocket",
      "alice/dots",
    ]);
    expect(p.repositories[0]).toMatchObject({
      commits: 7,
      prsOpened: 4,
      prsMerged: 2,
      reviews: 3,
      linesAdded: 120,
      linesRemoved: 30,
      first: "2026-01-02T10:00:00Z",
      last: "2026-10-04T10:00:00Z",
    });
    expect(JSON.stringify(p)).not.toContain("secret");
    expect(p.prs.map((x) => x.number)).toEqual([4, 3, 1, 5]);
    expect(p.partners.map((x) => [x.login, x.reviewedYours, x.reviewedTheirs])).toEqual([
      ["bob", 2, 2],
    ]);
    expect(p.years.find((y) => y.year === 2026)?.languages.map((l) => l.name)).toEqual(["Rust"]);
    expect(p.months.find((m) => m.month === "2026-09")).toEqual({
      month: "2026-09",
      contributions: 0,
      prsMerged: 1,
      prs: { merged: 1, open: 0, closed: 0 },
    });
    const on = (day: string) => p.calendar.days[Date.parse(day) / 86_400_000 - p.calendar.firstDay];
    expect(["2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04"].map(on)).toEqual([1, 0, 0, 2]);
    expect(gh.asked.filter((a) => a !== "days").sort()).toEqual([
      "months:2025",
      "months:2026",
      "owner",
      "prs:2025-01-01..2026-12-31:c1",
      "prs:2025-01-01..2026-12-31:first",
      "pulls",
      "reviewers",
      "years:y2025",
      "years:y2026",
    ]);
    expect(p.read).toMatchObject({ prs: 4, prsTotal: 4, requests: 4, complete: true });
    expect(gh.tokens.every((t) => t === "Bearer ghu_member")).toBe(true);
  });

  test("the person themselves sees their private work by name, read with their own token", async () => {
    const gh = fakeGitHub();
    const deps = {
      db: await testDb(),
      github: { api: "http://github.test", token: "site", fetcher: gh.fetcher },
    };
    const p = await readProfile(deps, as("ALICE", "ghu_alice"), "alice", true);
    expect(p.scope).toBe("self");
    expect(p.repositories.find((r) => r.name === "secret")).toMatchObject({
      private: true,
      commits: 3,
      prsMerged: 1,
    });
    expect(p.totals).toMatchObject({ commits: 12, reviews: 4, prsMerged: 3, contributions: 9 });
    expect(gh.tokens.every((t) => t === "Bearer ghu_alice")).toBe(true);
    const other = await readProfile(deps, as("bob", "ghu_bob"), "alice", true);
    expect(JSON.stringify(other)).not.toContain("secret");
    expect(other.totals).toMatchObject({ commits: 9, reviews: 3, prsMerged: 2, contributions: 5 });
  });

  test("a stored public copy that still counts private work is read again, and shown to nobody until then", async () => {
    const gh = fakeGitHub();
    const db = await testDb();
    const deps = { db, github: { api: "http://github.test", token: "site", fetcher: gh.fetcher } };
    await readProfile(deps, member, "alice", true);
    const [row] = await db.select().from(schema.profiles);
    const { listed: _, ...raw } = JSON.parse(row?.raw ?? "{}") as Record<string, unknown>;
    const old = JSON.parse(row?.data ?? "{}") as { totals: { commits: number } };
    Reflect.deleteProperty(old, "marks");
    old.totals.commits = 12;
    await db.update(schema.profiles).set({ raw: JSON.stringify(raw), data: JSON.stringify(old) });
    await expect(readProfile(deps, visitor, "alice")).rejects.toThrow(NotRead);
    expect((await readProfile(deps, member, "alice")).totals.commits).toBe(9);
    expect((await readProfile(deps, visitor, "alice")).totals.commits).toBe(9);
  });

  test("a copy less than a day old asks GitHub nothing; an older one is read again", async () => {
    const gh = fakeGitHub();
    const db = await testDb();
    const deps = { db, github: { api: "http://github.test", token: "site", fetcher: gh.fetcher } };
    await readProfile(deps, member, "alice", true);
    const before = gh.asked.length;
    const again = await readProfile(deps, member, "Alice", true);
    expect(gh.asked.length).toBe(before);
    expect(again.read.requests).toBe(0);
    expect((await lookupProfile(deps, member, "alice")).requests).toBe(0);
    await db
      .update(schema.profiles)
      .set({ fetchedAt: now() - PROFILE_FOR - 1, identityAt: now() - PROFILE_FOR - 1 });
    await db.update(schema.githubCache).set({ until: now() - 1 });
    await readProfile(deps, member, "alice", true);
    expect(gh.asked.slice(before).filter((a) => a !== "days")).toHaveLength(9);
  });

  test("a stored copy names no repository that closed since it was read, except to the person themselves", async () => {
    const gh = fakeGitHub();
    const db = await testDb();
    const deps = { db, github: { api: "http://github.test", token: "site", fetcher: gh.fetcher } };
    const before = await readProfile(deps, member, "alice", true);
    expect(JSON.stringify(before)).toContain("rocket");
    await noteClosed(db, [{ name: "acme/rocket" }]);
    const after = await readProfile(deps, member, "alice", true);
    expect(JSON.stringify(after)).not.toContain("rocket");
    expect(after.totals).toEqual(before.totals);
    expect(after.identity).toEqual(before.identity);
    expect(JSON.stringify(await readProfile(deps, visitor, "alice"))).not.toContain("rocket");
    const own = await readProfile(deps, as("alice", "ghu_alice"), "alice", true);
    expect(JSON.stringify(own)).toContain("rocket");
  });

  test("nobody signed in never reaches GitHub: the stored copy however old and never pull requests, and someone new is not read", async () => {
    const gh = fakeGitHub();
    const db = await testDb();
    const deps = { db, github: { api: "http://github.test", token: "site", fetcher: gh.fetcher } };
    await expect(readProfile(deps, visitor, "alice", true)).rejects.toThrow(NotRead);
    await expect(lookupProfile(deps, STORED_ONLY, "alice")).rejects.toThrow(
      "has not read this person yet",
    );
    expect(gh.asked).toEqual([]);
    await readProfile(deps, member, "alice");
    const asked = gh.asked.length;
    await db
      .update(schema.profiles)
      .set({ fetchedAt: now() - PROFILE_FOR - 1, identityAt: now() - PROFILE_FOR - 1 });
    const kept = await readProfile(deps, visitor, "alice", true);
    expect(kept.read.complete).toBe(false);
    expect(kept.read.requests).toBe(0);
    expect(await lookupProfile(deps, STORED_ONLY, "alice")).toMatchObject({
      status: "ok",
      requests: 0,
    });
    expect(gh.asked).toHaveLength(asked);
  });

  test("someone signed in reads a person with their own token, never the Site's, and each visitor's token is spent apart", async () => {
    const gh = fakeGitHub();
    const db = await testDb();
    const deps = { db, github: { api: "http://github.test", token: "site", fetcher: gh.fetcher } };
    await lookupProfile(deps, member, "alice");
    await readProfile(deps, member, "alice");
    expect(gh.tokens.length).toBeGreaterThan(0);
    expect(gh.tokens.every((t) => t === "Bearer ghu_member")).toBe(true);
    await db.delete(schema.profiles);
    await readProfile(deps, as("bob", "ghu_bob"), "alice");
    expect(gh.tokens.at(-1)).toBe("Bearer ghu_bob");
    expect(gh.tokens).not.toContain("Bearer site");
  });

  test("a name GitHub does not know, an organization, and a name that cannot be a login", async () => {
    const missing = fakeGitHub({ owner: null });
    const db = await testDb();
    expect(
      await lookupProfile(
        { db, github: { api: "http://github.test", token: "t", fetcher: missing.fetcher } },
        member,
        "nobody",
      ),
    ).toMatchObject({ status: "not_found" });
    const org = fakeGitHub({
      owner: {
        __typename: "Organization",
        login: "acme",
        databaseId: 9,
        name: "Acme",
        avatarUrl: "https://a/acme",
        description: "Rockets",
        createdAt: "2019-01-01T00:00:00Z",
      },
    });
    expect(
      await lookupProfile(
        { db, github: { api: "http://github.test", token: "t", fetcher: org.fetcher } },
        member,
        "acme",
      ),
    ).toMatchObject({ status: "organization", identity: { kind: "organization", bio: "Rockets" } });
    expect(
      await lookupProfile(
        { db, github: { api: "http://github.test", token: "t", fetcher: org.fetcher } },
        member,
        "-x",
      ),
    ).toMatchObject({ status: "not_found", requests: 0 });
  });

  test("someone signed in whose GitHub token is lost is asked to sign in again, and the Site's token is not spent for them", async () => {
    const gh = fakeGitHub();
    const lost: ProfileViewer = { ...member, token: async () => null };
    await expect(
      readProfile(
        {
          db: await testDb(),
          github: { api: "http://github.test", token: "site", fetcher: gh.fetcher },
        },
        lost,
        "alice",
      ),
    ).rejects.toMatchObject({ status: 401, message: TOKEN_LOST });
    expect(gh.asked).toEqual([]);
  });
});

test("no commit clock is read, and one an older copy kept is never served", async () => {
  const gh = fakeGitHub();
  const db = await testDb();
  const deps = { db, github: { api: "http://github.test", token: "site", fetcher: gh.fetcher } };
  const p = await readProfile(deps, member, "alice", true);
  expect(gh.asked).not.toContain("clock");
  expect(p).not.toHaveProperty("clock");
  const old = { ...p, clock: { hours: [1], sampled: 1 }, read: { ...p.read, clockAt: 1 } };
  await db.update(schema.profiles).set({ data: JSON.stringify(old) });
  const again = await readProfile(deps, member, "alice", true);
  expect(again).not.toHaveProperty("clock");
  expect(again.read).not.toHaveProperty("clockAt");
});

test("a 502 from GitHub's search is asked once more, and when it lasts the Profile comes without its pull requests instead of failing", async () => {
  const read = async (gh: ReturnType<typeof fakeGitHub>) =>
    readProfile(
      {
        db: await testDb(),
        github: { api: "http://github.test", token: "site", fetcher: gh.fetcher },
      },
      member,
      "alice",
      true,
    );
  const once = fakeGitHub({ searchFails: 1 });
  const retried = await read(once);
  expect(retried.read.complete).toBe(true);
  expect(retried.prs).toHaveLength(4);
  expect(once.asked.filter((a) => a === "prs:502")).toHaveLength(1);
  const down = fakeGitHub({ searchFails: 1000 });
  const degraded = await read(down);
  expect(degraded.read.complete).toBe(false);
  expect(degraded.totals.commits).toBe(9);
});

test("a Profile kept before merged branches were left out is shown when GitHub fails while it is read again", async () => {
  const gh = fakeGitHub();
  const db = await testDb();
  const deps = { db, github: { api: "http://github.test", token: "site", fetcher: gh.fetcher } };
  const first = await readProfile(deps, member, "alice", true);
  const [row] = await db.select().from(schema.profiles);
  const older = JSON.parse(row?.data ?? "{}") as { read: Record<string, unknown> };
  Reflect.deleteProperty(older.read, "branches");
  await db
    .update(schema.profiles)
    .set({ data: JSON.stringify(older), fetchedAt: now() - PROFILE_FOR - 1 });
  await db.delete(schema.githubCache);
  const down = {
    db,
    github: {
      api: "http://github.test",
      token: "site",
      fetcher: (async () => new Response("", { status: 502 })) as unknown as typeof fetch,
    },
  };
  const shown = await readProfile(down, member, "alice", true);
  expect(shown.totals.commits).toBe(first.totals.commits);
  expect(shown.prs).toHaveLength(4);
  await db
    .update(schema.profiles)
    .set({ data: JSON.stringify({ ...older, read: { ...older.read, complete: false } }) });
  await expect(readProfile(down, member, "alice", true)).rejects.toMatchObject({ status: 502 });
});

test("a read from a date asks only for the pull requests opened from it and keeps that it stopped there; a full read then reads them all", async () => {
  const gh = fakeGitHub();
  const db = await testDb();
  const deps = { db, github: { api: "http://github.test", token: "site", fetcher: gh.fetcher } };
  const since = Date.UTC(2026, 7, 15) / 1000;
  const capped = await readProfile(deps, member, "alice", true, since);
  expect(capped.prs.map((x) => x.number)).toEqual([4, 3]);
  expect(capped.read).toMatchObject({ complete: true, since });
  expect(gh.asked.filter((a) => a.startsWith("prs:"))).toEqual([
    "prs:2026-08-15..2026-12-31:first",
  ]);
  expect((await readProfile(deps, member, "alice", true, since)).read.requests).toBe(0);
  const all = await readProfile(deps, member, "alice", true);
  expect(all.prs).toHaveLength(4);
  expect(all.read.since).toBeUndefined();
});

test("the pull requests opened each month, by how they ended, and a Profile saved before they were counted is brought up to date", () => {
  const at = Date.parse("2026-10-04T12:00:00Z") / 1000;
  const p = assemble(owner as never, years as never, prs as never, [], "public", at, 0);
  const outcomes = Object.fromEntries(p.months.filter((m) => m.prs).map((m) => [m.month, m.prs]));
  expect(outcomes).toEqual({
    "2026-06": { merged: 0, open: 0, closed: 1 },
    "2026-07": { merged: 1, open: 0, closed: 0 },
    "2026-09": { merged: 1, open: 0, closed: 0 },
    "2026-10": { merged: 0, open: 1, closed: 0 },
  });
  const old = {
    ...p,
    months: p.months.map((m) => ({
      month: m.month,
      contributions: m.contributions,
      prsMerged: m.prsMerged,
    })),
  };
  expect(upgraded(old).months).toEqual(p.months);
  const quick = assemble(owner as never, years as never, null, [], "public", at, 0);
  expect(upgraded(quick)).toEqual(quick);
});

test("a streak still running counts today, or up to yesterday when today has nothing yet", () => {
  const at = (iso: string) => Date.parse(iso) / 1000;
  const on = (iso: string) =>
    assemble(owner as never, years as never, [], [], "public", at(iso), 0).totals;
  expect(on("2026-10-04T12:00:00Z")).toMatchObject({ currentStreak: 1, longestStreak: 2 });
  expect(on("2026-10-05T12:00:00Z").currentStreak).toBe(1);
  expect(on("2026-10-06T12:00:00Z").currentStreak).toBe(0);
});

test("somebody new is told of at once by who they are, is read once behind it whoever looks, and is whole when it is read", async () => {
  const gh = fakeGitHub();
  const db = await testDb();
  const deps = { db, github: { api: "http://github.test", fetcher: gh.fetcher } };
  const look = (viewer: ProfileViewer) =>
    profileNow(deps, viewer, "alice", { full: true, wait: false });
  const [first, second] = await Promise.all([look(member), look(as("bob", "ghu_bob"))]);
  for (const p of [first, second]) {
    expect(p.identity.name).toBe("Alice Example");
    expect(p.read).toMatchObject({ waiting: true, reading: true, complete: false });
    expect([p.repositories, p.years, p.calendar.days, p.prs]).toEqual([[], [], [], []]);
  }
  await expect
    .poll(async () => (await look(member)).read, { timeout: 15_000 })
    .toMatchObject({ complete: true });
  const whole = await look(member);
  expect([whole.read.reading, whole.read.waiting]).toEqual([undefined, undefined]);
  expect(gh.asked.filter((a) => a !== "owner" && a !== "days").sort()).toEqual([
    "months:2025",
    "months:2026",
    "prs:2025-01-01..2026-12-31:c1",
    "prs:2025-01-01..2026-12-31:first",
    "pulls",
    "reviewers",
    "years:y2025",
    "years:y2026",
  ]);
  const waited = { db: await testDb(), github: deps.github };
  const { fetchedAt: _, read: __, ...one } = await readProfile(waited, member, "alice", true);
  expect(whole).toMatchObject(one);
}, 20_000);

test("a page that waits briefly has somebody new whole when GitHub answers quickly, and is sent without them when it does not", async () => {
  const gh = fakeGitHub();
  const quick = { db: await testDb(), github: { api: "http://github.test", fetcher: gh.fetcher } };
  const whole = { full: true, wait: false };
  const first = await profileNow(quick, member, "alice", { ...whole, soon: 10_000 });
  expect(first.read).toMatchObject({ complete: true });
  expect([first.read.reading, first.read.waiting]).toEqual([undefined, undefined]);
  expect(first.totals.commits).toBeGreaterThan(0);

  let answer = () => undefined as void;
  const held = new Promise<void>((go) => (answer = go));
  const slow = {
    db: await testDb(),
    github: {
      api: "http://github.test",
      fetcher: (async (url: string, init: RequestInit) => {
        if (!String(init.body).includes("repositoryOwner")) await held;
        return gh.fetcher(url, init);
      }) as unknown as typeof fetch,
    },
  };
  const look = (soon?: number) => profileNow(slow, member, "alice", { ...whole, soon });
  expect((await look(20)).read).toMatchObject({ waiting: true, reading: true });
  answer();
  await expect
    .poll(async () => (await look()).read, { timeout: 15_000 })
    .toMatchObject({ complete: true });
}, 40_000);

test("what is not read yet, or was read with the person's own token, tells nobody else of their private work", async () => {
  const gh = fakeGitHub();
  const db = await testDb();
  const deps = { db, github: { api: "http://github.test", fetcher: gh.fetcher } };
  const look = (viewer: ProfileViewer) =>
    profileNow(deps, viewer, "alice", { full: true, wait: false });
  const alice = as("alice", "ghu_alice");
  expect((await look(alice)).scope).toBe("self");
  await expect
    .poll(async () => (await look(alice)).read, { timeout: 15_000 })
    .toMatchObject({ complete: true });
  expect(JSON.stringify(await look(alice))).toContain("secret");
  const bob = as("bob", "ghu_bob");
  const seen: string[] = [];
  await expect
    .poll(
      async () => {
        const p = await look(bob);
        seen.push(JSON.stringify(p));
        return p.read;
      },
      { timeout: 15_000 },
    )
    .toMatchObject({ complete: true });
  expect(seen.length).toBeGreaterThan(1);
  for (const said of seen) expect(said).not.toContain("secret");
  const [kept] = await db.select().from(schema.profiles).where(eq(schema.profiles.scope, "public"));
  expect(`${kept?.data}${kept?.raw}`).not.toContain("secret");
}, 40_000);

test("somebody new whom GitHub does not answer for is said to be unread, and asked for again when someone asks once more", async () => {
  const db = await testDb();
  const gh = fakeGitHub();
  let down = true;
  const fetcher = (async (url: string, init: RequestInit) =>
    down && !String(init.body).includes("repositoryOwner")
      ? new Response("", { status: 502 })
      : gh.fetcher(url, init)) as unknown as typeof fetch;
  const deps = { db, github: { api: "http://github.test", fetcher } };
  const look = (again = false) =>
    profileNow(deps, member, "alice", { full: true, wait: false, again });
  expect((await look()).read.waiting).toBe(true);
  await expect
    .poll(
      () =>
        look().then(
          () => "waiting",
          (e: { status: number }) => e.status,
        ),
      {
        timeout: 20_000,
      },
    )
    .toBe(502);
  down = false;
  expect((await look(true)).read.waiting).toBe(true);
  await expect
    .poll(async () => (await look()).read, { timeout: 20_000 })
    .toMatchObject({ complete: true });
}, 60_000);

test("a pull request that only carries a branch already merged into another leaves the lines it holds out of the totals", () => {
  const at = Date.parse("2026-10-04T12:00:00Z") / 1000;
  const pull = (
    number: number,
    base: string,
    head: string,
    additions: number,
    from = "a/rocket",
  ) => ({
    number,
    title: `Pull ${number}`,
    state: "MERGED",
    createdAt: "2026-09-01T10:00:00Z",
    mergedAt: "2026-09-02T10:00:00Z",
    additions,
    deletions: 1,
    repository: repo("a/rocket"),
    baseRefName: base,
    headRefName: head,
    headRepository: { nameWithOwner: from },
  });
  const list = [
    pull(1, "dev", "feature-a", 100),
    pull(2, "dev", "feature-b", 200),
    pull(3, "main", "dev", 300),
  ];
  expect([...promotionsAmong(list as never)].map((p) => p.number)).toEqual([3]);
  const totals = assemble(
    owner as never,
    years as never,
    list as never,
    [],
    "public",
    at,
    0,
  ).totals;
  expect(totals).toMatchObject({ prsMerged: 3, linesAdded: 300, linesRemoved: 2 });
  const kept = assemble(owner as never, years as never, list as never, [], "public", at, 0).prs;
  expect(kept.filter((p) => p.promotion).map((p) => p.number)).toEqual([3]);
  const forks = [pull(4, "main", "main", 100), pull(5, "main", "main", 50, "b/rocket")];
  expect(promotionsAmong(forks as never).size).toBe(0);
  expect(promotionsAmong([pull(6, "main", "dev", 10, "b/rocket")] as never).size).toBe(0);
  expect(promotionsAmong(prs as never).size).toBe(0);
});

test("a year GitHub does not answer for is left out and named, and the rest of the Profile stands", async () => {
  const gh = fakeGitHub();
  const fetcher = (async (url: string, init: RequestInit) =>
    String(init.body).includes("y2025: contributionsCollection")
      ? new Response("", { status: 502 })
      : gh.fetcher(url, init)) as unknown as typeof fetch;
  const deps = { db: await testDb(), github: { api: "http://github.test", fetcher } };
  const p = await readProfile(deps, member, "alice");
  expect(p.read.missing).toEqual([2025]);
  expect(p.years.map((y) => y.year)).toEqual([2026]);
  expect(p.totals.commits).toBe(7);
}, 15_000);

test("what is stored is given at once while the rest is read behind it, a failure is said, and asking again reads it", async () => {
  const gh = fakeGitHub();
  const db = await testDb();
  const deps = { db, github: { api: "http://github.test", fetcher: gh.fetcher } };
  await readProfile(deps, member, "alice");
  const silent = fakeGitHub({ searchFails: 1000 });
  const down = { db, github: { api: "http://github.test", fetcher: silent.fetcher } };
  const whole = { full: true, wait: false };
  const first = await profileNow(down, member, "alice", whole);
  expect(first.totals.commits).toBe(9);
  expect(first.read).toMatchObject({ complete: false, reading: true });
  await expect
    .poll(async () => (await profileNow(down, member, "alice", whole)).read, { timeout: 15_000 })
    .toMatchObject({ complete: false, failed: true });
  const asked = () => profileNow(deps, member, "alice", { ...whole, again: true });
  expect((await asked()).read).toMatchObject({ complete: false, reading: true });
  await expect
    .poll(async () => (await asked()).read, { timeout: 15_000 })
    .toMatchObject({ complete: true });
  const done = await profileNow(deps, member, "alice", whole);
  expect([done.read.reading, done.read.failed]).toEqual([undefined, undefined]);
}, 40_000);

test("a public Profile counts the days of the newest read of them, so every page tells one number", async () => {
  const gh = fakeGitHub();
  const db = await testDb();
  const deps = { db, github: { api: "http://github.test", fetcher: gh.fetcher } };
  const p = await readProfile(deps, member, "alice", true);
  const days = Array.from({ length: 365 }, (_, i) => (i === 364 ? 4 : 0));
  const none = days.map(() => 0);
  await keepDays(
    db,
    "alice",
    "public",
    {
      firstDay: Math.floor(now() / 86_400) - 364,
      before: null,
      repositories: [
        { owner: "a", name: "b", private: false, made: days, reviewed: none, commits: days },
      ],
    },
    p.fetchedAt + 60,
  );
  const shown = await asShown(db, p);
  expect(shown.calendar.days.slice(-365).reduce((a, b) => a + b, 0)).toBe(4);
  expect(shown.year?.commits.at(-1)).toBe(4);
  expect(shown.totals.currentStreak).toBe(1);
});
