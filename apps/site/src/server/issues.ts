import "@tanstack/react-start/server-only";
import { and, count, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import type {
  IssueAsk,
  IssueDetail,
  IssueList,
  IssuePerson,
  IssueRow,
  IssueStats,
  PullSpan,
  PullState,
} from "@commitscape/data";
import { now, reportIndexOf, schema, scoped } from "@commitscape/server";
import { commitDetail } from "./commit";
import { SiteError } from "./http";
import { keptOf } from "./shelf";
import { DAY, rowsOf, spanOf } from "./pulls";
import { readable, type Deps, type Viewer } from "./repos";

const { issues, pullCloses, pullRequests } = schema;

export const ISSUES_PAGE = 30;
const PEOPLE_SHOWN = 12;
const WEEKLY_UNDER = 120;

type IssueDb = typeof issues.$inferSelect;

const escaped = (word: string) => word.replace(/[\\%_]/g, (c) => `\\${c}`);

const between = (column: SQL, span: PullSpan): SQL =>
  span.since === null
    ? sql`${column} <= ${span.until}`
    : sql`${column} between ${span.since} and ${span.until}`;

async function shiftOf(deps: Deps, row: Parameters<typeof reportIndexOf>[1]): Promise<number> {
  const index = await reportIndexOf(deps.storage, row);
  return (index?.meta.offset ?? 0) * 60;
}

function spanOn(ask: IssueAsk, at: number, shift: number): PullSpan {
  const span = spanOf(ask, at);
  return {
    since: ask.from === undefined ? span.since : ask.from * DAY - shift,
    until: ask.to === undefined ? span.until : span.until - shift,
  };
}

const PULL_STATES: Record<string, PullState> = {
  OPEN: "open",
  MERGED: "merged",
  CLOSED: "closed",
};

function rowOf(i: IssueDb, closedBy: number[]): IssueRow {
  return {
    number: i.number,
    title: i.title,
    state: i.state === "open" ? "open" : "closed",
    reason: i.reason ?? null,
    author: i.author ?? null,
    labels: i.labels ?? [],
    createdAt: i.createdAt,
    closedAt: i.closedAt ?? null,
    updatedAt: i.updatedAt,
    comments: i.comments ?? null,
    closedBy,
  };
}

async function closersOf(deps: Deps, repoId: string, numbers: number[]) {
  const by = new Map<number, number[]>();
  if (numbers.length === 0) return by;
  const rows = await deps.db
    .select({ issue: pullCloses.issue, number: pullCloses.number })
    .from(pullCloses)
    .where(and(eq(pullCloses.repoId, repoId), inArray(pullCloses.issue, numbers)))
    .orderBy(pullCloses.number);
  for (const r of rows) by.set(r.issue, [...(by.get(r.issue) ?? []), r.number]);
  return by;
}

/** Lists a readable repository's issues from Postgres, newest first, a page at a time: open ones whenever opened, closed ones closed in the Window, filtered by author, label and words or a number. */
export async function listIssues(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  ask: IssueAsk = {},
  at: number = now(),
): Promise<IssueList> {
  const row = await readable(deps, viewer, owner, name);
  const span = spanOn(ask, at, await shiftOf(deps, row));
  const words = (ask.q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 8);
  const numbered = words.some((w) => /^#?\d{1,9}$/.test(w));
  const where: SQL[] = [eq(issues.repoId, row.id)];
  if (ask.author) where.push(eq(issues.author, ask.author.toLowerCase()));
  if (ask.label)
    where.push(sql`${issues.labels} @> ${JSON.stringify([{ name: ask.label }])}::jsonb`);
  for (const word of words) {
    const number = /^#?(\d{1,9})$/.exec(word)?.[1];
    const title = ilike(issues.title, `%${escaped(word)}%`);
    where.push(number ? (or(title, eq(issues.number, Number(number))) as SQL) : title);
  }
  const stated = {
    open: sql`${issues.state} = 'open'`,
    closed: numbered
      ? sql`${issues.state} = 'closed'`
      : sql`${issues.state} = 'closed' and ${between(sql`${issues.closedAt}`, span)}`,
    all: numbered ? sql`true` : between(sql`${issues.createdAt}`, span),
  };
  const which = ask.state ?? "all";
  const filter = and(...where, stated[which]);
  const page = (n: number) =>
    deps.db
      .select()
      .from(issues)
      .where(filter)
      .orderBy(desc(issues.createdAt), desc(issues.number))
      .limit(ISSUES_PAGE)
      .offset((n - 1) * ISSUES_PAGE);
  const asked = Math.max(1, Math.floor(ask.page ?? 1));
  const [[tally], [shown], first] = await Promise.all([
    deps.db
      .select({
        open: sql<number>`(count(*) filter (where ${stated.open}))::int`,
        closed: sql<number>`(count(*) filter (where ${stated.closed}))::int`,
      })
      .from(issues)
      .where(and(...where)),
    deps.db.select({ n: count() }).from(issues).where(filter),
    page(asked),
  ]);
  const total = shown?.n ?? 0;
  const pages = Math.max(1, Math.ceil(total / ISSUES_PAGE));
  const place = Math.min(asked, pages);
  const found = place === asked ? first : await page(place);
  const closers = await closersOf(
    deps,
    row.id,
    found.map((i) => i.number),
  );
  return {
    total,
    counts: { open: tally?.open ?? 0, closed: tally?.closed ?? 0 },
    span,
    page: place,
    pages,
    read: row.issuesReadAt !== null,
    rows: found.map((i) => rowOf(i, closers.get(i.number) ?? [])),
  };
}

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

/** The periods from `first` to `last` with each one's count, and the backlog open at the end of each: those opened before it and not yet closed. */
export function trendOf(
  unit: "week" | "month",
  first: number,
  last: number,
  opened: { m: number; n: number }[],
  closed: { m: number; n: number }[],
  base: number,
): NonNullable<IssueStats["trend"]> {
  const starts: number[] = [];
  for (let s = first; s <= last && starts.length < 2000; s = nextStart(s, unit)) starts.push(s);
  const at = new Map(starts.map((s, i) => [s, i]));
  const dense = (list: { m: number; n: number }[]) => {
    const out = starts.map(() => 0);
    for (const x of list) {
      const i = at.get(x.m);
      if (i !== undefined) out[i] = (out[i] ?? 0) + x.n;
    }
    return out;
  };
  const o = dense(opened);
  const c = dense(closed);
  let open = base;
  return {
    unit,
    from: first,
    opened: o,
    closed: c,
    open: o.map((n, i) => (open += n - (c[i] ?? 0))),
  };
}

/** What a repository's issues add up to over the Window: opened and closed, open now, each week's or month's opened and closed with the backlog open at its end, and the people who opened the most, with how many issues their merged pull requests closed. */
export async function issueStats(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  ask: IssueAsk = {},
  at: number = now(),
): Promise<IssueStats> {
  const row = await readable(deps, viewer, owner, name);
  const shift = await shiftOf(deps, row);
  const read = row.issuesReadAt !== null;
  return keptOf("issue stats", row.id, [ask, shift, read], async () => {
    const own = scoped(deps.db, [row.id]);
    const span = spanOn(ask, at, shift);
    const repo = sql`${issues.repoId} = ${row.id}`;
    const days = span.since === null ? Infinity : (span.until - span.since) / DAY;
    const unit: "week" | "month" = days <= WEEKLY_UNDER ? "week" : "month";
    const trunc = (column: SQL) =>
      sql`extract(epoch from date_trunc(${sql.raw(`'${unit}'`)}, to_timestamp(${column} + ${shift}) at time zone 'UTC'))::bigint`;
    const opened = between(sql`${issues.createdAt}`, span);
    const closed = sql`${issues.closedAt} is not null and ${between(sql`${issues.closedAt}`, span)}`;
    const [totals, opens, closes, before, authors, closers] = await Promise.all([
      own.execute(sql`
      select count(*)::int as total, (count(*) filter (where state = 'open'))::int as open,
        (count(*) filter (where ${opened}))::int as opened, (count(*) filter (where ${closed}))::int as closed
      from ${issues} where ${repo}`),
      own.execute(
        sql`select ${trunc(sql`${issues.createdAt}`)} as m, count(*)::int as n from ${issues} where ${repo} and ${opened} group by 1`,
      ),
      own.execute(
        sql`select ${trunc(sql`${issues.closedAt}`)} as m, count(*)::int as n from ${issues} where ${repo} and ${closed} group by 1`,
      ),
      span.since === null
        ? Promise.resolve(null)
        : own.execute(sql`
      select ((count(*) filter (where created_at < ${span.since})) - (count(*) filter (where closed_at is not null and closed_at < ${span.since})))::int as open
      from ${issues} where ${repo}`),
      own.execute(sql`
      select author as login, count(*)::int as n from ${issues}
      where ${repo} and author is not null and ${opened}
      group by 1 order by 2 desc, 1 limit ${PEOPLE_SHOWN}`),
      own.execute(sql`
      select p.author as login, count(distinct c.issue)::int as n
      from ${pullCloses} c join ${pullRequests} p on p.repo_id = c.repo_id and p.number = c.number
      where c.repo_id = ${row.id} and p.state = 'MERGED' and p.author is not null and ${between(sql`p.merged_at`, span)}
      group by 1 order by 2 desc, 1 limit ${PEOPLE_SHOWN}`),
    ]);
    const t = rowsOf<Record<string, unknown>>(totals)[0] ?? {};
    const series = (r: unknown) =>
      rowsOf<{ m: number | string; n: number | string }>(r).map((x) => ({
        m: Number(x.m),
        n: Number(x.n),
      }));
    const o = series(opens);
    const c = series(closes);
    const every = [...o, ...c];
    const trend =
      every.length === 0
        ? null
        : trendOf(
            unit,
            span.since === null
              ? Math.min(...every.map((x) => x.m))
              : periodStart(span.since + shift, unit),
            periodStart(Math.max(span.until + shift, ...every.map((x) => x.m)), unit),
            o,
            c,
            before === null ? 0 : Number(rowsOf<{ open: number }>(before)[0]?.open ?? 0),
          );
    const people = new Map<string, IssuePerson>();
    for (const a of rowsOf<{ login: string; n: number | string }>(authors))
      people.set(a.login, { login: a.login, opened: Number(a.n), closedByPulls: 0 });
    for (const a of rowsOf<{ login: string; n: number | string }>(closers)) {
      const p = people.get(a.login) ?? { login: a.login, opened: 0, closedByPulls: 0 };
      people.set(a.login, { ...p, closedByPulls: Number(a.n) });
    }
    return {
      span,
      read,
      total: Number(t.total ?? 0),
      open: Number(t.open ?? 0),
      opened: Number(t.opened ?? 0),
      closed: Number(t.closed ?? 0),
      trend,
      people: [...people.values()].sort(
        (a, b) =>
          b.opened + b.closedByPulls - (a.opened + a.closedByPulls) ||
          a.login.localeCompare(b.login),
      ),
    };
  });
}

/** One issue from Postgres with the pull requests that say they close it and, for the first merged one, its merge commit with the files it changed and the release it first shipped in. */
export async function issueDetail(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  number: number,
): Promise<IssueDetail> {
  if (!Number.isInteger(number) || number < 1)
    throw new SiteError(400, "That is not an issue's number.");
  const row = await readable(deps, viewer, owner, name);
  const [[issue], pulls] = await Promise.all([
    deps.db
      .select()
      .from(issues)
      .where(and(eq(issues.repoId, row.id), eq(issues.number, number))),
    deps.db
      .select({
        number: pullRequests.number,
        title: pullRequests.title,
        state: pullRequests.state,
        author: pullRequests.author,
        mergeCommit: pullRequests.mergeCommit,
      })
      .from(pullCloses)
      .innerJoin(
        pullRequests,
        and(eq(pullRequests.repoId, pullCloses.repoId), eq(pullRequests.number, pullCloses.number)),
      )
      .where(and(eq(pullCloses.repoId, row.id), eq(pullCloses.issue, number)))
      .orderBy(pullRequests.number),
  ]);
  if (!issue) throw new SiteError(404, "No such issue was read.");
  const merged = pulls.find((p) => p.state === "MERGED" && p.mergeCommit);
  const commit = merged?.mergeCommit
    ? await commitDetail(deps, viewer, owner, name, merged.mergeCommit).catch(() => null)
    : null;
  return {
    ...rowOf(
      issue,
      pulls.map((p) => p.number),
    ),
    pulls: pulls.map((p) => ({
      number: p.number,
      title: p.title,
      state: PULL_STATES[p.state] ?? "closed",
      author: p.author ?? null,
      mergeCommit: p.mergeCommit ?? null,
    })),
    commit,
    url: `https://github.com/${row.owner}/${row.name}/issues/${number}`,
  };
}
