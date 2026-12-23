import type {
  CheckCounts,
  PullAsked,
  PullDecision,
  PullLabel,
  PullReviewState,
} from "@commitscape/data";

export const PULLS_VERSION = 3;

const DECISIVE = new Set<PullReviewState>(["approved", "changes_requested", "dismissed"]);

/** A review's state as kept, from GitHub's GraphQL (`APPROVED`) or webhook (`approved`) spelling; null for a pending or unknown one. */
export function reviewStateOf(raw: string | null | undefined): PullReviewState | null {
  const s = (raw ?? "").toLowerCase();
  return s === "approved" || s === "changes_requested" || s === "commented" || s === "dismissed"
    ? s
    : null;
}

/** A pull request's review decision as kept, from GitHub's `APPROVED`, `CHANGES_REQUESTED` or `REVIEW_REQUIRED`; null when it has none. */
export function decisionOf(raw: string | null | undefined): PullDecision | null {
  const s = (raw ?? "").toLowerCase();
  return s === "approved" || s === "changes_requested" || s === "review_required" ? s : null;
}

/** Labels as kept: their names and colours, without GitHub's `#`, at most `max`. */
export function labelsOf(
  raw: readonly { name?: string | null; color?: string | null }[] | null | undefined,
  max = 20,
): PullLabel[] {
  return (raw ?? [])
    .flatMap((l) =>
      l.name
        ? [{ name: l.name.slice(0, 100), colour: (l.color ?? "").replace(/^#/, "").slice(0, 6) }]
        : [],
    )
    .slice(0, max);
}

export type ReviewerRow = {
  reviews: number;
  firstAt: number;
  lastAt: number;
  state: PullReviewState | null;
  approvedAt: number | null;
};

/** Folds one reviewer's reviews of a pull request, in the order submitted, into their count, first and last review, last word and first approval. */
export function foldReview(
  seen: ReviewerRow | undefined,
  state: PullReviewState | null,
  at: number,
): ReviewerRow {
  const decisive = state !== null && DECISIVE.has(state);
  if (!seen)
    return {
      reviews: 1,
      firstAt: at,
      lastAt: at,
      state,
      approvedAt: state === "approved" ? at : null,
    };
  const keep = seen.state !== null && DECISIVE.has(seen.state);
  return {
    reviews: seen.reviews + 1,
    firstAt: Math.min(seen.firstAt, at),
    lastAt: Math.max(seen.lastAt, at),
    state: decisive && at >= seen.lastAt ? state : keep ? seen.state : (state ?? seen.state),
    approvedAt: state === "approved" ? Math.min(seen.approvedAt ?? at, at) : seen.approvedAt,
  };
}

const PASSED = new Set(["SUCCESS", "COMPLETED"]);
const FAILED = new Set([
  "FAILURE",
  "ERROR",
  "TIMED_OUT",
  "STARTUP_FAILURE",
  "CANCELLED",
  "ACTION_REQUIRED",
]);
const LEFT_OUT = new Set(["SKIPPED", "NEUTRAL", "STALE"]);

type StateCount = { state: string; count: number };

export type CheckContexts = {
  checkRunCountsByState?: StateCount[] | null;
  statusContextCountsByState?: StateCount[] | null;
} | null;

export const CHECK_CONTEXTS =
  "contexts(last: 1) { checkRunCountsByState { state count } statusContextCountsByState { state count } }";

/** How many of a commit's checks passed, failed and still run, from GitHub's counts by state; those skipped are left out, and a commit without checks has none. */
export function checkCountsOf(contexts: CheckContexts | undefined): CheckCounts | null {
  const counts = [
    ...(contexts?.checkRunCountsByState ?? []),
    ...(contexts?.statusContextCountsByState ?? []),
  ].filter((c) => !LEFT_OUT.has(c.state));
  const sum = (of: (state: string) => boolean) =>
    counts.reduce((n, c) => n + (of(c.state) ? c.count : 0), 0);
  const total = sum(() => true);
  if (total === 0) return null;
  const passed = sum((s) => PASSED.has(s));
  const failed = sum((s) => FAILED.has(s));
  return { passed, failed, running: total - passed - failed, total };
}

export type CheckTimes = {
  pageInfo?: { hasNextPage: boolean } | null;
  nodes?: ({ startedAt?: string | null; completedAt?: string | null } | null)[] | null;
} | null;

export const CHECK_TIMES =
  "times: contexts(first: 100) { pageInfo { hasNextPage } nodes { ... on CheckRun { startedAt completedAt } } }";

/** The seconds from a commit's first check starting to its last one finishing; null while one runs, or when GitHub did not list them all. */
export function checkSecondsOf(
  times: CheckTimes | undefined,
  counts: CheckCounts | null,
): number | null {
  if (!times || times.pageInfo?.hasNextPage || (counts?.running ?? 0) > 0) return null;
  const runs = (times.nodes ?? []).flatMap((n) =>
    n?.startedAt && n.completedAt ? [[Date.parse(n.startedAt), Date.parse(n.completedAt)]] : [],
  );
  if (runs.length === 0) return null;
  const from = Math.min(...runs.map(([start = 0]) => start));
  const to = Math.max(...runs.map(([, end = 0]) => end));
  return Math.max(0, Math.round((to - from) / 1000));
}

type Reviewer = { login?: string | null } | null;

export type AskedOf = {
  reviewRequests?: { nodes?: ({ requestedReviewer?: Reviewer } | null)[] | null } | null;
  requests?: {
    nodes?: ({ createdAt?: string | null; requestedReviewer?: Reviewer } | null)[] | null;
  } | null;
};

export const ASKED_FIELDS = `reviewRequests(first: 20) { nodes { requestedReviewer { ... on User { login } } } }
  requests: timelineItems(last: 30, itemTypes: [REVIEW_REQUESTED_EVENT]) { nodes { ... on ReviewRequestedEvent { createdAt requestedReviewer { ... on User { login } } } } }`;

/** Who a pull request waits for a review from, and when each was last asked; a team is not a person and is left out. */
export function askedOf(p: AskedOf): PullAsked[] {
  const when = new Map<string, number>();
  for (const e of p.requests?.nodes ?? []) {
    const login = e?.requestedReviewer?.login?.toLowerCase();
    const at = e?.createdAt ? Math.floor(Date.parse(e.createdAt) / 1000) : Number.NaN;
    if (login && Number.isFinite(at)) when.set(login, Math.max(when.get(login) ?? 0, at));
  }
  return (p.reviewRequests?.nodes ?? []).flatMap((r) => {
    const login = r?.requestedReviewer?.login?.toLowerCase();
    return login ? [{ login, at: when.get(login) ?? null }] : [];
  });
}

const FOLDERS_DEEP = 4;
const FOLDERS_KEPT = 12;

/** The folders a pull request's files are in, at most four deep and twelve in all, those with the most files first. */
export function foldersOf(paths: readonly string[]): string[] {
  const files = new Map<string, number>();
  for (const path of paths) {
    const folder = path.split("/").slice(0, -1).slice(0, FOLDERS_DEEP).join("/");
    files.set(folder, (files.get(folder) ?? 0) + 1);
  }
  return [...files.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, FOLDERS_KEPT)
    .map(([folder]) => folder);
}
