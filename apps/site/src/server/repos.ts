import "@tanstack/react-start/server-only";
import { and, desc, eq } from "drizzle-orm";
import {
  askOf,
  FAILURE_WORDS,
  isGatheredPath,
  key as keyOf,
  limited,
  NOT_IN_REPORT,
  withoutList,
  type Lookup,
} from "@commitscape/data";
import {
  aside,
  busy,
  cachedGet,
  closedAmong,
  currentAt,
  holdsUntil,
  installationOf,
  moment,
  noteClosed,
  noteSeenClosed,
  now,
  PRIORITY,
  queueBuild,
  readEntry,
  readIndex,
  reportIndexOf,
  REPORT_FOR,
  repoId,
  repoNamed,
  restsOn,
  schema,
  settleRepository,
  sha256,
  waitingBuilds,
  type Db,
  type GitHubApp,
  type Queue,
  type ReportIndex,
  type Storage,
} from "@commitscape/server";
import { lendToken } from "@commitscape/server";
import { isQuiet } from "./ahead";
import { AGES_PATH, linesByYear } from "./ages";
import { isTokenSession } from "./api-tokens";
import { apiOf, askGitHub, GITHUB_TTL, type GitHubConfig } from "./github";
import { SIGN_IN_WORDS } from "./gate";
import { SiteError } from "./http";
import { allow, RANGE_LIMIT } from "./limits";
import { checkAsked, missingReason } from "./catalog";
import {
  askedKey,
  isKept,
  isRange,
  keptEntry,
  keptText,
  packedOf,
  withPack,
  wholeDays,
} from "./answers";
import { GATHERING, gatheredEntry } from "./gathered";
import { DIGEST_PATH, digestOf } from "./digest";
import { kept as keptIn, keptOf, Shelf } from "./shelf";
import { PLACES_PATH, withPlaces } from "./places";
import { answerTimed } from "./telemetry";
import type { EngineService } from "./engine-service";
import { jsonOf, pack as packText, packed, type Packed } from "./packed";
import { withOwnersFile } from "./owners-file";
import { hostedIn, JOINED_PATHS, pullAsked, withGitHub } from "./releases";

const { access, builds, repoNames, repoPeople, repositories } = schema;

export type Deps = {
  db: Db;
  storage: Storage;
  github: GitHubConfig;
  app: GitHubApp | null;
  queue: () => Promise<Queue>;
  engine: EngineService;
  tokenSecret?: string;
};

export type Viewer = {
  address: string;
  sameOrigin: boolean;
  session: () => Promise<{ id: string; userId: string } | null>;
  token: () => Promise<string | null>;
};

export type Row = typeof repositories.$inferSelect;

export const LOOKUP_LIMIT = { action: "lookup", max: 300, seconds: 3600 };
export const BUILD_LIMIT = { action: "build", max: 20, seconds: 3600 };
export const WAITING_MAX = 30;
export const FACTS_FOR = 3600;
export const ACCESS_FOR = 300;

const NOT_A_NAME = "That is not a GitHub repository's name.";
const NO_REPORT = "No Report of this repository yet.";

function idOf(owner: string, name: string): string {
  const id = repoId(owner, name);
  if (!id || owner.startsWith("-")) throw new SiteError(400, NOT_A_NAME);
  return id;
}

const namedRow = (db: Db, id: string) => keptOf("row", id, null, () => repoNamed(db, id));

/** The row a name leads to, following a repository that moved to another name. */
export async function rowOf(db: Db, id: string): Promise<Row | undefined> {
  const row = await namedRow(db, id);
  if (!row) return undefined;
  const { movedAt: _, ...kept } = row;
  return kept;
}

function nameOf(fullName: string | undefined): { owner: string; name: string } | null {
  const [owner = "", name = "", more] = (fullName ?? "").split("/");
  return more === undefined && repoId(owner, name) ? { owner, name } : null;
}

