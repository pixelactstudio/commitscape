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
  type ProjectUse,
  type ToAsk,
} from "@commitscape/data";
import { now, repoId, schema, type Db } from "@commitscape/server";
import { SiteError } from "./http";
import { allow, ORG_LIMIT } from "./limits";
import { askingOf, buildingOf, inTurn, listing, signIn, unix, type Listed } from "./org";
import { rowsOf } from "./pulls";
import { openPulls, repositoryDays } from "./repository-days";
import { reportEntry, type Deps, type Viewer } from "./repos";

const { indexCommits, indexPeople, repoPeople, repositories } = schema;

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
      select r.id, p.person, count(*)::int as recent
      from ${repositories} r
      join ${indexCommits} c on c.si = r.index_id and c.at >= ${at - KEEPER_DAYS * DAY} and (c.flags & 1) = 0
        and ((c.flags & 8) = 8 or not exists (select 1 from ${indexCommits} m where m.si = c.si and (m.flags & 8) = 8))
      join ${indexPeople} p on p.si = c.si and p.signature = c.signature and p.person is not null and not p.bot
      where r.id = any(${wanted}) group by r.id, p.person having count(*) >= ${KEEPER_COMMITS}`),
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

const shownOf = (repos: Listed[], publicOnly: boolean) =>
  publicOnly ? repos.filter((r) => r.private === false) : repos;

/** Every project of an account the viewer's own GitHub token lists, with who looks after each (three commits or more in ninety days), whom to ask when nobody does, its last fifty-two weeks and its open pull requests; from what is stored, asking GitHub only for the list. With `publicOnly`, as if it had no private ones. */
export async function projectsOf(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  at: number = now(),
  publicOnly = false,
): Promise<Projects | Refused> {
  if (!repoId(owner, "x")) throw new SiteError(400, "That is not a GitHub account's name.");
  const as = await askingOf(viewer);
  if (!as) return signIn;
  if (!(await allow(deps.db, ORG_LIMIT, `user:${as.userId}`)))
    throw new SiteError(429, "You have asked for many organisations this hour. Try again later.");
  const listed = await listing(deps, as, owner);
  if (listed.state === "sign_in") return signIn;
  if (listed.state === "not_found") return { state: "not_found", owner };
  const repos = shownOf(listed.repos, publicOnly);
  const ids = repos.map((r) => r.full_name.toLowerCase());
  const firstDay = Math.floor(at / DAY) - WEEKS * 7 + 1;
  const listedAs = new Map(repos.map((r) => [r.full_name.toLowerCase(), r.id]));
  const found = ids.length
    ? await deps.db
        .select({
          id: repositories.id,
          githubId: repositories.githubId,
          reportAt: repositories.reportAt,
          codeLines: repositories.codeLines,
          index: repositories.indexId,
        })
        .from(repositories)
        .where(inArray(repositories.id, ids))
    : [];
  const rows = found.filter(
    (r) => r.githubId === null || (listedAs.get(r.id) ?? r.githubId) === r.githubId,
  );
  const read = rows.filter((r) => r.reportAt !== null && r.index !== null).map((r) => r.id);
  const [days, people, open, reading] = await Promise.all([
    repositoryDays(deps.db, read, null, firstDay, WEEKS * 7),
    peopleIn(deps.db, read, firstDay * DAY, at),
    openPulls(
      deps.db,
      rows.map((r) => r.id),
      null,
    ),
    buildingOf(deps, ids),
  ]);
  const active = new Set(
    [...people.values()]
      .flat()
      .filter((p) => Number(p.last) >= at - ACTIVE_DAYS * DAY)
      .map(whoIs),
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  const projects = repos.map((r): Project => {
    const id = r.full_name.toLowerCase();
    const row = byId.get(id);
    const d = days.get(id);
    const known = people.get(id);
    const keepers = d
      ? (known ?? [])
          .filter((p) => p.recent >= KEEPER_COMMITS)
          .sort((a, b) => b.recent - a.recent || a.name.localeCompare(b.name))
          .map((p) => keeper(p, p.recent))
      : null;
    return {
      owner: r.full_name.split("/")[0] ?? owner,
      name: r.name,
      private: r.private,
      archived: r.archived,
      description: r.description ?? null,
      language: r.language ?? null,
      stars: r.stargazers_count ?? null,
      pushedAt: unix(r.pushed_at),
      readAt: row?.reportAt ?? null,
      reading: reading.includes(id),
      lines: row?.codeLines ?? null,
      commits: d ? d.days.reduce((a, b) => a + b, 0) : null,
      people: d ? (known ?? []).filter((p) => Number(p.last) >= firstDay * DAY).length : null,
      lastCommit: known ? Math.max(...known.map((p) => Number(p.last))) : null,
      weeks: d
        ? Array.from({ length: WEEKS }, (_, w) =>
            d.days.slice(w * 7, w * 7 + 7).reduce((a, b) => a + b, 0),
          )
        : null,
      open: open.get(id)?.open ?? null,
      keepers,
      ask: keepers?.length === 0 ? toAsk(known ?? [], active) : null,
    };
  });
  const held = projects.filter((p) => p.keepers !== null && !p.archived);
  const count = (of: (n: number) => boolean) =>
    held.filter((p) => of(p.keepers?.length ?? 0)).length;
  return {
    state: "ok",
    owner,
    kind: listed.kind,
    mine: listed.mine,
    more: listed.more,
    at,
    firstWeek: firstDay * DAY,
    projects,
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
  publicOnly = false,
): Promise<ProjectUse | Refused> {
  if (!repoId(owner, "x")) throw new SiteError(400, "That is not a GitHub account's name.");
  const as = await askingOf(viewer);
  if (!as) return signIn;
  const listed = await listing(deps, as, owner);
  if (listed.state === "sign_in") return signIn;
  if (listed.state === "not_found") return { state: "not_found", owner };
  const ids = shownOf(listed.repos, publicOnly).map((r) => r.full_name.toLowerCase());
  const built = ids.length
    ? await deps.db
        .select({ id: repositories.id, reportKey: repositories.reportKey })
        .from(repositories)
        .where(inArray(repositories.id, ids))
    : [];
  const theirs = new Set(ids);
  const usedBy: Record<string, string[]> = {};
  const advisories: Record<string, number> = {};
  let read = 0;
  const readable = built.filter((r) => r.reportKey !== null);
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
}
