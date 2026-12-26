import "@tanstack/react-start/server-only";
import { and, desc, eq, gt, inArray, isNotNull, sql } from "drizzle-orm";
import {
  askedName,
  endsWhole,
  GATHERED_KEYS,
  isGathering,
  NO_COPY,
  chosenWork,
  publicWork,
  repositoriesIn,
  withoutRepositories,
  type CopiedReport,
  type CopiedWindow,
  type Comparison,
  type Copy,
  type CopyAsk,
  type CopyKind,
  type GitHubRelease,
  type Identity,
  type MyCopy,
  type PersonDays,
  type PullLabel,
  type Work,
  type WorkMore,
} from "@commitscape/data";
import {
  adoptProofs,
  aside,
  closedAmong,
  completeCopy,
  copyOf,
  gitPullKey,
  isQuickPack,
  keepCopy,
  noteSeenClosed,
  now,
  readBranchDetail,
  readBranches,
  readCopyBody,
  readGitJson,
  removeCopies,
  sameCopy,
  schema,
  workCopy,
  type CopiedRepository,
  type CopyRow,
  type NewCopy,
  type NotKept,
} from "@commitscape/server";
import { comparedNames } from "#/lib/compare";
import { AGES_PATH, linesByYear } from "./ages";
import { packOf } from "./answers";
import { branchConflicts } from "./branch-conflicts";
import { giveWay } from "./busy";
import { comparisonOf } from "./comparison";
import { DIGEST_PATH } from "./digest";
import { gatheredAnswer, gatheredRow } from "./gathered";
import { SIGN_IN_WORDS } from "./gate";
import { branchInsights, gitStatus } from "./git";
import { askGitHub } from "./github";
import { SiteError } from "./http";
import { issueStats, listIssues } from "./issues";
import { allow, type Limit } from "./limits";
import { orgOf, SIGN_IN_AGAIN } from "./org";
import { choicesAmong } from "./people";
import { personDaysOf } from "./person-days";
import { PLACES_PATH } from "./places";
import { projectsOf, projectUse } from "./projects";
import { pullBoard } from "./pull-board";
import { pullCycle } from "./pull-cycle";
import { pullInsights } from "./pull-insight";
import { pullStats } from "./pull-stats";
import { pullWaits, reviewPairs, reviewTrend } from "./pull-waits";
import { listPulls, pullAuthors, pullHeader, pullLabels } from "./pulls";
import { readProfile, STORED_ONLY, type ProfileViewer } from "./profiles";
import { readable, reportEntry, reportHead, type Deps, type Viewer } from "./repos";
import { Sized } from "./sized";
import { survivalOf } from "./survival";
import { togetherOf } from "./together";
import { traitsOf } from "./traits";
import { versusFullOf } from "./versus";
import { workOf } from "./work";
import { workMoreOf } from "./work-more";
import { youWindowOf } from "./you-window";

const {
  copies,
  copyRepositories,
  githubReleases,
  profiles,
  proofs,
  pullRequests,
  repositories,
  repoGit,
} = schema;

export const COPY_LIMIT: Limit = { action: "copy", max: 30, seconds: 3600 };
export const SAME_WITHIN = 3600;

const DAY = 86_400;
const LISTED_WITHIN = 2 * DAY;
const COPY_READING_MS = 25_000;
const PROFILE_WITHIN = 3 * DAY;
const PULLS_KEPT = 20_000;
const BODIES_KEPT = 100;
const BRANCHES_KEPT = 60;
const OPEN_PULLS_KEPT = 30;
const PULL_GIT_BYTES = 200_000;
const AT_ONCE = 6;
const GATHERING_AT_ONCE = 2;
const BODIES = 64 * 1024 ** 2;
const ID = /^[A-Za-z0-9_-]{22}$/;
const RESUMED = 20;
const WINDOWS = ["30d", "90d", "1y", "all"] as const;

export const NOT_PUBLIC =
  "This cannot be shared with an open link: it is private, or GitHub does not know it. To share a private repository for a few hours, run npx commitscape share in it.";

const NOT_KEPT: Record<NotKept, [status: number, words: string]> = {
  too_many: [409, "You have shared as much as one person can. Delete a link in Settings first."],
  too_large: [413, "This is too large to keep behind a link."],
  no_room: [
    409,
    "There is no room for another Report this large. Delete a link in Settings first.",
  ],
  moved: [409, "A newer Report was published just now. Share it again."],
  closed: [404, NOT_PUBLIC],
};

