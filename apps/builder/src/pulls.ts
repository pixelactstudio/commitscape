import { and, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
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
import { pooled } from "./gitdata/exec";
import { GitHubError, graphql, limited, passing, type GitHubApi } from "./github";

const { pullCloses, pullRequests, pullReviews, repositories } = schema;

const PAGE = 100;
const PAGE_LATER = 25;
const PAGE_MIN = 5;
const PAGES_AHEAD = 4;
const SMALL = 300;
const CALM_PAGES = 20;
const DETAILS = { recent: 50, old: 100 };
const LATE = { recent: 25, old: 50 };
const LATE_ROWS = 1000;
const ASKS_AT_ONCE = 12;
const OPEN_IN_ONE = { least: 5, most: 20 };
const OPEN_READ = 300;
const OPEN_FRESH_MS = 60_000;
const TRIES = 6;
const RETRY_MS = 2000;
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
  headRefOid?: string | null;
  statusCheckRollup?: { state: string } | null;
  reviews: { nodes: { author: Who; submittedAt: string | null; state?: string | null }[] };
  closingIssuesReferences?: {
    nodes: {
      number: number;
      title: string;
      state: string;
      repository?: { nameWithOwner: string } | null;
    }[];
  } | null;
  start?: { nodes: { commit: { authoredDate: string | null } }[] } | null;
  files?: { nodes: ({ path: string } | null)[] | null } | null;
};
type Details = Pick<
  Node,
  | "additions"
  | "deletions"
  | "reviews"
  | "headRefOid"
  | "statusCheckRollup"
  | "closingIssuesReferences"
>;
type Late = Pick<
  Node,
  "changedFiles" | "commits" | "mergedBy" | "headRepositoryOwner" | "start" | "files"
>;
type Listed = Omit<Node, "additions" | "deletions" | "reviews">;
type Left = { remaining: number; resetAt: string };
type Page = {
  rateLimit?: Left | null;
  repository: {
    isPrivate?: boolean;
    pullRequests: {
      totalCount?: number;
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
      nodes: Listed[];
    };
  } | null;
};
type Numbered<T> = { rateLimit?: Left | null; repository: Record<string, T | null> | null };

const LIST = `query($owner: String!, $name: String!, $after: String, $first: Int!, $states: [PullRequestState!]) {
  rateLimit { remaining resetAt }
  repository(owner: $owner, name: $name) {
    isPrivate
    pullRequests(first: $first, after: $after, states: $states, orderBy: { field: UPDATED_AT, direction: DESC }) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        number title state createdAt mergedAt closedAt updatedAt isDraft
        headRefName baseRefName isCrossRepository
        author { __typename login }
        mergeCommit { oid }
        labels(first: 20) { nodes { name color } }
        comments { totalCount }
      }
    }
  }
}`;

const REVIEWS = "reviews(first: 40) { nodes { author { __typename login } submittedAt state } }";
const detailsOf = (recent: boolean) =>
  `additions deletions ${REVIEWS}${recent ? " headRefOid statusCheckRollup { state } closingIssuesReferences(first: 5) { nodes { number title state repository { nameWithOwner } } }" : ""}`;
const lateOf = (recent: boolean) =>
  `changedFiles commits { totalCount } mergedBy { __typename login } headRepositoryOwner { login }${recent ? " start: commits(first: 1) { nodes { commit { authoredDate } } } files(first: 30) { nodes { path } }" : ""}`;

const byNumber = (numbers: number[], fields: string) =>
  `query($owner: String!, $name: String!) { rateLimit { remaining resetAt } repository(owner: $owner, name: $name) { ${numbers.map((n) => `p${n}: pullRequest(number: ${n}) { ...part }`).join(" ")} } }
fragment part on PullRequest { ${fields} }`;

const chunksOf = <T>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );

const halfOf = (size: { recent: number; old: number }) => ({
  recent: Math.ceil(size.recent / 2),
  old: Math.ceil(size.old / 2),
});

