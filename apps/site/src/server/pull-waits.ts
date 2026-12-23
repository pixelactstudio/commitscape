import "@tanstack/react-start/server-only";
import { sql, type SQL } from "drizzle-orm";
import {
  CYCLE_STAGES,
  PULL_SIZES,
  type CycleStage,
  type LatePull,
  type PullSpan,
  type PullStatsAsk,
  type PullWaits,
  type ReviewPairs,
  type ReviewTrend,
} from "@commitscape/data";
import { now, schema, type Db } from "@commitscape/server";
import { SiteError } from "./http";
import { pullsStateOf } from "./pull-reading";
import { rowsOf, spanOf } from "./pulls";
import { readable, type Deps, type Viewer } from "./repos";
import { stopped } from "./search-yours";

const { pullRequests, pullReviews } = schema;

export const WAITS_KEPT = 1000;
const FOLDER_PULLS = 3;
const CHECKED_PULLS = 3;
const FOLDERS_WANTED = 6;
const FOLDERS_DEEP = 4;
const LATE_SHOWN = 4;
const TREND_MONTHS = 49;
const PEOPLE_SHOWN = 60;
const PAIRS_SHOWN = 600;
export const KEPT_FOR = 300;
const KEPT_MAX = 100;
const WAITS_MS = 8000;
const TOO_LONG = "There are too many pull requests to count in one go. Choose a shorter span.";

const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
const maybe = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** At most `keep` of a sorted list, spread evenly over it from its first to its last. */
export function spread(sorted: number[], keep = WAITS_KEPT): number[] {
  if (sorted.length <= keep) return sorted;
  return Array.from(
    { length: keep },
    (_, i) => sorted[Math.round((i * (sorted.length - 1)) / (keep - 1))] ?? 0,
  );
}

/** The middle of a sorted list, between the two middle ones when it is even; null when it is empty. */
export function middle(sorted: number[]): number | null {
  if (sorted.length === 0) return null;
  const at = (sorted.length - 1) / 2;
  return ((sorted[Math.floor(at)] ?? 0) + (sorted[Math.ceil(at)] ?? 0)) / 2;
}

const inside = (column: SQL, span: PullSpan): SQL =>
  span.since === null
    ? sql`${column} <= ${span.until}`
    : sql`${column} between ${span.since} and ${span.until}`;

const human = (column: string) =>
  sql.raw(`(${column} is not null and ${column} not like '%[bot]')`);

const texts = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(", "));

type Waits = { n: number; median: number | null; waits: number[] };

const NO_WAITS: Waits = { n: 0, median: null, waits: [] };

/** The waits of the pull requests merged in a span: of each step at most `WAITS_KEPT` spread evenly over all of them, and how long merging took by size. */
async function mergedIn(db: Db, repoId: string, span: PullSpan) {
  const size = sql.raw(
    `case ${PULL_SIZES.map((s) => (s.under === null ? `else '${s.id}'` : `when (p.additions + p.deletions) < ${s.under} then '${s.id}'`)).join(" ")} end`,
  );
  const rows = rowsOf<{ of: string; n: number; median: number; waits: number[] }>(
    await db.execute(sql`
      with r as (
        select number, min(first_at) as first_review, min(approved_at) as approved
        from ${pullReviews} where repo_id = ${repoId} group by number
      ), m as (
        select ${size} as size, p.merged_at - p.created_at as whole,
          case when p.first_commit_at is not null then greatest(p.created_at - p.first_commit_at, 0) end as coding,
          case when r.first_review is not null then greatest(r.first_review - p.created_at, 0) end as pickup,
          case when r.approved is not null then greatest(r.approved - r.first_review, 0) end as review,
          case when r.approved is not null then greatest(p.merged_at - r.approved, 0) end as merge
        from ${pullRequests} p left join r on r.number = p.number
        where p.repo_id = ${repoId} and p.state = 'MERGED' and p.merged_at is not null and ${inside(sql`p.merged_at`, span)}
      ), w as (
        select s.of, count(*)::int as n, array_agg(s.wait::float8 order by s.wait) as waits
        from m cross join lateral (values ('coding', m.coding), ('pickup', m.pickup), ('review', m.review), ('merge', m.merge), (m.size, m.whole)) s(of, wait)
        where s.wait is not null group by s.of
      )
      select w.of, w.n, (w.waits[(w.n + 1) / 2] + w.waits[w.n / 2 + 1]) / 2 as median,
        case when w.of not in (${texts(CYCLE_STAGES.map((s) => s.id))}) then '{}'
          when w.n <= ${WAITS_KEPT}::int then w.waits
          else array(select w.waits[1 + round(g * (w.n - 1)::numeric / ${WAITS_KEPT - 1}::int)::int] from generate_series(0, ${WAITS_KEPT - 1}::int) g order by g)
        end as waits
      from w`),
  );
  const by = new Map(rows.map((r) => [r.of, r]));
  return {
    steps: new Map(
      CYCLE_STAGES.map(({ id }): [CycleStage, Waits] => {
        const { n, median, waits } = by.get(id) ?? NO_WAITS;
        return [id, { n, median, waits }];
      }),
    ),
    sizes: PULL_SIZES.map((s) => ({
      size: s.id,
      merged: by.get(s.id)?.n ?? 0,
      median: by.get(s.id)?.median ?? null,
    })),
  };
}

