import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  ASKED_FIELDS,
  askedOf,
  CHECK_CONTEXTS,
  CHECK_TIMES,
  checkCountsOf,
  checkSecondsOf,
  decisionOf,
  foldersOf,
  foldReview,
  installationToken,
  labelsOf,
  lentToken,
  noteSeenClosed,
  now,
  PULLS_VERSION,
  reviewStateOf,
  schema,
  type AskedOf,
  type CheckContexts,
  type CheckTimes,
  type Db,
  type GitHubApp,
  type ReviewerRow,
} from "@commitscape/server";
import { GitHubError, graphql, limited, passing, type GitHubApi } from "./github";

const { pullCloses, pullRequests, pullReviews, repositories } = schema;

const PAGE = 25;
const PAGE_LEAN = 50;
const PAGE_MIN = 5;
const OPEN_AT_ONCE = 20;
const OPEN_READ = 300;
const TRIES = 6;
const RETRY_MS = 2000;
const GAP_MS = 150;
const SPARE = 250;
const FULL_DAYS = 400;
const LIMIT_WAITS = [60, 120, 300, 600, 900];
const INLINE_SECONDS = 60;
const MARK_SKEW_SECONDS = 60;
const TIMED_OUT = new Set([502, 504]);
const DONE = "-";

type Who = { __typename?: string; login: string } | null;
export type Node = {
  number: number;
  title: string;
  state: string;
  createdAt: string;
  mergedAt: string | null;
  closedAt?: string | null;
  updatedAt: string;
  additions: number;
  deletions: number;
  changedFiles?: number | null;
  isDraft?: boolean | null;
  headRefName: string | null;
  baseRefName?: string | null;
  isCrossRepository?: boolean | null;
  headRepositoryOwner?: { login: string } | null;
  author: Who;
  mergedBy?: Who;
  mergeCommit?: { oid: string } | null;
  labels?: { nodes: { name: string; color: string }[] } | null;
  comments?: { totalCount: number } | null;
  commits?: { totalCount: number } | null;
  reviews: { nodes: { author: Who; submittedAt: string | null; state?: string | null }[] };
  closingIssuesReferences?: {
    nodes: {
      number: number;
      title: string;
      state: string;
      repository?: { nameWithOwner: string } | null;
    }[];
  } | null;
  head?: {
    nodes: { commit: { oid: string; statusCheckRollup?: { state: string } | null } }[];
  } | null;
  start?: { nodes: { commit: { authoredDate: string | null } }[] } | null;
  files?: { nodes: ({ path: string } | null)[] | null } | null;
};
type Page = {
  rateLimit?: { remaining: number; resetAt: string } | null;
  repository: {
    isPrivate?: boolean;
    pullRequests: {
      totalCount?: number;
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
      nodes: Node[];
    };
  } | null;
};

const FULL_FIELDS = `
        closingIssuesReferences(first: 5) { nodes { number title state repository { nameWithOwner } } }
        head: commits(last: 1) { nodes { commit { oid statusCheckRollup { state } } } }
        start: commits(first: 1) { nodes { commit { authoredDate } } }
        files(first: 30) { nodes { path } }`;

const queryOf = (
  lean: boolean,
) => `query($owner: String!, $name: String!, $after: String, $first: Int!, $states: [PullRequestState!]) {
  rateLimit { remaining resetAt }
  repository(owner: $owner, name: $name) {
    isPrivate
    pullRequests(first: $first, after: $after, states: $states, orderBy: { field: UPDATED_AT, direction: DESC }) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        number title state createdAt mergedAt closedAt updatedAt additions deletions changedFiles isDraft
        headRefName baseRefName isCrossRepository headRepositoryOwner { login }
        author { __typename login }
        mergedBy { __typename login }
        mergeCommit { oid }
        labels(first: 20) { nodes { name color } }
        comments { totalCount }
        commits { totalCount }
        reviews(first: 40) { nodes { author { __typename login } submittedAt state } }${lean ? "" : FULL_FIELDS}
      }
    }
  }
}`;

const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);

/** A login as kept: lower case, and a Bot's with GitHub's `[bot]` suffix so it is never ranked among people. */
export function loginOf(who: Who | undefined): string | null {
  if (!who) return null;
  const login = who.login.toLowerCase();
  return who.__typename === "Bot" && !login.endsWith("[bot]") ? `${login}[bot]` : login;
}