const batchesOf = <T>(
  items: T[],
  recent: (item: T) => boolean,
  size: { recent: number; old: number },
): { part: T[]; recent: boolean }[] => [
  ...chunksOf(items.filter(recent), size.recent).map((part) => ({ part, recent: true })),
  ...chunksOf(
    items.filter((i) => !recent(i)),
    size.old,
  ).map((part) => ({ part, recent: false })),
];

const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);

/** A login as kept: lower case, and a Bot's with GitHub's `[bot]` suffix so it is never ranked among people. */
export function loginOf(who: Who | undefined): string | null {
  if (!who) return null;
  const login = who.login.toLowerCase();
  return who.__typename === "Bot" && !login.endsWith("[bot]") ? `${login}[bot]` : login;
}

/** A pull request as its row keeps it, from one GraphQL node. */
export function pullRow(repoId: string, n: Node): typeof pullRequests.$inferInsert {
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
    comments: n.comments?.totalCount ?? null,
    fromFork: n.isCrossRepository ?? null,
    labels: labelsOf(n.labels?.nodes),
    mergeCommit: n.mergeCommit?.oid ?? null,
    headSha: n.commits?.totalCount === 0 ? null : (n.headRefOid ?? null),
    checks: n.statusCheckRollup?.state.toLowerCase() ?? null,
    ...lateRow(n),
  };
}

