import "@tanstack/react-start/server-only";
import { and, count, desc, eq, gt, inArray, or, sql } from "drizzle-orm";
import {
  aside,
  holdsUntil,
  moment,
  now,
  restsOn,
  schema,
  sha256,
  type Db,
} from "@commitscape/server";
import { expectedSeconds, progressOf } from "./build-progress";
import { apiOf, type GitHubDeps } from "./github";
import type { Mine } from "./me";
import { SiteError } from "./http";
import { privateReposOf, type PrivateRepo } from "./private-work";

const { builds, repoEvents, repoPeople, repositories, userRepositories } = schema;

export type RepoSource = "installed" | "viewed" | "committed" | "pinned";

export type ReportState = "built" | "building" | "queued" | "none";

export type DashboardRepo = {
  id: string;
  owner: string;
  name: string;
  private: boolean;
  stars: number | null;
  description: string | null;
  language: string | null;
  pushedAt: number | null;
  builtAt: number | null;
  building: boolean;
  report: ReportState;
  progress: number | null;
  build: string | null;
  account: string;
  sources: RepoSource[];
  pinned: boolean;
  viewedAt: number | null;
  followed: boolean | null;
  left: boolean;
  gone: boolean;
};
export type DashboardEvent = {
  id: string;
  repo: string;
  kind: string;
  actor: string | null;
  title: string | null;
  url: string | null;
  count: number | null;
  at: number;
};
export type Allowance = {
  core: { remaining: number; limit: number; reset: number };
  graphql: { remaining: number; limit: number; reset: number };
} | null;
export type Dashboard = {
  repositories: DashboardRepo[];
  events: DashboardEvent[];
  privateWork: PrivateRepo[];
  allowance: Allowance;
};

type Limit = { remaining?: number; limit?: number; reset?: number };

type Said = { at: number; asked: Promise<Allowance>; last: Allowance };

const ALLOWANCE_FRESH = 5_000;
const ALLOWANCE_KEPT = 60_000;
const ALLOWANCES = 500;
const allowances = new Map<string, Said>();

/** How much of their own GitHub allowance a person has left; asking GitHub this costs nothing. What GitHub said in the last minute is answered at once and asked for again behind it. */
export async function allowanceOf(deps: GitHubDeps, token: string): Promise<Allowance> {
  holdsUntil(Date.now() + ALLOWANCE_FRESH);
  const key = sha256(token);
  const said = allowances.get(key);
  const age = said ? Date.now() - said.at : Number.POSITIVE_INFINITY;
  if (said && age < ALLOWANCE_FRESH) return said.last ?? said.asked;
  const last = age < ALLOWANCE_KEPT ? (said?.last ?? null) : null;
  const next: Said = { at: Date.now(), asked: askAllowance(deps, token), last };
  allowances.delete(key);
  allowances.set(key, next);
  if (allowances.size > ALLOWANCES) allowances.delete(allowances.keys().next().value as string);
  void next.asked.then((found) => {
    next.last = found;
    if (!found && allowances.get(key) === next) allowances.delete(key);
  });
  return last ?? next.asked;
}

async function askAllowance(deps: GitHubDeps, token: string): Promise<Allowance> {
  const answer = await (deps.github.fetcher ?? fetch)(`${apiOf(deps.github)}/rate_limit`, {
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "user-agent": "commitscape",
    },
  }).catch(() => null);
  if (!answer?.ok) return null;
  const { resources } = (await answer.json().catch(() => ({}))) as {
    resources?: { core?: Limit; graphql?: Limit };
  };
  const of = (l?: Limit) => ({
    remaining: l?.remaining ?? 0,
    limit: l?.limit ?? 0,
    reset: l?.reset ?? 0,
  });
  return resources ? { core: of(resources.core), graphql: of(resources.graphql) } : null;
}

const LISTED_MAX = 200;
export const PIN_LIMIT = 6;
const VIEW_EVERY = 3600;
const BUILDS_FOR = 30 * 86_400;
const VIEW_KEPT = 10_000;
const seen = new Map<string, number>();

/** Notes that a signed-in person opened a repository's Report, at most once an hour per repository. */
export async function sawRepository(db: Db, userId: string, repoId: string): Promise<void> {
  const at = now();
  const key = `${userId}:${repoId}`;
  if ((seen.get(key) ?? 0) >= at - VIEW_EVERY) return;
  if (seen.size >= VIEW_KEPT) seen.clear();
  seen.set(key, at);
  await aside(() =>
    db
      .insert(userRepositories)
      .values({ userId, repoId, viewedAt: at })
      .onConflictDoUpdate({
        target: [userRepositories.userId, userRepositories.repoId],
        set: { viewedAt: at },
      }),
  );
}

