import "@tanstack/react-start/server-only";
import { sql } from "drizzle-orm";
import {
  CYCLE_STAGES,
  type CycleStage,
  type PullCycle,
  type PullStatsAsk,
} from "@commitscape/data";
import { now, schema, scoped } from "@commitscape/server";
import { keptOf } from "./shelf";
import { firstReviews, inside, openedWaits } from "./pull-reviews";
import { firstReviewIn } from "./pull-waits";
import { rowsOf, spanOf } from "./pulls";
import { readable, type Deps, type Viewer } from "./repos";

const { pullRequests } = schema;

type Medians = Record<Exclude<CycleStage, "pickup">, number | string | null> & {
  coding_n: number | string;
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

/** How long merged pull requests spent in each stage, from what is stored: first commit to open (the first commit's author date), open to First review, First review to first approval, approval to merge; the median of each over the Window and per month merged, the First review over those opened in the Window and per month opened. A stage is counted only for the pull requests whose data has both ends, and says how many. */
export async function pullCycle(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  ask: PullStatsAsk = {},
  at: number = now(),
): Promise<PullCycle> {
  const row = await readable(deps, viewer, owner, name);
  return keptOf("pull cycle", row.id, ask, async () => {
    const own = scoped(deps.db, [row.id]);
    const span = spanOf(ask, at);
    const month = (column: string) =>
      sql`extract(epoch from date_trunc('month', to_timestamp(${sql.raw(column)}) at time zone 'UTC'))::bigint`;
    const stages = sql`
    with s as (
      select ${month("p.merged_at")} as m,
        case when p.first_commit_at is not null then greatest(p.created_at - p.first_commit_at, 0) end as coding,
        case when r.approved_at is not null then greatest(r.approved_at - r.first_at, 0) end as review,
        case when r.approved_at is not null then greatest(p.merged_at - r.approved_at, 0) end as merge
      from ${pullRequests} p left join ${firstReviews(row.id)} r on r.number = p.number
      where p.repo_id = ${row.id} and p.state = 'MERGED' and p.merged_at is not null and ${inside(sql`p.merged_at`, span)}
    )`;
    const measures = sql`count(*)::int as merged,
    percentile_cont(0.5) within group (order by coding) as coding, count(coding)::int as coding_n,
    percentile_cont(0.5) within group (order by review) as review, count(review)::int as review_n,
    percentile_cont(0.5) within group (order by merge) as merge, count(merge)::int as merge_n`;
    const [whole, monthly, first, reviewed] = await Promise.all([
      own.execute(sql`${stages} select ${measures} from s`),
      own.execute(sql`${stages} select m, ${measures} from s group by m order by m`),
      firstReviewIn(deps.db, row.id, span),
      own.execute(sql`
      select ${month("o.created_at")} as m, percentile_cont(0.5) within group (order by o.wait) as pickup
      from ${openedWaits(row.id, span)} o where o.wait is not null group by 1 order by 1`),
    ]);
    const w = rowsOf<Medians>(whole)[0];
    const months = rowsOf<Medians & { m: number | string }>(monthly).map((x) => ({
      ...x,
      m: Number(x.m),
    }));
    const pickups = new Map(
      rowsOf<{ m: number | string; pickup: number | string | null }>(reviewed).map((x) => [
        Number(x.m),
        maybe(x.pickup),
      ]),
    );
    let series: PullCycle["months"] = null;
    if (months.length > 0) {
      const known = [...months.map((x) => x.m), ...pickups.keys()];
      const from = span.since === null ? Math.min(...known) : monthOf(span.since);
      const last = monthOf(Math.max(span.until, ...known));
      const starts: number[] = [];
      for (let s = from; s <= last && starts.length < 600; s = nextMonth(s)) starts.push(s);
      const by = new Map(months.map((x) => [x.m, x]));
      series = {
        from,
        merged: starts.map((s) => Number(by.get(s)?.merged ?? 0)),
        medians: Object.fromEntries(
          CYCLE_STAGES.map(({ id }) => [
            id,
            starts.map((s) =>
              id === "pickup" ? (pickups.get(s) ?? null) : maybe(by.get(s)?.[id]),
            ),
          ]),
        ) as Record<CycleStage, (number | null)[]>,
      };
    }
    return {
      span,
      merged: Number(w?.merged ?? 0),
      stages: CYCLE_STAGES.map(({ id }) =>
        id === "pickup"
          ? { stage: id, n: first.n, median: first.median }
          : { stage: id, n: Number(w?.[`${id}_n` as const] ?? 0), median: maybe(w?.[id]) },
      ),
      months: series,
    };
  });
}