async function settled(deps: Deps, row: Row): Promise<Row> {
  if (!row.githubId) return row;
  const since = moment();
  const twins = await aside(() =>
    deps.db
      .select()
      .from(repositories)
      .where(eq(repositories.githubId, row.githubId ?? 0)),
  );
  for (const t of twins) restsOn("repositories", t.id, since);
  const informed = twins
    .filter((t) => t.facts)
    .sort((a, b) => (b.factsAt ?? 0) - (a.factsAt ?? 0))[0];
  const current = nameOf(
    informed?.facts ? (JSON.parse(informed.facts) as { fullName?: string }).fullName : undefined,
  );
  if (twins.length <= 1 && (!current || repoId(current.owner, current.name) === row.id)) return row;
  return settleRepository(deps.db, deps.storage, {
    githubId: row.githubId,
    ...(current ?? { owner: row.owner, name: row.name }),
  });
}

/** A repository's row under its current name, with GitHub's facts asked again when an hour old: with a signed-in viewer's own token only, with the Site's for someone signed out; an old name of a renamed or moved repository leads to its row. */
export async function known(
  deps: Deps,
  owner: string,
  name: string,
  address?: string,
  reader?: Pick<Viewer, "session" | "token">,
): Promise<Row | null> {
  const id = idOf(owner, name);
  const named = await namedRow(deps.db, id);
  const own = named?.movedAt === undefined ? named : undefined;
  const moved = own ? undefined : named;
  if (moved && (moved.movedAt ?? 0) > now() - FACTS_FOR)
    return known(deps, moved.owner, moved.name, address, reader);
  const row: Row | undefined = own ?? moved;
  if (own && (own.installationId || (own.factsAt && own.factsAt > now() - FACTS_FOR)))
    return settled(deps, own);
  if (address && !(await allow(deps.db, LOOKUP_LIMIT, address))) {
    if (row) return row;
    throw new SiteError(
      429,
      "This address has looked up many repositories this hour. Try again later.",
    );
  }
  const signedIn = (await reader?.session().catch(() => null)) ? true : false;
  const lent = signedIn ? await reader?.token().catch(() => null) : null;
  const closed = await closedAmong(
    deps.db,
    [{ name: id, githubId: row?.githubId ?? null }],
    now() - GITHUB_TTL.repository,
  );
  const asked =
    signedIn && !lent
      ? null
      : await askGitHub(deps, owner, name, {
          token: lent,
          only: signedIn,
          fresh: closed.size > 0,
        }).catch(() => null);
  if (!asked) return row ?? null;
  if (asked.status === "ok" && asked.githubId) {
    const current = nameOf(asked.facts.fullName) ?? { owner, name };
    const facts = {
      status: "ok",
      isPrivate: false,
      facts: JSON.stringify(asked.facts),
      factsAt: now(),
      sizeKb: asked.facts.sizeKb,
    };
    return settleRepository(deps.db, deps.storage, {
      githubId: asked.githubId,
      ...current,
      asked: id,
      set: facts,
    });
  }
  await noteSeenClosed(deps.db, [{ name: id, githubId: row?.githubId }]);
  if (moved) await deps.db.delete(repoNames).where(eq(repoNames.id, id));
  const fields = {
    status: asked.status,
    isPrivate: asked.status !== "ok",
    facts: asked.status === "ok" ? JSON.stringify(asked.facts) : null,
    factsAt: now(),
    sizeKb: asked.status === "ok" ? asked.facts.sizeKb : null,
    owner: own?.owner ?? owner,
    name: own?.name ?? name,
  };
  const [saved] = await deps.db
    .insert(repositories)
    .values({ id, ...fields })
    .onConflictDoUpdate({ target: repositories.id, set: fields })
    .returning();
  return saved ?? null;
}

const tokenAccess = new Map<string, { allowed: boolean; until: number }>();
const TOKEN_ACCESS_KEPT = 10_000;