/** Pins or unpins a repository for a signed-in person, six at most; a pin stays with their account across sign-ins. */
export async function pinRepository(
  db: Db,
  userId: string,
  repoId: string,
  pinned: boolean,
): Promise<void> {
  if (pinned) {
    const [held] = await db
      .select({ n: count() })
      .from(userRepositories)
      .where(
        and(
          eq(userRepositories.userId, userId),
          eq(userRepositories.pinned, true),
          sql`${userRepositories.repoId} <> ${repoId}`,
        ),
      );
    if ((held?.n ?? 0) >= PIN_LIMIT)
      throw new SiteError(409, "Six repositories are pinned already. Unpin one first.");
  }
  const at = pinned ? now() : null;
  await db
    .insert(userRepositories)
    .values({ userId, repoId, pinned, pinnedAt: at })
    .onConflictDoUpdate({
      target: [userRepositories.userId, userRepositories.repoId],
      set: { pinned, pinnedAt: at },
    });
}

/** Keeps what a person chose for some of their repositories: whether Home follows each, and whether it is left out of their lists; one the GitHub App lists that has no row yet gets one. */
export async function chooseRepositories(
  db: Db,
  userId: string,
  choices: readonly { id: string; followed?: boolean; left?: boolean }[],
  mine?: Pick<Mine, "installations">,
): Promise<void> {
  if (choices.length === 0) return;
  const asked = new Set(choices.map((c) => c.id));
  const listed = (mine?.installations ?? [])
    .flatMap((i) => i.repositories)
    .flatMap((r) => {
      const [owner, name] = r.name.split("/");
      return owner && name && asked.has(r.name.toLowerCase())
        ? [
            {
              id: r.name.toLowerCase(),
              owner,
              name,
              githubId: r.githubId,
              isPrivate: r.private,
              status: r.private ? "private" : "ok",
            },
          ]
        : [];
    });
  await db.transaction(async (tx) => {
    if (listed.length > 0) await tx.insert(repositories).values(listed).onConflictDoNothing();
    for (const c of choices) {
      const set = {
        ...(c.followed === undefined ? {} : { followed: c.followed }),
        ...(c.left === undefined ? {} : { leftOut: c.left }),
      };
      if (Object.keys(set).length === 0) continue;
      await tx
        .insert(userRepositories)
        .values({ userId, repoId: c.id, ...set })
        .onConflictDoUpdate({
          target: [userRepositories.userId, userRepositories.repoId],
          set,
        });
    }
  });
}

type Installed = Mine["installations"][number]["repositories"][number];

async function rowsFor(
  db: Db,
  installed: readonly Installed[],
): Promise<(r: Installed) => string | null> {
  const names = installed.map((r) => r.name.toLowerCase());
  const githubIds = installed.flatMap((r) => (r.githubId === null ? [] : [r.githubId]));
  const since = moment();
  const rows =
    installed.length === 0
      ? []
      : await aside(() =>
          db
            .select({ id: repositories.id, githubId: repositories.githubId })
            .from(repositories)
            .where(or(inArray(repositories.id, names), inArray(repositories.githubId, githubIds))),
        );
  for (const id of new Set([...names, ...rows.map((r) => r.id)]))
    restsOn("repositories", id, since);
  const byGitHub = new Map(rows.flatMap((r) => (r.githubId ? [[r.githubId, r.id]] : [])));
  const byName = new Map(rows.map((r) => [r.id, r.githubId]));
  return (r) => {
    const name = r.name.toLowerCase();
    const same = r.githubId === null ? undefined : byGitHub.get(r.githubId);
    if (same) return same;
    const held = byName.get(name);
    return held && r.githubId !== null ? null : name;
  };
}

function committedBy(db: Db, login: string): Promise<{ id: string; owner: string }[]> {
  restsOn("repo_people", null);
  return aside(() =>
    db
      .select({ id: repositories.id, owner: repositories.owner })
      .from(repoPeople)
      .innerJoin(
        repositories,
        and(
          eq(repositories.id, repoPeople.repoId),
          eq(repositories.reportKey, repoPeople.reportKey),
        ),
      )
      .where(and(sql`lower(${repoPeople.login}) = ${login}`, eq(repositories.isPrivate, false)))
      .limit(LISTED_MAX),
  );
}