/** The first review of the pull requests opened in a span: the usual wait and how long their checks usually took, by month opened, and by folder at the least depth that tells six folders apart, else the one that tells the most, the slowest first. */
async function openedIn(db: Db, repoId: string, span: PullSpan) {
  const opened = sql`
    with f as (select number, min(first_at) as first_at from ${pullReviews} where repo_id = ${repoId} group by number),
    o as (
      select p.created_at, p.folders, p.checks_seconds as checks, case when f.first_at is not null then greatest(f.first_at - p.created_at, 0) end as wait
      from ${pullRequests} p left join f on f.number = p.number
      where p.repo_id = ${repoId} and ${inside(sql`p.created_at`, span)}
    )`;
  const median = sql`percentile_cont(0.5) within group (order by o.wait)`;
  const months = rowsOf<{
    start: number | string | null;
    pulls: number;
    median: number | null;
    checked: number;
    checks: number | null;
  }>(
    await db.execute(sql`${opened}
      select extract(epoch from date_trunc('month', to_timestamp(o.created_at) at time zone 'UTC'))::bigint as start,
        count(*)::int as pulls, ${median} as median,
        count(o.checks)::int as checked, percentile_cont(0.5) within group (order by o.checks) as checks
      from o group by rollup (1) order by 1`),
  );
  let folders: PullWaits["folders"] = [];
  for (let depth = 1; depth <= FOLDERS_DEEP && folders.length < FOLDERS_WANTED; depth++) {
    const found = rowsOf<PullWaits["folders"][number]>(
      await db.execute(sql`${opened}
        select x.folder, count(*)::int as pulls, ${median} as median
        from o cross join lateral (
          select distinct array_to_string((string_to_array(n.name, '/'))[1:${depth}::int], '/') as folder from unnest(o.folders) n(name)
        ) x
        where o.wait is not null group by 1 having count(*) >= ${FOLDER_PULLS}::int`),
    );
    if (found.length > folders.length) folders = found;
  }
  const all = months.find((m) => m.start === null);
  return {
    usual: maybe(all?.median),
    checks: all && all.checked >= CHECKED_PULLS ? all.checks : null,
    months: months.flatMap((m) =>
      m.start === null ? [] : [{ start: Number(m.start), pulls: m.pulls, median: maybe(m.median) }],
    ),
    folders: folders.sort((a, b) => b.median - a.median || a.folder.localeCompare(b.folder)),
  };
}

/** The open pull requests without a review for longer than the usual wait: how many, the longest and the folder most of them are in. */
async function lateOf(
  db: Db,
  repoId: string,
  usual: number | null,
  at: number,
): Promise<PullWaits["late"]> {
  if (usual === null) return { past: null, total: 0, folder: null, longest: [] };
  const late = sql`
    from ${pullRequests} p
    where p.repo_id = ${repoId} and p.state = 'OPEN' and p.draft is not true and p.created_at < ${at - usual}::float8
      and not exists (select 1 from ${pullReviews} v where v.repo_id = p.repo_id and v.number = p.number)`;
  const longest = rowsOf<{
    number: number;
    title: string;
    author: string | null;
    created_at: number | string;
    folders: string[] | null;
    total: number;
  }>(
    await db.execute(sql`
      select p.number, p.title, p.author, p.created_at, p.folders, (count(*) over ())::int as total
      ${late} order by p.created_at, p.number limit ${LATE_SHOWN}`),
  );
  const [most] = rowsOf<{ folder: string; pulls: number }>(
    await db.execute(sql`
      select p.folders[1] as folder, count(*)::int as pulls
      ${late} and p.folders[1] is not null group by 1 order by 2 desc, 1 limit 1`),
  );
  return {
    past: usual,
    total: longest[0]?.total ?? 0,
    folder: most && most.pulls > 1 ? most.folder : null,
    longest: longest.map((p): LatePull => ({
      number: p.number,
      title: p.title,
      author: p.author,
      createdAt: Number(p.created_at),
      folders: p.folders ?? [],
    })),
  };
}