async function askAccess(
  deps: Deps,
  scope: string,
  token: string,
  owner: string,
  name: string,
  githubId?: number | null,
): Promise<boolean> {
  const answer = await cachedGet<{ id?: unknown }>(deps.db, {
    url: `${apiOf(deps.github)}/repos/${owner}/${name}`,
    token,
    scope,
    ttl: GITHUB_TTL.access,
    fetcher: deps.github.fetcher,
  });
  let allowed = answer.status >= 200 && answer.status < 300;
  if (allowed && githubId) allowed = answer.body?.id === githubId;
  return allowed;
}

const seenBy = new Shelf<boolean>(8 * 1024 ** 2);

/** Whether GitHub shows the signed-in person this repository, remembered for five minutes; for an API token in memory, as it has no session row. */
export function canSee(
  deps: Deps,
  sessionId: string,
  token: string,
  owner: string,
  name: string,
  githubId?: number | null,
): Promise<boolean> {
  return keptIn(
    seenBy,
    JSON.stringify([sessionId, owner, name, githubId ?? null]).toLowerCase(),
    () => 256,
    () => askedOrKept(deps, sessionId, token, owner, name, githubId),
  );
}

async function askedOrKept(
  deps: Deps,
  sessionId: string,
  token: string,
  owner: string,
  name: string,
  githubId?: number | null,
): Promise<boolean> {
  const id = `${owner}/${name}`.toLowerCase();
  if (isTokenSession(sessionId)) {
    const at = `${sessionId}|${id}`;
    const hit = tokenAccess.get(at);
    if (hit && hit.until > now()) {
      holdsUntil(hit.until * 1000);
      return hit.allowed;
    }
    const allowed = await askAccess(deps, `session:${sessionId}`, token, owner, name, githubId);
    if (tokenAccess.size >= TOKEN_ACCESS_KEPT) tokenAccess.clear();
    tokenAccess.set(at, { allowed, until: now() + ACCESS_FOR });
    holdsUntil((now() + ACCESS_FOR) * 1000);
    return allowed;
  }
  const [kept] = await deps.db
    .select()
    .from(access)
    .where(and(eq(access.sessionId, sessionId), eq(access.repoId, id)));
  if (kept && kept.until > now()) {
    holdsUntil(kept.until * 1000);
    return kept.allowed;
  }
  const allowed = await askAccess(deps, `session:${sessionId}`, token, owner, name, githubId);
  const until = now() + ACCESS_FOR;
  holdsUntil(until * 1000);
  await deps.db
    .insert(access)
    .values({ sessionId, repoId: id, allowed, until })
    .onConflictDoUpdate({ target: [access.sessionId, access.repoId], set: { allowed, until } });
  return allowed;
}

async function connected(
  deps: Deps,
  viewer: Viewer,
  row: Row,
): Promise<{ access: Lookup["access"]; row: Row }> {
  const { owner, name } = row;
  const open = row.status === "ok" && !row.isPrivate;
  const fresh = !!row.factsAt && row.factsAt > now() - FACTS_FOR;
  if (fresh) holdsUntil(((row.factsAt ?? 0) + FACTS_FOR) * 1000);
  if (open && fresh) return { access: "public", row };
  const s = await viewer.session();
  const token = s ? await viewer.token() : null;
  if (!s || !token) return { access: open ? "public" : "signed_out", row };
  if (!(await canSee(deps, s.id, token, owner, name, row.githubId)))
    return { access: "denied", row };
  const installation = row.installationId ?? (await installationOf(deps.app, owner, name));
  if (!installation) return { access: "not_connected", row };
  if (row.installationId && fresh) return { access: "allowed", row };
  const asked = await askGitHub(deps, owner, name, { token, scope: `user:${s.userId}` }).catch(
    () => null,
  );
  const facts = asked?.status === "ok" ? asked.facts : null;
  const isPrivate = asked?.status === "ok" ? asked.isPrivate : !open;
  if (open && isPrivate) await noteClosed(deps.db, [{ name: row.id, githubId: row.githubId }]);
  const [updated] = await deps.db
    .update(repositories)
    .set({
      status: isPrivate ? "private" : "ok",
      isPrivate,
      facts: facts ? JSON.stringify(facts) : row.facts,
      factsAt: now(),
      sizeKb: facts?.sizeKb ?? row.sizeKb,
      githubId: row.githubId ?? (asked?.status === "ok" ? asked.githubId : null),
      installationId: installation,
      connectedBy: row.connectedBy ?? s.userId,
    })
    .where(eq(repositories.id, row.id))
    .returning();
  return { access: isPrivate ? "allowed" : "public", row: updated ?? row };
}

