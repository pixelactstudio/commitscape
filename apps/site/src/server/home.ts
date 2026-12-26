import "@tanstack/react-start/server-only";
import { and, desc, eq, notInArray, sql } from "drizzle-orm";
import type {
  LatelyFeed,
  LatelyEvent,
  LatelyKind,
  MyRepositories,
  MyRepository,
  NeedItem,
  Needs,
} from "@commitscape/data";
import { about, aside, closedAmong, notAgain, now, schema, type Db } from "@commitscape/server";
import { repositoriesOf, type DashboardRepo } from "./dashboard";
import type { Mine } from "./me";
import { KEPT_FOR, needsOf } from "./needs";
import { rowsOf } from "./pulls";
import { openPulls, repositoryDays, repositoryWeeks } from "./repository-days";
import { reportEntry, type Deps, type Viewer } from "./repos";

const { doneNeeds, githubReleases, personHomes, pullRequests, pullReviews, repoEvents } = schema;

const DAY = 86_400;
export const VISIT_GAP = 30 * 60;
const FIRST_LOOK = 7 * DAY;
const EVENTS_SHOWN = 60;
const COUNTED = 20;
const COUNTED_WITHIN = 1500;
export const LIST_DAYS = 365;
const READ_AT_ONCE = 100;
export const MARKS_KEPT = 1000;

/** Marks something that waited as done from now on, or takes the mark back; done stays done until it asks again. A person's newest thousand marks are kept. */
export async function markNeed(
  db: Db,
  userId: string,
  key: string,
  done: boolean,
  at: number = now(),
): Promise<void> {
  if (!done) {
    await db.delete(doneNeeds).where(and(eq(doneNeeds.userId, userId), eq(doneNeeds.key, key)));
    return;
  }
  await db
    .insert(doneNeeds)
    .values({ userId, key, at })
    .onConflictDoUpdate({ target: [doneNeeds.userId, doneNeeds.key], set: { at } });
  const newest = db
    .select({ key: doneNeeds.key })
    .from(doneNeeds)
    .where(eq(doneNeeds.userId, userId))
    .orderBy(desc(doneNeeds.at), doneNeeds.key)
    .limit(MARKS_KEPT);
  await db
    .delete(doneNeeds)
    .where(and(eq(doneNeeds.userId, userId), notInArray(doneNeeds.key, newest)));
}

/** When a person marked each thing done, by its key. */
export async function marksOf(db: Db, userId: string): Promise<Map<string, number>> {
  const rows = await db.select().from(doneNeeds).where(eq(doneNeeds.userId, userId));
  return new Map(rows.map((r) => [r.key, r.at]));
}

/** Keeps the last list of what waits that GitHub gave for a person. */
export async function keepNeeds(
  db: Db,
  userId: string,
  needs: NeedItem[],
  needsAt: number,
): Promise<void> {
  await db
    .insert(personHomes)
    .values({ userId, needs, needsAt })
    .onConflictDoUpdate({ target: personHomes.userId, set: { needs, needsAt } });
}

/** The names a listed repository goes by, in lower case: its row's, and GitHub's own when it was renamed since. */
export const namesOf = (r: Pick<DashboardRepo, "id" | "owner" | "name">): string[] => [
  r.id,
  `${r.owner}/${r.name}`.toLowerCase(),
];

/** The last list of what waits that GitHub gave for a person, and when; none when it is over a day old. Of a private repository only what GitHub lists for them now, given in `repos`, and nothing of one that closed since the list was read. */
export async function keptNeeds(
  db: Db,
  userId: string,
  repos: readonly DashboardRepo[],
): Promise<{ items: NeedItem[]; at: number } | null> {
  const [row] = await db.select().from(personHomes).where(eq(personHomes.userId, userId));
  if (!row?.needs || !row.needsAt || row.needsAt <= now() - KEPT_FOR) return null;
  const named = [...new Set(row.needs.map((i) => i.repo.toLowerCase()))];
  const closed = await closedAmong(
    db,
    named.map((name) => ({ name, githubId: null })),
    row.needsAt,
  );
  const theirs = new Map(repos.flatMap((r) => namesOf(r).map((name) => [name, r] as const)));
  const open = (i: NeedItem) => {
    const id = i.repo.toLowerCase();
    const own = theirs.get(id);
    if (own?.gone) return false;
    if (own?.private) return true;
    return !closed.has(id) && (!!own || ("private" in i && i.private === false));
  };
  return { items: row.needs.filter(open), at: row.needsAt };
}

/** Notes that a person is here and says when they were here before: a visit ends after half an hour away, and the same visit keeps its answer. */
export async function visitOf(
  db: Db,
  userId: string,
  at: number = now(),
): Promise<{ since: number; first: boolean }> {
  const [row] = await db.select().from(personHomes).where(eq(personHomes.userId, userId));
  const back = row?.seenAt && row.seenAt < at - VISIT_GAP ? row.seenAt : (row?.since ?? null);
  if (!row?.seenAt || row.seenAt < at - 60)
    await aside(() =>
      db
        .insert(personHomes)
        .values({ userId, seenAt: at, since: back })
        .onConflictDoUpdate({ target: personHomes.userId, set: { seenAt: at, since: back } }),
    );
  return { since: back ?? at - FIRST_LOOK, first: back === null };
}

