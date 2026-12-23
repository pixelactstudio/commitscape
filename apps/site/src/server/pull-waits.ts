import "@tanstack/react-start/server-only";
import { sql, type SQL } from "drizzle-orm";
import {
  CYCLE_STAGES,
  PULL_SIZES,
  type CycleStage,
  type LatePull,
  type PullSize,
  type PullSpan,
  type PullStatsAsk,
  type PullWaits,
  type ReviewPairs,
  type ReviewTrend,
} from "@commitscape/data";
import { now, schema } from "@commitscape/server";
import { rowsOf, spanOf } from "./pulls";
import { readable, type Deps, type Viewer } from "./repos";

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

type FirstReview = { folders: string[] | null; wait: number };

/** First-review waits by folder, at the least depth that tells six folders apart, else the one that tells the most; only folders with three pull requests or more, the slowest first. */
export function byFolder(rows: FirstReview[]): PullWaits["folders"] {
  let best: PullWaits["folders"] = [];
  for (let depth = 1; depth <= FOLDERS_DEEP; depth++) {
    const waits = new Map<string, number[]>();
    for (const r of rows)
      for (const folder of new Set(
        (r.folders ?? []).map((f) => f.split("/").slice(0, depth).join("/")),
      ))
        waits.set(folder, [...(waits.get(folder) ?? []), r.wait]);
    const found = [...waits.entries()]
      .filter(([, w]) => w.length >= FOLDER_PULLS)
      .map(([folder, w]) => ({
        folder,
        pulls: w.length,
        median: middle(w.sort((a, b) => a - b)) ?? 0,
      }))
      .sort((a, b) => b.median - a.median || a.folder.localeCompare(b.folder));
    if (found.length > best.length) best = found;
    if (best.length >= FOLDERS_WANTED) break;
  }
  return best;
}

type StageRow = Record<CycleStage, number | string | null> & { size: PullSize; whole: number };

async function stagesOf(deps: Deps, repoId: string, span: PullSpan): Promise<StageRow[]> {
  const size = sql.raw(
    `case ${PULL_SIZES.map((s) => (s.under === null ? `else '${s.id}'` : `when (p.additions + p.deletions) < ${s.under} then '${s.id}'`)).join(" ")} end`,
  );
  return rowsOf<StageRow>(
    await deps.db.execute(sql`
      with r as (
        select number, min(first_at) as first_review, min(approved_at) as approved
        from ${pullReviews} where repo_id = ${repoId} group by number
      )
      select ${size} as size, p.merged_at - p.created_at as whole,
        case when p.first_commit_at is not null then greatest(p.created_at - p.first_commit_at, 0) end as coding,
        case when r.first_review is not null then greatest(r.first_review - p.created_at, 0) end as pickup,
        case when r.approved is not null then greatest(r.approved - r.first_review, 0) end as review,
        case when r.approved is not null then greatest(p.merged_at - r.approved, 0) end as merge
      from ${pullRequests} p left join r on r.number = p.number
      where p.repo_id = ${repoId} and p.state = 'MERGED' and p.merged_at is not null and ${inside(sql`p.merged_at`, span)}`),
  );
}

