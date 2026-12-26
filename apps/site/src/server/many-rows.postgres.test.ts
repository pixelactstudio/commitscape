import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, describe, expect, test } from "vite-plus/test";
import { createDb, fillIndexDays, runMigrations, type Db } from "@commitscape/server";
import { signedIn, testDeps, viewer } from "#/test/deps";
import { graphqlOf, hub } from "#/test/estate";
import { projectsOf } from "./projects";
import { pullWaits, reviewPairs, reviewTrend, WAITS_KEPT } from "./pull-waits";
import { repositoryDays, repositoryWeeks } from "./repository-days";

const url = process.env.TEST_DATABASE_URL;
const migrations = fileURLToPath(new URL("../../../../packages/server/drizzle", import.meta.url));
const PULLS = 100_000;
const PROJECTS = 100;
const COMMITS = 3000;
const PEOPLE = 500;
const DAY = 86_400;
const AT = Math.floor(Date.now() / 1000);
const FEW = 15_000;
const ELSEWHERE = 60_000;
const LANDED = 20_000;
const LARGE = 300_000;

async function emptied(admin: string, name: string): Promise<string> {
  const client = new pg.Client(admin);
  await client.connect();
  await client.query(`drop database if exists ${name} with (force)`);
  await client.query(`create database ${name}`);
  await client.end();
  const own = admin.replace(/\/[^/?]+(\?|$)/, `/${name}$1`);
  await runMigrations(own, migrations);
  return own;
}

type Plan = { "Node Type": string; "Relation Name"?: string; Plans?: Plan[] };

const wholeReads = (node: Plan): string[] => [
  ...(node["Node Type"] === "Seq Scan" ? [node["Relation Name"] ?? ""] : []),
  ...(node.Plans ?? []).flatMap(wholeReads),
];

async function filled(admin: string): Promise<{ db: Db; pool: pg.Pool }> {
  const { db, pool } = createDb(await emptied(admin, "commitscape_many"), 4);
  await db.execute(sql`
    insert into repositories (id, owner, name, github_id, status, facts_at, index_id, report_key, report_at, pulls_read_at)
    select 'acme/r' || n, 'acme', 'r' || n, n, 'ok', ${AT}, n, 'k' || n, 1, 1 from generate_series(1, ${PROJECTS}::int) n`);
  await db.execute(sql`
    insert into pull_requests (repo_id, number, author, state, title, created_at, merged_at, updated_at, additions, deletions, draft, first_commit_at, folders)
    select 'acme/r1', n, 'p' || n % 700, case when n % 20 = 0 then 'OPEN' else 'MERGED' end, 'pull ' || n, at, case when n % 20 > 0 then at + n % 9000 * 60 end, at, n % 900, n % 70, false, at - n % 500 * 60,
      array['src/a' || n % 40 || '/b' || n % 7, 'docs/c' || n % 90, 'packages/d' || n % 300 || '/src/deep']
    from (select n, ${AT - 7 * DAY}::bigint - (${PULLS}::int - n)::bigint * 2500 as at from generate_series(1, ${PULLS}::int) n) s`);
  await db.execute(sql`
    insert into pull_reviews (repo_id, number, reviewer, reviews, first_at, approved_at)
    select 'acme/r1', p.number, 'p' || (p.number * r) % 300, 1, p.created_at + r * (p.number % 4000) * 30, case when r = 2 then p.created_at + p.number % 8000 * 60 end
    from pull_requests p, generate_series(1, 2) r where p.number % 10 > 0 on conflict do nothing`);
  await db.execute(sql`
    insert into index_people (si, signature, person, name, bot)
    select n, p, p, 'Person ' || p, false from generate_series(1, ${PROJECTS}::int) n, generate_series(1, ${PEOPLE}::int) p`);
  await db.execute(sql`
    insert into index_commits (si, sha, at, "offset", author_delta, signature, kind, flags, subject, files, changes)
    select n, decode(md5(n || ' ' || c) || '00000000', 'hex'), ${AT}::bigint - c::bigint * 60000, 0, 0, 1 + c % ${PEOPLE}::int, 0, 8, 'one', '{}', '{}'
    from generate_series(1, ${PROJECTS}::int) n, generate_series(1, ${COMMITS}::int) c`);
  await db.execute(sql`
    insert into repo_people (repo_id, person_id, name, login, commits, first, last, report_key)
    select 'acme/r' || c.si, c.signature, 'Person ' || c.signature, 'p' || c.signature, count(*), min(c.at), max(c.at), 'k' || c.si
    from index_commits c group by c.si, c.signature`);
  for (let si = 1; si <= PROJECTS; si++) await fillIndexDays(db, si);
  await db.execute(sql`analyze`);
  return { db, pool };
}

