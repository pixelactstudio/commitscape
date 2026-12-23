import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, test } from "vite-plus/test";
import { schema, type Db } from "@commitscape/server";
import { GitHubError, limited } from "./github";
import { RESERVE } from "./issues";
import { commentRow, KEPT_SECONDS, readReviewComments, type CommentNode } from "./review-comments";

const { repositories, reviewComments } = schema;
const migrations = fileURLToPath(new URL("../../../packages/server/drizzle", import.meta.url));

const AT = Date.parse("2026-06-01T00:00:00Z") / 1000;
const iso = (s: number) => new Date(s * 1000).toISOString();

const comment = (id: number, path: string | null, login: string, at: number): CommentNode => ({
  id,
  path,
  created_at: iso(at),
  updated_at: iso(at),
  pull_request_url: `https://api.github.com/repos/acme/rocket/pulls/${id * 10}`,
  user: { login, type: "User" },
});

function github(pages: CommentNode[][], remaining = 5000) {
  const asked: string[] = [];
  const fetcher = (async (url: string) => {
    asked.push(url);
    const page = Number(new URL(url).searchParams.get("page"));
    return new Response(JSON.stringify(pages[page - 1] ?? []), {
      headers: { "x-ratelimit-remaining": String(remaining) },
    });
  }) as unknown as typeof fetch;
  return { asked, gh: { api: "http://github.test", token: "t", fetcher } };
}

async function database(): Promise<Db> {
  const db = drizzle(new PGlite(), { schema }) as unknown as Db;
  await migrate(db as never, { migrationsFolder: migrations });
  await db.insert(repositories).values({ id: "acme/rocket", owner: "acme", name: "rocket" });
  return db;
}

test("a review comment keeps its file, its author, when and its pull request; one on no file is left out", () => {
  expect(commentRow("acme/rocket", comment(3, "src/a.ts", "Ada", AT))).toEqual({
    repoId: "acme/rocket",
    id: 3,
    number: 30,
    path: "src/a.ts",
    author: "ada",
    createdAt: AT,
  });
  expect(
    commentRow("acme/rocket", {
      ...comment(4, "a", "renovate", AT),
      user: { login: "renovate", type: "Bot" },
    })?.author,
  ).toBe("renovate[bot]");
  expect(commentRow("acme/rocket", comment(5, null, "ada", AT))).toBeNull();
});

test("reads the last year from where it stopped, keeps none older, and stops when the allowance runs low", async () => {
  const db = await database();
  const full = Array.from({ length: 100 }, (_, i) =>
    comment(i + 1, "src/a.ts", "ada", AT - 1000 + i),
  );
  const low = github([full, [comment(200, "src/b.ts", "bo", AT - 10)]], RESERVE - 1);
  expect(
    await readReviewComments(db, low.gh, "acme/rocket", "acme", "rocket", Date.now() + 60_000, AT),
  ).toEqual({ pages: 1, comments: 100, done: false, spent: true });
  expect(new URL(low.asked[0] ?? "").searchParams.get("since")).toBe(iso(AT - KEPT_SECONDS));
  const [mid] = await db.select().from(repositories);
  expect(mid?.reviewCommentsAt).toBe(iso(AT - 1000 + 99));
  const rest = github([[comment(200, "src/b.ts", "bo", AT - 10)]]);
  expect(
    await readReviewComments(db, rest.gh, "acme/rocket", "acme", "rocket", Date.now() + 60_000, AT),
  ).toEqual({ pages: 1, comments: 1, done: true, spent: false });
  expect(new URL(rest.asked[0] ?? "").searchParams.get("since")).toBe(iso(AT - 1000 + 99));
  expect(await db.select().from(reviewComments)).toHaveLength(101);
  const old = github([[comment(300, "src/c.ts", "cy", AT - KEPT_SECONDS - 5)]]);
  await readReviewComments(db, old.gh, "acme/rocket", "acme", "rocket", Date.now() + 60_000, AT);
  expect(await db.select().from(reviewComments)).toHaveLength(101);
});

test("a token with no right to the review comments stops the read with an error that is no limit", async () => {
  const db = await database();
  const refused = {
    api: "http://github.test",
    token: "t",
    fetcher: (async () =>
      Response.json(
        { message: "Resource not accessible by integration" },
        { status: 403 },
      )) as unknown as typeof fetch,
  };
  const failure = await readReviewComments(
    db,
    refused,
    "acme/rocket",
    "acme",
    "rocket",
    Date.now() + 60_000,
    AT,
  ).catch((e: unknown) => e);
  expect(failure).toBeInstanceOf(GitHubError);
  expect(limited(failure)).toBe(false);
});