export type CopiedPull = {
  number: number;
  title: string;
  author: string | null;
  labels: PullLabel[];
  state: string;
  commit: string | null;
};

export type ReportBody = CopiedReport & {
  answers: Record<string, unknown>;
  asked: Record<string, unknown>;
  releases: Record<string, GitHubRelease>;
  releasesReadAt: number | null;
  pulls: CopiedPull[];
  comparison?: Comparison;
  pending?: true;
};

/** Who makes a Copy: their account, and their GitHub login for what only they may share. */
export type Maker = Viewer & { login: () => Promise<string | null> };

type Made = Omit<NewCopy, "userId" | "parts"> & { parts: () => Promise<NewCopy["parts"]> };

export const gone = () => new SiteError(404, NO_COPY, { reason: "no_copy" });

async function each<T>(
  items: T[],
  run: (item: T) => Promise<void>,
  lanes = AT_ONCE,
): Promise<void> {
  const left = [...items];
  const work = async () => {
    for (let item = left.shift(); item !== undefined; item = left.shift()) await run(item);
  };
  await Promise.all(Array.from({ length: lanes }, work));
}

const quiet = <T>(run: Promise<T>): Promise<T | null> =>
  run.catch((e: unknown) => {
    if (e instanceof SiteError && e.status < 500) return null;
    throw e;
  });

const nobody = { login: async () => null };

async function askedOf(
  deps: Deps,
  viewer: Viewer,
  id: string,
  owner: string,
  name: string,
  turn: () => Promise<void>,
): Promise<Record<string, unknown>> {
  const kept: Record<string, unknown> = {};
  const jobs: [name: string, run: () => Promise<unknown>][] = [];
  const later = (ask: string, run: () => Promise<unknown>) => jobs.push([ask, run]);
  for (const window of WINDOWS) {
    const over = { window };
    for (const state of ["all", "open", "merged", "closed"] as const)
      later(askedName("pulls", { state, window }), () =>
        listPulls(deps, viewer, owner, name, { state, window }),
      );
    later(askedName("pullStats", over), () => pullStats(deps, viewer, owner, name, over));
    later(askedName("pullCycle", over), () => pullCycle(deps, viewer, owner, name, over));
    later(askedName("pullWaits", over), () => pullWaits(deps, viewer, owner, name, over));
    later(askedName("reviewPairs", over), () => reviewPairs(deps, viewer, owner, name, over));
    later(askedName("issueStats", over), () => issueStats(deps, viewer, owner, name, over));
    for (const ask of [over, { ...over, state: "open" }, { ...over, state: "closed" }] as const)
      later(askedName("issues", ask), () => listIssues(deps, viewer, owner, name, ask));
  }
  later("pullBoard", () => pullBoard(deps, { ...viewer, ...nobody }, owner, name));
  later("reviewTrend", () => reviewTrend(deps, viewer, owner, name));
  later("pullLabels", () => pullLabels(deps, viewer, owner, name));
  later(askedName("pullAuthors", ""), () => pullAuthors(deps, viewer, owner, name, ""));
  const branches = await readBranches(deps.db, id, deps.storage);
  if (branches) {
    kept.branches = branches;
    later("branchConflicts", () => branchConflicts(deps, viewer, owner, name));
    for (let at = 0; at < Math.min(BRANCHES_KEPT, branches.branches.length); at++) {
      later(askedName("branch", at), () => readBranchDetail(deps.db, id, at));
    }
  }
  const [git] = await deps.db
    .select({ prefix: repoGit.prefix })
    .from(repoGit)
    .where(eq(repoGit.repoId, id));
  const open = await listPulls(deps, viewer, owner, name, { state: "open", window: "all" });
  const shown = open.rows.slice(0, OPEN_PULLS_KEPT).map((r) => r.number);
  for (const number of shown) {
    later(askedName("pull", number), () => pullHeader(deps, viewer, owner, name, number));
    if (!git) continue;
    later(askedName("pullGit", number), async () => {
      const found = await readGitJson(deps.storage, gitPullKey(git.prefix, number));
      return JSON.stringify(found ?? null).length <= PULL_GIT_BYTES ? found : null;
    });
  }
  const insights = async () => {
    const at = branches?.branches.slice(0, BRANCHES_KEPT).map((_, i) => i) ?? [];
    if (at.length === 0) return;
    for (const [position, insight] of (await quiet(
      branchInsights(deps, viewer, owner, name, at),
    )) ?? [])
      kept[askedName("branchInsight", position)] = insight;
  };
  const pullsAgainst = async () => {
    if (!git) return;
    for (const [number, insight] of (await quiet(pullInsights(deps, viewer, owner, name, shown))) ??
      [])
      kept[askedName("pullInsight", number)] = insight;
  };
  later("", insights);
  later("", pullsAgainst);
  await each(
    jobs,
    async ([ask, run]) => {
      await turn();
      const value = await quiet(run());
      if (value !== null && value !== undefined) kept[ask] = value;
    },
    GATHERING_AT_ONCE,
  );
  return kept;
}