/** A pull request as its row keeps it, from one GraphQL node. */
export function pullRow(repoId: string, n: Node): typeof pullRequests.$inferInsert {
  const head = n.head?.nodes[0]?.commit;
  const started = n.start?.nodes[0]?.commit.authoredDate;
  return {
    repoId,
    number: n.number,
    author: loginOf(n.author),
    state: n.state,
    title: n.title.slice(0, 300),
    createdAt: seconds(n.createdAt),
    mergedAt: n.mergedAt ? seconds(n.mergedAt) : null,
    closedAt: n.closedAt ? seconds(n.closedAt) : null,
    updatedAt: seconds(n.updatedAt),
    additions: n.additions,
    deletions: n.deletions,
    headRef: n.headRefName ? n.headRefName.slice(0, 250) : null,
    baseRef: n.baseRefName ? n.baseRefName.slice(0, 250) : null,
    draft: n.isDraft ?? null,
    changedFiles: n.changedFiles ?? null,
    commits: n.commits?.totalCount ?? null,
    comments: n.comments?.totalCount ?? null,
    headOwner: n.headRepositoryOwner?.login.toLowerCase() ?? null,
    fromFork: n.isCrossRepository ?? null,
    labels: labelsOf(n.labels?.nodes),
    mergedBy: loginOf(n.mergedBy),
    mergeCommit: n.mergeCommit?.oid ?? null,
    headSha: head?.oid ?? null,
    checks: head?.statusCheckRollup?.state.toLowerCase() ?? null,
    firstCommitAt: started ? seconds(started) : null,
    folders: n.files ? foldersOf((n.files.nodes ?? []).flatMap((f) => (f ? [f.path] : []))) : null,
  };
}

/** The issues of the same repository each pull request says it closes, as their rows keep them. */
export function closeRows(
  repoId: string,
  nodes: Node[],
  owner: string,
  name: string,
): (typeof pullCloses.$inferInsert)[] {
  const self = `${owner}/${name}`.toLowerCase();
  return nodes.flatMap((n) =>
    (n.closingIssuesReferences?.nodes ?? [])
      .filter((i) => !i.repository || i.repository.nameWithOwner.toLowerCase() === self)
      .map((i) => ({
        repoId,
        number: n.number,
        issue: i.number,
        title: i.title.slice(0, 300),
        state: i.state.toLowerCase(),
      })),
  );
}

/** Each reviewer's reviews of the pull requests given, the author's own left out. */
export function reviewRows(repoId: string, nodes: Node[]): (typeof pullReviews.$inferInsert)[] {
  const out: (typeof pullReviews.$inferInsert)[] = [];
  for (const n of nodes) {
    const author = loginOf(n.author);
    const by = new Map<string, ReviewerRow>();
    for (const r of n.reviews.nodes) {
      const reviewer = loginOf(r.author);
      const state = reviewStateOf(r.state);
      if (!reviewer || reviewer === author || !r.submittedAt || (r.state && !state)) continue;
      by.set(reviewer, foldReview(by.get(reviewer), state, seconds(r.submittedAt)));
    }
    for (const [reviewer, r] of by) out.push({ repoId, number: n.number, reviewer, ...r });
  }
  return out;
}

const UPDATE_FROM_ANY = [
  ["author", "author"],
  ["state", "state"],
  ["title", "title"],
  ["mergedAt", "merged_at"],
  ["closedAt", "closed_at"],
  ["updatedAt", "updated_at"],
  ["additions", "additions"],
  ["deletions", "deletions"],
  ["headRef", "head_ref"],
  ["baseRef", "base_ref"],
  ["draft", "draft"],
  ["changedFiles", "changed_files"],
  ["commits", "commits"],
  ["comments", "comments"],
  ["headOwner", "head_owner"],
  ["fromFork", "from_fork"],
  ["labels", "labels"],
  ["mergedBy", "merged_by"],
  ["mergeCommit", "merge_commit"],
] as const;

const UPDATE_FROM_FULL = [
  ["headSha", "head_sha"],
  ["checks", "checks"],
  ["firstCommitAt", "first_commit_at"],
  ["folders", "folders"],
] as const;

const setOf = (columns: readonly (readonly [string, string])[]) =>
  Object.fromEntries(columns.map(([key, column]) => [key, sql.raw(`excluded.${column}`)]));

const UPDATED = setOf([...UPDATE_FROM_ANY, ...UPDATE_FROM_FULL]);
const UPDATED_LEAN = setOf(UPDATE_FROM_ANY);

