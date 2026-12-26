import "@tanstack/react-start/server-only";
import { sql, type SQL } from "drizzle-orm";
import {
  PULL_SIZES,
  PULL_STALE_DAYS,
  PULL_WAIT_BUCKETS,
  type PullSize,
  type PullSpan,
  type PullStats,
  type PullStatsAsk,
} from "@commitscape/data";
import { now, schema, scoped } from "@commitscape/server";
import { keptOf } from "./shelf";
import { pullsStateOf } from "./pull-reading";
import { human, inside } from "./pull-reviews";
import { closedOn, DAY, rowsOf, spanOf } from "./pulls";
import { readable, type Deps, type Viewer } from "./repos";

const { pullRequests, pullReviews } = schema;

const REVIEWERS_SHOWN = 10;
const WEEKLY_UNDER = 120;
const HOUR = 3600;

const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
const maybe = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

const waitCase = (column: string) =>
  sql.raw(
    `CASE ${PULL_WAIT_BUCKETS.map((b, i) => (b.under === null ? `ELSE ${i}` : `WHEN ${column} < ${b.under} THEN ${i}`)).join(" ")} END`,
  );

type Bucket = { b: number; n: number };

const one = (select: SQL) => sql`(select to_jsonb(x) from (${select}) x)`;
const all = (select: SQL) =>
  sql`(select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (${select}) x)`;

const bucketsOf = (rows: Bucket[]): number[] => {
  const out = PULL_WAIT_BUCKETS.map(() => 0);
  for (const r of rows) out[Number(r.b)] = Number(r.n);
  return out;
};

const sizeCase = sql.raw(
  `CASE ${PULL_SIZES.map((s) => (s.under === null ? `ELSE '${s.id}'` : `WHEN (additions + deletions) < ${s.under} THEN '${s.id}'`)).join(" ")} END`,
);

function periodStart(at: number, unit: "week" | "month"): number {
  const d = new Date(at * 1000);
  if (unit === "month") return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
  const day = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day) / 1000;
}

