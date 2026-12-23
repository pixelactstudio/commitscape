import "@tanstack/react-start/server-only";
import { sql, type SQL } from "drizzle-orm";
import type { RepositoryWeek } from "@commitscape/data";
import { schema, type Db } from "@commitscape/server";
import { rowsOf } from "./pulls";

const {
  githubReleases,
  indexCommits,
  indexPeople,
  pullRequests,
  pullReviews,
  repoPeople,
  repositories,
} = schema;

const DAY = 86_400;

export type RepositoryDays = { days: number[]; yours: number[]; last: number | null };

const texts = (ids: readonly string[]) => sql`${sql.param([...ids])}::text[]`;

/** A commit's moment on its author's own clock, as every calendar of a Report places it, and whether it counts: on the default branch, not a merge and not a bot's. */
const landed = sql`(c.at + c."offset" * 60)`;
const counted: SQL = sql`(c.flags & 1) = 0 and p.bot is not true and ((c.flags & 8) = 8 or not exists (select 1 from ${indexCommits} m where m.si = c.si and (m.flags & 8) = 8))`;
const named = (login: string | null): SQL =>
  sql`coalesce(lower(rp.login) = ${login?.toLowerCase() ?? ""}, false)`;
const joined = sql`
  from ${repositories} r
  join ${indexCommits} c on c.si = r.index_id
  left join ${indexPeople} p on p.si = c.si and p.signature = c.signature
  left join ${repoPeople} rp on rp.repo_id = r.id and rp.report_key = r.report_key and rp.person_id = p.person`;

/** How many commits each repository got on each of `count` days from `firstDay`, and how many of them were one person's; from the Stored Indexes, so only for repositories that have one. */
export async function repositoryDays(
  db: Db,
  ids: readonly string[],
  login: string | null,
  firstDay: number,
  count: number,
): Promise<Map<string, RepositoryDays>> {
  const out = new Map<string, RepositoryDays>();
  if (ids.length === 0) return out;
  const [read, rows] = await Promise.all([
    db.execute(
      sql`select r.id, (select c.at from ${indexCommits} c left join ${indexPeople} p on p.si = c.si and p.signature = c.signature
          where c.si = r.index_id and ${counted} order by c.at desc limit 1) as last
        from ${repositories} r where r.id = any(${texts(ids)}) and r.index_id is not null`,
    ),
    db.execute(sql`
      select r.id, floor(${landed} / ${DAY}::numeric)::int as day, count(*)::int as n,
        (count(*) filter (where ${named(login)}))::int as mine
      ${joined}
      where r.id = any(${texts(ids)}) and c.at >= ${(firstDay - 1) * DAY} and ${counted}
      group by 1, 2`),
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
    const i = r.day - firstDay;
    if (i < 0 || i >= count) continue;
    at.days[i] = r.n;
    at.yours[i] = r.mine;
  }
  return out;
}

/** What happened in each repository from one moment to another: commits and the people who made them, those there for the first time, pull requests opened and merged, reviews begun and releases. */
export async function repositoryWeeks(
  db: Db,
  ids: readonly string[],
  from: number,
  to: number,
): Promise<Map<string, RepositoryWeek>> {
  const out = new Map<string, RepositoryWeek>();
  if (ids.length === 0) return out;
  for (const id of ids)
    out.set(id, {
      commits: 0,
      people: 0,
      newcomers: 0,
      opened: 0,
      merged: 0,
      reviews: 0,
      releases: 0,
    });
  const inside = (column: string) => sql`${sql.raw(column)} between ${from} and ${to}`;
  const found = await Promise.all([
    db.execute(sql`
      select r.id, count(*)::int as commits, count(distinct p.person)::int as people,
        (count(distinct p.person) filter (where rp.first between ${from} and ${to}))::int as newcomers
      ${joined}
      where r.id = any(${texts(ids)}) and c.at between ${from} and ${to} and ${counted}
      group by r.id`),
    db.execute(sql`
      select repo_id as id, (count(*) filter (where ${inside("created_at")}))::int as opened,
        (count(*) filter (where state = 'MERGED' and ${inside("merged_at")}))::int as merged
      from ${pullRequests} where repo_id = any(${texts(ids)}) and updated_at >= ${from} group by repo_id`),
    db.execute(sql`
      select repo_id as id, count(*)::int as reviews from ${pullReviews}
      where repo_id = any(${texts(ids)}) and ${inside("first_at")} group by repo_id`),
    db.execute(sql`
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
    await db.execute(sql`
      select r.id, count(q.number)::int as open,
        (count(q.number) filter (where q.draft is not true and q.asked @> ${asked}::jsonb))::int as waiting
      from ${repositories} r left join ${pullRequests} q on q.repo_id = r.id and q.state = 'OPEN'
      where r.id = any(${texts(ids)}) and r.pulls_read_at is not null group by r.id`),
  );
  return new Map(rows.map((r) => [r.id, { open: r.open, waiting: r.waiting }]));
}