async function answersOf(deps: Deps, viewer: Viewer, id: string, owner: string, name: string) {
  const answers: Record<string, unknown> = {};
  const row = await gatheredRow(deps, id);
  if (row)
    for (const key of GATHERED_KEYS) {
      const value = await gatheredAnswer(deps, row, key);
      if (value !== undefined && value !== null) answers[key] = value;
    }
  const ages = await linesByYear(deps.db, id);
  if (ages) answers[`${AGES_PATH}?`] = ages;
  for (const path of [PLACES_PATH, DIGEST_PATH]) {
    const value = await quiet(reportEntry(deps, viewer, owner, name, path, false));
    if (value !== null && !isGathering(value)) answers[`${path}?`] = value;
  }
  return answers;
}

type Opened = Awaited<ReturnType<typeof openPart>>;

async function openPart(deps: Deps, viewer: Viewer, owner: string, name: string) {
  const since = now();
  const token = await viewer.token();
  if (!token) throw new SiteError(401, SIGN_IN_AGAIN, { reason: "token_lost" });
  const asked = await askGitHub(deps, owner, name, { token, only: true, fresh: true }).catch(
    () => null,
  );
  if (!asked)
    throw new SiteError(503, "GitHub could not be asked just now. Try again in a moment.");
  if (asked.status !== "ok") {
    await noteSeenClosed(deps.db, [{ name: `${owner}/${name}` }]);
    throw new SiteError(404, NOT_PUBLIC);
  }
  const row = await readable(deps, viewer, owner, name);
  if (row.isPrivate || row.status !== "ok") throw new SiteError(404, NOT_PUBLIC);
  if (row.githubId !== null && row.githubId !== asked.githubId)
    throw new SiteError(...NOT_KEPT.moved);
  const pack = await packOf(deps.db, row.indexId, { after: row.reportAt });
  if (!pack || row.indexId === null || isQuickPack(pack))
    throw new SiteError(409, "This Report is still being read. Share it once it is done.");
  return {
    since,
    owner,
    name,
    row,
    facts: asked.facts,
    pack: { si: row.indexId, key: pack, bytes: row.reportBytes ?? 0 },
    repository: { name: row.id, githubId: asked.githubId },
  };
}

async function reportPart(deps: Deps, viewer: Viewer, opened: Opened, part: number) {
  const { owner, name, row } = opened;
  const [head, git, answers, releases, pulls] = await Promise.all([
    reportHead(deps, viewer, owner, name),
    gitStatus(deps, viewer, owner, name),
    answersOf(deps, viewer, row.id, owner, name),
    deps.db
      .select()
      .from(githubReleases)
      .where(eq(githubReleases.repoId, row.id))
      .orderBy(sql`${githubReleases.publishedAt} desc nulls last`),
    deps.db
      .select({
        number: pullRequests.number,
        title: pullRequests.title,
        author: pullRequests.author,
        labels: pullRequests.labels,
        state: pullRequests.state,
        commit: pullRequests.mergeCommit,
      })
      .from(pullRequests)
      .where(eq(pullRequests.repoId, row.id))
      .orderBy(desc(pullRequests.number))
      .limit(PULLS_KEPT),
  ]);
  const body: ReportBody = {
    part,
    owner: row.owner,
    name: row.name,
    head: row.reportHead,
    builtAt: head.at,
    facts: opened.facts,
    meta: head.index.meta,
    stats: head.index.stats,
    logins: head.logins,
    git,
    answers,
    asked: {},
    releases: Object.fromEntries(
      releases.map((r, i) => [
        r.tag,
        {
          name: r.name,
          prerelease: r.prerelease,
          published_at: r.publishedAt,
          url: r.url,
          body: i < BODIES_KEPT ? r.body : null,
        },
      ]),
    ),
    releasesReadAt: row.releasesReadAt,
    pulls: pulls.map((p) => ({ ...p, labels: p.labels ?? [], state: p.state.toLowerCase() })),
    pending: true,
  };
  return { body, pack: opened.pack };
}

