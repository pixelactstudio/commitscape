import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, test } from "vite-plus/test";
import { RELEASE_BODY_MAX } from "@commitscape/data";
import { schema, type Db } from "@commitscape/server";
import { readReleases, releaseRow, RELEASES_AGAIN_SECONDS } from "./releases";

const { githubReleases, repositories } = schema;
const migrations = fileURLToPath(new URL("../../../packages/server/drizzle", import.meta.url));

const release = (
  tagName: string,
  more: {
    name?: string | null;
    isPrerelease?: boolean;
    isDraft?: boolean;
    publishedAt?: string | null;
    description?: string | null;
  } = {},
) => ({
  tagName,
  name: more.name === undefined ? tagName : more.name,
  isPrerelease: more.isPrerelease ?? false,
  isDraft: more.isDraft ?? false,
  publishedAt: more.publishedAt === undefined ? "2026-03-01T00:00:00Z" : more.publishedAt,
  url: `https://github.com/acme/rocket/releases/tag/${tagName}`,
  description: more.description ?? null,
});

function github(pages: ReturnType<typeof release>[][]) {
  const asked: (string | null)[] = [];
  const fetcher = (async (_url: string, init: RequestInit) => {
    const { variables } = JSON.parse(String(init.body)) as { variables: { after: string | null } };
    asked.push(variables.after);
    const i = variables.after ? Number(variables.after) : 0;
    return Response.json({
      data: {
        repository: {
          releases: {
            pageInfo: { hasNextPage: i + 1 < pages.length, endCursor: String(i + 1) },
            nodes: pages[i] ?? [],
          },
        },
      },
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

test("a release keeps its description, cut when it is very long, and none when it is empty", () => {
  const body = (description: string | null) =>
    releaseRow("acme/rocket", release("v1.0.0", { description }))?.body;
  expect(body("  Smaller manifests.\n")).toBe("Smaller manifests.");
  expect(body("x".repeat(RELEASE_BODY_MAX + 5))).toHaveLength(RELEASE_BODY_MAX);
  expect([body(" \n"), body(null)]).toEqual([null, null]);
});

test("every page of GitHub's releases is read once, drafts left out, and kept in place of the last read", async () => {
  const db = await database();
  const first = github([
    [
      release("v2.0.0-rc.1", { isPrerelease: true }),
      release("v1.1.0", { name: null, publishedAt: null }),
    ],
    [release("v1.0.0"), release("v3.0.0", { isDraft: true })],
  ]);
  expect(await readReleases(db, first.gh, "acme/rocket", "acme", "rocket", 1_000)).toBe(3);
  expect(first.asked).toEqual([null, "1"]);
  const rows = (await db.select().from(githubReleases))
    .map((r) => [r.tag, r.name, r.prerelease, r.publishedAt])
    .sort();
  expect(rows).toEqual([
    ["v1.0.0", "v1.0.0", false, 1_772_323_200],
    ["v1.1.0", null, false, null],
    ["v2.0.0-rc.1", "v2.0.0-rc.1", true, 1_772_323_200],
  ]);
  const soon = github([[release("v9.0.0")]]);
  expect(
    await readReleases(
      db,
      soon.gh,
      "acme/rocket",
      "acme",
      "rocket",
      1_000 + RELEASES_AGAIN_SECONDS - 1,
    ),
  ).toBeNull();
  expect(soon.asked).toEqual([]);
  expect(
    await readReleases(
      db,
      soon.gh,
      "acme/rocket",
      "acme",
      "rocket",
      1_000 + RELEASES_AGAIN_SECONDS,
    ),
  ).toBe(1);
  expect((await db.select().from(githubReleases)).map((r) => r.tag)).toEqual(["v9.0.0"]);
});
