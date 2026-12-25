import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import {
  GIT_FORMAT,
  OTHER_TAGS,
  openBranchesOf,
  tagFamilyOf,
  type GitBranchDetail,
  type GitBranches,
  type GitBranchInsight,
  type GitCommitSets,
  type GitConflict,
  type GitHolder,
} from "@commitscape/data";
import type { Db } from "./db/client";
import { recordBuildEvents, tagEvents } from "./events";
import { gitCommitSetsKey, readGitJson } from "./git-data";
import { scoped } from "./ledger";
import { PULLS_VERSION } from "./pulls";
import {
  indexPeople,
  indexPersons,
  pullRequests,
  repoBlobs,
  repoBranchDetails,
  repoBranches,
  repoGit,
  repoTags,
  repositories,
} from "./db/schema";
import type { Storage } from "./storage";

export type KeptBlob = { lines: number; binary: boolean };

const CHUNK = 1000;

async function chunked<T>(rows: T[], insert: (part: T[]) => Promise<unknown>): Promise<void> {
  for (let i = 0; i < rows.length; i += CHUNK) await insert(rows.slice(i, i + CHUNK));
}

/** Replaces a repository's branches, tags and the details of its unmerged branches with what its Build just read, and writes each new version tag to the repository's feed. */
export async function writeBranches(
  db: Db,
  repoId: string,
  found: GitBranches,
  details: Map<number, GitBranchDetail>,
): Promise<void> {
  const events = await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const before = await t
      .select({ name: repoTags.name })
      .from(repoTags)
      .where(eq(repoTags.repoId, repoId));
    await t.delete(repoBranches).where(eq(repoBranches.repoId, repoId));
    await t.delete(repoBranchDetails).where(eq(repoBranchDetails.repoId, repoId));
    await t.delete(repoTags).where(eq(repoTags.repoId, repoId));
    await chunked(
      found.branches.map((b, position) => ({ repoId, position, ...b })),
      (part) => t.insert(repoBranches).values(part),
    );
    await chunked(
      [...details].map(([position, d]) => ({
        repoId,
        position,
        against: d.against,
        commits: d.commits,
        commitsTotal: d.commitsTotal,
        files: d.files,
        filesTotal: d.filesTotal,
        added: d.added,
        removed: d.removed,
      })),
      (part) => t.insert(repoBranchDetails).values(part),
    );
    await chunked(
      found.tags.map((tag, position) => ({ repoId, position, ...tag })),
      (part) => t.insert(repoTags).values(part),
    );
    return tagEvents(
      before.map((b) => b.name),
      found.tags,
    );
  });
  await recordBuildEvents(db, repoId, events);
}

export type BranchPerson = { login: string | null; bot: boolean; name?: string };

const BOT_NAME = /\[bot\]$|^dependabot|^renovate|^github-actions|^greenkeeper|^snyk-bot/i;

/** Whether a branch's tip was made by a bot, by its author's name or login. */
export const isBotAuthor = (name: string, login: string | null): boolean =>
  BOT_NAME.test(name) || (login ?? "").endsWith("[bot]");

/** Who each author name in a repository's live Stored Index is, by the name in lower case: their GitHub login (the one of the person with most commits when names are shared), the one name the Index knows them by, and whether they are a bot. */
export async function branchPeople(db: Db, repoId: string): Promise<Map<string, BranchPerson>> {
  const [repo] = await db
    .select({ si: repositories.indexId })
    .from(repositories)
    .where(eq(repositories.id, repoId));
  if (!repo?.si) return new Map();
  const rows = await db
    .selectDistinctOn([sql`lower(${indexPeople.name})`], {
      name: sql<string>`lower(${indexPeople.name})`,
      login: indexPeople.login,
      bot: indexPeople.bot,
      person: indexPeople.personName,
    })
    .from(indexPeople)
    .leftJoin(
      indexPersons,
      and(eq(indexPersons.si, indexPeople.si), eq(indexPersons.person, indexPeople.person)),
    )
    .where(eq(indexPeople.si, repo.si))
    .orderBy(
      sql`lower(${indexPeople.name})`,
      sql`${indexPeople.login} is null`,
      sql`${indexPersons.commits} desc nulls last`,
    );
  return new Map(
    rows.map((r) => [
      r.name,
      { login: r.login, bot: r.bot, ...(r.person ? { name: r.person } : {}) },
    ]),
  );
}