async function reportsCopy(
  deps: Deps,
  viewer: Viewer,
  kind: "report" | "compare",
  names: { owner: string; name: string }[],
): Promise<Made> {
  const opened = await Promise.all(names.map((r) => openPart(deps, viewer, r.owner, r.name)));
  const called = opened.map((p) => `${p.row.owner}/${p.row.name}`);
  return {
    kind,
    path: (id) => (kind === "report" ? `/gh/${called[0]}/copy/${id}` : `/compare/copy/${id}`),
    title: called.join(", "),
    people: [],
    repositories: opened.map((p) => p.repository),
    version: opened.map((p) => p.pack.key).join("\n"),
    since: Math.min(...opened.map((p) => p.since)),
    parts: async () => {
      const parts = await Promise.all(opened.map((p, i) => reportPart(deps, viewer, p, i)));
      if (kind === "compare" && parts[0]) {
        const found = await comparisonOf(deps, { ...viewer, ...nobody }, called);
        parts[0].body.comparison = {
          ...found,
          sides: found.sides.map((s) => ({ ...s, lookup: { ...s.lookup, build: null } })),
        };
      }
      return parts;
    },
  };
}

const finishing = new Map<string, { awaited: boolean; running: Promise<void> }>();

async function asCopied(deps: Deps, viewer: Viewer, id: string, body: ReportBody) {
  const row = await readable(deps, viewer, body.owner, body.name);
  if (row.isPrivate || row.status !== "ok") return null;
  const [copied] = await deps.db
    .select({ githubId: copyRepositories.githubId })
    .from(copyRepositories)
    .where(
      and(
        eq(copyRepositories.copyId, id),
        eq(copyRepositories.name, `${body.owner}/${body.name}`.toLowerCase()),
      ),
    );
  return copied && (row.githubId === null || row.githubId === copied.githubId) ? row : null;
}

async function completePart(
  deps: Deps,
  viewer: Viewer,
  id: string,
  part: number,
  turn: () => Promise<void>,
): Promise<void> {
  await turn();
  const found = await readCopyBody(deps.storage, id, part);
  const body = found?.body as ReportBody | undefined;
  if (!body?.pending) return;
  const { pending: _, ...whole } = body;
  const row = await asCopied(deps, viewer, id, body);
  if (!row) return;
  const asked = await askedOf(deps, viewer, row.id, body.owner, body.name, turn);
  await turn();
  if (!(await asCopied(deps, viewer, id, body))) return;
  await completeCopy(deps.db, deps.storage, id, part, { ...whole, asked });
}

/** Gathers what one part of a Report's Copy answers about pull requests, issues and branches, which is done after its link is given, giving way to requests unless somebody waits for it: whoever asks for one of those answers before it is done does. */
export function finishPart(
  deps: Deps,
  viewer: Viewer,
  id: string,
  part: number,
  { ahead = false } = {},
): Promise<void> {
  const key = `${id}/${part}`;
  let job = finishing.get(key);
  if (!job) {
    const made = { awaited: !ahead, running: Promise.resolve() };
    const turn = () => giveWay(() => made.awaited);
    made.running = aside(() => completePart(deps, viewer, id, part, turn)).finally(() =>
      finishing.delete(key),
    );
    finishing.set(key, (job = made));
  }
  if (!ahead) job.awaited = true;
  return job.running;
}

/** Waits for every Copy still being gathered. */
export const copiesFinishing = () =>
  Promise.allSettled([...finishing.values()].map((job) => job.running));

