import {
  BOARD_GROUPS,
  PULL_STALE_DAYS,
  pullSizeOf,
  type BoardGroup,
  type BoardPull,
  type CheckCounts,
  type PullBoard,
  type PullReviewFilter,
  type PullRow,
  type PullSize,
} from "@commitscape/data";
import type { ChecksState } from "../ds/Checks";
import { grouped, many } from "../format";
import { lasted } from "./time";

const DAY = 86_400;

export const GROUP_WORDS: Record<BoardGroup, { title: string; note: string; short: string }> = {
  you: {
    title: "Waits for you",
    note: "Your review, your reply or your merge",
    short: "Your review, your reply or your merge",
  },
  first_review: {
    title: "Needs a first review",
    note: "Nobody has looked yet, longest wait first",
    short: "Nobody has looked yet",
  },
  reviewers: {
    title: "With reviewers",
    note: "Looked at, not approved yet",
    short: "Looked at, not approved yet",
  },
  author: {
    title: "With the author",
    note: "Changes asked for, checks failed, or still a draft",
    short: "Changes asked for, or checks failed",
  },
  merge: {
    title: "Ready to merge",
    note: "Approved, and not merged yet",
    short: "Approved, not merged",
  },
  idle: {
    title: "Idle",
    note: `No update for ${PULL_STALE_DAYS} days or more`,
    short: `No update for ${PULL_STALE_DAYS} days or more`,
  },
};

export const FIRST_SHOWN: Record<BoardGroup, number> = {
  you: 8,
  first_review: 5,
  reviewers: 5,
  author: 3,
  merge: 3,
  idle: 0,
};

export const STEP = 50;

export type BoardFilter = {
  q?: string | undefined;
  author?: string | undefined;
  reviewer?: string | undefined;
  label?: string | undefined;
  size?: PullSize | undefined;
  review?: PullReviewFilter | undefined;
  stale?: boolean | undefined;
  draft?: boolean | undefined;
};

export const isFiltered = (f: BoardFilter): boolean =>
  Object.values(f).some((v) => v !== undefined && v !== "");

const lower = (s: string) => s.toLowerCase();

const reviewedAs = (row: PullRow, state: "approved" | "changes_requested") =>
  row.decision === state || (row.reviewStates ?? []).includes(state);

const reviewMatches: Record<PullReviewFilter, (row: PullRow) => boolean> = {
  none: (r) => r.reviewers.length === 0,
  reviewed: (r) => r.reviewers.length > 0,
  approved: (r) => reviewedAs(r, "approved"),
  changes: (r) => reviewedAs(r, "changes_requested"),
};

/** Whether an open pull request passes the filters; the words are looked for in its title, number, people, labels and folders. */
export function matches(row: BoardPull, f: BoardFilter, at: number): boolean {
  if (f.author && lower(row.author ?? "") !== lower(f.author)) return false;
  if (f.reviewer) {
    const wanted = lower(f.reviewer);
    if (![...row.reviewers, ...row.asked.map((a) => a.login)].some((l) => lower(l) === wanted))
      return false;
  }
  if (f.label && !row.labels.some((l) => l.name === f.label)) return false;
  if (f.size && pullSizeOf(row.additions + row.deletions) !== f.size) return false;
  if (f.review && !reviewMatches[f.review](row)) return false;
  if (f.stale && row.updatedAt >= at - PULL_STALE_DAYS * DAY) return false;
  if (f.draft !== undefined && !!row.draft !== f.draft) return false;
  const words = lower(f.q ?? "")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return true;
  const text = lower(
    [
      row.title,
      `#${row.number}`,
      row.author ?? "",
      ...row.labels.map((l) => l.name),
      ...row.folders,
      ...row.reviewers,
      ...row.asked.map((a) => a.login),
    ].join(" "),
  );
  return words.every((w) => text.includes(w));
}

export function groupsOf(rows: readonly BoardPull[]): { group: BoardGroup; rows: BoardPull[] }[] {
  return BOARD_GROUPS.flatMap((group) => {
    const own = rows.filter((r) => r.group === group);
    return own.length > 0 ? [{ group, rows: own }] : [];
  });
}

export function moreOf(hidden: number): { label: string; add: number } {
  return hidden > STEP
    ? { label: `Show ${STEP} more of ${grouped(hidden)}`, add: STEP }
    : { label: `Show ${grouped(hidden)} more`, add: hidden };
}

const longest = (rows: readonly BoardPull[], at: number): number =>
  rows.reduce((most, r) => Math.max(most, at - r.since), 0);

export function idleNote(rows: readonly BoardPull[], at: number): string {
  const words = GROUP_WORDS.idle.note;
  return rows.length > 0 ? `${words}. The oldest has waited ${lasted(longest(rows, at))}` : words;
}

/** The page's finding over the open list and the line under it, as of `now`. */
export function leadOf(board: PullBoard, now: number): { title: string; sub: string } {
  const open = board.counts.open;
  const all = `${grouped(open)} open pull ${open === 1 ? "request" : "requests"}`;
  const wait = lasted(longest(board.rows, now));
  if (board.you !== null) {
    const mine = board.rows.filter((r) => r.group === "you");
    if (mine.length > 0)
      return {
        title: `${grouped(mine.length)} of ${grouped(open)} ${mine.length === 1 ? "waits" : "wait"} for you`,
        sub: `The longest of yours has waited ${lasted(longest(mine, now))}.`,
      };
    return { title: "Nothing waits for you", sub: `${all}. The longest has waited ${wait}.` };
  }
  const unseen = board.groups.first_review;
  return {
    title: all,
    sub:
      unseen > 0
        ? `${grouped(unseen)} still ${unseen === 1 ? "needs" : "need"} a first review. The longest has waited ${wait}.`
        : `The longest has waited ${wait}.`,
  };
}

/** Where a pull request's checks stand and the words for it: from the counts when they are known, so what failed is never hidden behind what still runs. Skipped checks are in none of the counts. */
export function checksOf(row: {
  checks?: string | null | undefined;
  checkCounts?: CheckCounts | null | undefined;
}): { state: ChecksState; failed: number; words: string } {
  const c = row.checkCounts;
  if (c && c.failed > 0)
    return {
      state: "failed",
      failed: c.failed,
      words: `${grouped(c.failed)} of ${many(c.total, "check", "checks")} failed${c.running > 0 ? `, ${grouped(c.running)} running` : ""}`,
    };
  if (row.checks === "failure" || row.checks === "error")
    return { state: "failed", failed: 1, words: "Checks failed" };
  if (c && c.running > 0)
    return {
      state: "running",
      failed: 0,
      words: `${grouped(c.running)} of ${many(c.total, "check", "checks")} running`,
    };
  if (row.checks === "pending" || row.checks === "expected")
    return { state: "running", failed: 0, words: "Checks still running" };
  if (c)
    return { state: "passed", failed: 0, words: `${many(c.total, "check", "checks")} passed` };
  if (row.checks === "success") return { state: "passed", failed: 0, words: "Checks passed" };
  return { state: "none", failed: 0, words: "No checks" };
}
