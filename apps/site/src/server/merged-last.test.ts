import { expect, test } from "vite-plus/test";
import { noteClosed } from "@commitscape/server";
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