export function lastBuild(db: Db, id: string) {
  return keptOf("last build", id, null, async () => {
    const [build] = await db
      .select()
      .from(builds)
      .where(eq(builds.repoId, id))
      .orderBy(desc(builds.requestedAt))
      .limit(1);
    return build;
  });
}

export function lookupOf(
  row: Row,
  build: Awaited<ReturnType<typeof lastBuild>>,
  seen: Lookup["access"] = "public",
  at = now(),
): Lookup {
  const visible = (row.status === "ok" && !row.isPrivate) || seen === "allowed";
  const stale =
    (!!row.reportAt && currentAt(row) < at - REPORT_FOR) ||
    (!!row.reportKey && row.reportLines === false);
  return {
    id: row.id,
    owner: row.owner,
    name: row.name,
    status: visible
      ? (row.status as Lookup["status"])
      : seen === "not_connected"
        ? "private"
        : "not_found",
    facts: visible && row.facts ? (JSON.parse(row.facts) as Lookup["facts"]) : null,
    report:
      visible && row.reportKey
        ? {
            at: row.reportAt ?? 0,
            bytes: row.reportBytes ?? 0,
            lines: row.reportLines ?? true,
            commits: row.reportStats?.commits ?? null,
          }
        : null,
    build:
      visible && build
        ? {
            id: build.id,
            state: build.state as NonNullable<Lookup["build"]>["state"],
            step: (build.step as NonNullable<Lookup["build"]>["step"]) ?? null,
            reason: (build.reason as NonNullable<Lookup["build"]>["reason"]) ?? null,
            requestedAt: build.requestedAt,
          }
        : null,
    stale,
    canBuild: visible && (!row.reportKey || stale) && !busy(build, at),
    access: seen,
  };
}

const STORED_FOR = 3600;
const STORED_KEPT = 10_000;
const stored = new Map<string, number>();

/** The row with a Report the storage still holds: a Report written before the Builder kept its meta on the row is looked for in storage, and when its objects are gone (deleted, or never copied to a new bucket) its pointer is cleared, so the repository reads as never built and its next Build starts. */
export async function withStoredReport(deps: Pick<Deps, "db" | "storage">, row: Row): Promise<Row> {
  const key = row.reportKey;
  if (!key || row.reportMeta) return row;
  if ((stored.get(key) ?? 0) > now() - STORED_FOR) return row;
  if (await readIndex(deps.storage, key)) {
    if (stored.size >= STORED_KEPT) stored.clear();
    stored.set(key, now());
    return row;
  }
  const gone = { reportKey: null, reportAt: null, reportBytes: null, reportLines: null };
  const [cleared] = await deps.db
    .update(repositories)
    .set(gone)
    .where(and(eq(repositories.id, row.id), eq(repositories.reportKey, key)))
    .returning();
  return cleared ?? { ...row, ...gone };
}

/** A repository's row and what the viewer may know of it. Someone signed out is refused in the same words whatever they name, before a row is read or GitHub is asked. */
export async function resolve(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
): Promise<{ row: Row; access: Lookup["access"] }> {
  if (!(await viewer.session())) throw new SiteError(401, SIGN_IN_WORDS);
  const found = await known(deps, owner, name, viewer.address, viewer);
  if (!found)
    throw new SiteError(503, "GitHub could not be asked just now. Try again in a moment.");
  const row = await withStoredReport(deps, found);
  if (row.status === "ok" && !row.isPrivate && !row.installationId)
    return { row, access: "public" };
  return connected(deps, viewer, row);
}