async function keep(
  db: Db,
  repoId: string,
  nodes: Node[],
  after: Partial<typeof repositories.$inferInsert> | null,
  closes: (typeof pullCloses.$inferInsert)[] = [],
  lean = false,
): Promise<void> {
  await db.transaction(async (tx) => {
    if (nodes.length > 0) {
      const numbers = nodes.map((n) => n.number);
      if (!lean) {
        await tx
          .delete(pullCloses)
          .where(and(eq(pullCloses.repoId, repoId), inArray(pullCloses.number, numbers)));
        if (closes.length > 0) await tx.insert(pullCloses).values(closes).onConflictDoNothing();
      }
      await tx
        .insert(pullRequests)
        .values(nodes.map((n) => pullRow(repoId, n)))
        .onConflictDoUpdate({
          target: [pullRequests.repoId, pullRequests.number],
          set: lean ? UPDATED_LEAN : UPDATED,
        });
      await tx
        .delete(pullReviews)
        .where(and(eq(pullReviews.repoId, repoId), inArray(pullReviews.number, numbers)));
      const reviews = reviewRows(repoId, nodes);
      if (reviews.length > 0) await tx.insert(pullReviews).values(reviews);
    }
    if (after) await tx.update(repositories).set(after).where(eq(repositories.id, repoId));
  });
}

type OpenPull = AskedOf & {
  number: number;
  reviewDecision: string | null;
  head?: {
    nodes: {
      commit: {
        statusCheckRollup?: { state: string; contexts?: CheckContexts; times?: CheckTimes } | null;
      };
    }[];
  } | null;
};
type OpenPulls = { repository: Record<string, OpenPull | null> | null };

/** Reads what changes on an open pull request without marking it updated: its review decision, who is asked to review it and when, how many of its checks passed and failed, and how long they took; a few at a time, and one not read stays as it was. */
export async function keepOpen(
  db: Db,
  gh: GitHubApi,
  repoId: string,
  owner: string,
  name: string,
  deadline = Infinity,
): Promise<number> {
  const open = await db
    .select({ number: pullRequests.number })
    .from(pullRequests)
    .where(and(eq(pullRequests.repoId, repoId), eq(pullRequests.state, "OPEN")))
    .orderBy(desc(pullRequests.updatedAt))
    .limit(OPEN_READ);
  let kept = 0;
  let times = CHECK_TIMES;
  for (let i = 0; i < open.length && Date.now() < deadline; i += OPEN_AT_ONCE) {
    const part = open.slice(i, i + OPEN_AT_ONCE).map((p) => p.number);
    const query =
      () => `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${part.map((n) => `p${n}: pullRequest(number: ${n}) { ...open }`).join(" ")} } }
fragment open on PullRequest { number reviewDecision ${ASKED_FIELDS} head: commits(last: 1) { nodes { commit { statusCheckRollup { state ${CHECK_CONTEXTS} ${times} } } } } }`;
    const ask = () => graphql<OpenPulls>(gh, query(), { owner, name });
    const data = await ask()
      .catch((e: unknown) => {
        if (!(e instanceof GitHubError && TIMED_OUT.has(e.status)) || times === "") return null;
        times = "";
        return ask();
      })
      .catch(() => null);
    const found = Object.values(data?.repository ?? {}).flatMap((p) => (p ? [p] : []));
    for (const p of found) {
      const rollup = p.head?.nodes[0]?.commit.statusCheckRollup;
      const counts = checkCountsOf(rollup?.contexts);
      const ran = checkSecondsOf(rollup?.times, counts);
      await db
        .update(pullRequests)
        .set({
          reviewDecision: decisionOf(p.reviewDecision),
          ...(p.reviewRequests ? { asked: askedOf(p) } : {}),
          ...(p.head
            ? {
                checks: rollup?.state.toLowerCase() ?? null,
                checksPassed: counts?.passed ?? null,
                checksFailed: counts?.failed ?? null,
                checksTotal: counts?.total ?? null,
              }
            : {}),
          ...(ran === null ? {} : { checksSeconds: ran }),
        })
        .where(and(eq(pullRequests.repoId, repoId), eq(pullRequests.number, p.number)));
    }
    kept += found.length;
  }
  return kept;
}