/** Somebody who is not signed in, as whom a shared Report is gathered when its maker is not asking. */
export const anyone = (address: string): Viewer => ({
  address,
  sameOrigin: true,
  session: async () => null,
  token: async () => null,
});

/** Gathers what a restart left ungathered of the Reports shared in the last day, one part after another; an older one is gathered when somebody first asks for it. */
export async function resumeCopies(deps: Deps): Promise<void> {
  const shared = await deps.db
    .select({ id: copies.id, parts: copies.parts })
    .from(copies)
    .where(and(inArray(copies.kind, ["report", "compare"]), gt(copies.createdAt, now() - DAY)))
    .orderBy(desc(copies.createdAt))
    .limit(RESUMED);
  for (const { id, parts } of shared)
    for (let part = 0; part < parts; part++)
      await finishPart(deps, anyone("resume"), id, part, { ahead: true }).catch((e: unknown) =>
        console.warn(`Copy ${id} not gathered yet`, e),
      );
}

async function listed(
  deps: Deps,
  body: unknown,
  since: number,
): Promise<{ body: unknown; repositories: CopiedRepository[] }> {
  const names = repositoriesIn(body);
  const ids = new Map<string, number | null>();
  for (let i = 0; i < names.length; i += 500)
    for (const r of await deps.db
      .select({ id: repositories.id, githubId: repositories.githubId })
      .from(repositories)
      .where(
        and(inArray(repositories.id, names.slice(i, i + 500)), isNotNull(repositories.githubId)),
      ))
      ids.set(r.id, r.githubId);
  const all = names.map((name) => ({ name, githubId: ids.get(name) ?? null }));
  const closed = await closedAmong(deps.db, all, since);
  const open = withoutRepositories(body, closed);
  if (open === null) throw new SiteError(404, NOT_PUBLIC);
  return { body: open, repositories: all.filter((r) => !closed.has(r.name)) };
}

const publicly = (viewer: Viewer): ProfileViewer => ({
  login: async () => null,
  token: viewer.token,
  member: async () => true,
  plain: true,
});

async function daysOf(deps: Deps, reader: ProfileViewer, login: string): Promise<PersonDays> {
  const days = await personDaysOf(deps, reader, login);
  return {
    ...days,
    repositories: days.repositories.filter((r) => !r.private),
    unnamed: { repositories: 0, made: 0, reviewed: 0 },
  };
}

async function profileCopy(deps: Deps, viewer: Viewer, login: string): Promise<Made> {
  const reader = publicly(viewer);
  const profile = await readProfile(deps, reader, login, true);
  if (profile.fetchedAt < now() - PROFILE_WITHIN)
    throw new SiteError(503, "GitHub could not be asked just now. Try again in a moment.");
  const shown = { ...profile, prs: [], privateWork: undefined };
  const site = deps.github.token
    ? {
        api: deps.github.api,
        token: deps.github.token,
        fetcher: deps.github.fetcher,
        cache: { db: deps.db, scope: "public" },
      }
    : null;
  const [engine, traits, days, windows] = await Promise.all([
    survivalOf(deps, { ...viewer, login: async () => null }, login, shown.repositories),
    traitsOf(deps, reader, login),
    daysOf(deps, reader, login),
    Promise.all(
      WINDOWS.map(async (span): Promise<CopiedWindow> => {
        const { read: _, failed: __, ...figures } = await youWindowOf(profile, span, site);
        return figures;
      }),
    ),
  ]);
  const open = {
    ...engine,
    repos: engine.repos.filter((r) => !r.private),
    unread: (engine.unread ?? []).filter((r) => !r.private).map((r) => ({ ...r, canRead: false })),
  };
  const body = { profile: shown, engine: open, traits, windows, days };
  const at = profile.identity.login;
  return {
    ...(await parted(deps, body, Math.min(profile.fetchedAt, days.readAt))),
    kind: "profile",
    path: (id) => `/u/${at}/copy/${id}`,
    title: profile.identity.name ? `${profile.identity.name} (@${at})` : `@${at}`,
    people: [at],
    version: `${at.toLowerCase()}@${profile.fetchedAt}`,
  };
}

async function parted(deps: Deps, value: unknown, since: number) {
  const { body, repositories: named } = await listed(deps, value, since);
  return { repositories: named, since, parts: async () => [{ body, pack: null }] };
}