/** What the Site knows of a repository: GitHub's facts, its Report and its last Build. */
export async function lookup(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
): Promise<Lookup> {
  const { row, access: seen } = await resolve(deps, viewer, owner, name);
  return lookupOf(row, await lastBuild(deps.db, row.id), seen);
}

/** Starts a Build when the Report is missing, a day old or read without lines, within the rate limits. */
export async function requestBuild(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
): Promise<Lookup> {
  const { row, access: seen } = await resolve(deps, viewer, owner, name);
  const state = lookupOf(row, await lastBuild(deps.db, row.id), seen);
  if (seen === "not_connected") throw new SiteError(403, FAILURE_WORDS.private);
  if (state.status === "not_found") throw new SiteError(404, FAILURE_WORDS.not_found);
  if (!state.canBuild) return state;
  const s = await viewer.session();
  if (!s) throw new SiteError(401, SIGN_IN_WORDS);
  if (!viewer.sameOrigin) throw new SiteError(403, "Not from this Site.");
  if (!(await allow(deps.db, BUILD_LIMIT, viewer.address)))
    throw new SiteError(429, "This address has asked for many Builds this hour. Try again later.");
  if ((await waitingBuilds(deps.db)) >= WAITING_MAX)
    throw new SiteError(
      503,
      "The Builder has many repositories to read just now. Try again in a few minutes.",
    );
  const queue = await deps.queue().catch(() => null);
  if (queue) {
    await queueBuild(deps.db, queue, row.id, PRIORITY.person, { userId: s.userId });
    if (deps.tokenSecret && !row.isPrivate)
      await lendToken(
        deps.db,
        deps.tokenSecret,
        row.id,
        s.userId,
        await viewer.token().catch(() => null),
      );
  } else
    await deps.db.insert(builds).values({
      id: crypto.randomUUID(),
      repoId: row.id,
      state: "failed",
      reason: "paused",
      requestedAt: now(),
      finishedAt: now(),
    });
  return lookupOf(row, await lastBuild(deps.db, row.id), seen);
}

const refreshing = new Map<string, Promise<Row | null>>();
const viewed = new Map<string, number>();
const VIEWED_EVERY = 3600;
const VIEWED_KEPT = 10_000;

function refreshed(
  deps: Deps,
  viewer: Viewer,
  id: string,
  owner: string,
  name: string,
): Promise<Row | null> {
  let asked = refreshing.get(id);
  if (!asked) {
    asked = known(deps, owner, name, undefined, viewer).finally(() => refreshing.delete(id));
    refreshing.set(id, asked);
  }
  return asked;
}

async function sawView(deps: Deps, row: Row): Promise<void> {
  if (isQuiet()) return;
  const at = now();
  if ((row.viewedAt ?? 0) >= at - VIEWED_EVERY || (viewed.get(row.id) ?? 0) >= at - VIEWED_EVERY)
    return;
  if (viewed.size >= VIEWED_KEPT) viewed.clear();
  viewed.set(row.id, at);
  await aside(() =>
    deps.db.update(repositories).set({ viewedAt: at }).where(eq(repositories.id, row.id)),
  );
}

/** The row of a Report the viewer may read, or a 404 when there is none or they may not; GitHub's facts are asked again once an hour by one request while the others wait for it, unless `refresh` is false. */
export async function readable(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  refresh = true,
): Promise<Row & { reportKey: string }> {
  const id = idOf(owner, name);
  let row = await rowOf(deps.db, id);
  if (refresh && row && !row.installationId && (row.factsAt ?? 0) < now() - FACTS_FOR)
    row = (await refreshed(deps, viewer, id, owner, name)) ?? row;
  if (!row?.reportKey) throw new SiteError(404, NO_REPORT, { reason: "no_report" });
  if (row.isPrivate || row.installationId) {
    const s = await viewer.session();
    const token = s ? await viewer.token() : null;
    if (
      row.isPrivate &&
      (!s || !token || !(await canSee(deps, s.id, token, row.owner, row.name, row.githubId)))
    )
      throw new SiteError(404, NO_REPORT, { reason: "no_report" });
  } else if (row.status !== "ok") {
    throw new SiteError(404, NO_REPORT, { reason: "no_report" });
  }
  await sawView(deps, row);
  return row as Row & { reportKey: string };
}