describe.skipIf(!url)("a repository and an account with many rows, in Postgres", async () => {
  if (!url) return;
  const { db, pool } = await filled(url);
  afterAll(() => pool.end());
  const timed = async <T>(what: string, ask: () => Promise<T>): Promise<T> => {
    const from = performance.now();
    const found = await ask();
    const ms = performance.now() - from;
    console.log(`${what}: ${Math.round(ms)} ms, ${JSON.stringify(found).length} bytes`);
    expect(ms).toBeLessThan(FEW);
    return found;
  };

  test(`how long ${PULLS} pull requests took is counted in seconds and sent small, and is there at once the next time`, async () => {
    const deps = { ...(await testDeps()), db };
    const ask = () => pullWaits(deps, viewer(), "acme", "r1", { window: "all" }, AT);
    const waits = await timed("waits, all time", ask);
    expect(waits.merged).toBe(PULLS * 0.95);
    expect(waits.steps.every((s) => s.n > WAITS_KEPT && s.waits.length === WAITS_KEPT)).toBe(true);
    const from = performance.now();
    await Promise.all(Array.from({ length: 20 }, ask));
    expect(performance.now() - from).toBeLessThan(500);
    await timed("waits, a year beside the year before", () =>
      pullWaits(deps, viewer(), "acme", "r1", { window: "1y" }, AT),
    );
    await timed("who reviews whom", () =>
      reviewPairs(deps, viewer(), "acme", "r1", { window: "all" }, AT),
    );
    await timed("the usual wait over four years", () =>
      reviewTrend(deps, viewer(), "acme", "r1", AT),
    );
  }, 60_000);

  test(`an account of ${PROJECTS} projects with ${PROJECTS * COMMITS} commits is read in seconds`, async () => {
    const fetcher = graphqlOf(
      Array.from({ length: PROJECTS }, (_, i) => hub(`r${i + 1}`, { id: i + 1 })),
    );
    const deps = { ...(await testDeps({ github: { api: "http://github.test", fetcher } })), db };
    await db.execute(
      sql`insert into "user" (id, name, email, email_verified, created_at, updated_at) values ('u1', 'Ada', 'ada@example.com', true, now(), now()) on conflict do nothing`,
    );
    const found = await timed("an account's projects", () =>
      projectsOf(deps, signedIn({ token: async () => "ghu_ada" }), "acme", AT),
    );
    if (found.state !== "ok") throw new Error(found.state);
    expect(found.counts).toMatchObject({ projects: PROJECTS, read: PROJECTS });
    expect(found.projects[0]).toMatchObject({ people: PEOPLE, keepers: [] });
  }, 60_000);

  test(`a repository with ${ELSEWHERE} commits on other branches beside ${LANDED} on its own is counted at once`, async () => {
    await db.execute(sql`
      insert into repositories (id, owner, name, github_id, status, facts_at, index_id, report_key, report_at)
      values ('acme/wide', 'acme', 'wide', 9000, 'ok', ${AT}, 9000, 'wide', 1)`);
    await db.execute(sql`
      insert into index_people (si, signature, person, name, bot)
      select 9000, p, p, 'Person ' || p, false from generate_series(1, ${PEOPLE}::int) p`);
    await db.execute(sql`
      insert into index_commits (si, sha, at, "offset", author_delta, signature, kind, flags, subject, files, changes)
      select 9000, decode(md5('wide ' || c) || '00000000', 'hex'), ${AT}::bigint - c::bigint * 300, 0, 0, 1 + c % ${PEOPLE}::int, 0,
        case when c > ${ELSEWHERE}::int then 8 else 0 end, 'one', '{}', '{}'
      from generate_series(1, ${ELSEWHERE + LANDED}::int) c`);
    await fillIndexDays(db, 9000);
    await db.execute(sql`analyze index_commits, index_days`);
    const from = performance.now();
    const [weeks, days] = await Promise.all([
      repositoryWeeks(db, ["acme/wide"], AT - 365 * DAY, AT),
      repositoryDays(db, ["acme/wide"], null, Math.floor(AT / DAY) - 364, 365),
    ]);
    expect(performance.now() - from).toBeLessThan(2000);
    expect(weeks.get("acme/wide")).toMatchObject({ commits: LANDED, people: PEOPLE });
    expect(days.get("acme/wide")?.days.reduce((n, d) => n + d, 0)).toBe(LANDED);
  }, 60_000);
});

describe.skipIf(!url)("two repositories, one of them large, in Postgres", () => {
  test("their weeks are counted without reading every commit of theirs", async () => {
    const asked: [string, unknown[]][] = [];
    const { db, pool } = createDb(await emptied(url ?? "", "commitscape_two"), 1, (text, params) =>
      asked.push([text, params]),
    );
    await db.execute(sql`
      insert into repositories (id, owner, name, status, index_id)
      values ('acme/large', 'acme', 'large', 'ok', 1), ('acme/small', 'acme', 'small', 'ok', 2)`);
    const fill = (si: number, commits: number) =>
      db.execute(sql`
        insert into index_commits (si, sha, at, "offset", author_delta, signature, kind, flags, subject, files, changes)
        select ${si}::int, decode(md5(${si}::int || ' ' || c) || '00000000', 'hex'), ${AT}::bigint - c::bigint * 600, 0, 0, 1 + c % 50, 0,
          case when c % 3 = 0 then 0 else 8 end, 'one', '{}', '{}'
        from generate_series(1, ${commits}::int) c`);
    await fill(1, LARGE);
    await db.execute(sql`analyze`);
    await fill(2, 100);
    asked.length = 0;
    await repositoryWeeks(db, ["acme/large", "acme/small"], AT - 7 * DAY, AT);
    const made = asked.find(([text]) => text.includes("made as materialized"));
    if (!made) throw new Error("the commits of the week were not asked for");
    const { rows } = await pool.query<{ "QUERY PLAN": [{ Plan: Plan }] }>(
      `explain (format json) ${made[0]}`,
      made[1],
    );
    const plan = rows[0]?.["QUERY PLAN"][0].Plan;
    expect(plan && wholeReads(plan)).not.toContain("index_commits");
    await pool.end();
  }, 120_000);
});