async function versusCopy(deps: Deps, viewer: Viewer, a: string, b: string): Promise<Made> {
  const reader = publicly(viewer);
  const [versus, left, right, together] = await Promise.all([
    versusFullOf(deps, a, b, reader),
    daysOf(deps, reader, a),
    daysOf(deps, reader, b),
    togetherOf(deps, reader, a, b),
  ]);
  const logins = [versus.a.identity.login, versus.b.identity.login];
  const read = await deps.db
    .select({ at: profiles.fetchedAt })
    .from(profiles)
    .where(
      and(
        inArray(
          profiles.login,
          logins.map((l) => l.toLowerCase()),
        ),
        eq(profiles.scope, "public"),
      ),
    );
  const since = Math.min(left.readAt, right.readAt, ...read.map((r) => r.at ?? 0));
  if (since < now() - PROFILE_WITHIN)
    throw new SiteError(503, "GitHub could not be asked just now. Try again in a moment.");
  return {
    ...(await parted(deps, { versus, days: { a: left, b: right }, together }, since)),
    kind: "versus",
    path: (id) => `/vs/${logins[0]}/${logins[1]}/copy/${id}`,
    title: `@${logins[0]} and @${logins[1]}`,
    people: logins,
    version: `${logins.join("/").toLowerCase()}@${since}`,
  };
}

async function orgCopy(deps: Deps, viewer: Viewer, owner: string): Promise<Made> {
  const found = await orgOf(deps, viewer, owner);
  if (found.state === "sign_in") throw new SiteError(401, found.words, { reason: "token_lost" });
  if (found.state === "not_found") throw new SiteError(404, "GitHub knows no such account.");
  const rows = found.org.rows.filter((r) => r.private === false);
  const open = new Set(rows.map((r) => (r.remote ?? "").toLowerCase()));
  const projects = await projectsOf(deps, viewer, owner, now(), open, COPY_READING_MS);
  const use = await projectUse(deps, viewer, owner, open);
  const since = now() - LISTED_WITHIN;
  const body = {
    org: { ...found.org, rows },
    languages: Object.fromEntries(
      Object.entries(found.languages).filter(([name]) => open.has(name.toLowerCase())),
    ),
    more: found.more,
    worth: found.worth?.filter((f) => open.has(f.repo.toLowerCase())) ?? null,
    projects:
      projects.state === "ok" ? { ...projects, mine: false, app: null, reading: null } : null,
    use: "state" in use ? null : use,
  };
  return {
    ...(await parted(deps, body, since)),
    kind: "org",
    path: (id) => `/org/${found.org.owner}/copy/${id}`,
    title: found.org.owner,
    people: [],
    version: `${found.org.owner.toLowerCase()}@${Math.floor(found.org.read_at / SAME_WITHIN)}`,
  };
}

async function workMade(
  deps: Deps,
  maker: Maker,
  userId: string,
  ask: Extract<CopyAsk, { kind: "work" }>,
): Promise<Made> {
  const mine = await maker.login();
  if (mine?.toLowerCase() !== ask.login.toLowerCase())
    throw new SiteError(403, "Only the person themselves can share their Proof of Work.");
  const read = await workOf(deps, { ...maker, member: async () => true }, ask.login, ask);
  const chosen = chosenWork(read, { off: ask.off, prsOnly: ask.prsOnly });
  const shown = publicWork(chosen, ask.counts ?? false);
  const named = shown.items.filter((i) => !i.private);
  const found = await workMoreOf(deps, STORED_ONLY, { ...shown, items: named });
  const more =
    ask.reviews === false ? { ...found, reviews: { pulls: 0, repositories: [] } } : found;
  const work = ask.reviews === false ? { ...shown, noReviews: true } : shown;
  const { body, repositories } = await listed(deps, { ...work, more }, read.at);
  const made = workCopy(body as Work, userId);
  return {
    ...made,
    parts: async () => made.parts,
    repositories,
    version: JSON.stringify([
      ask.from,
      ask.to,
      ask.filter ?? "",
      ask.counts ?? false,
      ask.off ?? [],
      ask.prsOnly ?? false,
      ask.reviews ?? true,
      read.at,
    ]),
    since: read.at,
  };
}