const REVIEWED: Record<string, LatelyKind> = { approved: "approved", changes_requested: "changes" };

type EventRow = {
  kind: string;
  repo: string;
  at: number | string;
  who: string | null;
  number: number | null;
  title: string | null;
  url: string | null;
  count: number | null;
  tag: string | null;
};

/** What happened in some repositories since a moment, newest first: pull requests opened, merged and closed, reviews, releases, pushes to the default branch and first commits; bots left out. */
export async function latelyIn(
  db: Db,
  ids: readonly string[],
  login: string | null,
  visit: { since: number; first: boolean },
  until: number = now(),
): Promise<LatelyFeed> {
  const none = { ...visit, until, repositories: ids.length, more: 0, events: [] };
  const totals = { opened: 0, merged: 0, reviews: 0, releases: 0 };
  if (ids.length === 0) return { ...none, totals };
  const repos = sql`${sql.param([...ids])}::text[]`;
  const inside = (column: string) =>
    sql`${sql.raw(column)} > ${visit.since} and ${sql.raw(column)} <= ${until}`;
  const human = (column: string) =>
    sql.raw(`${column} is not null and ${column} not like '%[bot]'`);
  const events = sql`(
    select 'opened' as kind, repo_id as repo, created_at as at, author as who, number, title, null::text as url, null::int as count, null::text as tag
      from ${pullRequests} where repo_id = any(${repos}) and ${inside("created_at")} and ${human("author")}
    union all
    select 'merged', repo_id, merged_at, author, number, title, null, null, null
      from ${pullRequests} where repo_id = any(${repos}) and state = 'MERGED' and ${inside("merged_at")} and ${human("author")}
    union all
    select 'closed', repo_id, closed_at, author, number, title, null, null, null
      from ${pullRequests} where repo_id = any(${repos}) and state = 'CLOSED' and ${inside("closed_at")} and ${human("author")}
    union all
    select coalesce(v.state, 'commented'), v.repo_id, coalesce(v.last_at, v.first_at), v.reviewer, v.number, p.title, null, null, null
      from ${pullReviews} v join ${pullRequests} p on p.repo_id = v.repo_id and p.number = v.number
      where v.repo_id = any(${repos}) and ${inside("coalesce(v.last_at, v.first_at)")} and ${human("v.reviewer")}
    union all
    select 'release', repo_id, published_at, null, null, coalesce(nullif(name, ''), tag), url, null, tag
      from ${githubReleases} where repo_id = any(${repos}) and ${inside("published_at")}
    union all
    select kind, repo_id, at, actor, null, title, url, count, null
      from ${repoEvents} where repo_id = any(${repos}) and kind in ('push', 'first_commit') and ${inside("at")} and ${human("actor")}
  )`;
  const [rows, counts] = await about(ids, [], () =>
    Promise.all([
      db.execute(
        sql`select * from ${events} e order by at desc, repo, number limit ${EVENTS_SHOWN}`,
      ),
      db.execute(sql`select kind, count(*)::int as n from ${events} e group by kind`),
    ]),
  );
  let all = 0;
  for (const c of rowsOf<{ kind: string; n: number }>(counts)) {
    all += c.n;
    if (c.kind === "opened" || c.kind === "merged") totals[c.kind] = c.n;
    else if (c.kind === "release") totals.releases = c.n;
    else if (c.kind in REVIEWED || c.kind === "commented" || c.kind === "dismissed")
      totals.reviews += c.n;
  }
  const me = login?.toLowerCase() ?? null;
  const shown = rowsOf<EventRow>(rows).map((e): LatelyEvent => ({
    kind:
      REVIEWED[e.kind] ??
      (e.kind === "commented" || e.kind === "dismissed" ? "review" : (e.kind as LatelyKind)),
    repo: e.repo,
    at: Number(e.at),
    who: e.who,
    number: e.number,
    title: e.title,
    url: e.url ?? (e.number === null ? null : `https://github.com/${e.repo}/pull/${e.number}`),
    count: e.count,
    yours: me !== null && e.who?.toLowerCase() === me,
    tag: e.tag,
    yourCommits: null,
  }));
  return { ...none, totals, events: shown, more: all - shown.length };
}

type Held = { commits: number; people: { person: { login: string | null }; commits: number }[] };