function lateRow(n: Late) {
  const started = n.start?.nodes[0]?.commit.authoredDate;
  return {
    changedFiles: n.changedFiles ?? null,
    commits: n.commits?.totalCount ?? null,
    mergedBy: loginOf(n.mergedBy),
    headOwner: n.headRepositoryOwner?.login.toLowerCase() ?? null,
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

const LISTED = [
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
  ["commits", "commits"],
  ["comments", "comments"],
  ["fromFork", "from_fork"],
  ["labels", "labels"],
  ["mergeCommit", "merge_commit"],
] as const;

const LISTED_RECENT = [
  ["headSha", "head_sha"],
  ["checks", "checks"],
] as const;

const READ_LATE = [
  ["changedFiles", "changed_files"],
  ["headOwner", "head_owner"],
  ["mergedBy", "merged_by"],
] as const;

const READ_LATE_RECENT = [
  ["firstCommitAt", "first_commit_at"],
  ["folders", "folders"],
] as const;

const setOf = (recent: boolean, late: boolean) =>
  Object.fromEntries(
    [
      ...LISTED,
      ...(recent ? LISTED_RECENT : []),
      ...(late ? READ_LATE : []),
      ...(late && recent ? READ_LATE_RECENT : []),
    ].map(([key, column]) => [key, sql.raw(`excluded.${column}`)]),
  );

type Kept = {
  nodes: Node[];
  owner: string;
  name: string;
  recent: (n: { updatedAt: string }) => boolean;
  late: boolean;
  after: Partial<typeof repositories.$inferInsert> | null;
};

async function keep(db: Db, repoId: string, page: Kept): Promise<void> {
  const { nodes, after } = page;
  await db.transaction(async (tx) => {
    for (const recent of [true, false]) {
      const some = nodes.filter((n) => page.recent(n) === recent);
      if (some.length === 0) continue;
      if (recent) {
        const numbers = some.map((n) => n.number);
        const closes = closeRows(repoId, some, page.owner, page.name);
        await tx
          .delete(pullCloses)
          .where(and(eq(pullCloses.repoId, repoId), inArray(pullCloses.number, numbers)));
        if (closes.length > 0) await tx.insert(pullCloses).values(closes).onConflictDoNothing();
      }
      await tx
        .insert(pullRequests)
        .values(some.map((n) => pullRow(repoId, n)))
        .onConflictDoUpdate({
          target: [pullRequests.repoId, pullRequests.number],
          set: setOf(recent, page.late),
        });
    }
    if (nodes.length > 0) {
      const numbers = nodes.map((n) => n.number);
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
  const size = Math.max(
    OPEN_IN_ONE.least,
    Math.min(OPEN_IN_ONE.most, Math.ceil(open.length / ASKS_AT_ONCE)),
  );
  await pooled({ deadline }, chunksOf(open, size), ASKS_AT_ONCE, async (asked) => {
    const part = asked.map((p) => p.number);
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
  });
  return kept;
}

export type PullsOutcome = {
  pages: number;
  pulls: number;
  late: number;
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
  opened?: () => void;
  openRead?: number;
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

/** Reads a repository's pull requests and reviews into Postgres. The first read lists the open ones first, all of them, then the merged and closed ones newest first, a hundred a page, each page kept in its order with its line counts, reviews, checks and closed issues, and with where the read stands, so one cut short by its time limit, GitHub's limits or a failure goes on from there. What GitHub is slow to say of the merged and closed ones (commits, files, who merged it, whose fork) is read after the whole list, several at a time, and until then `commits` is empty and the cursor stays; a list of `SMALL` or fewer is read with it at once; those older than `FULL_DAYS` are asked for fewer fields. Later reads take what changed since the last. When GitHub says to wait, or fails for now, it stops and says in `wait` how many seconds to leave it, and it sleeps itself only for a minute at most. A first read marks the time it began and keeps that mark when a part starts again. A repository GitHub does not give to this token stops the read as `missing`, and one that is private while its row says public stops it as `closed`, after it is noted as closed; `opened` is called once neither is so. */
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
  const mark: string | null = whole ? (row?.cursor ? (row.mark ?? began) : began) : null;
  const lastFull = clock() / 1000 - FULL_DAYS * 86_400;
  const running: Promise<unknown>[] = [];
  const ahead: Promise<boolean>[] = [];
  let kept = Promise.resolve(true);
  let newest: string | null = null;
  let missing = false;
  let closed = false;
  let pages = 0;
  let pulls = 0;
  let late = 0;
  let wait: number | null = null;
  let left: Left | null = null;
  let openRead = pace.openRead ?? 0;
  const outcome = (done: boolean): PullsOutcome => ({
    pages,
    pulls,
    late,
    done,
    whole,
    wait,
    missing,
    closed,
    seconds: (Date.now() - started) / 1000,
  });

  const ask = async <T>(
    query: string,
    variables: Record<string, unknown>,
    can: { restart: boolean; shrink: boolean },
  ): Promise<T | "restart" | "shrink" | "stop"> => {
    let failed = 0;
    let limits = 0;
    while (wait === null) {
      try {
        return await graphql<T>(gh, query, { owner, name, ...variables });
      } catch (e) {
        if (can.restart && e instanceof GitHubError && e.status === 422) return "restart";
        if (limited(e)) {
          const seconds = e.wait ?? LIMIT_WAITS[Math.min(limits, LIMIT_WAITS.length - 1)] ?? 900;
          limits++;
          if (
            seconds > INLINE_SECONDS ||
            limits > LIMIT_WAITS.length ||
            Date.now() + seconds * 1000 > deadline
          )
            wait = seconds;
          else await sleep(seconds * 1000);
          continue;
        }
        if (!passing(e)) throw e;
        if (can.shrink && e instanceof GitHubError && TIMED_OUT.has(e.status)) return "shrink";
        failed++;
        if (failed > TRIES) wait = LIMIT_WAITS[0] ?? 60;
        else await sleep(Math.min(RETRY_MS * 2 ** (failed - 1), 60_000));
      }
    }
    return "stop";
  };

  const askEach = async <T>(numbers: number[], fields: string): Promise<Map<number, T> | null> => {
    const got = await ask<Numbered<T>>(
      byNumber(numbers, fields),
      {},
      { restart: false, shrink: numbers.length > 1 },
    );
    if (got === "shrink") {
      const halves = await Promise.all(
        chunksOf(numbers, Math.ceil(numbers.length / 2)).map((half) => askEach<T>(half, fields)),
      );
      return halves.every((h) => h !== null) ? new Map(halves.flatMap((h) => [...h])) : null;
    }
    if (typeof got === "string") return null;
    left = got.rateLimit ?? left;
    return new Map(
      numbers.flatMap((n) => {
        const p = got.repository?.[`p${n}`];
        return p ? [[n, p] as const] : [];
      }),
    );
  };

  const spared = async (): Promise<boolean> => {
    if (!left || left.remaining >= SPARE) return true;
    const seconds = Math.max(1, Math.ceil((Date.parse(left.resetAt) - Date.now()) / 1000) + 1);
    left = null;
    if (seconds > INLINE_SECONDS || Date.now() + seconds * 1000 > deadline) {
      wait = seconds;
      return false;
    }
    await sleep(seconds * 1000);
    return true;
  };

  const filled = async (
    listed: Listed[],
    recent: Kept["recent"],
    withLate: boolean,
    few: boolean,
  ): Promise<Node[] | null> => {
    const parts = async <T>(size: typeof LATE, fields: typeof lateOf) => {
      const got = await Promise.all(
        batchesOf(listed, recent, few ? halfOf(size) : size).map((b) =>
          askEach<T>(
            b.part.map((n) => n.number),
            fields(b.recent),
          ),
        ),
      );
      return got.every((g) => g !== null) ? new Map(got.flatMap((g) => [...g])) : null;
    };
    const [details, slow] = await Promise.all([
      parts<Details>(DETAILS, detailsOf),
      withLate ? parts<Late>(LATE, lateOf) : new Map<number, Late>(),
    ]);
    if (!details || !slow) return null;
    return listed.map((n) => {
      const [d, s] = [details.get(n.number), slow.get(n.number)];
      if (!d || (withLate && !s))
        throw new GitHubError(502, `GitHub listed pull request ${n.number} and gave nothing`);
      return { ...n, ...d, ...s };
    });
  };

  const readList = async (phase: keyof typeof STATES): Promise<boolean> => {
    const part = whole && phase !== "all" ? phase : null;
    if (part && cursors[part] === DONE) return true;
    const recent: Kept["recent"] = (n) => phase !== "rest" || seconds(n.updatedAt) >= lastFull;
    let after: string | null = part ? cursors[part] : null;
    let resumed = after !== null;
    let first = whole ? PAGE : PAGE_LATER;
    let calm = 1;
    let fine = 0;
    for (;;) {
      if (Date.now() > deadline) break;
      const data = await ask<Page>(
        LIST,
        { after, first, states: STATES[phase] },
        { restart: resumed, shrink: first > PAGE_MIN },
      );
      if (data === "stop") break;
      if (data === "shrink") {
        first = Math.max(PAGE_MIN, Math.floor(first / 2));
        calm = CALM_PAGES;
        continue;
      }
      resumed = false;
      if (data === "restart") {
        after = null;
        if (part) cursors[part] = null;
        continue;
      }
      if (data.repository?.isPrivate === true && row?.isPrivate === false) {
        await noteSeenClosed(db, [{ name: repoId, githubId: row.githubId }]);
        closed = true;
        break;
      }
      const list = data.repository?.pullRequests;
      if (!list) {
        missing = true;
        break;
      }
      pace.opened?.();
      left = data.rateLimit ?? left;
      if (first < PAGE && ++fine % calm === 0) first = Math.min(PAGE, first * 2);
      pages++;
      const fresh = list.nodes.filter((n) => !since || n.updatedAt > since);
      newest ??= list.nodes[0]?.updatedAt ?? null;
      const more = fresh.length === list.nodes.length && list.pageInfo.hasNextPage;
      after = more ? list.pageInfo.endCursor : null;
      if (part) cursors[part] = more ? after : DONE;
      const stands = whole ? { pullsCursor: cursorText(cursors), pullsMark: mark } : null;
      const before = kept;
      const small = (list.totalCount ?? Infinity) <= SMALL;
      const withLate = phase !== "rest" || small;
      const full = filled(fresh, recent, withLate, small || phase === "all");
      kept = Promise.all([full, before]).then(async ([nodes, contiguous]) => {
        if (!nodes || !contiguous) return false;
        await keep(db, repoId, { nodes, owner, name, recent, late: withLate, after: stands });
        pulls += nodes.length;
        return true;
      });
      kept.catch(() => undefined);
      running.push(kept);
      ahead.push(kept);
      if (!more) return true;
      if (ahead.length >= PAGES_AHEAD && !(await ahead.shift())) return false;
      if (!(await spared())) return false;
    }
    return false;
  };

  const readLate = async (): Promise<boolean> => {
    let below: number | null = null;
    for (;;) {
      const rows: { number: number; state: string; updatedAt: number }[] = await db
        .select({
          number: pullRequests.number,
          state: pullRequests.state,
          updatedAt: pullRequests.updatedAt,
        })
        .from(pullRequests)
        .where(
          and(
            eq(pullRequests.repoId, repoId),
            isNull(pullRequests.commits),
            below === null ? undefined : lt(pullRequests.number, below),
          ),
        )
        .orderBy(desc(pullRequests.number))
        .limit(LATE_ROWS);
      if (rows.length === 0) return true;
      below = rows.at(-1)?.number ?? null;
      const recent = (p: { state: string; updatedAt: number }) =>
        p.state === "OPEN" || p.updatedAt >= lastFull;
      const batches = batchesOf(rows, recent, LATE);
      let going = true;
      const asked = await pooled({ deadline }, batches, ASKS_AT_ONCE, async (batch) => {
        if (!going) return false;
        const got = await askEach<Late>(
          batch.part.map((p) => p.number),
          lateOf(batch.recent),
        );
        if (!got) {
          going = false;
          return false;
        }
        await db.transaction(async (tx) => {
          for (const [number, n] of got) {
            const { firstCommitAt, folders, ...any } = lateRow(n);
            await tx
              .update(pullRequests)
              .set({
                ...any,
                ...(batch.recent ? { firstCommitAt, folders } : {}),
                ...(batch.recent && any.commits === 0 ? { headSha: null } : {}),
              })
              .where(and(eq(pullRequests.repoId, repoId), eq(pullRequests.number, number)));
          }
        });
        late += got.size;
        if (!(await spared())) going = false;
        return true;
      });
      if (!going || asked.some((done) => done !== true)) return false;
    }
  };

  try {
    let opens: Promise<void> | null = null;
    for (const phase of whole ? (["open", "rest"] as const) : (["all"] as const)) {
      const listed = await readList(phase);
      if (!listed) {
        await kept;
        return outcome(false);
      }
      if (phase !== "open") continue;
      opens = kept.then(async () => {
        if (pulls === 0) return;
        await keepOpen(db, gh, repoId, owner, name, deadline);
        openRead = Date.now();
      });
      opens.catch(() => undefined);
      running.push(opens);
    }
    if (!(await kept)) return outcome(false);
    if (whole && !(await readLate())) return outcome(false);
    await opens;
  } finally {
    await Promise.allSettled(running);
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
    if (pulls > 0 || Date.now() - openRead > OPEN_FRESH_MS)
      await keepOpen(db, gh, repoId, owner, name, deadline);
    return outcome(true);
  }
  const rest = await readPulls(db, gh, repoId, owner, name, deadline, { ...pace, openRead });
  return {
    ...rest,
    pages: pages + rest.pages,
    pulls: pulls + rest.pulls,
    late: late + rest.late,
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
