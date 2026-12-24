import "@tanstack/react-start/server-only";
import { and, count, eq, isNotNull } from "drizzle-orm";
import {
  key,
  VIEWS,
  type Person,
  type Place,
  type StandingRow,
  type Standings,
  type View,
  type ViewStatus,
} from "@commitscape/data";
import {
  busy,
  now,
  PRIORITY,
  queueBuild,
  readEntry,
  repoId as idOfRepo,
  schema,
} from "@commitscape/server";
import { packOf } from "./answers";
import { askCounts, wantsCount } from "./engine";
import { botsOf, isBot, unlistedAmong } from "./people";
import { SiteError } from "./http";
import { allow } from "./limits";
import { BUILD_LIMIT, canSee, lastBuild, rowOf, type Deps, type Row, type Viewer } from "./repos";

const { pullRequests, pullReviews, repoPeople, surviving } = schema;

export const COUNTED_FOR = 30;
const NO_STANDINGS =
  "No Standings here: commitscape has not read this repository, or it is not one you can see.";

type Counted = NonNullable<StandingRow["survivingStatus"]>;
const COUNT_ORDER: Counted[] = [
  "counting",
  "stale",
  "over_budget",
  "failed",
  "not_counted",
  "counted",
];

export type StandingsViewer = Viewer & { login: () => Promise<string | null> };

const asking = new Map<string, Promise<boolean>>();

function askOnce(
  deps: Deps,
  address: string,
  repoId: string,
  reportKey: string,
  ids: number[],
): Promise<boolean> {
  const id = `${repoId}#${reportKey}`;
  if (asking.has(id)) return Promise.resolve(false);
  const asked = askCounts(deps, address, repoId, reportKey, ids).finally(() => asking.delete(id));
  asking.set(id, asked);
  return asked;
}

const valueOf = (r: StandingRow, view: View): number => {
  const v = r[view];
  return typeof v === "number" && v > 0 ? v : 0;
};

/** The people of Standings cut to the first `limit` in each view, the viewer and the person in focus, with every one's place in each view counted over everyone. */
export function limitStandings(
  people: StandingRow[],
  limit: number,
  focus?: string,
): { people: StandingRow[]; places: Record<string, Place[]> } {
  const keep = new Set<string>();
  const ranked = VIEWS.map(({ id }) => {
    const order = people
      .filter((r) => valueOf(r, id) > 0)
      .sort((a, b) => valueOf(b, id) - valueOf(a, id));
    for (const r of order.slice(0, limit)) keep.add(r.key);
    return { id, values: order.map((r) => valueOf(r, id)) };
  });
  for (const r of people)
    if (r.you || (focus && r.login?.toLowerCase() === focus.toLowerCase())) keep.add(r.key);
  const places: Record<string, Place[]> = {};
  for (const r of people) {
    if (!keep.has(r.key)) continue;
    const mine: Place[] = [];
    for (const { id, values } of ranked) {
      const value = valueOf(r, id);
      if (value === 0) continue;
      let lo = 0;
      let hi = values.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if ((values[mid] ?? 0) > value) lo = mid + 1;
        else hi = mid;
      }
      mine.push({ view: id, place: lo + 1, of: values.length, value });
    }
    places[r.key] = mine;
  }
  return { people: people.filter((r) => keep.has(r.key)), places };
}