const kept = new WeakMap<Db, Map<string, Promise<unknown>>>();

/** A repository's numbers over all its pull requests, worked out on one connection, each query for `WAITS_MS` at most, and kept for up to `KEPT_FOR` seconds, for everyone who asks meanwhile. */
function counted<T>(
  { db }: Deps,
  row: { id: string; pullsReadAt: number | null },
  what: string,
  ask: PullStatsAsk,
  at: number,
  count: (db: Db) => Promise<T>,
): Promise<T> {
  const held = kept.get(db) ?? new Map<string, Promise<unknown>>();
  kept.set(db, held);
  const key = JSON.stringify([
    what,
    row.id,
    row.pullsReadAt,
    ask.window,
    ask.from,
    ask.to,
    Math.floor(at / KEPT_FOR),
  ]);
  const known = held.get(key) as Promise<T> | undefined;
  if (known) return known;
  const made = db
    .transaction(async (tx) => {
      await tx.execute(sql`select set_config('statement_timeout', ${String(WAITS_MS)}, true)`);
      return count(tx);
    })
    .catch((e: unknown) => {
      held.delete(key);
      throw stopped(e) ? new SiteError(503, TOO_LONG) : e;
    });
  if (held.size >= KEPT_MAX) held.clear();
  held.set(key, made);
  return made;
}

/** The same length of time a year before; the same dates for a year or less, and nothing to compare with for all time. */
export function yearBefore(span: PullSpan): PullSpan | null {
  if (span.since === null) return null;
  const back = Math.max(365 * 86_400, span.until - span.since);
  return { since: span.since - back, until: span.until - back };
}

/** Every single wait of a repository's merged pull requests, step by step, beside the median and the year before; how long merging took by size, the usual length of the checks of those opened in the Window that a Build read while they were open, the first review by folder and by month opened, and the open ones past the usual wait without a review. */
export async function pullWaits(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  ask: PullStatsAsk = {},
  at: number = now(),
): Promise<PullWaits> {
  const row = await readable(deps, viewer, owner, name);
  const span = spanOf(ask, at);
  const before = yearBefore(span);
  const waits = counted(deps, row, "waits", ask, at, async (db) => {
    const merged = await mergedIn(db, row.id, span);
    const then = before && (await mergedIn(db, row.id, before));
    const { usual, checks, months, folders } = await openedIn(db, row.id, span);
    const total = (of: { sizes: { merged: number }[] }) =>
      of.sizes.reduce((n, s) => n + s.merged, 0);
    const steps = CYCLE_STAGES.map(({ id }) => ({
      stage: id,
      ...(merged.steps.get(id) ?? NO_WAITS),
      before: then && (then.steps.get(id) ?? NO_WAITS),
    }));
    return {
      merged: total(merged),
      mergedBefore: then && total(then),
      sampled: steps.some((s) => s.n > WAITS_KEPT || (s.before?.n ?? 0) > WAITS_KEPT),
      steps,
      sizes: merged.sizes,
      checks,
      folders,
      months,
      late: await lateOf(db, row.id, usual, at),
    };
  });
  const [state, found] = await Promise.all([pullsStateOf(deps, viewer, row), waits]);
  return { span, read: state.read, reading: state.reading, ...found };
}

