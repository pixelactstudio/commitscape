import "@tanstack/react-start/server-only";
import { sql } from "drizzle-orm";
import {
  CYCLE_STAGES,
  type CycleStage,
  type PullCycle,
  type PullStatsAsk,
} from "@commitscape/data";
import { now, schema } from "@commitscape/server";
import { rowsOf, spanOf } from "./pulls";
import { readable, type Deps, type Viewer } from "./repos";

const { pullRequests, pullReviews } = schema;

type Medians = Record<CycleStage, number | string | null> & {
  coding_n: number | string;
  pickup_n: number | string;
  review_n: number | string;
  merge_n: number | string;
  merged: number | string;
};

const maybe = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

const nextMonth = (at: number) => {
  const d = new Date(at * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000;
};

const monthOf = (at: number) => {
  const d = new Date(at * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
};

/** How long merged pull requests spent in each stage, from what is stored: first commit to open (the first commit's author date), open to first review, first review to first approval, approval to merge; the median of each over the Window and per month merged. A stage is counted only for the pull requests whose data has both ends, and says how many. */
export async function pullCycle(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  ask: PullStatsAsk = {},
  at: number = now(),
): Promise<PullCycle> {
  const row = await readable(deps, viewer, owner, name);
  const span = spanOf(ask, at);
  const inSpan =
    span.since === null
      ? sql`p.merged_at <= ${span.until}`
      : sql`p.merged_at between ${span.since} and ${span.until}`;
  const stages = sql`
    with r as (
      select number, min(first_at) as first_review, min(approved_at) as approved
      from ${pullReviews} where repo_id = ${row.id} group by number
    ), s as (
      select extract(epoch from date_trunc('month', to_timestamp(p.merged_at) at time zone 'UTC'))::bigint as m,
        case when p.first_commit_at is not null then greatest(p.created_at - p.first_commit_at, 0) end as coding,
        case when r.first_review is not null then greatest(r.first_review - p.created_at, 0) end as pickup,
        case when r.approved is not null then greatest(r.approved - r.first_review, 0) end as review,
        case when r.approved is not null then greatest(p.merged_at - r.approved, 0) end as merge
      from ${pullRequests} p left join r on r.number = p.number
      where p.repo_id = ${row.id} and p.state = 'MERGED' and p.merged_at is not null and ${inSpan}
    )`;
  const measures = sql`count(*)::int as merged,
    percentile_cont(0.5) within group (order by coding) as coding, count(coding)::int as coding_n,
    percentile_cont(0.5) within group (order by pickup) as pickup, count(pickup)::int as pickup_n,
    percentile_cont(0.5) within group (order by review) as review, count(review)::int as review_n,
    percentile_cont(0.5) within group (order by merge) as merge, count(merge)::int as merge_n`;
  const [whole, monthly] = await Promise.all([
    deps.db.execute(sql`${stages} select ${measures} from s`),
    deps.db.execute(sql`${stages} select m, ${measures} from s group by m order by m`),
  ]);
  const w = rowsOf<Medians>(whole)[0];
  const months = rowsOf<Medians & { m: number | string }>(monthly).map((x) => ({
    ...x,
    m: Number(x.m),
  }));
  let series: PullCycle["months"] = null;
  if (months.length > 0) {
    const first = span.since === null ? (months[0]?.m ?? 0) : monthOf(span.since);
    const last = monthOf(Math.max(span.until, ...months.map((x) => x.m)));
    const starts: number[] = [];
    for (let s = first; s <= last && starts.length < 600; s = nextMonth(s)) starts.push(s);
    const by = new Map(months.map((x) => [x.m, x]));
    series = {
      from: first,
      merged: starts.map((s) => Number(by.get(s)?.merged ?? 0)),
      medians: Object.fromEntries(
        CYCLE_STAGES.map((c) => [c.id, starts.map((s) => maybe(by.get(s)?.[c.id]))]),
      ) as Record<CycleStage, (number | null)[]>,
    };
  }
  return {
    span,
    merged: Number(w?.merged ?? 0),
    stages: CYCLE_STAGES.map((c) => ({
      stage: c.id,
      n: Number(w?.[`${c.id}_n` as const] ?? 0),
      median: maybe(w?.[c.id]),
    })),
    months: series,
  };
}
