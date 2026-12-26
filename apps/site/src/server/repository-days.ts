import "@tanstack/react-start/server-only";
import { sql, type SQL } from "drizzle-orm";
import type { RepositoryWeek } from "@commitscape/data";
import { schema, scoped, type Db } from "@commitscape/server";
import { rowsOf } from "./pulls";

const {
  githubReleases,
  indexCommits,
  indexDays,
  indexPeople,
  pullRequests,
  pullReviews,
  repoPeople,
  repositories,
} = schema;

const DAY = 86_400;

export type RepositoryDays = { days: number[]; yours: number[]; last: number | null };

const texts = (ids: readonly string[]) => sql`${sql.param([...ids])}::text[]`;

/** Whether a commit `c` of the repositories `ids` is on its default branch; one whose Stored Index does not say which are counts them all. Which say so is asked once a repository, since asked for every commit it goes through a large one again each time, and newest first, so it goes by the index on time. Postgres has no statistics on the flag: an `exists` it turns into a join and a bare limit into a scan, and both can read every commit of the table. */
export const onDefaultBranch = (ids: SQL): SQL =>
  sql`((c.flags & 8) = 8 or c.si <> all(array(select k.index_id from ${repositories} k where k.id = any(${ids}) and (select true from ${indexCommits} m where m.si = k.index_id and (m.flags & 8) = 8 order by m.at desc limit 1))))`;

/** A commit of the default branch that is not a merge. */
const landed = (ids: readonly string[]): SQL =>
  sql`(c.flags & 1) = 0 and ${onDefaultBranch(texts(ids))}`;

/** The commits of some repositories' default branches (merges aside) as `made`: how many each signature made by day, on its author's own clock as every calendar of a Report places it, or by whatever `day` says. Added up before anything is joined to them, since the database takes them for a handful and would go through every person for each. */
export const madeIn = (ids: readonly string[], during: SQL, day?: SQL): SQL => sql`
  made as materialized (
    select c.si, ${day ?? sql`floor((c.at + c."offset" * 60) / ${DAY}::numeric)::int`} as day, c.signature, count(*)::int as n
    from ${indexCommits} c
    where c.si = any(array(select index_id from ${repositories} where id = any(${texts(ids)}))) and ${during} and ${landed(ids)}
    group by 1, 2, 3
  )`;

const people = (ids: readonly string[]) => sql`
  from made join ${repositories} r on r.index_id = made.si and r.id = any(${texts(ids)})
  left join ${indexPeople} p on p.si = made.si and p.signature = made.signature
  left join ${repoPeople} rp on rp.repo_id = r.id and rp.report_key = r.report_key and rp.person_id = p.person`;

const CLOCKS_APART = 46;

/** How many commits each repository got on each of `count` days from `firstDay`, and how many of them were one person's; from the days added up when a Stored Index is loaded, so only for repositories that have one. */
export async function repositoryDays(
  db: Db,
  ids: readonly string[],
  login: string | null,
  firstDay: number,
  count: number,
): Promise<Map<string, RepositoryDays>> {
  const out = new Map<string, RepositoryDays>();
  if (ids.length === 0) return out;
  const own = scoped(db, ids);
  const [read, rows] = await Promise.all([
    own.execute(sql`
      select r.id, (
        select max(u.last) from ${indexDays} d cross join lateral unnest(d.signatures, d.lasts) u(signature, last)
          left join ${indexPeople} p on p.si = d.si and p.signature = u.signature
        where d.si = r.index_id and d.day >= newest.day - ${CLOCKS_APART}::int and p.bot is not true) as last
      from ${repositories} r left join lateral (
        select d.day from ${indexDays} d where d.si = r.index_id and exists (
          select 1 from unnest(d.signatures) u(signature)
            left join ${indexPeople} p on p.si = d.si and p.signature = u.signature where p.bot is not true)
        order by d.day desc limit 1) newest on true
      where r.id = any(${texts(ids)}) and r.index_id is not null`),
    own.execute(sql`
      with mine as materialized (
        select r.index_id as si, array_agg(p.signature) as signatures
        from ${repositories} r join ${repoPeople} rp on rp.repo_id = r.id and rp.report_key = r.report_key
          join ${indexPeople} p on p.si = r.index_id and p.person = rp.person_id
        where r.id = any(${texts(ids)}) and lower(rp.login) = ${login?.toLowerCase() ?? ""} and p.bot is not true
        group by 1)
      select r.id, d.day, d.commits as n, case when d.signatures && mine.signatures then (
        select sum(u.n) from unnest(d.signatures, d.counts) u(signature, n) where u.signature = any(mine.signatures)) else 0 end::int as mine
      from ${repositories} r join ${indexDays} d on d.si = r.index_id left join mine on mine.si = r.index_id
      where r.id = any(${texts(ids)}) and d.day >= ${firstDay}::int and d.day < ${firstDay + count}::int`),
  ]);
  for (const r of rowsOf<{ id: string; last: number | string | null }>(read))
    out.set(r.id, {
      days: new Array<number>(count).fill(0),
      yours: new Array<number>(count).fill(0),
      last: r.last === null ? null : Number(r.last),
    });
  for (const r of rowsOf<{
    id: string;
    day: number;
    n: number;
    mine: number;
  }>(rows)) {
    const at = out.get(r.id);
    if (!at) continue;
    at.days[r.day - firstDay] = r.n;
    at.yours[r.day - firstDay] = r.mine;
  }
  return out;
}