const nextStart = (at: number, unit: "week" | "month"): number => {
  if (unit === "week") return at + 7 * DAY;
  const d = new Date(at * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000;
};

/** Adds up a repository's pull requests over the Window in SQL: counts, time to merge and to first review, backlog, throughput, sizes and reviewers. */
export async function pullStats(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  ask: PullStatsAsk = {},
  at: number = now(),
): Promise<PullStats> {
  const row = await readable(deps, viewer, owner, name);
  const counts = await keptOf("pull stats", row.id, ask, async () => {
    const own = scoped(deps.db, [row.id]);
    const span = spanOf(ask, at);
    const created = inside(sql`created_at`, span);
    const mergedIn = sql`state = 'MERGED' and ${inside(sql`merged_at`, span)}`;
    const closedIn = sql`state = 'CLOSED' and ${inside(sql`closed_on`, span)}`;
    const stale = sql`state = 'OPEN' and updated_at < ${at - PULL_STALE_DAYS * DAY}`;
    const days = span.since === null ? Infinity : (span.until - span.since) / DAY;
    const unit: "week" | "month" = days <= WEEKLY_UNDER ? "week" : "month";
    const series = (on: SQL, column: string) =>
      all(
        sql`select extract(epoch from date_trunc(${sql.raw(`'${unit}'`)}, to_timestamp(${sql.raw(column)}) at time zone 'UTC'))::bigint as m, count(*)::int as n from p where ${on} group by 1`,
      );

    const before: PullSpan | null =
      span.since === null
        ? null
        : { since: span.since - (span.until - span.since), until: span.since - 1 };
    const pulls = sql`p as materialized (
      select ${pullRequests.number} as number, ${pullRequests.state} as state, ${pullRequests.author} as author,
        ${pullRequests.createdAt} as created_at, ${pullRequests.mergedAt} as merged_at, ${pullRequests.updatedAt} as updated_at,
        ${pullRequests.changedFiles} as changed_files, ${pullRequests.additions} as additions, ${pullRequests.deletions} as deletions,
        ${closedOn} as closed_on
      from ${pullRequests} where ${pullRequests.repoId} = ${row.id})`;
    const [ofPulls, ofReviews] = await Promise.all([
      own.execute(sql`
      with ${pulls}
      select
        ${one(sql`select count(*)::int as total, (count(*) filter (where changed_files is null))::int as unread,
          (count(*) filter (where state = 'OPEN'))::int as open, (count(*) filter (where ${stale}))::int as idle,
          (count(*) filter (where ${created}))::int as opened, (count(*) filter (where ${mergedIn}))::int as merged, (count(*) filter (where ${closedIn}))::int as closed
          from p`)} as totals,
        ${one(sql`select count(*)::int as n,
          percentile_cont(0.5) within group (order by merged_at - created_at) as median,
          percentile_cont(0.9) within group (order by merged_at - created_at) as p90,
          (count(*) filter (where merged_at - created_at < ${HOUR}))::int as b0,
          (count(*) filter (where merged_at - created_at >= ${HOUR} and merged_at - created_at < ${DAY}))::int as b1,
          (count(*) filter (where merged_at - created_at >= ${DAY} and merged_at - created_at < ${7 * DAY}))::int as b2,
          (count(*) filter (where merged_at - created_at >= ${7 * DAY} and merged_at - created_at < ${30 * DAY}))::int as b3,
          (count(*) filter (where merged_at - created_at >= ${30 * DAY}))::int as b4
          from p where ${mergedIn}`)} as merging,
        ${series(created, "created_at")} as opens,
        ${series(mergedIn, "merged_at")} as merges,
        ${series(closedIn, "closed_on")} as closes,
        ${all(sql`select ${sizeCase} as size, (count(*) filter (where ${created}))::int as opened, (count(*) filter (where ${mergedIn}))::int as merged, (count(*) filter (where ${closedIn}))::int as closed,
          percentile_cont(0.5) within group (order by case when ${mergedIn} then merged_at - created_at end) as merge_median
          from p group by 1`)} as sizes,
        ${all(sql`select ${waitCase("merged_at - created_at")} as b, count(*)::int as n from p where ${mergedIn} group by 1`)} as merge_buckets,
        ${
          before === null
            ? sql`null`
            : one(sql`select count(*)::int as n, percentile_cont(0.5) within group (order by merged_at - created_at) as median
              from p where state = 'MERGED' and ${inside(sql`merged_at`, before)}`)
        } as earlier`),
      own.execute(sql`
      with ${pulls},
      g as materialized (
        select v.number, v.reviewer, v.reviews, v.first_at, q.number as pulled, q.created_at as opened_at
        from ${pullReviews} v left join p q on q.number = v.number
        where v.repo_id = ${row.id} and ${human("v.reviewer")} and v.reviewer is distinct from q.author),
      f as materialized (select number, min(first_at) as first_at from g group by number),
      o as materialized (
        select case when f.first_at is not null then greatest(f.first_at - p.created_at, 0) end as wait
        from p left join f on f.number = p.number where ${inside(sql`p.created_at`, span)})
      select
        ${one(sql`select count(*)::int as of, count(wait)::int as n,
          percentile_cont(0.5) within group (order by wait) as median,
          percentile_cont(0.9) within group (order by wait) as p90
          from o`)} as reviewing,
        ${one(sql`select count(*)::int as of, (count(*) filter (where f.number is null))::int as n
          from p left join f on f.number = p.number where ${mergedIn}`)} as unreviewed,
        ${all(sql`select ${waitCase("wait")} as b, count(*)::int as n from o where wait is not null group by 1`)} as review_buckets,
        (select coalesce(jsonb_agg(to_jsonb(x) order by x.pulls desc, x.reviews desc, x.login), '[]') from (
          select reviewer as login, count(*)::int as pulls, sum(reviews)::int as reviews,
            percentile_cont(0.5) within group (order by case when first_at >= opened_at then first_at - opened_at end) as median
          from g where pulled is not null and ${inside(sql`first_at`, span)}
          group by reviewer order by pulls desc, reviews desc, login limit ${REVIEWERS_SHOWN}) x) as reviewers,
        ${one(sql`select count(distinct reviewer)::int as people, coalesce(sum(reviews), 0)::int as reviews
          from g where ${inside(sql`first_at`, span)}`)} as reviewers_all`),
    ]);

    type Row = Record<string, unknown>;
    const pulled = rowsOf<Row>(ofPulls)[0] ?? {};
    const reviewed = rowsOf<Row>(ofReviews)[0] ?? {};
    const t = (pulled.totals ?? {}) as Row;
    const m = (pulled.merging ?? {}) as Row;
    const b = (pulled.earlier ?? null) as Row | null;
    const f = (reviewed.reviewing ?? {}) as Row;
    const u = (reviewed.unreviewed ?? {}) as Row;
    const everyone = (reviewed.reviewers_all ?? {}) as Row;

    const found = [pulled.opens, pulled.merges, pulled.closes].map((r) =>
      (r as { m: number; n: number }[]).map((x) => ({ m: Number(x.m), n: num(x.n) })),
    );
    const every = found.flat();
    let months: PullStats["months"] = null;
    if (every.length > 0) {
      const first =
        span.since === null ? Math.min(...every.map((x) => x.m)) : periodStart(span.since, unit);
      const last = periodStart(Math.max(span.until, ...every.map((x) => x.m)), unit);
      const starts: number[] = [];
      for (let s = first; s <= last && starts.length < 2000; s = nextStart(s, unit)) starts.push(s);
      const at = new Map(starts.map((s, i) => [s, i]));
      const dense = (list: { m: number; n: number }[]) => {
        const out = starts.map(() => 0);
        for (const x of list) out[at.get(x.m) ?? -1] = (out[at.get(x.m) ?? -1] ?? 0) + x.n;
        return out;
      };
      months = {
        unit,
        from: first,
        opened: dense(found[0] ?? []),
        merged: dense(found[1] ?? []),
        closed: dense(found[2] ?? []),
      };
    }

    const bySize = new Map(
      (
        pulled.sizes as {
          size: PullSize;
          opened: number;
          merged: number;
          closed: number;
          merge_median: number | null;
        }[]
      ).map((x) => [x.size, x]),
    );
    return {
      span,
      total: num(t.total),
      unread: num(t.unread),
      opened: num(t.opened),
      merged: num(t.merged),
      mergedBefore: b === null ? null : num(b.n),
      closed: num(t.closed),
      open: num(t.open),
      idle: num(t.idle),
      mergeTime: {
        n: num(m.n),
        median: maybe(m.median),
        p90: maybe(m.p90),
        bands: [num(m.b0), num(m.b1), num(m.b2), num(m.b3), num(m.b4)],
        buckets: bucketsOf(pulled.merge_buckets as Bucket[]),
        before: maybe(b?.median),
      },
      firstReview: {
        n: num(f.n),
        of: num(f.of),
        median: maybe(f.median),
        p90: maybe(f.p90),
        buckets: bucketsOf(reviewed.review_buckets as Bucket[]),
      },
      unreviewed: { n: num(u.n), of: num(u.of) },
      months,
      sizes: PULL_SIZES.map((s) => ({
        size: s.id,
        opened: num(bySize.get(s.id)?.opened),
        merged: num(bySize.get(s.id)?.merged),
        closed: num(bySize.get(s.id)?.closed),
        mergeMedian: maybe(bySize.get(s.id)?.merge_median),
      })),
      reviewers: (
        reviewed.reviewers as {
          login: string;
          pulls: number;
          reviews: number;
          median: number | null;
        }[]
      ).map((r) => ({
        login: r.login,
        pulls: num(r.pulls),
        reviews: num(r.reviews),
        median: maybe(r.median),
      })),
      reviewersTotal: { people: num(everyone.people), reviews: num(everyone.reviews) },
    };
  });
  const { reading } = await pullsStateOf(deps, viewer, row, counts.total);
  const { span, ...rest } = counts;
  return { span, reading, ...rest };
}