/** Who reviewed whose pull requests over the Window, by when each review began; bots and people reviewing their own work are left out, and the people are the busiest first. */
export async function reviewPairs(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  ask: PullStatsAsk = {},
  at: number = now(),
): Promise<ReviewPairs> {
  const row = await readable(deps, viewer, owner, name);
  const span = spanOf(ask, at);
  return counted(deps, row, "pairs", ask, at, async (db) => {
    const pairs = await db.execute(sql`
        select r.reviewer, p.author, count(*)::int as pulls, (count(*) over ())::int as total
        from ${pullReviews} r join ${pullRequests} p on p.repo_id = r.repo_id and p.number = r.number
        where r.repo_id = ${row.id} and ${human("r.reviewer")} and ${human("p.author")}
          and r.reviewer <> p.author and ${inside(sql`r.first_at`, span)}
        group by r.reviewer, p.author order by pulls desc, r.reviewer, p.author limit ${PAIRS_SHOWN}`);
    const authors = await db.execute(sql`
        select p.author as login, (count(*) filter (where ${inside(sql`p.created_at`, span)}))::int as opened,
          (count(*) filter (where p.state = 'MERGED' and ${inside(sql`p.merged_at`, span)}))::int as merged
        from ${pullRequests} p where p.repo_id = ${row.id} and ${human("p.author")} group by p.author`);
    const reviewers = await db.execute(sql`
        select r.reviewer as login, count(*)::int as reviewed from ${pullReviews} r
        left join ${pullRequests} p on p.repo_id = r.repo_id and p.number = r.number
        where r.repo_id = ${row.id} and ${human("r.reviewer")} and r.reviewer is distinct from p.author
          and ${inside(sql`r.first_at`, span)} group by r.reviewer`);
    const people = new Map<string, ReviewPairs["people"][number]>();
    const of = (login: string) => {
      const seen = people.get(login) ?? { login, opened: 0, merged: 0, reviewed: 0 };
      people.set(login, seen);
      return seen;
    };
    for (const a of rowsOf<{ login: string; opened: number; merged: number }>(authors))
      if (num(a.opened) + num(a.merged) > 0)
        Object.assign(of(a.login), { opened: num(a.opened), merged: num(a.merged) });
    for (const r of rowsOf<{ login: string; reviewed: number }>(reviewers))
      of(r.login).reviewed = num(r.reviewed);
    const ranked = [...people.values()].sort(
      (a, b) =>
        b.reviewed + b.merged - (a.reviewed + a.merged) ||
        b.opened - a.opened ||
        a.login.localeCompare(b.login),
    );
    const found = rowsOf<{ reviewer: string; author: string; pulls: number; total: number }>(pairs);
    return {
      span,
      read: row.pullsReadAt !== null || found.length > 0 || ranked.length > 0,
      people: ranked.slice(0, PEOPLE_SHOWN),
      peopleTotal: ranked.length,
      pairs: found.map((p) => ({ reviewer: p.reviewer, author: p.author, pulls: num(p.pulls) })),
      pairsTotal: num(found[0]?.total),
    };
  });
}

/** The usual wait for a first review at the end of each of the last forty-nine months, each the median of the pull requests opened in the twelve months up to then. */
export async function reviewTrend(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  at: number = now(),
): Promise<ReviewTrend> {
  const row = await readable(deps, viewer, owner, name);
  const d = new Date(at * 1000);
  const ends = Array.from({ length: TREND_MONTHS }, (_, i) =>
    i === TREND_MONTHS - 1
      ? at
      : Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - TREND_MONTHS + 2 + i, 1) / 1000 - 1,
  );
  return counted(deps, row, "trend", {}, at, async (db) => {
    const found = rowsOf<{ until: number | string; pulls: number; median: number | string | null }>(
      await db.execute(sql`
        with f as (select number, min(first_at) as first_at from ${pullReviews} where repo_id = ${row.id} group by number),
        w as (
          select p.created_at, greatest(f.first_at - p.created_at, 0) as wait
          from ${pullRequests} p join f on f.number = p.number where p.repo_id = ${row.id} and p.created_at > ${(ends[0] ?? at) - 365 * 86_400}
        )
        select e.until, count(w.wait)::int as pulls, percentile_cont(0.5) within group (order by w.wait) as median
        from unnest(${sql.param(ends)}::bigint[]) as e(until)
        left join w on w.created_at <= e.until and w.created_at > e.until - ${365 * 86_400}
        group by e.until order by e.until`),
    );
    return {
      read: row.pullsReadAt !== null || found.some((m) => num(m.pulls) > 0),
      months: found.map((m) => ({
        until: Number(m.until),
        pulls: num(m.pulls),
        median: maybe(m.median),
      })),
    };
  });
}
