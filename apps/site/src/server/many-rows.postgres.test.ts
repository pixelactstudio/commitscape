import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, describe, expect, test } from "vite-plus/test";
import { createDb, runMigrations, type Db } from "@commitscape/server";
import { signedIn, testDeps, viewer } from "#/test/deps";
import { projectsOf } from "./projects";
import { pullWaits, reviewPairs, reviewTrend, WAITS_KEPT } from "./pull-waits";

const url = process.env.TEST_DATABASE_URL;
const migrations = fileURLToPath(new URL("../../../../packages/server/drizzle", import.meta.url));
const PULLS = 100_000;
const PROJECTS = 100;
const COMMITS = 3000;
const PEOPLE = 500;
const DAY = 86_400;
const AT = Math.floor(Date.now() / 1000);
const FEW = 4000;

async function filled(admin: string): Promise<{ db: Db; pool: pg.Pool }> {
  const client = new pg.Client(admin);
  await client.connect();
  await client.query("drop database if exists commitscape_many with (force)");
  await client.query("create database commitscape_many");
  await client.end();
  const own = admin.replace(/\/[^/?]+(\?|$)/, "/commitscape_many$1");
  await runMigrations(own, migrations);
  const { db, pool } = createDb(own, 4);
  pool.on("connect", (client) => {
    const query = client.query.bind(client) as (...a: unknown[]) => unknown;
    client.query = ((...a: unknown[]) => {
      const from = performance.now();
      const text = (a[0] as { text?: string }).text ?? String(a[0]);
      const told = () => {
        const ms = Math.round(performance.now() - from);
        if (ms > 200) console.log(`${ms} ms: ${text.replace(/\s+/g, " ").slice(-160)}`);
      };
      const last = a.at(-1);
      if (typeof last === "function")
        return query(...a.slice(0, -1), (...b: unknown[]) => {
          told();
          (last as (...b: unknown[]) => void)(...b);
        });
      const done = query(...a) as Promise<unknown>;
      void done.then(told, told);
      return done;
    }) as typeof client.query;
  });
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
    expect.soft(ms).toBeLessThan(FEW);
    return found;
  };

  test("probe", async () => {
    const ids = `array(select id from repositories where id like 'acme/r%')`;
    const since = AT - 365 * DAY;
    const flags = `(c.flags & 1) = 0 and ((c.flags & 8) = 8 or not exists (select 1 from index_commits m where m.si = c.si and (m.flags & 8) = 8))`;
    const day = `floor((c.at + c."offset" * 60) / 86400::numeric)::int`;
    const variants: Record<string, string> = {
      now: `select r.id, ${day} as day, count(*)::int as n, (count(*) filter (where coalesce(lower(rp.login) = 'ada', false)))::int as mine
        from repositories r join index_commits c on c.si = r.index_id
        left join index_people p on p.si = c.si and p.signature = c.signature
        left join repo_people rp on rp.repo_id = r.id and rp.report_key = r.report_key and rp.person_id = p.person
        where r.id = any(${ids}) and c.at >= ${since} and ${flags} and p.bot is not true group by 1, 2`,
      people: `select r.id, ${day} as day, count(*)::int as n
        from repositories r join index_commits c on c.si = r.index_id
        left join index_people p on p.si = c.si and p.signature = c.signature
        where r.id = any(${ids}) and c.at >= ${since} and ${flags} and p.bot is not true group by 1, 2`,
      first: `with d as materialized (select c.si, ${day} as day, c.signature, count(*)::int as n from index_commits c
          where c.si = any(array(select index_id from repositories where id = any(${ids}))) and c.at >= ${since} and ${flags} group by 1, 2, 3)
        select r.id, d.day, sum(d.n)::int as n, (sum(d.n) filter (where coalesce(lower(rp.login) = 'ada', false)))::int as mine
        from d join repositories r on r.index_id = d.si and r.id = any(${ids})
        left join index_people p on p.si = d.si and p.signature = d.signature
        left join repo_people rp on rp.repo_id = r.id and rp.report_key = r.report_key and rp.person_id = p.person
        where p.bot is not true group by 1, 2`,
      own: `select r.id, ${day} as day, count(*)::int as n,
          (count(*) filter (where (r.id, p.person) in (select repo_id, person_id from repo_people where lower(login) = 'ada')))::int as mine
        from repositories r join index_commits c on c.si = r.index_id
        left join index_people p on p.si = c.si and p.signature = c.signature
        where r.id = any(${ids}) and c.at >= ${since} and ${flags} and p.bot is not true group by 1, 2`,
    };
    for (const [name, text] of Object.entries(variants)) {
      const client = await pool.connect();
      try {
        await client.query("set statement_timeout = 8000");
        const plan = async (how: string) =>
          (await client.query(`explain ${how} ${text}`)).rows
            .map((r: Record<string, string>) => Object.values(r)[0])
            .join("\n");
        console.log(`PLAN ${name}\n${await plan("(analyze, buffers off)").catch(() => plan(""))}`);
      } finally {
        await client.query("set statement_timeout = 0");
        client.release();
      }
    }
  }, 60_000);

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
    const answers: Record<string, unknown> = {
      "/users/acme": { login: "acme", type: "Organization" },
      "/user": { login: "ada" },
      "/orgs/acme/repos": Array.from({ length: PROJECTS }, (_, i) => ({
        id: i + 1,
        name: `r${i + 1}`,
        full_name: `acme/r${i + 1}`,
        private: false,
        archived: false,
        pushed_at: "2026-12-01T00:00:00Z",
      })),
    };
    const fetcher = (async (input: string | URL | Request) => {
      const asked = new URL(String(input instanceof Request ? input.url : input));
      const page = Number(asked.searchParams.get("page") ?? 1);
      return Response.json(page > 1 ? [] : answers[asked.pathname]);
    }) as typeof fetch;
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
});
