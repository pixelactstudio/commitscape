import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeEach, expect, test } from "vite-plus/test";
import { closedAmong, keepCopy, memoryStorage, now, schema, type Db } from "@commitscape/server";
import { checkCopies } from "./visibility";

const migrations = fileURLToPath(new URL("../../../packages/server/drizzle", import.meta.url));

const repos = [
  { name: "acme/open", githubId: 1 },
  { name: "acme/shut", githubId: 2 },
  { name: "acme/gone", githubId: 3 },
  { name: "acme/taken", githubId: 4 },
  { name: "acme/unsure", githubId: 5 },
];

let db: Db;

beforeEach(async () => {
  const pg = drizzle(new PGlite(), { schema });
  await migrate(pg, { migrationsFolder: migrations });
  db = pg as unknown as Db;
  await db.insert(schema.user).values({ id: "u1", name: "Ann", email: "ann@example.com" });
  await keepCopy(db, memoryStorage(), {
    userId: "u1",
    kind: "profile",
    path: (id) => `/u/ann/copy/${id}`,
    title: "ann",
    people: ["ann"],
    repositories: repos,
    version: "v",
    since: now() - 60,
    parts: [{ body: 1, pack: null }],
  });
});

const github = (status = 200) => {
  const asked: Record<string, string>[] = [];
  const fetcher = async (_: unknown, init?: RequestInit) => {
    const { variables } = JSON.parse(String(init?.body)) as { variables: Record<string, string> };
    asked.push(variables);
    const seen: Record<string, unknown> = {
      open: { databaseId: 1, isPrivate: false },
      shut: { databaseId: 2, isPrivate: true },
      taken: { databaseId: 40, isPrivate: false },
    };
    const data: Record<string, unknown> = {};
    const errors: unknown[] = [];
    for (let i = 0; `n${i}` in variables; i++) {
      const name = variables[`n${i}`] ?? "";
      data[`r${i}`] = seen[name] ?? null;
      if (name === "gone") errors.push({ type: "NOT_FOUND", path: [`r${i}`] });
      if (name === "unsure") errors.push({ type: "FORBIDDEN", path: [`r${i}`] });
    }
    return Response.json({ data, errors }, { status });
  };
  return {
    asked,
    api: { api: "http://github.test", token: "t", fetcher: fetcher as typeof fetch },
  };
};

test("the repositories in Copies are asked for together, and those no longer public are closed", async () => {
  const gh = github();
  expect(await checkCopies(db, gh.api)).toEqual({ checked: 4, closed: 3 });
  expect(gh.asked).toHaveLength(1);
  expect(await closedAmong(db, repos, now() - 60)).toEqual(
    new Set(["acme/shut", "acme/gone", "acme/taken"]),
  );
  expect(await checkCopies(db, gh.api)).toEqual({ checked: 0, closed: 0 });
  expect(gh.asked.at(-1)).toMatchObject({ n0: "unsure" });
});

test("the rows of those private or gone are private from then on, and the others stay as they were", async () => {
  await db
    .insert(schema.repositories)
    .values(repos.map(({ name, githubId }) => ({ id: name, owner: "acme", name, githubId })));
  await checkCopies(db, github().api);
  const rows = await db.select().from(schema.repositories);
  expect(rows.flatMap((r) => (r.isPrivate ? [r.id] : [])).sort()).toEqual([
    "acme/gone",
    "acme/shut",
  ]);
});

test("nothing closes when GitHub fails or there is no token", async () => {
  await expect(checkCopies(db, github(502).api)).rejects.toThrow("GitHub answered 502");
  expect(await checkCopies(db, { api: "http://github.test", token: null })).toEqual({
    checked: 0,
    closed: 0,
  });
  expect(await closedAmong(db, repos, now() - 60)).toEqual(new Set());
});

test("one GitHub gives no clear answer for, or a request that fails, does not keep the others waiting", async () => {
  const names = (asked: Record<string, string>[]) =>
    asked.map((v) => Object.keys(v).flatMap((k) => (k.startsWith("n") ? [v[k]] : [])));
  await expect(checkCopies(db, github(502).api, now(), 2)).rejects.toThrow("GitHub answered 502");
  const gh = github();
  for (let turn = 1; turn <= 4; turn++) await checkCopies(db, gh.api, now() + turn, 2);
  expect(names(gh.asked)).toEqual([
    ["shut", "taken"],
    ["unsure", "gone"],
    ["open", "unsure"],
    ["unsure"],
  ]);
});