export type ReportHead = {
  at: number;
  index: ReportIndex;
  private: boolean;
  logins: [number, string][];
  ranges: boolean;
};

/** A readable Report's meta and stats (from the repository's row, or the R2 index of a Report not built since), when it was built, and the GitHub login of each of its people the Builder found. */
export async function reportHead(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
): Promise<ReportHead> {
  const row = await readable(deps, viewer, owner, name);
  const [index, people] = await Promise.all([
    reportIndexOf(deps.storage, row),
    deps.db
      .select({ id: repoPeople.personId, login: repoPeople.login })
      .from(repoPeople)
      .where(and(eq(repoPeople.repoId, row.id), eq(repoPeople.reportKey, row.reportKey))),
  ]);
  if (!index) throw new SiteError(404, NO_REPORT, { reason: "no_report" });
  return {
    at: row.reportAt ?? 0,
    index: { ...index, meta: { ...index.meta, name: `${row.owner}/${row.name}` } },
    private: row.isPrivate,
    ranges: row.indexId !== null,
    logins: people.flatMap((p) => (p.login ? [[p.id, p.login] as [number, string]] : [])),
  };
}

const NOT_WHOLE_DAYS = "A range of dates goes from the start of one day to the end of another.";
const MANY_RANGES =
  "This address has asked for many date ranges this hour. Try one of the Report's Windows, or again later.";

const YEAR = 31_536_000;

export type SentAnswer = {
  packed: Packed | null;
  etag: string;
  cacheControl: string;
  status?: 202;
};

/** A question a Report answers, checked: a known way to ask, with whole days and the params it needs, else a 400. */
export function questionOf(key: string): ReturnType<typeof askedKey> {
  const asked = askedKey(key);
  if (!asked.path.startsWith("/api/"))
    throw new SiteError(400, "That is not a question a Report answers.", {
      reason: "unknown_answer",
    });
  if (isRange(asked.params) && !wholeDays(asked.params))
    throw new SiteError(400, NOT_WHOLE_DAYS, { reason: "bad_range" });
  checkAsked(asked.path, asked.params);
  return asked;
}

const admitting = (deps: Deps, viewer: Viewer) => async () => {
  if (!(await allow(deps.db, RANGE_LIMIT, viewer.address))) throw new SiteError(429, MANY_RANGES);
};

const fromReport =
  (deps: Deps, reportKey: string, asked: ReturnType<typeof askedKey>) => async () => {
    const found = await readEntry(
      deps.storage,
      reportKey,
      keyOf(asked.path, withoutList(asked.params)),
    );
    return found === null ? null : limited(asked.path, askOf(asked.params), found);
  };

/** One answer of a pack as JSON packed to send, asked of the engine service once per pack and question; a range of dates not asked before counts against the address's limit. Null when there is no such answer. */
function packedAnswer(
  deps: Deps,
  viewer: Viewer,
  pack: string,
  asked: ReturnType<typeof askedKey>,
): Promise<Packed | null> {
  const kept = `${pack}#${asked.key}`;
  return keptText(
    kept,
    async () => {
      if (isRange(asked.params) && !isKept(kept)) await admitting(deps, viewer)();
      return deps.engine.answerText(pack, asked.path, asked.params);
    },
    5,
    "answer",
  );
}