export type PullsOutcome = {
  pages: number;
  pulls: number;
  done: boolean;
  seconds: number;
  whole: boolean;
  wait: number | null;
  missing: boolean;
  closed: boolean;
};

export type Pace = {
  sleep?: (ms: number) => Promise<void>;
  at?: () => number;
};

const nap = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const STATES = { open: ["OPEN"], rest: ["MERGED", "CLOSED"], all: null } as const;

export type Cursors = { open: string | null; rest: string | null };

/** The cursors a first read goes on from, kept as one text: where it stands in the open ones, then in the merged and closed ones; `-` says a part is read. A text with no part is from a read that went through all of them newest first, and is taken for where the merged and closed ones stand. */
export function cursorsOf(raw: string | null): Cursors {
  if (!raw) return { open: null, rest: null };
  const bar = raw.indexOf("|");
  if (bar < 0) return { open: null, rest: raw };
  return { open: raw.slice(0, bar) || null, rest: raw.slice(bar + 1) || null };
}

export const cursorText = (c: Cursors): string => `${c.open ?? ""}|${c.rest ?? ""}`;

/** Reads a repository's pull requests and reviews into Postgres. The first read takes the open ones first, all of them, then the merged and closed ones newest first, with fewer fields for those older than `FULL_DAYS`; every page is kept as it comes with where it stands, so a read cut short by its time limit, GitHub's limits or a failure goes on from there. Later reads take what changed since the last. When GitHub says to wait, or fails for now, it stops and says in `wait` how many seconds to leave it, and it sleeps itself only for a minute at most. A first read marks the time it began and keeps that mark when a part starts again. A repository GitHub does not give to this token stops the read as `missing`, and one that is private while its row says public stops it as `closed`, after it is noted as closed. */
export async function readPulls(
  db: Db,
  gh: GitHubApi,
  repoId: string,
  owner: string,
  name: string,
  deadline: number,
  pace: Pace = {},
): Promise<PullsOutcome> {
  const sleep = pace.sleep ?? nap;
  const clock = pace.at ?? Date.now;
  const started = Date.now();
  const [row] = await db
    .select({
      pullsAt: repositories.pullsAt,
      cursor: repositories.pullsCursor,
      mark: repositories.pullsMark,
      version: repositories.pullsVersion,
      isPrivate: repositories.isPrivate,
      githubId: repositories.githubId,
    })
    .from(repositories)
    .where(eq(repositories.id, repoId));
  const whole = (row?.version ?? 0) < PULLS_VERSION;
  const since = whole ? null : (row?.pullsAt ?? null);
  const cursors: Cursors = whole ? cursorsOf(row?.cursor ?? null) : { open: DONE, rest: null };
  const began = new Date(clock() - MARK_SKEW_SECONDS * 1000)
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z");
  let mark: string | null = whole ? (row?.cursor ? (row.mark ?? began) : began) : null;
  let newest: string | null = null;
  let missing = false;
  let closed = false;
  let pages = 0;
  let pulls = 0;
  let wait: number | null = null;
  const outcome = (done: boolean): PullsOutcome => ({
    pages,
    pulls,
    done,
    whole,
    wait,
    missing,
    closed,
    seconds: (Date.now() - started) / 1000,
  });
  let lean = false;
  let ceiling = PAGE;
  let first = PAGE;
  const askPage = async (
    phase: keyof typeof STATES,
    after: string | null,
    resumed: boolean,
  ): Promise<Page | "restart" | "stop"> => {
    let failed = 0;
    let limits = 0;
    for (;;) {
      try {
        return await graphql<Page>(gh, queryOf(lean), {
          owner,
          name,
          after,
          first,
          states: STATES[phase],
        });
      } catch (e) {
        if (resumed && e instanceof GitHubError && e.status === 422) return "restart";
        if (limited(e)) {
          const seconds = e.wait ?? LIMIT_WAITS[Math.min(limits, LIMIT_WAITS.length - 1)] ?? 900;
          limits++;
          if (
            seconds > INLINE_SECONDS ||
            limits > LIMIT_WAITS.length ||
            Date.now() + seconds * 1000 > deadline
          ) {
            wait = seconds;
            return "stop";
          }
          await sleep(seconds * 1000);
          continue;
        }
        if (!passing(e)) throw e;
        if (e instanceof GitHubError && TIMED_OUT.has(e.status) && first > PAGE_MIN) {
          first = Math.max(PAGE_MIN, Math.floor(first / 2));
          continue;
        }
        failed++;
        if (failed > TRIES) {
          wait = LIMIT_WAITS[0] ?? 60;
          return "stop";
        }
        await sleep(Math.min(RETRY_MS * 2 ** (failed - 1), 60_000));
      }
    }
  };
  const lastFull = clock() / 1000 - FULL_DAYS * 86_400;
  const phases = whole ? (["open", "rest"] as const) : (["all"] as const);
  for (const phase of phases) {
    const part = whole && phase !== "all" ? phase : null;
    if (part && cursors[part] === DONE) continue;
    let after: string | null = part ? cursors[part] : null;
    let resumed = after !== null;
    let fine = 0;
    lean = false;
    ceiling = PAGE;
    first = PAGE;
    for (;;) {
      if (Date.now() > deadline) return outcome(false);
      const data = await askPage(phase, after, resumed);
      resumed = false;
      if (data === "stop") return outcome(false);
      if (data === "restart") {
        after = null;
        if (part) cursors[part] = null;
        continue;
      }
      if (first < ceiling && ++fine % 20 === 0) first = Math.min(ceiling, first * 2);
      if (data.repository?.isPrivate === true && row?.isPrivate === false) {
        await noteSeenClosed(db, [{ name: repoId, githubId: row.githubId }]);
        closed = true;
        return outcome(false);
      }
      const list = data.repository?.pullRequests;
      if (!list) {
        missing = true;
        return outcome(false);
      }
      pages++;
      const fresh = list.nodes.filter((n) => !since || n.updatedAt > since);
      newest ??= list.nodes[0]?.updatedAt ?? null;
      const more = fresh.length === list.nodes.length && list.pageInfo.hasNextPage;
      const next = more ? list.pageInfo.endCursor : null;
      if (part) cursors[part] = more ? next : DONE;
      await keep(
        db,
        repoId,
        fresh,
        whole ? { pullsCursor: cursorText(cursors), pullsMark: mark } : null,
        lean ? [] : closeRows(repoId, fresh, owner, name),
        lean,
      );
      pulls += fresh.length;
      const oldest = list.nodes.at(-1)?.updatedAt;
      if (phase === "rest" && !lean && oldest && Date.parse(oldest) / 1000 < lastFull) {
        lean = true;
        ceiling = PAGE_LEAN;
        first = Math.min(first * 2, ceiling);
      }
      if (!more) break;
      after = next;
      const left = data.rateLimit;
      if (left && left.remaining < SPARE) {
        const seconds = Math.max(1, Math.ceil((Date.parse(left.resetAt) - Date.now()) / 1000) + 1);
        if (seconds > INLINE_SECONDS || Date.now() + seconds * 1000 > deadline) {
          wait = seconds;
          return outcome(false);
        }
        await sleep(seconds * 1000);
      } else await sleep(GAP_MS);
    }
    if (phase === "open" && pulls > 0) await keepOpen(db, gh, repoId, owner, name, deadline);
  }
  const at = whole ? (mark ?? row?.pullsAt ?? null) : (newest ?? since);
  await db
    .update(repositories)
    .set({
      pullsAt: at,
      pullsReadAt: now(),
      pullsCursor: null,
      pullsMark: null,
      ...(whole ? { pullsVersion: PULLS_VERSION } : {}),
    })
    .where(eq(repositories.id, repoId));
  if (!whole || Date.now() > deadline) {
    await keepOpen(db, gh, repoId, owner, name, deadline);
    return outcome(true);
  }
  const rest = await readPulls(db, gh, repoId, owner, name, deadline, pace);
  return {
    ...rest,
    pages: pages + rest.pages,
    pulls: pulls + rest.pulls,
    whole: true,
    seconds: (Date.now() - started) / 1000,
  };
}

/** The token for a repository's GitHub reads: its own installation's, which spends that installation's allowance; else the one lent by whoever asked for it; else the Builder's own. A private repository only ever uses its installation's. */
export async function pullsToken(
  db: Db,
  app: GitHubApp | null,
  secret: string | undefined,
  repo: { id: string; isPrivate: boolean; installationId: number | null; name: string },
  own: string | null,
): Promise<string | null> {
  const installed =
    repo.installationId && app
      ? await installationToken(app, repo.installationId, repo.name).catch(() => null)
      : null;
  if (installed || repo.isPrivate) return installed;
  return (await lentToken(db, secret, repo.id).catch(() => null)) ?? own;
}
