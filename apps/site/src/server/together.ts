import "@tanstack/react-start/server-only";
import { sql } from "drizzle-orm";
import { isLogin, type Together } from "@commitscape/data";
import { now, schema, type Db } from "@commitscape/server";
import { SiteError } from "./http";
import { choicesOf } from "./people";
import { rowsOf } from "./pulls";

const {
  indexCommits,
  indexPeople,
  pullRequests,
  pullReviews,
  repoPeople,
  repositories,
  storedIndexes,
} = schema;

const YEAR = 365 * 86_400;
const SHOWN = 30;

/** What two people made together in the public repositories the Site has read, over the last twelve months: each one's commits where both have some, the files each and both changed in the one they did most in, Bulk Commits left out, and how often and how fast each reviewed the other's pull requests. */
export async function togetherOf(
  deps: { db: Db },
  viewer: { login: () => Promise<string | null> },
  a: string,
  b: string,
  at: number = now(),
): Promise<Together> {
  if (!isLogin(a) || !isLogin(b)) throw new SiteError(404, "That is not a GitHub username.");
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  if (x === y) throw new SiteError(400, "Two different people are needed.");
  const me = (await viewer.login().catch(() => null))?.toLowerCase();
  for (const login of [x, y]) {
    if (login === me) continue;
    const chosen = await choicesOf(deps, login);
    if (chosen.hidden || (!chosen.versus && me !== x && me !== y))
      throw new SiteError(404, `@${login} has chosen to stay out of comparisons.`);
  }
  const since = at - YEAR;
  const [shared, reviewed] = await Promise.all([
    deps.db.execute(sql`
      with both_in as (
        select rp.repo_id from ${repoPeople} rp join ${repositories} r on r.id = rp.repo_id and r.report_key = rp.report_key
        where r.private = false and lower(rp.login) in (${x}, ${y})
        group by rp.repo_id having count(distinct lower(rp.login)) = 2
      )
      select r.id, r.owner, r.name,
        (count(*) filter (where lower(rp.login) = ${x}))::int as a,
        (count(*) filter (where lower(rp.login) = ${y}))::int as b
      from both_in s join ${repositories} r on r.id = s.repo_id
      join ${repoPeople} rp on rp.repo_id = r.id and rp.report_key = r.report_key and lower(rp.login) in (${x}, ${y})
      join ${indexPeople} p on p.si = r.index_id and p.person = rp.person_id
      join ${indexCommits} c on c.si = p.si and c.signature = p.signature and c.at >= ${since} and (c.flags & 1) = 0
        and ((c.flags & 8) = 8 or not exists (select 1 from ${indexCommits} m where m.si = c.si and (m.flags & 8) = 8))
      group by r.id, r.owner, r.name`),
    deps.db.execute(sql`
      select v.reviewer, count(*)::int as pulls,
        percentile_cont(0.5) within group (order by greatest(v.first_at - q.created_at, 0)) as median
      from ${pullReviews} v
      join ${pullRequests} q on q.repo_id = v.repo_id and q.number = v.number
      join ${repositories} r on r.id = v.repo_id and r.private = false
      where v.first_at >= ${since}
        and ((v.reviewer = ${x} and q.author = ${y}) or (v.reviewer = ${y} and q.author = ${x}))
      group by v.reviewer`),
  ]);
  const found = rowsOf<{ id: string; owner: string; name: string; a: number; b: number }>(shared)
    .filter((r) => r.a > 0 && r.b > 0)
    .sort((p, q) => q.a + q.b - (p.a + p.b) || p.id.localeCompare(q.id));
  const top = found[0];
  const [files] = top
    ? rowsOf<{ a: number; b: number; both: number }>(
        await deps.db.execute(sql`
          select (count(*) filter (where f.a))::int as a, (count(*) filter (where f.b))::int as b,
            (count(*) filter (where f.a and f.b))::int as both
          from (
            select u.file, bool_or(lower(rp.login) = ${x}) as a, bool_or(lower(rp.login) = ${y}) as b
            from ${repositories} r join ${storedIndexes} s on s.id = r.index_id
            join ${repoPeople} rp on rp.repo_id = r.id and rp.report_key = r.report_key and lower(rp.login) in (${x}, ${y})
            join ${indexPeople} p on p.si = s.id and p.person = rp.person_id
            join ${indexCommits} c on c.si = p.si and c.signature = p.signature and c.at >= ${since} and (c.flags & 1) = 0
              and ((c.flags & 8) = 8 or not exists (select 1 from ${indexCommits} m where m.si = c.si and (m.flags & 8) = 8))
              and cardinality(c.files) <= (s.options->>'max_changeset_size')::int
            cross join lateral unnest(c.files) as u(file)
            where r.id = ${top.id} and r.private = false
            group by u.file
          ) f`),
      )
    : [];
  const by = new Map(
    rowsOf<{ reviewer: string; pulls: number; median: number | string | null }>(reviewed).map(
      (r) => [r.reviewer, { pulls: r.pulls, median: r.median === null ? null : Number(r.median) }],
    ),
  );
  const none = { pulls: 0, median: null };
  return {
    a: x,
    b: y,
    since,
    repositories: found
      .slice(0, SHOWN)
      .map((r) => ({ owner: r.owner, name: r.name, a: r.a, b: r.b })),
    files: top && files ? { owner: top.owner, name: top.name, ...files } : null,
    reviews: { a: by.get(x) ?? none, b: by.get(y) ?? none },
    read: found.length,
  };
}