/** Makes a Copy of what somebody signed in is looking at, from what everyone can see of it: a Report or a comparison with the packs it reads, a public Profile, a Versus, their own Proof of Work, or an organisation's public repositories. Made again within the hour of the same thing, it is the same Copy. */
export async function makeCopy(
  deps: Deps,
  maker: Maker,
  ask: CopyAsk,
): Promise<{ id: string; path: string; made: boolean }> {
  const s = await maker.session();
  if (!s) throw new SiteError(401, SIGN_IN_WORDS);
  if (!maker.sameOrigin) throw new SiteError(403, "Not from this Site.");
  if (!(await allow(deps.db, COPY_LIMIT, `user:${s.userId}`)))
    throw new SiteError(429, "You have shared many things this hour. Try again later.");
  const copy = await madeOf(deps, maker, s.userId, ask);
  const had = await sameCopy(deps.db, s.userId, copy.kind, copy.version, SAME_WITHIN);
  if (had && (await stateOf(deps, had.id).catch(() => null)))
    return { id: had.id, path: had.path, made: false };
  const parts = await copy.parts();
  const kept = await keepCopy(deps.db, deps.storage, { ...copy, parts, userId: s.userId });
  if ("refused" in kept) throw new SiteError(...NOT_KEPT[kept.refused]);
  if (copy.kind === "report" || copy.kind === "compare")
    for (const part of parts.keys())
      void finishPart(deps, maker, kept.id, part, { ahead: true }).catch((e: unknown) =>
        console.warn(`Copy ${kept.id} not gathered yet`, e),
      );
  return { id: kept.id, path: copy.path(kept.id), made: true };
}

function madeOf(deps: Deps, maker: Maker, userId: string, ask: CopyAsk): Promise<Made> {
  switch (ask.kind) {
    case "report":
      return reportsCopy(deps, maker, "report", [{ owner: ask.owner, name: ask.repo }]);
    case "compare": {
      const names = comparedNames(ask.repos);
      if (!names)
        throw new SiteError(400, "Compare two to four repositories, each named owner/name.");
      return reportsCopy(deps, maker, "compare", names);
    }
    case "profile":
      return profileCopy(deps, maker, ask.login);
    case "versus":
      return versusCopy(deps, maker, ask.a, ask.b);
    case "org":
      return orgCopy(deps, maker, ask.owner);
    case "work":
      return workMade(deps, maker, userId, ask);
  }
}

export type OpenCopy = { row: CopyRow; closed: Set<string>; placeless: Set<string> };

async function stateOf(deps: Pick<Deps, "db" | "storage">, id: string): Promise<OpenCopy> {
  if (!ID.test(id)) throw gone();
  let found = await copyOf(deps.db, id);
  if (!found && (await adoptProofs(deps.db, deps.storage, id)) > 0)
    found = await copyOf(deps.db, id);
  if (!found) throw gone();
  const { row } = found;
  const chosen = [...(await choicesAmong(deps, row.people))];
  if (chosen.some(([, c]) => c.hidden || (row.kind === "versus" && !c.versus))) throw gone();
  const closed = await closedAmong(deps.db, found.repositories, row.since);
  if (closed.size > 0 && endsWhole(row.kind)) throw gone();
  const placeless = new Set(chosen.flatMap(([login, c]) => (c.showLocation ? [] : [login])));
  return { row, closed, placeless };
}

/** Works something out from a Copy that is open, and gives it only if the Copy still is once that is done: every read of a Copy goes through here, so one that ended while it was read is never sent. */
export async function within<T>(
  deps: Pick<Deps, "db" | "storage">,
  id: string,
  read: (open: OpenCopy) => Promise<T>,
): Promise<T> {
  for (let tries = 0; tries < 3; tries++) {
    const open = await stateOf(deps, id);
    const value = await read(open);
    const after = await stateOf(deps, id);
    if (after.closed.size === open.closed.size) return value;
  }
  throw gone();
}

const bodies = new Sized<{ body: unknown; bytes: number }>(BODIES, (b) => b.bytes * 2);

/** What one part of a Copy was stored with, kept in memory for the Copies read last. */
export async function bodyOf<T>(
  deps: Pick<Deps, "storage">,
  row: CopyRow,
  part: number,
): Promise<T> {
  if (!Number.isInteger(part) || part < 0 || part >= row.parts) throw gone();
  const key = `${row.id}/${part}`;
  let found = bodies.get(key);
  if (!found) {
    const read = await readCopyBody(deps.storage, row.id, part);
    if (!read) throw gone();
    found = read;
    if (!(read.body as { pending?: true }).pending) bodies.set(key, read);
  }
  return found.body as T;
}

