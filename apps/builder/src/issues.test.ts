import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, test } from "vite-plus/test";
import { schema, type Db } from "@commitscape/server";
import { issueRow, readIssues, RESERVE, type IssueNode } from "./issues";

const { issues, repositories } = schema;
const migrations = fileURLToPath(new URL("../../../packages/server/drizzle", import.meta.url));

const node = (number: number, updatedAt: string, closedAt: string | null = null): IssueNode => ({
  number,
  title: `Issue ${number}`,
  state: closedAt ? "CLOSED" : "OPEN",
  stateReason: closedAt ? "COMPLETED" : null,
  createdAt: "2026-01-01T00:00:00Z",
  closedAt,
  updatedAt,
  author: { __typename: "User", login: "Ada" },
  labels: { nodes: [{ name: "bug", color: "#d73a4a" }] },
  comments: { totalCount: number },
});

function github(pages: IssueNode[][], remaining = 5000) {
  const asked: (string | null)[] = [];
  const fetcher = (async (_url: string, init: RequestInit) => {
    const { variables } = JSON.parse(String(init.body)) as {
      variables: { after: string | null; first: number };
    };
    asked.push(variables.after);
    const i = variables.after ? Number(variables.after) : 0;
    return Response.json({
      data: {
        rateLimit: { remaining },
        repository: {
          issues: {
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

test("an issue keeps its author in lower case, its state, its reason and its labels", () => {
  expect(
    issueRow("acme/rocket", node(4, "2026-02-01T00:00:00Z", "2026-02-01T00:00:00Z")),
  ).toMatchObject({
    number: 4,
    author: "ada",
    state: "closed",
    reason: "completed",
    labels: [{ name: "bug", colour: "d73a4a" }],
    closedAt: Date.parse("2026-02-01T00:00:00Z") / 1000,
    comments: 4,
  });
});

test("the first read takes every issue; later reads stop at the last one read", async () => {
  const db = await database();
  const first = github([
    [node(3, "2026-03-03T00:00:00Z"), node(2, "2026-03-02T00:00:00Z", "2026-03-02T00:00:00Z")],
    [node(1, "2026-03-01T00:00:00Z")],
  ]);
  expect(
    await readIssues(db, first.gh, "acme/rocket", "acme", "rocket", Date.now() + 60_000),
  ).toMatchObject({ pages: 2, issues: 3, done: true });
  expect((await db.select().from(issues)).map((i) => [i.number, i.state]).sort()).toEqual([
    [1, "open"],
    [2, "closed"],
    [3, "open"],
  ]);
  expect((await db.select().from(repositories))[0]?.issuesAt).toBe("2026-03-03T00:00:00Z");
  const later = github([
    [node(4, "2026-03-05T00:00:00Z"), node(3, "2026-03-03T00:00:00Z")],
    [node(1, "2026-03-01T00:00:00Z")],
  ]);
  expect(
    await readIssues(db, later.gh, "acme/rocket", "acme", "rocket", Date.now() + 60_000),
  ).toMatchObject({ pages: 1, issues: 1, done: true });
  expect(later.asked).toEqual([null]);
  expect((await db.select().from(repositories))[0]?.issuesAt).toBe("2026-03-05T00:00:00Z");
});

test("a first read stops when the token's allowance runs low, and goes on from where it stopped", async () => {
  const db = await database();
  const pages = [[node(2, "2026-03-02T00:00:00Z")], [node(1, "2026-03-01T00:00:00Z")]];
  const low = github(pages, RESERVE - 1);
  expect(
    await readIssues(db, low.gh, "acme/rocket", "acme", "rocket", Date.now() + 60_000),
  ).toMatchObject({ pages: 1, issues: 1, done: false, spent: true });
  const [mid] = await db.select().from(repositories);
  expect([mid?.issuesAt, mid?.issuesCursor, mid?.issuesMark]).toEqual([
    null,
    "1",
    "2026-03-02T00:00:00Z",
  ]);
  const rest = github(pages);
  expect(
    await readIssues(db, rest.gh, "acme/rocket", "acme", "rocket", Date.now() + 60_000),
  ).toMatchObject({ pages: 1, issues: 1, done: true });
  expect(rest.asked).toEqual(["1"]);
  expect((await db.select().from(repositories))[0]?.issuesAt).toBe("2026-03-02T00:00:00Z");
  expect(await db.select().from(issues)).toHaveLength(2);
});
