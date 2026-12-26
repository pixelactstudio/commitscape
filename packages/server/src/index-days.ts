import { sql, type SQL } from "drizzle-orm";
import type { Db } from "./db/client";
import { indexCommits, indexDays } from "./db/schema";

const DAY = 86_400;
const FARTHEST_CLOCK = 32_768 * 60;

const dayOf = (commit: string): SQL =>
  sql.raw(`floor((${commit}.at + ${commit}."offset" * 60) / ${DAY}::float8)::int`);

/** Adds up a Stored Index's commits by day, each on its author's own clock: the default branch's, merges aside, or all of them when none is marked as its. A day keeps how many there were, and by signature how many and when the last was made. Unless the Stored Index is `whole`, only the days of the commits just staged, or just moved onto the default branch, are added up again. */
export async function fillIndexDays(db: Db, si: number, whole = true): Promise<void> {
  const some = !whole && (await markedBefore(db, si));
  const touched = sql`touched as materialized (
    select ${dayOf("s")} as day from s_commits s
    union select ${dayOf("c")} from s_mainline m join ${indexCommits} c on c.si = ${si} and c.sha = m.sha)`;
  const inTouched = sql`
    and c.at between (select min(day)::bigint * ${sql.raw(`${DAY} - ${FARTHEST_CLOCK}`)} from touched)
      and (select max(day)::bigint * ${sql.raw(`${DAY} + ${DAY + FARTHEST_CLOCK}`)} from touched)
    and ${dayOf("c")} in (select day from touched)`;
  await db.execute(
    some
      ? sql`with ${touched} delete from ${indexDays} d where d.si = ${si} and d.day in (select day from touched)`
      : sql`delete from ${indexDays} d where d.si = ${si}`,
  );
  await db.execute(sql`
    with ${some ? sql`${touched},` : sql``} made as (
      select ${dayOf("c")} as day, c.signature, count(*)::int as n, max(c.at) as last
      from ${indexCommits} c
      where c.si = ${si} and (c.flags & 1) = 0
        and ((c.flags & 8) = 8 or not exists (select 1 from ${indexCommits} m where m.si = ${si} and (m.flags & 8) = 8))
        ${some ? inTouched : sql``}
      group by 1, 2)
    insert into ${indexDays} (si, day, commits, signatures, counts, lasts)
    select ${si}::int, day, sum(n)::int, array_agg(signature order by signature), array_agg(n order by signature), array_agg(last order by signature)
    from made group by day`);
}

async function markedBefore(db: Db, si: number): Promise<boolean> {
  const { rows } = (await db.execute(sql`
    select 1 from ${indexCommits} c where c.si = ${si} and (c.flags & 8) = 8
      and not exists (select 1 from s_commits s where s.sha = c.sha)
      and not exists (select 1 from s_mainline m where m.sha = c.sha)
    limit 1`)) as unknown as { rows: unknown[] };
  return rows.length > 0;
}