const folded = (name: string) =>
  name.normalize("NFKD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim().toLowerCase();

function onePerPerson<B extends { author: string; login: string | null }>(branches: B[]): B[] {
  const logins = new Map<string, Set<string>>();
  for (const b of branches)
    if (b.login) {
      const found = logins.get(folded(b.author)) ?? new Set<string>();
      logins.set(folded(b.author), found.add(b.login.toLowerCase()));
    }
  const names = new Map<string, string>();
  return branches.map((b) => {
    const known = logins.get(folded(b.author));
    const login = b.login ?? (known?.size === 1 ? ([...known][0] ?? null) : null);
    const who = login?.toLowerCase() ?? ` ${folded(b.author)}`;
    const author = names.get(who) ?? b.author;
    names.set(who, author);
    return { ...b, author, login };
  });
}

/** Branches with their tips' logins filled in from the Stored Index's people where the email did not name one, bots marked, and each person under one name and login however they wrote their name. */
export function withPeople<B extends { author: string; login: string | null; bot?: boolean }>(
  branches: B[],
  people: ReadonlyMap<string, BranchPerson>,
): B[] {
  return onePerPerson(
    branches.map((b) => {
      const p = people.get(b.author.toLowerCase());
      const login = b.login ?? p?.login ?? null;
      const bot = (p?.bot ?? false) || isBotAuthor(b.author, login);
      return { ...b, author: p?.name ?? b.author, login, bot };
    }),
  );
}

/** How many commits on the Mainline touched each file at HEAD in a repository's live Stored Index, by path, Merge Commits left out; every commit counts when no Mainline is known. */
export async function headChurn(db: Db, repoId: string): Promise<Map<string, number>> {
  const [repo] = await db
    .select({ si: repositories.indexId })
    .from(repositories)
    .where(eq(repositories.id, repoId));
  if (!repo?.si) return new Map();
  const result = await db.execute(sql`
    SELECT f.path, count(*)::int AS n
    FROM index_commits c CROSS JOIN LATERAL unnest(c.files) AS u(file)
    JOIN index_files f ON f.si = c.si AND f.file = u.file
    WHERE c.si = ${repo.si} AND f.alive AND (c.flags & 1) = 0
      AND ((c.flags & 8) = 8 OR NOT EXISTS (SELECT 1 FROM index_commits m WHERE m.si = ${repo.si} AND (m.flags & 8) = 8))
    GROUP BY f.path`);
  const rows = (result as unknown as { rows?: { path: string; n: number }[] }).rows ?? [];
  return new Map(rows.map((r) => [r.path, Number(r.n)]));
}

type BranchRow = typeof repoBranches.$inferSelect;

async function withPulls(db: Db, repoId: string, root: string, rows: BranchRow[]) {
  const owner = (repoId.split("/")[0] ?? "").toLowerCase();
  const pulls = await db
    .select({
      head: pullRequests.headRef,
      number: pullRequests.number,
      state: pullRequests.state,
      title: pullRequests.title,
      mergedAt: pullRequests.mergedAt,
      updatedAt: pullRequests.updatedAt,
      headOwner: pullRequests.headOwner,
      fork: pullRequests.fromFork,
      draft: pullRequests.draft,
    })
    .from(pullRequests)
    .where(
      and(
        eq(pullRequests.repoId, repoId),
        inArray(
          pullRequests.headRef,
          rows.map((b) => b.name),
        ),
        sql`(${pullRequests.headOwner} = ${owner} OR (${pullRequests.headOwner} IS NULL AND ${pullRequests.fromFork} IS NOT TRUE))`,
      ),
    );
  const rank = (p: (typeof pulls)[number]) =>
    (p.headOwner === owner ? 2 : 0) + (p.state === "OPEN" ? 1 : 0);
  const pullOf = new Map<string, (typeof pulls)[number]>();
  for (const p of pulls) {
    if (!p.head) continue;
    const had = pullOf.get(p.head);
    if (!had || rank(p) > rank(had) || (rank(p) === rank(had) && p.updatedAt > had.updatedAt))
      pullOf.set(p.head, p);
  }
  return rows.map(({ repoId: _repoId, ...b }) => {
    const p = b.name === root ? undefined : pullOf.get(b.name);
    const pull = p
      ? {
          number: p.number,
          state: p.state,
          title: p.title,
          mergedAt: p.mergedAt,
          updatedAt: p.updatedAt,
          draft: p.draft,
        }
      : null;
    const tookIt = pull?.state === "MERGED" && pull.mergedAt !== null && b.at <= pull.mergedAt;
    return {
      ...b,
      merged: b.merged || tookIt,
      squashed: b.squashed || (tookIt && b.ahead > 0 && !b.rebased),
      rebased: b.rebased && (b.merged || tookIt),
      pull,
    };
  });
}

async function pullsInto(db: Db, repoId: string, names: string[]) {
  const owner = (repoId.split("/")[0] ?? "").toLowerCase();
  const mine = eq(pullRequests.repoId, repoId);
  const [[repo], merged, open, [any]] = await Promise.all([
    db
      .select({
        readAt: repositories.pullsReadAt,
        cursor: repositories.pullsCursor,
        version: repositories.pullsVersion,
      })
      .from(repositories)
      .where(eq(repositories.id, repoId)),
    db
      .selectDistinct({ base: pullRequests.baseRef })
      .from(pullRequests)
      .where(and(mine, eq(pullRequests.state, "MERGED"), inArray(pullRequests.baseRef, names))),
    db
      .select({
        base: pullRequests.baseRef,
        head: pullRequests.headRef,
        headOwner: pullRequests.headOwner,
        fork: pullRequests.fromFork,
      })
      .from(pullRequests)
      .where(
        and(
          mine,
          eq(pullRequests.state, "OPEN"),
          or(inArray(pullRequests.baseRef, names), inArray(pullRequests.headRef, names)),
        ),
      ),
    db
      .select({ number: pullRequests.number })
      .from(pullRequests)
      .where(and(mine, eq(pullRequests.state, "MERGED")))
      .limit(1),
  ]);
  return {
    read: !!repo && repo.readAt !== null && repo.cursor === null && repo.version >= PULLS_VERSION,
    merged: new Set(merged.map((p) => p.base)),
    open: new Set(
      open.flatMap((p) => [p.base, p.fork !== true || p.headOwner === owner ? p.head : null]),
    ),
    any: !!any,
  };
}

/** A repository's branches and tags as the Branches screen reads them, each marked when pull requests keep it from being deleted, or null when its Builds have read none. With `storage`, the commits the branches share are counted once. */
export async function readBranches(
  db: Db,
  repoId: string,
  storage?: Storage,
): Promise<GitBranches | null> {
  const [git] = await db.select().from(repoGit).where(eq(repoGit.repoId, repoId));
  if (!git) return null;
  const [rows, tags, kept] = await Promise.all([
    db
      .select()
      .from(repoBranches)
      .where(eq(repoBranches.repoId, repoId))
      .orderBy(asc(repoBranches.position)),
    db.select().from(repoTags).where(eq(repoTags.repoId, repoId)).orderBy(asc(repoTags.position)),
    db
      .select({
        position: repoBranchDetails.position,
        ticks: sql<
          number[]
        >`(SELECT coalesce(jsonb_agg(c->'at' ORDER BY (c->>'at')::bigint), '[]'::jsonb) FROM jsonb_array_elements(${repoBranchDetails.commits}) AS c)`,
      })
      .from(repoBranchDetails)
      .where(eq(repoBranchDetails.repoId, repoId)),
  ]);
  if (rows.length === 0) return null;
  const [branches, since, into, commitSets] = await Promise.all([
    withPulls(db, repoId, git.branch, rows),
    tagsSince(db, repoId, tags),
    pullsInto(
      db,
      repoId,
      rows.map((b) => b.name),
    ),
    storage
      ? readGitJson<GitCommitSets>(storage, gitCommitSetsKey(git.prefix, git.builtAt)).catch(
          () => null,
        )
      : null,
  ]);
  const ticksOf = new Map(kept.map((k) => [k.position, k.ticks]));
  return {
    v: GIT_FORMAT,
    builtAt: git.builtAt,
    default: git.branch,
    head: git.head,
    total: git.branchesTotal,
    inferred: git.inferred,
    branches: branches.map(({ position, ...b }) => {
      const ticks = ticksOf.get(position);
      return {
        ...b,
        ...(ticks && ticks.length > 0 ? { ticks } : {}),
        ...(into.open.has(b.name) ? { openPull: true } : {}),
        ...(into.merged.has(b.name) ? { pulledInto: true } : {}),
      };
    }),
    ...(into.read ? { pullsRead: true } : {}),
    ...(into.any ? { everPulled: true } : {}),
    ...(commitSets ? { commitSets } : {}),
    tags: tags.map((t) => {
      const n = since.get(t.sha);
      return { name: t.name, sha: t.sha, at: t.at, ...(n === undefined ? {} : { since: n }) };
    }),
    tagsTotal: git.tagsTotal,
  };
}

/** How many branches of a repository are open, as the Branches screen counts them: other than the default branch, not merged, and not a bot's. */
export async function readOpenBranches(db: Db, repoId: string): Promise<number> {
  const [git] = await db
    .select({ branch: repoGit.branch })
    .from(repoGit)
    .where(eq(repoGit.repoId, repoId));
  if (!git) return 0;
  const rows = await db.select().from(repoBranches).where(eq(repoBranches.repoId, repoId));
  if (rows.length === 0) return 0;
  return openBranchesOf({
    branches: await withPulls(db, repoId, git.branch, rows),
    default: git.branch,
  });
}

async function tagsSince(
  db: Db,
  repoId: string,
  tags: { name: string; sha: string }[],
): Promise<Map<string, number>> {
  const [repo] = await db
    .select({ si: repositories.indexId })
    .from(repositories)
    .where(eq(repositories.id, repoId));
  const newest = new Map<string, string>();
  for (const t of tags) {
    const { key } = tagFamilyOf(t.name);
    if (key !== OTHER_TAGS && !newest.has(key)) newest.set(key, t.sha);
  }
  if (!repo?.si || newest.size === 0) return new Map();
  const shas = [...new Set(newest.values())];
  const own = scoped(db, [repoId], [repo.si]);
  const tagged = rowsOf<{ sha: string; arrival: number | string }>(
    await own.execute(
      sql`SELECT encode(sha, 'hex') AS sha, arrival FROM index_commits WHERE si = ${repo.si} AND (flags & 8) = 8 AND arrival IS NOT NULL AND sha = ANY (SELECT decode(x, 'hex') FROM unnest(${sql.param(shas)}::text[]) AS x)`,
    ),
  ).map((r) => ({ sha: r.sha, at: Number(r.arrival) }));
  if (tagged.length === 0) return new Map();
  const ats = [...new Set(tagged.map((t) => t.at))].sort((a, b) => a - b);
  const landed = rowsOf<{ passed: number; commits: number }>(
    await own.execute(
      sql`SELECT width_bucket(arrival, ${sql.param(ats.map((at) => at + 1))}::bigint[]) AS passed, count(*)::int AS commits FROM index_commits WHERE si = ${repo.si} AND (flags & 9) = 8 AND arrival > ${ats[0]} GROUP BY 1`,
    ),
  );
  return new Map(
    tagged.map((t) => [
      t.sha,
      landed.reduce((n, l) => n + (l.passed > ats.indexOf(t.at) ? l.commits : 0), 0),
    ]),
  );
}

const rowsOf = <T>(result: unknown): T[] => (result as { rows?: T[] } | null)?.rows ?? [];

/** The commits and files of one unmerged branch, by its place in the list, or null when they were not read. */
export async function readBranchDetail(
  db: Db,
  repoId: string,
  position: number,
): Promise<GitBranchDetail | null> {
  const [[d], [b]] = await Promise.all([
    db
      .select()
      .from(repoBranchDetails)
      .where(and(eq(repoBranchDetails.repoId, repoId), eq(repoBranchDetails.position, position))),
    db
      .select({ name: repoBranches.name })
      .from(repoBranches)
      .where(and(eq(repoBranches.repoId, repoId), eq(repoBranches.position, position))),
  ]);
  if (!d || !b) return null;
  return {
    v: GIT_FORMAT,
    name: b.name,
    against: d.against,
    commits: d.commits,
    commitsTotal: d.commitsTotal,
    files: d.files,
    filesTotal: d.filesTotal,
    added: d.added,
    removed: d.removed,
  };
}

const HOLDERS_KEPT = 6;
const CONFLICTS_KEPT = 30;
const MAINTAINER_COMMITS = 3;
const MAINTAINER_DAYS = 90;
const MAINLINE_COMMITS = "(c.flags & 13) = 8";
const DAY = 86_400;

/** What the branch at a position changes against the default branch, and who holds what it touches; null when it was not kept. */
export async function readBranchInsight(
  db: Db,
  repoId: string,
  position: number,
): Promise<GitBranchInsight | null> {
  return (await readBranchInsights(db, repoId, [position])).get(position) ?? null;
}

type NamedFile = { file: number; path: string; alive: boolean };
type Touching = { person: number; files: number[]; n: number; last: number | string };
type Meeting = {
  position: number;
  file: number | null;
  commits: number;
  meeting: number;
  last: number | string;
  signature: number;
};

/** `readBranchInsight` of many branches, asked of the database together: each position kept is in the map, with null for one not kept. */
export async function readBranchInsights(
  db: Db,
  repoId: string,
  positions: readonly number[],
): Promise<Map<number, GitBranchInsight | null>> {
  const found = new Map<number, GitBranchInsight | null>(positions.map((p) => [p, null]));
  if (found.size === 0) return found;
  const wanted = [...found.keys()];
  const [[repo], details, branches, [git]] = await Promise.all([
    db.select({ si: repositories.indexId }).from(repositories).where(eq(repositories.id, repoId)),
    db
      .select({ position: repoBranchDetails.position, files: repoBranchDetails.files })
      .from(repoBranchDetails)
      .where(
        and(eq(repoBranchDetails.repoId, repoId), inArray(repoBranchDetails.position, wanted)),
      ),
    db
      .select({
        position: repoBranches.position,
        name: repoBranches.name,
        baseAt: repoBranches.baseAt,
      })
      .from(repoBranches)
      .where(and(eq(repoBranches.repoId, repoId), inArray(repoBranches.position, wanted))),
    db.select({ builtAt: repoGit.builtAt }).from(repoGit).where(eq(repoGit.repoId, repoId)),
  ]);
  if (!repo?.si || !git) return found;
  const si = repo.si;
  const own = scoped(db, [repoId], [si]);
  const branchAt = new Map(branches.map((b) => [b.position, b]));
  const kept = details.flatMap((d) => {
    const b = branchAt.get(d.position);
    return b
      ? [
          {
            position: d.position,
            name: b.name,
            baseAt: b.baseAt,
            paths: d.files.map((f) => f.path),
          },
        ]
      : [];
  });
  if (kept.length === 0) return found;
  const everyPath = [...new Set(kept.flatMap((k) => k.paths))];
  const named = rowsOf<NamedFile>(
    await own.execute(sql`
      SELECT file, path, alive FROM (
        SELECT file, path, alive FROM index_files WHERE si = ${si} AND path = ANY (${sql.param(everyPath)}::text[])
        UNION
        SELECT file, path, false AS alive FROM index_file_paths WHERE si = ${si} AND path = ANY (${sql.param(everyPath)}::text[])
      ) n ORDER BY alive DESC, path, file`),
  );
  const shaped = kept.map((k) => {
    const paths = new Set(k.paths);
    const mine = named.filter((n) => paths.has(n.path));
    const pathOf = new Map<number, string>();
    for (const n of mine) if (!pathOf.has(n.file)) pathOf.set(n.file, n.path);
    const base: GitBranchInsight = {
      v: GIT_FORMAT,
      name: k.name,
      forkedAt: k.baseAt,
      touched: k.paths.length,
      known: pathOf.size,
      atHead: [...new Set(mine.filter((n) => n.alive).map((n) => n.path))],
      landed: 0,
      holders: [],
      conflicts: [],
      conflictCommits: 0,
    };
    found.set(k.position, base);
    return { ...k, pathOf, files: [...pathOf.keys()], base };
  });
  const changed = shaped.filter((k) => k.files.length > 0);
  if (changed.length === 0) return found;
  const list = sql.param([...new Set(changed.flatMap((k) => k.files))]);
  const recent = git.builtAt - MAINTAINER_DAYS * DAY;
  const based = changed.filter((k) => k.baseAt > 0);
  const oldest = Math.min(...based.map((k) => k.baseAt));
  const pairs = based.flatMap((k) =>
    k.files.map((file) => ({ position: k.position, baseAt: k.baseAt, file })),
  );
  const [touching, active, landedRows, meetingRows] = await Promise.all([
    own.execute(sql`
      WITH hit AS (
        SELECT c.at, p.person, array_agg(u.file) AS files
        FROM index_commits c CROSS JOIN LATERAL unnest(c.files) AS u(file)
        JOIN index_people p ON p.si = c.si AND p.signature = c.signature
        WHERE c.si = ${si} AND ${sql.raw(MAINLINE_COMMITS)} AND c.files && ${list}::int[] AND u.file = ANY (${list}::int[]) AND p.person IS NOT NULL
        GROUP BY c.sha, c.at, p.person)
      SELECT person, files, count(*)::int AS n, max(at) AS last FROM hit GROUP BY person, files`),
    own.execute(sql`
      SELECT p.person FROM index_commits c JOIN index_people p ON p.si = c.si AND p.signature = c.signature
      WHERE c.si = ${si} AND c.at > ${recent} AND c.at <= ${git.builtAt} AND (c.flags & 1) = 0 AND p.person IS NOT NULL
      GROUP BY p.person HAVING count(*) >= ${MAINTAINER_COMMITS}`),
    based.length
      ? own.execute(
          sql`SELECT c.arrival, count(*)::int AS n FROM index_commits c WHERE c.si = ${si} AND (c.flags & 9) = 8 AND c.arrival > ${oldest} GROUP BY c.arrival`,
        )
      : Promise.resolve(null),
    pairs.length
      ? own.execute(sql`
          WITH b(position, base_at, file) AS (SELECT * FROM unnest(${sql.param(pairs.map((x) => x.position))}::int[], ${sql.param(pairs.map((x) => x.baseAt))}::bigint[], ${sql.param(pairs.map((x) => x.file))}::int[]))
          SELECT b.position, u.file, count(*)::int AS commits, count(DISTINCT c.sha)::int AS meeting, max(c.arrival) AS last, (array_agg(c.signature ORDER BY c.arrival DESC))[1] AS signature
          FROM index_commits c CROSS JOIN LATERAL unnest(c.files) AS u(file) JOIN b ON b.file = u.file AND c.arrival > b.base_at
          WHERE c.si = ${si} AND (c.flags & 9) = 8 AND c.arrival > ${oldest} AND c.files && ${list}::int[]
          GROUP BY GROUPING SETS ((b.position, u.file), (b.position))`)
      : Promise.resolve(null),
  ]);
  const groups = rowsOf<Touching>(touching).sort((x, y) => x.person - y.person);
  const persons = [...new Set(groups.map((g) => g.person))];
  const whose = persons.length
    ? await own.execute(sql`
      SELECT person, max(coalesce(person_name, name)) AS name, max(login) AS login, bool_or(bot) AS bot
      FROM index_people WHERE si = ${si} AND person = ANY (${sql.param(persons)}::int[]) GROUP BY person`)
    : null;
  const people = new Map(
    rowsOf<{ person: number; name: string; login: string | null; bot: boolean }>(whose).map((r) => [
      r.person,
      r,
    ]),
  );
  const maintainers = new Set(rowsOf<{ person: number }>(active).map((r) => r.person));
  const arrivals = rowsOf<{ arrival: number | string; n: number }>(landedRows);
  const meetings = rowsOf<Meeting>(meetingRows);
  const conflicting = changed.map((k) =>
    meetings
      .filter((r) => r.position === k.position && r.file !== null)
      .sort(
        (x, y) =>
          y.commits - x.commits || Number(y.last) - Number(x.last) || (x.file ?? 0) - (y.file ?? 0),
      )
      .slice(0, CONFLICTS_KEPT),
  );
  const signatures = [...new Set(conflicting.flat().map((r) => r.signature))];
  const who = signatures.length
    ? await own.execute(
        sql`SELECT signature, coalesce(person_name, name) AS name, login FROM index_people WHERE si = ${si} AND signature = ANY (${sql.param(signatures)}::int[])`,
      )
    : null;
  const signer = new Map(
    rowsOf<{ signature: number; name: string; login: string | null }>(who).map((x) => [
      x.signature,
      x,
    ]),
  );
  for (const [at, k] of changed.entries()) {
    const mine = new Set(k.files);
    const perFile = new Map<number, Map<number, number>>();
    const perPerson = new Map<number, { n: number; last: number }>();
    for (const g of groups) {
      let touches = false;
      for (const file of g.files) {
        if (!mine.has(file)) continue;
        touches = true;
        const byPerson = perFile.get(file) ?? new Map<number, number>();
        byPerson.set(g.person, (byPerson.get(g.person) ?? 0) + g.n);
        perFile.set(file, byPerson);
      }
      if (!touches) continue;
      const had = perPerson.get(g.person) ?? { n: 0, last: 0 };
      perPerson.set(g.person, { n: had.n + g.n, last: Math.max(had.last, Number(g.last)) });
    }
    const held = new Map<number, number>();
    for (const byPerson of perFile.values()) {
      let top: { person: number; n: number } | null = null;
      for (const [person, n] of byPerson) {
        if (people.get(person)?.bot !== false) continue;
        if (!top || n > top.n) top = { person, n };
      }
      if (top) held.set(top.person, (held.get(top.person) ?? 0) + 1);
    }
    const holders: GitHolder[] = [...perPerson]
      .flatMap(([person, r]) => {
        const who = people.get(person);
        return who && !who.bot
          ? [
              {
                name: who.name,
                login: who.login,
                files: held.get(person) ?? 0,
                commits: r.n,
                last: r.last,
                maintainer: maintainers.has(person),
              },
            ]
          : [];
      })
      .sort((x, y) => y.files - x.files || y.commits - x.commits || y.last - x.last)
      .slice(0, HOLDERS_KEPT);
    const conflicts: GitConflict[] = (conflicting[at] ?? []).map((r) => {
      const by = signer.get(r.signature);
      return {
        path: k.pathOf.get(r.file ?? 0) ?? "",
        commits: r.commits,
        last: Number(r.last),
        name: by?.name ?? null,
        login: by?.login ?? null,
      };
    });
    found.set(k.position, {
      ...k.base,
      landed:
        k.baseAt > 0
          ? arrivals.reduce((n, a) => (Number(a.arrival) > k.baseAt ? n + a.n : n), 0)
          : 0,
      holders,
      conflicts,
      conflictCommits:
        meetings.find((r) => r.position === k.position && r.file === null)?.meeting ?? 0,
    });
  }
  return found;
}

/** The blobs of a repository's files whose text is kept, or that were found to be binary, by blob id. */
export async function readBlobs(db: Db, repoId: string): Promise<Map<string, KeptBlob>> {
  const rows = await db.select().from(repoBlobs).where(eq(repoBlobs.repoId, repoId));
  return new Map(rows.map((r) => [r.sha, { lines: r.lines, binary: r.binary }]));
}

/** Replaces the record of a repository's kept blobs. */
export async function writeBlobs(
  db: Db,
  repoId: string,
  blobs: Map<string, KeptBlob>,
): Promise<void> {
  await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    await t.delete(repoBlobs).where(eq(repoBlobs.repoId, repoId));
    await chunked(
      [...blobs].map(([sha, b]) => ({ repoId, sha, lines: b.lines, binary: b.binary })),
      (part) => t.insert(repoBlobs).values(part),
    );
  });
}