/** Everyone's Standings in one repository the Site has built, view by view and never combined; a private one only for people GitHub shows it to, without its Bots, and nobody who chose to hide but the viewer. With `limit`, only the first in each view, the viewer and the person in focus, with their places and how many there are. Only someone signed in starts work: counting Surviving Lines, and what each person works on. */
export async function standingsOf(
  deps: Deps,
  viewer: StandingsViewer,
  owner: string,
  name: string,
  focus?: string,
  limit?: number,
): Promise<Standings> {
  const named = idOfRepo(owner, name);
  const repo = named ? await rowOf(deps.db, named) : undefined;
  if (!repo?.reportKey) throw new SiteError(404, NO_STANDINGS);
  const id = repo.id;
  if (repo.isPrivate || repo.status !== "ok") {
    const s = await viewer.session();
    const token = s ? await viewer.token() : null;
    if (!s || !token || !(await canSee(deps, s.id, token, repo.owner, repo.name, repo.githubId)))
      throw new SiteError(404, NO_STANDINGS);
  }
  const me = (await viewer.login().catch(() => null))?.toLowerCase() ?? null;
  const [engine, merged, opened, reviewed, counts, bots] = await Promise.all([
    deps.db
      .select()
      .from(repoPeople)
      .where(and(eq(repoPeople.repoId, id), eq(repoPeople.reportKey, repo.reportKey))),
    deps.db
      .select({ login: pullRequests.author, n: count() })
      .from(pullRequests)
      .where(and(eq(pullRequests.repoId, id), isNotNull(pullRequests.mergedAt)))
      .groupBy(pullRequests.author),
    deps.db
      .select({ login: pullRequests.author, n: count() })
      .from(pullRequests)
      .where(eq(pullRequests.repoId, id))
      .groupBy(pullRequests.author),
    deps.db
      .select({ login: pullReviews.reviewer, n: count() })
      .from(pullReviews)
      .where(eq(pullReviews.repoId, id))
      .groupBy(pullReviews.reviewer),
    deps.db
      .select()
      .from(surviving)
      .where(and(eq(surviving.repoId, id), eq(surviving.reportKey, repo.reportKey))),
    botsOf(deps.db, repo.indexId),
  ]);
  const rows = new Map<string, StandingRow>();
  const blank = (key: string, login: string | null, name: string): StandingRow => ({
    key,
    login,
    name,
    personId: null,
    you: !!login && login.toLowerCase() === me,
    commits: null,
    linesAdded: null,
    linesRemoved: null,
    prsMerged: null,
    prsOpened: null,
    reviews: null,
    surviving: null,
    survivingStatus: null,
    first: null,
    last: null,
  });
  const byLogin = (login: string) => {
    const key = login.toLowerCase();
    let r = rows.get(key);
    if (!r) {
      r = blank(key, login, login);
      rows.set(key, r);
    }
    return r;
  };
  const statuses = new Map<string, (Counted | null)[]>();
  const identities = new Map<string, number[]>();
  for (const e of engine) {
    if (bots.has(e.personId) || isBot(e.login, e.name)) continue;
    const r = e.login ? byLogin(e.login) : blank(`#${e.personId}`, null, e.name);
    if (!e.login) rows.set(r.key, r);
    r.name = e.name;
    if (e.login) r.login = e.login;
    r.personId = r.personId ?? e.personId;
    r.commits = (r.commits ?? 0) + e.commits;
    r.linesAdded = e.linesAdded === null ? r.linesAdded : (r.linesAdded ?? 0) + e.linesAdded;
    r.linesRemoved =
      e.linesRemoved === null ? r.linesRemoved : (r.linesRemoved ?? 0) + e.linesRemoved;
    r.first = Math.min(r.first ?? Infinity, e.first ?? Infinity);
    r.last = Math.max(r.last ?? -Infinity, e.last ?? -Infinity);
    identities.set(r.key, [...(identities.get(r.key) ?? []), e.personId]);
    const c = counts.find((x) => x.personId === e.personId);
    statuses.set(r.key, [
      ...(statuses.get(r.key) ?? []),
      c ? (c.status === "queued" ? "counting" : (c.status as Counted)) : null,
    ]);
    if (c?.status === "counted") r.surviving = (r.surviving ?? 0) + (c.lines ?? 0);
  }
  for (const [key, all] of statuses) {
    const r = rows.get(key);
    if (!r) continue;
    r.survivingStatus = all.includes(null)
      ? null
      : (COUNT_ORDER.find((x) => all.includes(x)) ?? null);
    if (r.survivingStatus !== "counted") r.surviving = null;
  }
  const pulls = merged.length > 0 || opened.length > 0 || reviewed.length > 0;
  for (const m of opened) if (m.login && !isBot(m.login)) byLogin(m.login).prsOpened = m.n;
  for (const m of merged) if (m.login && !isBot(m.login)) byLogin(m.login).prsMerged = m.n;
  for (const m of reviewed) if (!isBot(m.login)) byLogin(m.login).reviews = m.n;
  if (pulls)
    for (const r of rows.values())
      if (r.login) {
        r.prsMerged ??= 0;
        r.reviews ??= 0;
      }
  const hidden = await unlistedAmong(
    deps,
    [...rows.values()].flatMap((r) => (r.login ? [r.login] : [])),
  );
  for (const [key, r] of rows)
    if (r.login && hidden.has(r.login.toLowerCase()) && !r.you) rows.delete(key);
  const list = [...rows.values()].map((r) => ({
    ...r,
    first: Number.isFinite(r.first ?? NaN) ? r.first : null,
    last: Number.isFinite(r.last ?? NaN) ? r.last : null,
  }));

  const top = list
    .filter((r) => r.personId !== null)
    .sort((a, b) => (b.commits ?? 0) - (a.commits ?? 0))
    .slice(0, COUNTED_FOR);
  const chosen = [
    ...top,
    ...list.filter(
      (r) => focus && r.login?.toLowerCase() === focus.toLowerCase() && r.personId !== null,
    ),
  ];
  const ids = [...new Set(chosen.flatMap((r) => identities.get(r.key) ?? []))].filter((p) =>
    wantsCount(
      counts.find((x) => x.personId === p),
      repo.reportLines,
    ),
  );

  const reportKey = repo.reportKey;
  const signedIn = (await viewer.session()) !== null;
  const pack = signedIn ? await packOf(deps.db, repo.indexId, { after: repo.reportAt }) : null;
  const [asked] = await Promise.all([
    signedIn && askOnce(deps, viewer.address, id, reportKey, ids),
    ...(signedIn ? top : []).map(async (r) => {
      const id = r.personId ?? -1;
      const fromEngine =
        pack === null
          ? null
          : await deps.engine
              .answer<Person>(pack, "/api/person", { id, window: "all" })
              .catch(() => null);
      const p =
        fromEngine ??
        (await readEntry<Person>(
          deps.storage,
          reportKey,
          key("/api/person", { id, window: "all" }),
        ).catch(() => null));
      r.worksOn = worksOn(p);
    }),
  ]);
  if (asked)
    for (const r of list)
      if ((identities.get(r.key) ?? []).some((p) => ids.includes(p)))
        r.survivingStatus = "counting";
  for (const r of list)
    if (r.personId !== null && r.survivingStatus === null) r.survivingStatus = "not_asked";
  const missing = signedIn ? await askMissing(deps, viewer, repo) : { pulls: false, lines: false };
  const pullsStatus: ViewStatus =
    repo.pullsReadAt !== null ? "read" : missing.pulls ? "reading" : "not_read";
  const linesStatus: ViewStatus =
    repo.reportLines !== false ? "read" : missing.lines ? "reading" : "not_read";
  for (const r of list)
    r.statuses = {
      commits: "read",
      linesAdded: r.personId === null ? "read" : linesStatus,
      prsMerged: pullsStatus,
      reviews: pullsStatus,
      surviving: r.personId === null ? "read" : survivingOf(r.survivingStatus),
    };
  const people = list.sort(
    (a, b) =>
      (b.surviving ?? -1) - (a.surviving ?? -1) ||
      (b.prsMerged ?? -1) - (a.prsMerged ?? -1) ||
      (b.commits ?? -1) - (a.commits ?? -1),
  );
  const shown =
    limit === undefined
      ? { people }
      : { ...limitStandings(people, limit, focus), total: people.length };
  return {
    repo: {
      owner: repo.owner,
      name: repo.name,
      private: repo.isPrivate,
      builtAt: repo.reportAt ?? 0,
      pullsReadAt: repo.pullsReadAt ?? null,
      stars: repo.stars ?? 0,
    },
    ...shown,
    counted: list.filter((r) => r.survivingStatus === "counted").length,
    hidden: hidden.size,
  };
}

