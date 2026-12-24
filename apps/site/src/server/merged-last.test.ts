import { eq } from "drizzle-orm";
import { expect, test } from "vite-plus/test";
import { noteClosed, schema } from "@commitscape/server";
import { TOKEN_LOST } from "#/lib/token-lost";
import { testDb } from "#/test/deps";
import { mergedLastOf } from "./merged-last";
import type { ProfileViewer } from "./profiles";

const pull = (repo: string, number: number, mergedAt: string, isPrivate = false) => ({
  number,
  title: `Change ${number}`,
  url: `https://github.test/${repo}/pull/${number}`,
  mergedAt,
  repository: { nameWithOwner: repo, isPrivate },
});

function fakeGitHub() {
  const tokens: (string | null)[] = [];
  const fetcher = (async (_url: string, init: RequestInit) => {
    tokens.push(new Headers(init.headers).get("authorization"));
    return Response.json({
      data: {
        search: {
          issueCount: 3,
          nodes: [
            pull("acme/rocket", 1, "2026-12-01T10:00:00Z"),
            pull("acme/closing", 2, "2026-12-02T10:00:00Z"),
            pull("acme/secret", 3, "2026-12-03T10:00:00Z", true),
          ],
        },
      },
    });
  }) as unknown as typeof fetch;
  return { tokens, fetcher };
}

const visitor: ProfileViewer = { login: async () => null, token: async () => null };
const bob: ProfileViewer = {
  login: async () => "bob",
  token: async () => "ghu_bob",
  member: async () => true,
};

test("someone signed in whose GitHub token is lost is asked to sign in again, and the Site's token is not spent for them", async () => {
  const gh = fakeGitHub();
  const deps = {
    db: await testDb(),
    github: { api: "http://github.test", token: "site", fetcher: gh.fetcher },
  };
  const lost: ProfileViewer = { ...bob, token: async () => null };
  await expect(mergedLastOf(deps, lost, "alice")).rejects.toMatchObject({
    status: 401,
    message: TOKEN_LOST,
  });
  expect(gh.tokens).toEqual([]);
});

test("someone signed in reads with their own token and nothing of it is kept for others", async () => {
  const gh = fakeGitHub();
  const deps = {
    db: await testDb(),
    github: { api: "http://github.test", token: "site", fetcher: gh.fetcher },
  };
  const own = await mergedLastOf(deps, bob, "alice");
  expect(gh.tokens).toEqual(["Bearer ghu_bob"]);
  expect(own.items.map((i) => i.repo)).toEqual(["acme/closing", "acme/rocket"]);
  await mergedLastOf(deps, visitor, "alice");
  expect(gh.tokens).toEqual(["Bearer ghu_bob", "Bearer site"]);
});

test("what is kept for everybody leaves out a repository that closed since, and private ones", async () => {
  const gh = fakeGitHub();
  const db = await testDb();
  const deps = { db, github: { api: "http://github.test", token: "site", fetcher: gh.fetcher } };
  const before = await mergedLastOf(deps, visitor, "alice");
  expect(before.items.map((i) => i.repo)).toEqual(["acme/closing", "acme/rocket"]);
  await noteClosed(db, [{ name: "acme/closing" }]);
  const after = await mergedLastOf(deps, visitor, "alice");
  expect(gh.tokens).toHaveLength(1);
  expect(after.items.map((i) => i.repo)).toEqual(["acme/rocket"]);
  expect(after.total).toBe(3);
});

test("what somebody was told comes again at once, for them alone, and is read again behind it when it is an hour old", async () => {
  const gh = fakeGitHub();
  const db = await testDb();
  const deps = { db, github: { api: "http://github.test", token: "site", fetcher: gh.fetcher } };
  const first = await mergedLastOf(deps, bob, "alice");
  expect(await mergedLastOf(deps, bob, "Alice")).toEqual(first);
  expect(gh.tokens).toHaveLength(1);
  const cy: ProfileViewer = { ...bob, login: async () => "cy", token: async () => "ghu_cy" };
  await mergedLastOf(deps, cy, "alice");
  expect(gh.tokens).toEqual(["Bearer ghu_bob", "Bearer ghu_cy"]);
  await noteClosed(db, [{ name: "acme/closing" }]);
  expect((await mergedLastOf(deps, bob, "alice")).items.map((i) => i.repo)).toEqual([
    "acme/rocket",
  ]);
  for (const row of await db.select().from(schema.githubCache)) {
    const kept = JSON.parse(row.body ?? "{}") as { at: number };
    await db
      .update(schema.githubCache)
      .set({ body: JSON.stringify({ ...kept, at: kept.at - 3601 }) })
      .where(eq(schema.githubCache.key, row.key));
  }
  expect((await mergedLastOf(deps, bob, "alice")).reading).toBe(true);
  await expect
    .poll(async () => (await mergedLastOf(deps, bob, "alice")).reading)
    .toBeUndefined();
  expect(gh.tokens).toHaveLength(3);
});
