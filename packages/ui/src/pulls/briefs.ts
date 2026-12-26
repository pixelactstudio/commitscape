import type { BoardGroup, BoardPull, PullBoard, PullWaits, ReviewPairs } from "@commitscape/data";
import { FIRST_SHOWN, groupsOf } from "./board";

export type BoardAbout = PullBoard & {
  /** Every open pull request with its group, in the board's order. */
  order: { number: number; group: BoardGroup }[];
  /** How many that are not drafts nobody has reviewed. */
  unreviewed: number;
};

/** The board without its rows but for the pull requests a page is about. */
export const boardAbout = (board: PullBoard, numbers: readonly number[]): BoardAbout => ({
  ...board,
  rows: board.rows.filter((r) => numbers.includes(r.number)),
  order: numbers.length > 0 ? board.rows.map(({ number, group }) => ({ number, group })) : [],
  unreviewed: board.rows.filter((r) => r.reviewers.length === 0 && !r.draft).length,
});

type LaterPull = {
  number: number;
  title: string;
  author: string | null;
  since: number;
  group: BoardGroup;
};

export type FirstBoard = { board: PullBoard; later: LaterPull[] };

/** The board as its page is first drawn: whole rows for those in view, and of every other one only what the drawing over the list says. */
export function firstBoard(board: PullBoard): FirstBoard {
  const shown = new Set(groupsOf(board.rows).flatMap((g) => g.rows.slice(0, FIRST_SHOWN[g.group])));
  return {
    board: { ...board, rows: board.rows.filter((r) => shown.has(r)) },
    later: board.rows.flatMap((r) =>
      shown.has(r)
        ? []
        : [{ number: r.number, title: r.title, author: r.author, since: r.since, group: r.group }],
    ),
  };
}

const NOTHING_ELSE = {
  state: "open",
  mergedAt: null,
  closedAt: null,
  additions: 0,
  deletions: 0,
  changedFiles: null,
  commits: null,
  comments: null,
  draft: null,
  head: null,
  headOwner: null,
  fork: null,
  base: null,
  labels: [],
  decision: null,
  mergedBy: null,
  mergeCommit: null,
  reviewers: [],
  firstReviewAt: null,
  yours: false,
  asked: [],
  checks: null,
  checkCounts: null,
  size: "xs",
  folders: [],
} satisfies Partial<BoardPull>;

/** The board a `FirstBoard` stands for, until the whole one is there. */
export const boardOf = ({ board, later }: FirstBoard): PullBoard => ({
  ...board,
  rows: [
    ...board.rows,
    ...later.map((r) => ({
      ...r,
      ...NOTHING_ELSE,
      createdAt: r.since,
      updatedAt: r.since,
    })),
  ],
});

/** How long the steps of a pull request take, without every wait that was counted. */
export const waitsInShort = (waits: PullWaits): PullWaits => ({
  ...waits,
  months: [],
  late: { ...waits.late, longest: [] },
  steps: waits.steps.map((s) => ({
    ...s,
    waits: [],
    before: s.before && { ...s.before, waits: [] },
  })),
});

/** Who read the pull requests of one author. */
export const pairsOf = (pairs: ReviewPairs, author: string): ReviewPairs => ({
  ...pairs,
  people: [],
  pairs: pairs.pairs.filter((p) => p.author.toLowerCase() === author.toLowerCase()),
});