function reportOf(b: ReportBody): CopiedReport {
  const { part, owner, name, head, builtAt, facts, meta, stats, logins, git } = b;
  return { part, owner, name, head, builtAt, facts, meta, stats, logins, git };
}

function withoutPlaces(copy: Copy, placeless: Set<string>): Copy {
  const shown = <T extends { identity: Identity }>(p: T): T =>
    placeless.has(p.identity.login.toLowerCase())
      ? { ...p, identity: { ...p.identity, location: null } }
      : p;
  if (copy.kind === "profile") return { ...copy, profile: shown(copy.profile) };
  if (copy.kind === "versus") {
    const { a, b } = copy.versus.people;
    return { ...copy, versus: { ...copy.versus, people: { a: shown(a), b: shown(b) } } };
  }
  return copy;
}

/** A Copy as anybody with its link sees it: without the repositories that closed since, or nothing when it is about one of them. */
export function readCopy(deps: Pick<Deps, "db" | "storage">, id: string): Promise<Copy> {
  return within(deps, id, async ({ row, closed, placeless }) => {
    const head = {
      id: row.id,
      title: row.title,
      path: row.path,
      at: row.createdAt,
      takenOut: closed.size,
    };
    if (row.kind === "report" || row.kind === "compare") {
      const parts = Array.from({ length: row.parts }, (_, i) => bodyOf<ReportBody>(deps, row, i));
      const bodies = await Promise.all(parts);
      const reports = bodies.map(reportOf);
      return row.kind === "report"
        ? { ...head, kind: "report", reports }
        : { ...head, kind: "compare", reports, comparison: bodies[0]?.comparison ?? null };
    }
    const body = withoutRepositories(await bodyOf<object>(deps, row, 0), closed);
    if (body === null) throw gone();
    if (row.kind === "work") {
      const { more = null, ...work } = body as Work & { more?: WorkMore };
      return { ...head, kind: "work", work: { ...work, shared: row.id }, more };
    }
    return withoutPlaces({ ...head, kind: row.kind, ...body } as Copy, placeless);
  });
}

/** A shared Proof of Work, or a 404 when the link is not one. */
export async function sharedWork(deps: Pick<Deps, "db" | "storage">, id: string) {
  const copy = await readCopy(deps, id);
  if (copy.kind !== "work") throw gone();
  return copy.work;
}

/** The Copies a person made, newest first, and whether each still opens. */
export async function copiesOf(
  deps: Pick<Deps, "db" | "storage">,
  userId: string,
): Promise<MyCopy[]> {
  const old = await deps.db
    .select({ id: proofs.id })
    .from(proofs)
    .where(eq(proofs.userId, userId))
    .limit(200);
  for (const { id } of old) await adoptProofs(deps.db, deps.storage, id);
  const rows = await deps.db
    .select()
    .from(copies)
    .where(eq(copies.userId, userId))
    .orderBy(desc(copies.createdAt), desc(copies.id));
  const out: MyCopy[] = rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    title: r.title,
    path: r.path,
    at: r.createdAt,
    ended: false,
  }));
  await each(out, async (c) => {
    c.ended = await stateOf(deps, c.id).then(
      () => false,
      (e: unknown) => {
        if (e instanceof SiteError && e.status === 404) return true;
        throw e;
      },
    );
  });
  return out;
}

/** Deletes a Copy, by the person who made it; for anybody else's, the same words as for none. */
export async function deleteCopy(
  deps: Pick<Deps, "db" | "storage">,
  userId: string,
  id: string,
): Promise<CopyKind> {
  if (ID.test(id)) await adoptProofs(deps.db, deps.storage, id);
  const [own] = ID.test(id)
    ? await deps.db
        .select({ kind: copies.kind })
        .from(copies)
        .where(and(eq(copies.id, id), eq(copies.userId, userId)))
    : [];
  if (!own) throw new SiteError(404, "You have no shared link here.");
  await removeCopies(deps.db, deps.storage, [id]);
  return own.kind;
}
