import "@tanstack/react-start/server-only";
import { inArray, sql } from "drizzle-orm";
import {
  isGathering,
  KEEPER_COMMITS,
  KEEPER_DAYS,
  key,
  type Dependencies,
  type Keeper,
  type Project,
  type Projects,
  type ProjectsReading,
  type ProjectUse,
  type ToAsk,
} from "@commitscape/data";
import { now, repoId, schema, sha256, type Db } from "@commitscape/server";
import { briefly } from "./briefly";
import { SiteError } from "./http";
import { allow, PROJECTS_LIMIT } from "./limits";
import { askingOf, inTurn, signIn } from "./org";
import { accessOf, readingOf } from "./org-access";
import { monthStarts, readEstate, type EstateRepo } from "./org-estate";
import { rowsOf } from "./pulls";
import { madeIn, repositoryDays } from "./repository-days";
import { canSee, reportEntry, type Deps, type Viewer } from "./repos";

const { indexPeople, repoPeople, repositories } = schema;

const DAY = 86_400;
const WEEKS = 52;
const ACTIVE_DAYS = 180;
const DEPS = key("/api/deps", {});

type Refused = { state: "sign_in"; words: string } | { state: "not_found"; owner: string };

type PersonRow = {
  id: string;
  name: string;
  login: string | null;
  commits: number;
  recent: number;
  last: number | string;
};

/** The people of each repository as its Build counted them over its whole history, with their commits of the last ninety days when those are enough to look after it; only those the page can name or count: who committed in the last year or still commits somewhere in the account, and whoever changed each one last. */
async function peopleIn(
  db: Db,
  ids: string[],
  since: number,
  at: number,
): Promise<Map<string, PersonRow[]>> {
  if (ids.length === 0) return new Map();
  const wanted = sql`${sql.param(ids)}::text[]`;
  const [people, keeping] = await Promise.all([
    db.execute(sql`
      with known as (
        select r.id, rp.person_id as person, rp.name, rp.login, rp.commits, rp.last,
          lower(coalesce(rp.login, rp.name)) as who, max(rp.last) over (partition by r.id) as latest
        from ${repositories} r
        join ${repoPeople} rp on rp.repo_id = r.id and rp.report_key = r.report_key
        where r.id = any(${wanted}) and rp.last is not null
      )
      select id, person, name, login, commits, last from known
      where last >= ${since} or last = latest
        or who in (select who from known where last >= ${at - ACTIVE_DAYS * DAY})`),
    db.execute(sql`
      with ${madeIn(ids, sql`c.at >= ${at - KEEPER_DAYS * DAY}`, sql`0`)}
      select r.id, p.person, sum(made.n)::int as recent
      from made join ${repositories} r on r.index_id = made.si and r.id = any(${wanted})
      join ${indexPeople} p on p.si = made.si and p.signature = made.signature and p.person is not null and not p.bot
      group by r.id, p.person having sum(made.n) >= ${KEEPER_COMMITS}`),
  ]);
  const recent = new Map(
    rowsOf<{ id: string; person: number; recent: number }>(keeping).map((k) => [
      `${k.id}#${k.person}`,
      k.recent,
    ]),
  );
  const by = new Map<string, PersonRow[]>();
  for (const { person, ...r } of rowsOf<Omit<PersonRow, "recent"> & { person: number }>(people)) {
    const known = by.get(r.id) ?? [];
    known.push({ ...r, recent: recent.get(`${r.id}#${person}`) ?? 0, last: Number(r.last) });
    by.set(r.id, known);
  }
  return by;
}

const whoIs = (p: { login: string | null; name: string }) => (p.login ?? p.name).toLowerCase();
const keeper = (p: PersonRow, commits: number): Keeper => ({
  name: p.name ?? p.login ?? "",
  login: p.login,
  commits,
});

/** Whom to ask about a project nobody looks after: who wrote the most of it and still commits somewhere in the account, else whoever changed it last. */
export function toAsk(people: PersonRow[], active: ReadonlySet<string>): ToAsk | null {
  const wrote = [...people]
    .filter((p) => active.has(whoIs(p)))
    .sort((a, b) => b.commits - a.commits || Number(b.last) - Number(a.last))[0];
  if (wrote)
    return { ...keeper(wrote, wrote.commits), last: Number(wrote.last), why: "wrote_most" };
  const changed = [...people].sort((a, b) => Number(b.last) - Number(a.last))[0];
  return changed
    ? { ...keeper(changed, changed.commits), last: Number(changed.last), why: "changed_last" }
    : null;
}

const monthOf = (days: readonly number[], firstDay: number, starts: readonly number[]): number[] =>
  starts.map((from, i) => {
    const a = Math.floor(from / DAY) - firstDay;
    const b = i + 1 < starts.length ? Math.floor(starts[i + 1]! / DAY) - firstDay : days.length;
    return days.slice(Math.max(0, a), Math.max(0, b)).reduce((n, d) => n + d, 0);
  });

const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

function askOf(e: EstateRepo): ToAsk | null {
  return e.last
    ? { name: e.last.name, login: e.last.login, commits: 1, last: e.last.at, why: "changed_last" }
    : null;
}