async function entryOf(
  deps: Deps,
  viewer: Viewer,
  row: Row & { reportKey: string },
  asked: ReturnType<typeof askedKey>,
  started: number,
): Promise<unknown> {
  if (isGatheredPath(asked.path)) {
    const got = await gatheredEntry(deps, viewer, row, `${asked.path}?`);
    if (got.kind === "gathering") return GATHERING;
    return got.kind === "answer" ? limited(asked.path, askOf(asked.params), got.value) : null;
  }
  const found = await withPack(
    deps.db,
    row.indexId,
    (pack) => packedAnswer(deps, viewer, pack, asked),
    row.reportAt,
  );
  if (found) {
    if (found.value === null) return null;
    const value = await jsonOf(found.value);
    answerTimed(asked.path, "engine", performance.now() - started);
    return value;
  }
  const kept = await keptEntry(
    `${row.reportKey}#${asked.key}`,
    fromReport(deps, row.reportKey, asked),
  );
  if (kept) answerTimed(asked.path, "report", performance.now() - started);
  return kept?.value ?? null;
}

async function pullResolved(
  deps: Deps,
  row: Row,
  asked: ReturnType<typeof askedKey>,
): Promise<ReturnType<typeof askedKey> | null> {
  const params = await pullAsked(hostedIn(deps.db, row), asked.path, asked.params);
  if (params === null) return null;
  return params === asked.params
    ? asked
    : { path: asked.path, params, key: keyOf(asked.path, params) };
}

export const VITALS_PATH = "/api/vitals";

/** Vitals with GitHub's word on whether the repository is archived, which its history cannot tell. */
export const withArchived = (facts: Lookup["facts"], vitals: unknown): unknown =>
  vitals && facts?.archived ? { ...vitals, status: "archived" } : vitals;

async function joinedEntry(
  deps: Deps,
  viewer: Viewer,
  row: Row & { reportKey: string },
  asked: ReturnType<typeof askedKey>,
  started: number,
): Promise<unknown> {
  const vitals = async () =>
    withArchived(
      row.facts ? (JSON.parse(row.facts) as Lookup["facts"]) : null,
      await entryOf(deps, viewer, row, questionOf(VITALS_PATH), started),
    );
  if (asked.path === DIGEST_PATH)
    return digestOf(deps.db, row, asked.params, (key) =>
      key === VITALS_PATH ? vitals() : entryOf(deps, viewer, row, questionOf(key), started),
    );
  if (asked.path === AGES_PATH) {
    const counted = await linesByYear(deps.db, row.id);
    if (counted) return counted;
  }
  if (asked.path === VITALS_PATH) return vitals();
  const resolved = await pullResolved(deps, row, asked);
  if (!resolved) return null;
  const value = await entryOf(deps, viewer, row, resolved, started);
  if (asked.path === PLACES_PATH)
    return withPlaces(deps, viewer, value, (key) =>
      entryOf(deps, viewer, row, questionOf(key), started),
    );
  return withGitHub(hostedIn(deps.db, row), asked.path, asked.params, value);
}

const joined = (path: string) =>
  [PLACES_PATH, DIGEST_PATH, AGES_PATH, VITALS_PATH, ...JOINED_PATHS].includes(path);

/** One answer of a Report the viewer may read: from the engine service, which answers from its Stored Index's pack, else read from the stored Report of a repository not built since; a range of dates only as whole days and within the address's limit. Release answers have GitHub's releases and pull requests joined in. With `refresh` false, GitHub's facts are not asked again. */
export async function reportEntry(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  key: string,
  refresh = true,
): Promise<unknown> {
  const started = performance.now();
  const row = await readable(deps, viewer, owner, name, refresh);
  const owned = await withOwnersFile(deps, viewer, row, questionOf(key));
  if (owned === "gathering") return GATHERING;
  if (owned === null) return null;
  const asked = owned;
  if (joined(asked.path)) return joinedEntry(deps, viewer, row, asked, started);
  return entryOf(deps, viewer, row, asked, started);
}