/** The feed with how many commits each of its newest releases holds, and how many of them are the reader's, from what the repositories' Reports already answer. A release a Report does not know, or does not answer for in time, is left without. */
export async function withCommits(
  feed: LatelyFeed,
  login: string | null,
  release: (repo: string, tag: string) => Promise<unknown>,
  within = COUNTED_WITHIN,
): Promise<LatelyFeed> {
  const me = login?.toLowerCase();
  let waited = false;
  const late = new Promise<null>((done) =>
    setTimeout(() => {
      waited = true;
      done(null);
    }, within).unref(),
  );
  const events = await Promise.all(
    feed.events.map(async (e, i) => {
      if (e.kind !== "release" || e.tag === null || i >= COUNTED) return e;
      const held = (await Promise.race([release(e.repo, e.tag).catch(() => null), late])) as
        | Held
        | null
        | undefined;
      if (held === null && waited) notAgain();
      if (!held?.commits) return e;
      const mine = held.people.find((p) => me && p.person.login?.toLowerCase() === me);
      return { ...e, count: held.commits, yourCommits: mine?.commits ?? null };
    }),
  );
  return { ...feed, events };
}

/** The repositories Home follows for a person: those they chose, or before they chose any, every one with a Report they work in or pinned; never one they left out of their lists. */
export function followedOf(repos: readonly DashboardRepo[]): {
  chosen: boolean;
  ids: ReadonlySet<string>;
} {
  const chosen = repos.some((r) => r.followed !== null);
  const works = (r: DashboardRepo) =>
    r.builtAt !== null &&
    r.sources.some((s) => s === "installed" || s === "committed" || s === "pinned");
  return {
    chosen,
    ids: new Set(
      repos
        .filter((r) => !r.left && !r.gone && (chosen ? r.followed === true : works(r)))
        .map((r) => r.id),
    ),
  };
}

const stateOf = (r: DashboardRepo): MyRepository["state"] =>
  r.gone
    ? "gone"
    : r.report === "building"
      ? "reading"
      : r.report === "queued"
        ? "queued"
        : r.report === "built"
          ? "ready"
          : r.build === "failed"
            ? "failed"
            : "unread";

/** Every repository a person can open with a year of its days and of theirs, what happened in it in the last seven, its open pull requests and whether Home follows it; what is stored only, at once. */
export async function myRepositories(
  db: Db,
  mine: Mine,
  userId: string,
  at: number = now(),
): Promise<MyRepositories> {
  const repos = await repositoriesOf(db, mine, userId);
  const { chosen, ids } = followedOf(repos);
  const login = mine.user.login;
  const firstDay = Math.floor(at / DAY) - LIST_DAYS + 1;
  const built = repos.filter((r) => r.builtAt !== null && !r.gone).map((r) => r.id);
  const days: Awaited<ReturnType<typeof repositoryDays>> = new Map();
  const weeks: Awaited<ReturnType<typeof repositoryWeeks>> = new Map();
  const open = await openPulls(db, built, login);
  for (let i = 0; i < built.length; i += READ_AT_ONCE) {
    const some = built.slice(i, i + READ_AT_ONCE);
    const [theirDays, theirWeeks] = await Promise.all([
      repositoryDays(db, some, login, firstDay, LIST_DAYS),
      repositoryWeeks(db, some, at - 7 * DAY, at),
    ]);
    for (const [id, d] of theirDays) days.set(id, d);
    for (const [id, w] of theirWeeks) weeks.set(id, w);
  }
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  return {
    firstDay,
    chosen,
    repositories: repos.map((r): MyRepository => {
      const d = days.get(r.id);
      return {
        id: r.id,
        owner: r.owner,
        name: r.name,
        private: r.private,
        description: r.description,
        language: r.language,
        stars: r.stars,
        account: r.account,
        sources: r.sources,
        state: stateOf(r),
        progress: r.progress,
        readAt: r.builtAt,
        viewedAt: r.viewedAt,
        pinned: r.pinned,
        followed: ids.has(r.id),
        left: r.left,
        days: d?.days ?? null,
        yours: d && login ? d.yours : null,
        commits: d ? sum(d.days) : null,
        yourCommits: d && login ? sum(d.yours) : null,
        lastCommit: d?.last ?? null,
        week: weeks.get(r.id) ?? null,
        open: open.get(r.id)?.open ?? null,
        waiting: open.get(r.id)?.waiting ?? 0,
      };
    }),
  };
}

/** What waits on a signed-in person in the repositories Home follows, without what they marked done or left out of their lists. */
export async function personNeeds(
  deps: Deps,
  viewer: Viewer,
  who: { userId: string; login: string; token: string | null },
  repos: readonly DashboardRepo[],
): Promise<Needs> {
  const { ids } = followedOf(repos);
  return needsOf(
    {
      gh: who.token
        ? { api: deps.github.api, token: who.token, fetcher: deps.github.fetcher }
        : null,
      read: (owner, name, key) => reportEntry(deps, viewer, owner, name, key, false),
      kept: () => keptNeeds(deps.db, who.userId, repos),
      keep: (items, at) => keepNeeds(deps.db, who.userId, items, at),
      marks: () => marksOf(deps.db, who.userId),
      leftOut: new Set(repos.filter((r) => r.left).flatMap(namesOf)),
    },
    who.login,
    repos.filter((r) => ids.has(r.id) && r.builtAt !== null).map((r) => `${r.owner}/${r.name}`),
  );
}