function worksOn(p: Person | null): string | null {
  if (!p) return null;
  const counted = new Map<string, number>();
  for (const w of p.work) {
    const folder = w.path.includes("/") ? w.path.slice(0, w.path.lastIndexOf("/") + 1) : w.path;
    counted.set(folder, (counted.get(folder) ?? 0) + w.commits);
  }
  return [...counted.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

const PULLS_ASKED_FOR = 600;
const pullsAsked = new Map<string, number>();

function survivingOf(status: StandingRow["survivingStatus"]): ViewStatus {
  if (status === "counted") return "read";
  if (status === "counting" || status === "stale") return "reading";
  if (status === "over_budget") return "over_budget";
  return "not_read";
}

/** Asks for what a repository's Standings miss, each at most once a while: its pull requests when never read, and a Build with every line when the last was read without them. Says which are on their way. */
async function askMissing(
  deps: Deps,
  viewer: StandingsViewer,
  repo: Row,
): Promise<{ pulls: boolean; lines: boolean }> {
  const queue = await deps.queue().catch(() => null);
  let pulls = false;
  if (repo.pullsReadAt === null && queue?.pulls) {
    pulls = (pullsAsked.get(repo.id) ?? 0) > now() - PULLS_ASKED_FOR;
    if (!pulls)
      pulls = await queue.pulls({ repoId: repo.id }).then(
        () => {
          pullsAsked.set(repo.id, now());
          if (pullsAsked.size > 10_000) pullsAsked.delete(pullsAsked.keys().next().value as string);
          return true;
        },
        () => false,
      );
  }
  let lines = false;
  if (repo.reportLines === false) {
    const build = await lastBuild(deps.db, repo.id);
    if (build && (build.state === "queued" || build.state === "running") && busy(build))
      lines = true;
    else if (queue && !busy(build) && (await allow(deps.db, BUILD_LIMIT, viewer.address))) {
      const s = await viewer.session();
      await queueBuild(deps.db, queue, repo.id, PRIORITY.lines, s ? { userId: s.userId } : {});
      lines = true;
    }
  }
  return { pulls, lines };
}
