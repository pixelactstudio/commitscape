import "@tanstack/react-start/server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  BOARD_GROUPS,
  PULL_STALE_DAYS,
  pullSizeOf,
  type BoardGroup,
  type BoardPull,
  type CheckCounts,
  type PullBoard,
  type PullChecks,
} from "@commitscape/data";
import { now, schema } from "@commitscape/server";
import { pullsStateOf } from "./pull-reading";
import { DAY, pullRowOf, rowsOf, type PullDb, type ReviewDb } from "./pulls";
import { readable, type Deps, type Viewer } from "./repos";

const { pullRequests, pullReviews } = schema;

export const BOARD_ROWS = 500;

/** How many of a stored pull request's checks passed, failed and still ran when it was last read. */
export function storedCounts(
  p: Pick<PullDb, "checksPassed" | "checksFailed" | "checksTotal">,
): CheckCounts | null {
  if (!p.checksTotal) return null;
  const passed = p.checksPassed ?? 0;
  const failed = p.checksFailed ?? 0;
  return { passed, failed, running: p.checksTotal - passed - failed, total: p.checksTotal };
}

const latest = (times: (number | null | undefined)[]): number | null => {
  const known = times.filter((t): t is number => typeof t === "number");
  return known.length > 0 ? Math.max(...known) : null;
};

/** Who acts next on an open pull request, and since when: the viewer when they are asked for a review or it is their own and wants an answer or a merge, else its first reviewer, its author, whoever merges it or the reviewers who spoke already; idle when nobody touched it for ninety days. */
export function turnOf(
  p: PullDb,
  reviews: ReviewDb[],
  you: string | null,
  at: number,
): { group: BoardGroup; since: number } {
  const theirs = reviews.filter((r) => r.reviewer !== p.author);
  const spoke = latest(theirs.map((r) => r.lastAt ?? r.firstAt));
  const wanting = theirs.filter((r) => r.state === "changes_requested");
  const approvals = theirs.filter((r) => r.state === "approved");
  const wants = p.reviewDecision === "changes_requested" || wanting.length > 0;
  const approved =
    !wants &&
    (p.reviewDecision === "approved" || (p.reviewDecision === null && approvals.length > 0));
  const failing = p.checks === "failure" || p.checks === "error";
  const mine = you !== null && p.author === you;
  const answer = latest(wanting.map((r) => r.lastAt ?? r.firstAt)) ?? spoke ?? p.updatedAt;
  const ready = latest(approvals.map((r) => r.approvedAt ?? r.lastAt)) ?? spoke ?? p.updatedAt;
  const request = you === null ? undefined : p.asked?.find((a) => a.login === you);
  if (request && !p.draft && !mine) return { group: "you", since: request.at ?? p.createdAt };
  if (mine && !p.draft && (wants || failing || approved))
    return { group: "you", since: wants ? answer : approved && !failing ? ready : p.updatedAt };
  if (p.updatedAt < at - PULL_STALE_DAYS * DAY) return { group: "idle", since: p.updatedAt };
  if (p.draft) return { group: "author", since: p.createdAt };
  if (wants) return { group: "author", since: answer };
  if (failing) return { group: "author", since: p.updatedAt };
  if (approved) return { group: "merge", since: ready };
  if (theirs.length === 0) return { group: "first_review", since: p.createdAt };
  return { group: "reviewers", since: spoke ?? p.updatedAt };
}

/** A repository's open pull requests by who acts next, each with how long it waits for them, its checks, size and folders; from what is stored, never waiting for GitHub. */
export async function pullBoard(
  deps: Deps,
  viewer: Viewer & { login: () => Promise<string | null> },
  owner: string,
  name: string,
  at: number = now(),
): Promise<PullBoard> {
  const row = await readable(deps, viewer, owner, name);
  const you = (await viewer.login().catch(() => null))?.toLowerCase() ?? null;
  const repo = eq(pullRequests.repoId, row.id);
  const [tally, open] = await Promise.all([
    deps.db.execute(sql`
      select (count(*) filter (where state = 'OPEN'))::int as open,
        (count(*) filter (where state = 'MERGED'))::int as merged,
        (count(*) filter (where state = 'CLOSED'))::int as closed,
        (count(*) filter (where state = 'OPEN' and draft))::int as drafts,
        (count(*) filter (where state = 'OPEN' and from_fork))::int as forks,
        (count(distinct head_owner) filter (where state = 'OPEN' and from_fork))::int as owners
      from ${pullRequests} where ${repo}`),
    deps.db
      .select()
      .from(pullRequests)
      .where(and(repo, eq(pullRequests.state, "OPEN")))
      .orderBy(desc(pullRequests.updatedAt), desc(pullRequests.number))
      .limit(BOARD_ROWS),
  ]);
  const reviews =
    open.length === 0
      ? []
      : await deps.db
          .select()
          .from(pullReviews)
          .where(
            and(
              eq(pullReviews.repoId, row.id),
              inArray(
                pullReviews.number,
                open.map((p) => p.number),
              ),
            ),
          );
  const by = new Map<number, ReviewDb[]>();
  for (const r of reviews) by.set(r.number, [...(by.get(r.number) ?? []), r]);
  const rows: BoardPull[] = open
    .map((p) => {
      const seen = by.get(p.number) ?? [];
      return {
        ...pullRowOf(p, seen),
        ...turnOf(p, seen, you, at),
        yours: you !== null && p.author === you,
        asked: p.asked ?? [],
        checks: (p.checks as PullChecks | null) ?? null,
        checkCounts: storedCounts(p),
        size: pullSizeOf(p.additions + p.deletions),
        folders: p.folders ?? [],
      };
    })
    .sort(
      (a, b) =>
        BOARD_GROUPS.indexOf(a.group) - BOARD_GROUPS.indexOf(b.group) ||
        a.since - b.since ||
        a.number - b.number,
    );
  const t = rowsOf<Record<string, number | string>>(tally)[0] ?? {};
  const n = (k: string) => Number(t[k] ?? 0);
  const state = await pullsStateOf(deps, viewer, row, n("open") + n("merged") + n("closed"));
  return {
    read: state.read,
    reading: state.reading,
    readAt: row.pullsReadAt,
    at,
    you,
    counts: { open: n("open"), merged: n("merged"), closed: n("closed"), drafts: n("drafts") },
    forks: { pulls: n("forks"), owners: n("owners") },
    groups: Object.fromEntries(
      BOARD_GROUPS.map((g) => [g, rows.filter((r) => r.group === g).length]),
    ) as Record<BoardGroup, number>,
    rows,
    more: Math.max(0, n("open") - rows.length),
  };
}