/** Every repository a signed-in person can open: those connected through the GitHub App, those whose Report they opened (a private one only while the App still lists it for them), public ones with a Report they committed to, and those they pinned; each with where it comes from and its Build state, pinned first, then the most recently read. A connected one is the row with its GitHub id, whatever it was called when it was read; while another repository's row still holds its name it is left out, so nothing of that one is taken for it. */
export async function repositoriesOf(
  db: Db,
  mine: Mine,
  userId: string | null,
): Promise<DashboardRepo[]> {
  const login = mine.user.login?.toLowerCase() ?? null;
  const sources = new Map<
    string,
    { sources: Set<RepoSource>; account: string; installed?: Installed }
  >();
  const add = (id: string, source: RepoSource, account: string, installed?: Installed) => {
    const at = sources.get(id) ?? { sources: new Set(), account };
    at.sources.add(source);
    if (installed) at.installed = installed;
    sources.set(id, at);
  };
  const rowFor = await rowsFor(
    db,
    mine.installations.flatMap((i) => i.repositories),
  );
  for (const i of mine.installations)
    for (const r of i.repositories) {
      const id = rowFor(r);
      if (id) add(id, "installed", i.account, r);
    }
  const [kept, committed] = await Promise.all([
    userId
      ? db
          .select()
          .from(userRepositories)
          .where(eq(userRepositories.userId, userId))
          .orderBy(desc(userRepositories.pinned), desc(userRepositories.viewedAt))
          .limit(LISTED_MAX)
      : [],
    login ? committedBy(db, login) : [],
  ]);
  const owner = (id: string) => id.split("/")[0] ?? "";
  for (const k of kept) {
    if (k.viewedAt !== null || k.followed) add(k.repoId, "viewed", owner(k.repoId));
    if (k.pinned) add(k.repoId, "pinned", owner(k.repoId));
  }
  for (const c of committed) add(c.id, "committed", c.owner);
  const ids = [...sources.keys()];
  if (ids.length === 0) return [];
  const [rows, runs] = await Promise.all([
    db.select().from(repositories).where(inArray(repositories.id, ids)),
    db
      .select()
      .from(builds)
      .where(
        and(
          inArray(builds.repoId, ids),
          or(
            inArray(builds.state, ["queued", "running"]),
            gt(builds.requestedAt, now() - BUILDS_FOR),
          ),
        ),
      ),
  ]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const last = new Map<string, (typeof runs)[number]>();
  for (const b of runs) {
    const was = last.get(b.repoId);
    if (!was || b.requestedAt > was.requestedAt) last.set(b.repoId, b);
  }
  const going = new Map(
    runs.filter((b) => b.state === "queued" || b.state === "running").map((b) => [b.repoId, b]),
  );
  const progress = new Map(
    await Promise.all(
      [...going.values()]
        .filter((b) => b.state === "running")
        .map(async (b) => {
          const row = byId.get(b.repoId);
          if (!row) return [b.repoId, null] as const;
          const p = progressOf(row, b, 0, await expectedSeconds(db, row.sizeKb));
          return [b.repoId, p.percent] as const;
        }),
    ),
  );
  const own = new Map(kept.map((k) => [k.repoId, k]));
  return ids
    .flatMap((id) => {
      const s = sources.get(id)!;
      const row = byId.get(id);
      const gone = row?.status === "not_found";
      if (!s.installed && (!row || (row.isPrivate && !gone))) return [];
      const moved = !!s.installed && s.installed.name.toLowerCase() !== id;
      const [o = "", n = ""] = (moved ? (s.installed?.name ?? id) : id).split("/");
      const run = going.get(id);
      const builtAt = row?.reportAt ?? null;
      return [
        {
          id,
          owner: moved ? o : (row?.owner ?? o),
          name: moved ? n : (row?.name ?? n),
          private: s.installed?.private ?? false,
          stars: s.installed?.stars ?? row?.stars ?? null,
          description: s.installed?.description ?? null,
          language: s.installed?.language ?? row?.language ?? null,
          pushedAt: s.installed?.pushedAt ?? null,
          builtAt,
          building: !!run,
          report: (run?.state === "running"
            ? "building"
            : run
              ? "queued"
              : builtAt !== null
                ? "built"
                : "none") as ReportState,
          progress: progress.get(id) ?? null,
          build: last.get(id)?.state ?? null,
          account: s.account,
          sources: (["installed", "viewed", "committed", "pinned"] as const).filter((x) =>
            s.sources.has(x),
          ),
          pinned: s.sources.has("pinned"),
          viewedAt: own.get(id)?.viewedAt ?? null,
          followed: own.get(id)?.followed ?? null,
          left: own.get(id)?.leftOut ?? false,
          gone,
        },
      ];
    })
    .sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        (b.builtAt ?? 0) - (a.builtAt ?? 0) ||
        a.id.localeCompare(b.id),
    );
}

/** A signed-in person's dashboard: every repository they can open and how each is read, what happened in them lately, their private work and what it shows, and their GitHub allowance. */
export async function dashboardOf(
  deps: GitHubDeps,
  mine: Mine,
  token: string | null,
  userId: string | null = null,
): Promise<Dashboard> {
  const repos = await repositoriesOf(deps.db, mine, userId);
  const ids = repos.flatMap((r) => (r.gone ? [] : [r.id]));
  const [events, privateWork, allowance] = await Promise.all([
    ids.length > 0
      ? deps.db
          .select()
          .from(repoEvents)
          .where(inArray(repoEvents.repoId, ids))
          .orderBy(desc(repoEvents.at))
          .limit(40)
      : [],
    mine.user.login ? privateReposOf(deps.db, mine.user.login) : [],
    token ? allowanceOf(deps, token) : null,
  ]);
  return {
    repositories: repos,
    events: events.map((e) => ({
      id: e.id,
      repo: e.repoId,
      kind: e.kind,
      actor: e.actor,
      title: e.title,
      url: e.url,
      count: e.count,
      at: e.at,
    })),
    privateWork,
    allowance,
  };
}
