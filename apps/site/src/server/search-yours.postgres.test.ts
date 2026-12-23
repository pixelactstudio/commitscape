import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, describe, expect, test } from "vite-plus/test";
import { createDb, runMigrations, type Db } from "@commitscape/server";
import { rowsOf } from "./pulls";
import { commitsFound, searchYours, type SearchRepo } from "./search-yours";

const url = process.env.TEST_DATABASE_URL;
const migrations = fileURLToPath(new URL("../../../../packages/server/drizzle", import.meta.url));
const REPOSITORIES = 60;
const COMMITS = 5000;
const FEW = 2000;

async function filled(admin: string): Promise<{ db: Db; pool: pg.Pool }> {
  const client = new pg.Client(admin);
  await client.connect();
  await client.query("drop database if exists commitscape_search with (force)");
  await client.query("create database commitscape_search");
  await client.end();
  const own = admin.replace(/\/[^/?]+(\?|$)/, "/commitscape_search$1");
  await runMigrations(own, migrations);
  const { db, pool } = createDb(own, 2);
  await db.execute(sql`
    insert into repositories (id, owner, name, index_id, report_key, report_at)
    select 'acme/r' || n, 'acme', 'r' || n, n, 'k' || n, 1 from generate_series(1, ${REPOSITORIES}) n`);
  await db.execute(sql`
    insert into index_people (si, signature, name, bot) select n, 1, 'Ada', false from generate_series(1, ${REPOSITORIES}) n`);
  await db.execute(sql`
    insert into index_commits (si, sha, at, "offset", author_delta, signature, kind, flags, subject, files, changes)
    select n, decode(md5(n || ' ' || c) || '00000000', 'hex'), 1700000000 + c * 60, 0, 0, 1, 0, 0,
      case when c % 5 = 0 then 'fix: ' else 'feat: ' end || md5(c || 'words') || ' ' || md5(n || 'more'), '{}', '{}'
    from generate_series(1, ${REPOSITORIES}) n, generate_series(1, ${COMMITS}) c`);
  await db.execute(sql`analyze`);
  return { db, pool };
}

type Plan = { "Actual Rows": number; "Actual Loops": number; Plans?: Plan[] } & Record<
  string,
  unknown
>;

function readRows(plan: Plan): number {
  const own =
    plan["Relation Name"] === "index_commits"
      ? (plan["Actual Rows"] + Number(plan["Rows Removed by Filter"] ?? 0)) * plan["Actual Loops"]
      : 0;
  return own + (plan.Plans ?? []).reduce((n, p) => n + readRows(p), 0);
}

describe.skipIf(!url)("search over many full repositories, in Postgres", async () => {
  if (!url) return;
  const { db, pool } = await filled(url);
  afterAll(() => pool.end());
  const repos = Array.from(
    { length: REPOSITORIES },
    (_, i): SearchRepo => ({
      id: `acme/r${i + 1}`,
      owner: "acme",
      name: `r${i + 1}`,
      private: false,
      description: null,
      language: null,
      stars: null,
      builtAt: 1,
      viewedAt: null,
      pinned: false,
      left: false,
      gone: false,
    }),
  );
  const search = (q: string, time = {}) =>
    searchYours(db, repos, { q }, ["commit"], async () => null, time);
  const read = async (word: string) => {
    const [row] = rowsOf<{ "QUERY PLAN": { Plan: Plan }[] }>(
      await db.execute(
        sql`explain (analyze, format json) ${commitsFound({ ids: repos.map((r) => r.id), words: [word], limit: 6 })}`,
      ),
    );
    return readRows(row?.["QUERY PLAN"][0]?.Plan as Plan);
  };

  test("a common word, or a commit's sha, is found without reading every commit", async () => {
    const found = await search("fix");
    expect(found.late).toEqual([]);
    expect(found.groups[0]?.rows).toHaveLength(5);
    expect(await read("fix")).toBeLessThan(REPOSITORIES * 100);
    expect(await read("abcdef12")).toBeLessThan(REPOSITORIES * 10);
    expect(await read("nowhere-at-all")).toBeGreaterThanOrEqual(REPOSITORIES * COMMITS);
  });

  test("a search that takes too long is stopped by the database and says what it did not finish, and the connection goes on as before", async () => {
    const slow = await search("nowhere-at-all", { kind: 5 });
    expect(slow).toMatchObject({ groups: [], late: ["commit"], close: null });
    const left = await search("nowhere-at-all", { search: 0 });
    expect(left.late).toEqual(["commit"]);
    expect((await search("nowhere-at-all")).late).toEqual([]);
    const [timeout] = rowsOf<{ statement_timeout: string }>(
      await db.execute(sql`show statement_timeout`),
    );
    expect(timeout?.statement_timeout).toBe("0");
  });

  test(`a word in no commit of ${REPOSITORIES * COMMITS} takes less than the ${FEW} ms a search has`, async () => {
    const from = performance.now();
    const found = await search("nowhere-at-all");
    const ms = performance.now() - from;
    console.log(`search over ${REPOSITORIES * COMMITS} commits: ${Math.round(ms)} ms`);
    expect(found.late).toEqual([]);
    expect(ms).toBeLessThan(FEW);
  });
});