const waitsOf = (rows: StageRow[], stage: CycleStage): number[] =>
  rows.flatMap((r) => (r[stage] === null ? [] : [Number(r[stage])])).sort((a, b) => a - b);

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
  const firsts = sql`(select number, min(first_at) as first_at from ${pullReviews} where repo_id = ${row.id} group by number)`;
  const [rows, rowsBefore, firstRows, late] = await Promise.all([
    stagesOf(deps, row.id, span),
    before ? stagesOf(deps, row.id, before) : Promise.resolve(null),
    deps.db.execute(sql`
      select p.folders, p.created_at, p.checks_seconds as checks,
        case when f.first_at is not null then greatest(f.first_at - p.created_at, 0) end as wait
      from ${pullRequests} p left join ${firsts} f on f.number = p.number
      where p.repo_id = ${row.id} and ${inside(sql`p.created_at`, span)}`),
    deps.db.execute(sql`
      select p.number, p.title, p.author, p.created_at, p.folders
      from ${pullRequests} p left join ${firsts} f on f.number = p.number
      where p.repo_id = ${row.id} and p.state = 'OPEN' and p.draft is not true and f.first_at is null
      order by p.created_at, p.number`),
  ]);
  const opened = rowsOf<{
    folders: string[] | null;
    created_at: number | string;
    checks: number | null;
    wait: number | string | null;
  }>(firstRows);
  const checked = opened
    .flatMap((r) => (r.checks === null ? [] : [r.checks]))
    .sort((a, b) => a - b);
  const reviewed = opened.flatMap((r) =>
    r.wait === null ? [] : [{ folders: r.folders, wait: Number(r.wait) }],
  );
  const usual = middle(reviewed.map((r) => r.wait).sort((a, b) => a - b));
  const waiting = rowsOf<{
    number: number;
    title: string;
    author: string | null;
    created_at: number | string;
    folders: string[] | null;
  }>(late)
    .map((p) => ({ ...p, created_at: Number(p.created_at) }))
    .filter((p) => usual !== null && at - p.created_at > usual);
  const steps = CYCLE_STAGES.map(({ id }) => {
    const waits = waitsOf(rows, id);
    const then = rowsBefore ? waitsOf(rowsBefore, id) : null;
    return {
      stage: id,
      n: waits.length,
      median: middle(waits),
      waits: spread(waits),
      before: then && { n: then.length, median: middle(then), waits: spread(then) },
    };
  });
  const monthOf = (t: number) => {
    const d = new Date(t * 1000);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
  };
  const months = new Map<number, { pulls: number; waits: number[] }>();
  for (const r of opened) {
    const m = monthOf(Number(r.created_at));
    const seen = months.get(m) ?? { pulls: 0, waits: [] };
    seen.pulls++;
    if (r.wait !== null) seen.waits.push(Number(r.wait));
    months.set(m, seen);
  }
  const folders = new Map<string, number>();
  for (const p of waiting)
    for (const f of new Set((p.folders ?? []).slice(0, 1)))
      folders.set(f, (folders.get(f) ?? 0) + 1);
  const most = [...folders.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  return {
    span,
    read: row.pullsReadAt !== null,
    merged: rows.length,
    mergedBefore: rowsBefore?.length ?? null,
    sampled: steps.some((s) => s.n > WAITS_KEPT || (s.before?.n ?? 0) > WAITS_KEPT),
    steps,
    sizes: PULL_SIZES.map((s) => {
      const of = rows
        .filter((r) => r.size === s.id)
        .map((r) => Number(r.whole))
        .sort((a, b) => a - b);
      return { size: s.id, merged: of.length, median: middle(of) };
    }),
    checks: checked.length < CHECKED_PULLS ? null : middle(checked),
    folders: byFolder(reviewed),
    months: [...months.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([start, m]) => ({
        start,
        pulls: m.pulls,
        median: middle(m.waits.sort((a, b) => a - b)),
      })),
    late: {
      past: usual,
      total: waiting.length,
      folder: most && most[1] > 1 ? most[0] : null,
      longest: waiting.slice(0, LATE_SHOWN).map((p): LatePull => ({
        number: p.number,
        title: p.title,
        author: p.author,
        createdAt: p.created_at,
        folders: p.folders ?? [],
      })),
    },
  };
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
  const [pairs, authors, reviewers] = await Promise.all([
    deps.db.execute(sql`
      select r.reviewer, p.author, count(*)::int as pulls, (count(*) over ())::int as total
      from ${pullReviews} r join ${pullRequests} p on p.repo_id = r.repo_id and p.number = r.number
      where r.repo_id = ${row.id} and ${human("r.reviewer")} and ${human("p.author")}
        and r.reviewer <> p.author and ${inside(sql`r.first_at`, span)}
      group by r.reviewer, p.author order by pulls desc, r.reviewer, p.author limit ${PAIRS_SHOWN}`),
    deps.db.execute(sql`
      select p.author as login, (count(*) filter (where ${inside(sql`p.created_at`, span)}))::int as opened,
        (count(*) filter (where p.state = 'MERGED' and ${inside(sql`p.merged_at`, span)}))::int as merged
      from ${pullRequests} p where p.repo_id = ${row.id} and ${human("p.author")} group by p.author`),
    deps.db.execute(sql`
      select r.reviewer as login, count(*)::int as reviewed from ${pullReviews} r
      left join ${pullRequests} p on p.repo_id = r.repo_id and p.number = r.number
      where r.repo_id = ${row.id} and ${human("r.reviewer")} and r.reviewer is distinct from p.author
        and ${inside(sql`r.first_at`, span)} group by r.reviewer`),
  ]);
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
    read: row.pullsReadAt !== null,
    people: ranked.slice(0, PEOPLE_SHOWN),
    peopleTotal: ranked.length,
    pairs: found.map((p) => ({ reviewer: p.reviewer, author: p.author, pulls: num(p.pulls) })),
    pairsTotal: num(found[0]?.total),
  };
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
  const found = rowsOf<{ until: number | string; pulls: number; median: number | string | null }>(
    await deps.db.execute(sql`
      with f as (select number, min(first_at) as first_at from ${pullReviews} where repo_id = ${row.id} group by number),
      w as (
        select p.created_at, greatest(f.first_at - p.created_at, 0) as wait
        from ${pullRequests} p join f on f.number = p.number where p.repo_id = ${row.id}
      )
      select e.until, count(w.wait)::int as pulls, percentile_cont(0.5) within group (order by w.wait) as median
      from unnest(${sql.param(ends)}::bigint[]) as e(until)
      left join w on w.created_at <= e.until and w.created_at > e.until - ${365 * 86_400}
      group by e.until order by e.until`),
  );
  return {
    read: row.pullsReadAt !== null,
    months: found.map((m) => ({
      until: Number(m.until),
      pulls: num(m.pulls),
      median: maybe(m.median),
    })),
  };
}
