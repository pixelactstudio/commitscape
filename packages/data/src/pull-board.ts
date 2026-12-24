import type { PullRow, PullSize, PullSpan } from "./git";
import type { CheckCounts } from "./home";
import type { CycleStage, PullChecks } from "./issues";

export type PullAsked = { login: string; at: number | null };

export type BoardGroup = "you" | "first_review" | "reviewers" | "author" | "merge" | "idle";

export const BOARD_GROUPS: readonly BoardGroup[] = [
  "you",
  "first_review",
  "reviewers",
  "author",
  "merge",
  "idle",
];

export type BoardPull = PullRow & {
  group: BoardGroup;
  since: number;
  yours: boolean;
  asked: PullAsked[];
  checks: PullChecks | null;
  checkCounts: CheckCounts | null;
  size: PullSize;
  folders: string[];
};

/** How far reading a repository's pull requests has come: what is kept, how many GitHub has when it said, and whether a read is going on. */
export type PullsReading = {
  have: number;
  of: number | null;
  going: boolean;
};

export type PullBoard = {
  read: boolean;
  reading?: PullsReading | null;
  readAt: number | null;
  at: number;
  you: string | null;
  counts: { open: number; merged: number; closed: number; drafts: number };
  forks: { pulls: number; owners: number };
  groups: Record<BoardGroup, number>;
  rows: BoardPull[];
  more: number;
};

export type StepWaits = {
  stage: CycleStage;
  n: number;
  median: number | null;
  waits: number[];
  before: { n: number; median: number | null; waits: number[] } | null;
};

export type LatePull = {
  number: number;
  title: string;
  author: string | null;
  createdAt: number;
  folders: string[];
};

/** From how many First reviews on their median is called usual here, and a pull request late. */
export const REVIEWS_USUAL = 5;

export type PullWaits = {
  span: PullSpan;
  read: boolean;
  reading?: PullsReading | null;
  merged: number;
  mergedBefore: number | null;
  sampled: boolean;
  steps: StepWaits[];
  sizes: { size: PullSize; merged: number; median: number | null }[];
  checks?: number | null;
  folders: { folder: string; pulls: number; median: number }[];
  folderPulls?: { n: number; of: number };
  months: { start: number; pulls: number; median: number | null }[];
  late: { past: number | null; total: number; folder: string | null; longest: LatePull[] };
};

export type ReviewPerson = { login: string; opened: number; merged: number; reviewed: number };

export type ReviewPairs = {
  span: PullSpan;
  read: boolean;
  people: ReviewPerson[];
  peopleTotal: number;
  pairs: { reviewer: string; author: string; pulls: number }[];
  pairsTotal: number;
};

export type ReviewTrend = {
  read: boolean;
  months: { until: number; pulls: number; median: number | null }[];
};

export type CheckRun = {
  name: string;
  state: "passed" | "failed" | "running" | "skipped";
  startedAt: number | null;
  finishedAt: number | null;
  url: string | null;
};

export type PullLive = {
  read: boolean;
  at: number;
  mergeable: "yes" | "conflicts" | "unknown";
  behind: number | null;
  asked: PullAsked[];
  runs: CheckRun[];
  counts: CheckCounts | null;
  issues: { number: number; title: string; openedAt: number; people: number }[];
};