async function within(deps: Deps, userId: string): Promise<void> {
  if (!(await allow(deps.db, PROJECTS_LIMIT, `user:${userId}`)))
    throw new SiteError(429, "This page was asked for too often. Try again in a moment.");
}

const openAmong = (repos: readonly EstateRepo[], open: ReadonlySet<string> | null) =>
  open ? repos.filter((r) => !r.private && open.has(r.full.toLowerCase())) : [...repos];

async function unseen(
  deps: Deps,
  viewer: Viewer,
  token: string,
  repos: readonly EstateRepo[],
  held: ReadonlySet<string>,
): Promise<Set<string>> {
  const denied = new Set<string>();
  const check = repos.filter((r) => r.private && held.has(r.full.toLowerCase()));
  if (check.length === 0) return denied;
  const session = await viewer.session();
  await inTurn(check, async (r) => {
    const [o = "", n = ""] = r.full.split("/");
    const seen =
      !!session && (await canSee(deps, session.id, token, o, n, r.githubId).catch(() => false));
    if (!seen) denied.add(r.full.toLowerCase());
  });
  return denied;
}

/** Every project of an account the viewer's own GitHub token lists, filled in from GitHub alone: its size, languages, stars, open pull requests, last change and who changed it three times or more in ninety days (who looks after it), with its commits by month; a repository with a Report uses the Report's numbers instead. The reading takes a little while for a large account: it goes on behind the page, and a call that does not wait for it to end says how far it is. With `open`, the names of the repositories that are open to everyone now, only those: nothing of any other is read, listed or counted. A private repository with a Report is shown only while GitHub still shows it to the reader. */
export async function projectsOf(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  at: number = now(),
  open: ReadonlySet<string> | null = null,
  budgetMs?: number,
  slug?: string,
): Promise<Projects | ProjectsReading | Refused> {
  if (!repoId(owner, "x")) throw new SiteError(400, "That is not a GitHub account's name.");
  const as = await askingOf(viewer);
  if (!as) return signIn;
  await within(deps, as.userId);
  const estate = await readEstate(deps, as, owner, budgetMs, at);
  if (estate.state === "sign_in") return signIn;
  if (estate.state === "not_found") return { state: "not_found", owner };
  if (estate.state === "reading")
    return { state: "reading", owner, done: estate.done, of: estate.total };
  const listed = openAmong(estate.repos, open);
  const starts = monthStarts(at);
  const today = Math.floor(at / DAY);
  const firstDay = Math.min(Math.floor(starts[0]! / DAY), today - WEEKS * 7 + 1);
  const span = today - firstDay + 1;
  const listedAs = new Map(listed.map((r) => [r.full.toLowerCase(), r.githubId]));
  const wide = listed.map((r) => r.full.toLowerCase());
  const found = wide.length
    ? await deps.db
        .select({
          id: repositories.id,
          githubId: repositories.githubId,
          reportAt: repositories.reportAt,
          codeLines: repositories.codeLines,
          index: repositories.indexId,
        })
        .from(repositories)
        .where(inArray(repositories.id, wide))
    : [];
  const matching = found.filter(
    (r) => r.githubId === null || (listedAs.get(r.id) ?? r.githubId) === r.githubId,
  );
  const denied = await unseen(
    deps,
    viewer,
    as.token,
    listed,
    new Set(matching.filter((r) => r.reportAt !== null && r.index !== null).map((r) => r.id)),
  );
  const repos = listed.filter((r) => !denied.has(r.full.toLowerCase()));
  const ids = repos.map((r) => r.full.toLowerCase());
  const rows = matching.filter((r) => !denied.has(r.id));
  const read = rows.filter((r) => r.reportAt !== null && r.index !== null).map((r) => r.id);
  const privateNames = repos.filter((r) => r.private).map((r) => r.full);
  const [{ days, people }, reading, access] = await Promise.all([
    briefly(
      deps.db,
      ["reports", as.userId, owner.toLowerCase(), firstDay, span, sha256(read.join(","))].join("|"),
      async () => {
        const [days, people] = await Promise.all([
          repositoryDays(deps.db, read, null, firstDay, span),
          peopleIn(deps.db, read, (today - WEEKS * 7 + 1) * DAY, at),
        ]);
        return { days, people };
      },
    ),
    readingOf(deps, ids),
    accessOf(deps, as, owner, estate.kind, privateNames, slug, `/org/${owner}`),
  ]);
  const active = new Set(
    [...people.values()]
      .flat()
      .filter((p) => Number(p.last) >= at - ACTIVE_DAYS * DAY)
      .map(whoIs),
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  const projects = repos.map((r): Project => {
    const id = r.full.toLowerCase();
    const row = byId.get(id);
    const d = days.get(id);
    const known = people.get(id);
    const ofGithub = r.shown && r.months !== null;
    const keepers: Keeper[] | null = d
      ? (known ?? [])
          .filter((p) => p.recent >= KEEPER_COMMITS)
          .sort((a, b) => b.recent - a.recent || a.name.localeCompare(b.name))
          .map((p) => keeper(p, p.recent))
      : r.shown
        ? r.people
            .filter((p) => p.commits >= KEEPER_COMMITS)
            .map((p) => ({ name: p.name, login: p.login, commits: p.commits }))
        : null;
    const months = d ? monthOf(d.days, firstDay, starts) : ofGithub ? r.months : null;
    const state = reading.get(id);
    return {
      owner: r.full.split("/")[0] ?? owner,
      name: r.name,
      private: r.private,
      archived: r.archived,
      description: r.description,
      language: r.language,
      stars: r.stars,
      pushedAt: r.pushedAt,
      readAt: row?.reportAt ?? null,
      reading: !!state,
      lines: row?.codeLines ?? null,
      commits: months ? sum(months) : null,
      people: d
        ? (known ?? []).filter((p) => Number(p.last) >= (today - WEEKS * 7 + 1) * DAY).length
        : null,
      lastCommit: known ? Math.max(...known.map((p) => Number(p.last))) : r.lastAt,
      weeks: d
        ? Array.from({ length: WEEKS }, (_, w) =>
            sum(d.days.slice(span - WEEKS * 7 + w * 7, span - WEEKS * 7 + w * 7 + 7)),
          )
        : null,
      open: r.pulls,
      keepers,
      bot: keepers?.length === 0 ? r.bot : null,
      ask: keepers?.length === 0 ? (d ? toAsk(known ?? [], active) : askOf(r)) : null,
      sizeKb: r.sizeKb,
      issues: r.issues,
      license: r.license,
      commits90: d ? sum(d.days.slice(-KEEPER_DAYS)) : r.commits90,
      months,
      languages: r.languages,
      from: d ? "report" : "github",
      readable: !r.private || access.connected.has(id) ? "yes" : "app",
      step: state?.step ?? null,
    };
  });
  const held = projects.filter((p) => p.keepers !== null && !p.archived);
  const count = (of: (n: number) => boolean) =>
    held.filter((p) => of(p.keepers?.length ?? 0)).length;
  return {
    state: "ok",
    owner,
    kind: estate.kind,
    mine: estate.mine,
    more: estate.more,
    at: estate.at,
    firstWeek: (today - WEEKS * 7 + 1) * DAY,
    projects,
    reading: estate.stopped
      ? { done: estate.done, of: estate.total, stopped: estate.stopped }
      : null,
    app: access.app,
    counts: {
      projects: projects.length,
      read: projects.filter((p) => p.readAt !== null).length,
      open: projects.reduce((n, p) => n + (p.open ?? 0), 0),
      nobody: count((n) => n === 0),
      one: count((n) => n === 1),
      several: count((n) => n >= 2),
    },
  };
}

/** Which of an account's projects use another of them, and how many of each one's dependencies have a known vulnerability, from the dependencies of those with a Report. */
export async function projectUse(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  open: ReadonlySet<string> | null = null,
  at: number = now(),
): Promise<ProjectUse | Refused> {
  if (!repoId(owner, "x")) throw new SiteError(400, "That is not a GitHub account's name.");
  const as = await askingOf(viewer);
  if (!as) return signIn;
  await within(deps, as.userId);
  const estate = await readEstate(deps, as, owner, 0, at);
  if (estate.state === "sign_in") return signIn;
  if (estate.state === "not_found") return { state: "not_found", owner };
  if (estate.state === "reading" || estate.done < estate.total)
    return { usedBy: {}, advisories: {}, read: 0, of: 0 };
  const listed = openAmong(estate.repos, open);
  const wide = listed.map((r) => r.full.toLowerCase());
  const built = wide.length
    ? await deps.db
        .select({ id: repositories.id, reportKey: repositories.reportKey })
        .from(repositories)
        .where(inArray(repositories.id, wide))
    : [];
  const denied = await unseen(
    deps,
    viewer,
    as.token,
    listed,
    new Set(built.filter((r) => r.reportKey !== null).map((r) => r.id)),
  );
  const ids = wide.filter((id) => !denied.has(id));
  const theirs = new Set(ids);
  const readable = built.filter((r) => r.reportKey !== null && theirs.has(r.id));
  return briefly(
    deps.db,
    [
      "use",
      as.userId,
      owner.toLowerCase(),
      sha256(ids.join(",")),
      sha256(readable.map((r) => r.id).join(",")),
    ].join("|"),
    async () => {
      const usedBy: Record<string, string[]> = {};
      const advisories: Record<string, number> = {};
      let read = 0;
      await inTurn(readable, async ({ id }) => {
        const [o = "", n = ""] = id.split("/");
        const answer = await reportEntry(deps, viewer, o, n, DEPS, false).catch(() => null);
        if (!answer || isGathering(answer)) return;
        read++;
        const packages = (answer as Dependencies).packages ?? [];
        advisories[id] = packages.filter((p) => p.vulns.length > 0).length;
        for (const used of new Set(packages.flatMap((p) => (p.repo ? [p.repo.toLowerCase()] : []))))
          if (used !== id && theirs.has(used)) usedBy[used] = [...(usedBy[used] ?? []), id].sort();
      });
      return { usedBy, advisories, read, of: readable.length };
    },
  );
}