/** What happened in each repository from one moment to another: commits, Bots' among them, the people who made the others, those there for the first time, pull requests opened and merged, reviews begun and releases. */
export async function repositoryWeeks(
  db: Db,
  ids: readonly string[],
  from: number,
  to: number,
): Promise<Map<string, RepositoryWeek>> {
  const out = new Map<string, RepositoryWeek>();
  if (ids.length === 0) return out;
  const own = scoped(db, ids);
  for (const id of ids)
    out.set(id, {
      commits: 0,
      bots: 0,
      people: 0,
      newcomers: 0,
      opened: 0,
      merged: 0,
      reviews: 0,
      releases: 0,
    });
  const inside = (column: string) => sql`${sql.raw(column)} between ${from} and ${to}`;
  const found = await Promise.all([
    own.execute(sql`
      with ${madeIn(ids, sql`c.at between ${from} and ${to}`, sql`0`)}
      select r.id, sum(made.n)::int as commits, coalesce(sum(made.n) filter (where p.bot), 0)::int as bots,
        (count(distinct p.person) filter (where p.bot is not true))::int as people,
        (count(distinct p.person) filter (where p.bot is not true and rp.first between ${from} and ${to}))::int as newcomers
      ${people(ids)} group by r.id`),
    own.execute(sql`
      select repo_id as id, (count(*) filter (where ${inside("created_at")}))::int as opened,
        (count(*) filter (where state = 'MERGED' and ${inside("merged_at")}))::int as merged
      from ${pullRequests} where repo_id = any(${texts(ids)}) and updated_at >= ${from} group by repo_id`),
    own.execute(sql`
      select repo_id as id, count(*)::int as reviews from ${pullReviews}
      where repo_id = any(${texts(ids)}) and ${inside("first_at")} and reviewer not like '%[bot]' group by repo_id`),
    own.execute(sql`
      select repo_id as id, count(*)::int as releases from ${githubReleases}
      where repo_id = any(${texts(ids)}) and ${inside("published_at")} group by repo_id`),
  ]);
  for (const part of found)
    for (const { id, ...week } of rowsOf<{ id: string } & Partial<RepositoryWeek>>(part)) {
      const at = out.get(id);
      if (at) Object.assign(at, week);
    }
  return out;
}

/** How many pull requests are open in each repository whose pull requests are read, and how many of them ask one person for a review. */
export async function openPulls(
  db: Db,
  ids: readonly string[],
  login: string | null,
): Promise<Map<string, { open: number; waiting: number }>> {
  if (ids.length === 0) return new Map();
  const asked = JSON.stringify([{ login: login?.toLowerCase() ?? "" }]);
  const rows = rowsOf<{ id: string; open: number; waiting: number }>(
    await scoped(db, ids).execute(sql`
      select r.id, count(q.number)::int as open,
        (count(q.number) filter (where q.draft is not true and q.asked @> ${asked}::jsonb))::int as waiting
      from ${repositories} r left join ${pullRequests} q on q.repo_id = r.id and q.state = 'OPEN'
      where r.id = any(${texts(ids)}) and r.pulls_read_at is not null group by r.id`),
  );
  return new Map(rows.map((r) => [r.id, { open: r.open, waiting: r.waiting }]));
}