const matches = (seen: string | null | undefined, etag: string) =>
  !!seen && seen.split(",").some((t) => t.trim().replace(/^W\//, "") === etag);

/** One answer of a Report the viewer may read as JSON packed to send, with its ETag and how long a browser may keep it: for good when `at` names the Report it is of. No body when `seen` is its ETag already. */
export async function reportAnswer(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  key: string,
  at: number | null,
  seen?: string | null,
): Promise<SentAnswer> {
  const started = performance.now();
  const row = await readable(deps, viewer, owner, name);
  const owned = await withOwnersFile(deps, viewer, row, questionOf(key));
  if (owned === null) throw new SiteError(404, NOT_IN_REPORT);
  if (owned === "gathering")
    return {
      packed: await packed(packText(JSON.stringify(GATHERING))),
      etag: `"${sha256(`gathering\n${key}`).slice(0, 32)}"`,
      cacheControl: "no-store",
      status: 202,
    };
  const asked = owned;
  const pinned = at !== null && at === row.reportAt;
  const cacheControl = row.isPrivate
    ? "private, max-age=60"
    : pinned
      ? `public, max-age=${YEAR}, immutable`
      : "public, max-age=60";
  const tagOf = (version: string) => `"${sha256(`${version}\n${asked.key}`).slice(0, 32)}"`;
  if (joined(asked.path)) {
    const value = await joinedEntry(deps, viewer, row, asked, started);
    if (value === null)
      throw new SiteError(404, NOT_IN_REPORT, { reason: missingReason(asked.path) });
    const text = JSON.stringify(value);
    const etag = tagOf(sha256(text));
    const joinedControl = row.isPrivate ? "private, max-age=60" : "public, max-age=60";
    if (matches(seen, etag)) return { packed: null, etag, cacheControl: joinedControl };
    return { packed: await packed(packText(text)), etag, cacheControl: joinedControl };
  }
  if (isGatheredPath(asked.path)) {
    const got = await gatheredEntry(deps, viewer, row, `${asked.path}?`);
    if (got.kind === "gathering")
      return {
        packed: await packed(packText(JSON.stringify(GATHERING))),
        etag: tagOf("gathering"),
        cacheControl: "no-store",
        status: 202,
      };
    if (got.kind === "none" || got.value === null)
      throw new SiteError(404, NOT_IN_REPORT, { reason: missingReason(asked.path) });
    const etag = tagOf(got.version);
    const gatheredControl = row.isPrivate ? "private, max-age=300" : "public, max-age=300";
    if (matches(seen, etag)) return { packed: null, etag, cacheControl: gatheredControl };
    return {
      packed: await packed(
        packText(JSON.stringify(limited(asked.path, askOf(asked.params), got.value))),
      ),
      etag,
      cacheControl: gatheredControl,
    };
  }
  const found = await withPack(
    deps.db,
    row.indexId,
    async (pack) => {
      const etag = tagOf(pack);
      if (matches(seen, etag)) return { packed: null, etag, from: "unchanged" as const };
      const made = await packedAnswer(deps, viewer, pack, asked);
      if (!made) throw new SiteError(404, NOT_IN_REPORT, { reason: missingReason(asked.path) });
      return { packed: made, etag, from: "engine" as const };
    },
    row.reportAt,
  );
  if (found) {
    const { from, ...sent } = found.value;
    answerTimed(asked.path, from, performance.now() - started);
    return { ...sent, cacheControl };
  }
  const etag = tagOf(row.reportKey);
  if (matches(seen, etag)) return { packed: null, etag, cacheControl };
  const kept = await keptEntry(
    `${row.reportKey}#${asked.key}`,
    fromReport(deps, row.reportKey, asked),
    true,
  );
  if (!kept) throw new SiteError(404, NOT_IN_REPORT, { reason: missingReason(asked.path) });
  const sent = { packed: await packedOf(kept), etag, cacheControl };
  answerTimed(asked.path, "report", performance.now() - started);
  return sent;
}
