import { describe, expect, test } from "vite-plus/test";
import { lastWeek, type NeedItem } from "@commitscape/data";
import { now, schema, seedIndex } from "@commitscape/server";
import { testDeps } from "#/test/deps";
import { feedQueryOf, revokeToken } from "./api-tokens";
import { pinRepository, repositoriesOf } from "./dashboard";
import { keepNeeds, keptNeeds } from "./home";
import { isMondayFeed, MONDAY_FEED, mondayFeed, mondayOf, mondayWords } from "./monday";

const { account, apiTokens, pullRequests, repoPeople, repositories, user } = schema;

const DAY = 86_400;
const sha = (n: number) => n.toString(16).padStart(40, "0");
const from = lastWeek(now());

const wait = (repo: string, number: number): NeedItem => ({
  kind: "review",
  key: `review:${repo}#${number}`,
  repo,
  number,
  title: "Faster <launch>",
  url: "u",
  who: "bo",
  at: 5,
  files: null,
  additions: null,
  deletions: null,
  checks: null,
  approvers: [],
});

async function setUp() {
  const deps = await testDeps();
  const { db } = deps;
  await db.insert(user).values({ id: "u1", name: "Ada", email: "ada@example.com", login: "ada" });
  for (const name of ["rocket", "secret"]) {
    const id = `acme/${name}`;
    await db.insert(repositories).values({
      id,
      owner: "acme",
      name,
      isPrivate: name === "secret",
      status: name === "secret" ? "private" : "ok",
      reportKey: "r",
      reportAt: 1,
      pullsReadAt: 1,
    });
    await db.insert(repoPeople).values({
      repoId: id,
      reportKey: "r",
      personId: 1,
      name: "Ada",
      login: "ada",
      commits: 2,
    });
    await seedIndex(db, id, {
      anchor: 1,
      persons: [
        { id: 1, name: "Ada", login: "ada" },
        { id: 2, name: "Bo", login: "bo" },
      ],
      files: [{ file: 1, path: "a.ts" }],
      commits: [
        { sha: sha(1), at: from + DAY, person: 1, files: [1], mainline: true },
        { sha: sha(2), at: from + 2 * DAY, person: 2, files: [1], mainline: true },
        { sha: sha(3), at: from - DAY, person: 1, files: [1], mainline: true },
      ],
    });
    await pinRepository(db, "u1", id, true);
  }
  await db.insert(pullRequests).values({
    repoId: "acme/rocket",
    number: 4,
    author: "ada",
    state: "MERGED",
    title: "One",
    createdAt: from,
    mergedAt: from + DAY,
    updatedAt: from + DAY,
    additions: 1,
    deletions: 0,
  });
  return deps;
}

const nobody = {
  user: { login: "ada", name: "Ada", avatar: null },
  installations: [],
  install: null,
};

describe("a person's Monday", () => {
  test("is the last whole week of what they pinned, with their own part, and what waits", async () => {
    const { db } = await setUp();
    const repos = await repositoriesOf(db, nobody, "u1");
    const needs = Array.from({ length: 8 }, (_, i) => wait("acme/rocket", i + 1));
    const monday = await mondayOf(db, { userId: "u1", login: "Ada" }, repos, needs);
    expect(monday).toMatchObject({
      from,
      waitsMore: 2,
      waitsIn: 1,
      repositories: [{ name: "rocket", commits: 2, people: 2, merged: 1, yours: 1 }],
      yours: { commits: 1, merged: 1, reviewed: 0 },
    });
    expect(monday.waits).toHaveLength(6);
    expect(JSON.stringify(monday)).not.toContain("secret");
  });

  test("names nothing of a private repository they can no longer open, though it waited when GitHub was last asked", async () => {
    const { db } = await setUp();
    const repos = await repositoriesOf(db, nobody, "u1");
    const waits = [
      { ...wait("acme/secret", 1), private: true },
      { ...wait("acme/rocket", 2), private: false },
    ];
    await keepNeeds(db, "u1", waits, now());
    const kept = await keptNeeds(db, "u1", repos);
    const monday = await mondayOf(db, { userId: "u1", login: "ada" }, repos, kept?.items ?? []);
    expect(monday.waits.map((w) => w.repo)).toEqual(["acme/rocket"]);
    expect(mondayWords(monday).lines.join()).not.toContain("secret");
  });

  test("has a title that counts and names nothing", async () => {
    const { db } = await setUp();
    const repos = await repositoriesOf(db, nobody, "u1");
    const monday = await mondayOf(db, { userId: "u1", login: "ada" }, repos, [
      wait("acme/hush", 1),
    ]);
    const { title, lines } = mondayWords(monday);
    expect(title).toBe("1 thing waits for you in 1 repository");
    expect(lines[0]).toContain("bo asked for your review");
    const quiet = await mondayOf(db, { userId: "u1", login: "ada" }, repos, []);
    expect(mondayWords(quiet).title).toBe("Nothing waits for you");
  });
});

test("the feed opens only with its own key, stops when its token is revoked, and holds nothing private without access", async () => {
  const deps = await setUp();
  const { db } = deps;
  await db.insert(account).values({
    id: "a1",
    accountId: "7",
    providerId: "github",
    userId: "u1",
    updatedAt: new Date(),
  });
  deps.github.fetcher = (async (input: string | URL | Request) =>
    String(input).includes("/user/7")
      ? Response.json({ id: 7, login: "ada" })
      : new Response("{}", { status: 404 })) as typeof fetch;
  const feed = { deps, site: "https://site.test", address: "a", githubToken: async () => null };
  const query = new URLSearchParams(
    await feedQueryOf(db, "u1", MONDAY_FEED.owner, MONDAY_FEED.name),
  );
  const [shown, key] = [query.get("t") ?? "", query.get("key") ?? ""];
  const answer = await mondayFeed(feed, shown, key);
  const text = await answer.text();
  expect(answer.headers.get("content-type")).toContain("rss");
  expect(text).toContain("acme/rocket: 2 commits by 2 people, 1 merged, 1 yours");
  expect(text).not.toContain("secret");
  const other = new URLSearchParams(await feedQueryOf(db, "u1", "acme", "rocket"));
  await expect(mondayFeed(feed, shown, other.get("key") ?? "")).rejects.toMatchObject({
    status: 401,
  });
  const [token] = await db.select().from(apiTokens);
  await revokeToken(db, "u1", token?.id ?? "");
  await expect(mondayFeed(feed, shown, key)).rejects.toMatchObject({ status: 401 });
  expect([isMondayFeed("-", "monday"), isMondayFeed("acme", "monday")]).toEqual([true, false]);
});
