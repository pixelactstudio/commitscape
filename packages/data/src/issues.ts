import type { CommitDetail, PullLabel, PullSpan, PullState, PullWindow } from "./git";

export type IssueState = "open" | "closed";

export type PullChecks = "success" | "failure" | "error" | "pending" | "expected";

export type PullCloses = { issue: number; title: string; state: IssueState };

export type IssueRow = {
  number: number;
  title: string;
  state: IssueState;
  reason: string | null;
  author: string | null;
  labels: PullLabel[];
  createdAt: number;
  closedAt: number | null;
  updatedAt: number;
  comments: number | null;
  closedBy: number[];
};

export type IssueAsk = {
  state?: IssueState | "all";
  author?: string;
  q?: string;
  label?: string;
  page?: number;
  window?: PullWindow;
  from?: number;
  to?: number;
};

export type IssueList = {
  total: number;
  counts: { open: number; closed: number };
  span: PullSpan;
  page: number;
  pages: number;
  read: boolean;
  rows: IssueRow[];
};

export type IssuePull = {
  number: number;
  title: string;
  state: PullState;
  author: string | null;
  mergeCommit: string | null;
};

export type IssueDetail = IssueRow & {
  pulls: IssuePull[];
  commit: CommitDetail | null;
  url: string;
};

export type IssuePerson = { login: string; opened: number; closedByPulls: number };

export type IssueStats = {
  span: PullSpan;
  read: boolean;
  total: number;
  open: number;
  opened: number;
  closed: number;
  trend: {
    unit: "week" | "month";
    from: number;
    opened: number[];
    closed: number[];
    open: number[];
  } | null;
  people: IssuePerson[];
};

export type ReviewerOfFile = { login: string; comments: number; pulls: number; lastAt: number };

export type FileReviewers = {
  path: string;
  since: number;
  read: boolean;
  reviewers: ReviewerOfFile[];
};

export type FileReviewed = { path: string; comments: number; pulls: number; lastAt: number };

export type ReviewedFiles = {
  login: string;
  since: number;
  read: boolean;
  files: FileReviewed[];
};

export type CycleStage = "coding" | "pickup" | "review" | "merge";

export const CYCLE_STAGES: readonly { id: CycleStage; label: string; about: string }[] = [
  {
    id: "coding",
    label: "First commit to open",
    about: "From the first commit's author date to opening the pull request.",
  },
  {
    id: "pickup",
    label: "Open to first review",
    about: "From opening to the first review by someone other than the author.",
  },
  {
    id: "review",
    label: "First review to approval",
    about: "From the first review to the first approval.",
  },
  { id: "merge", label: "Approval to merge", about: "From the first approval to the merge." },
];

export type CycleMedian = { stage: CycleStage; n: number; median: number | null };

export type PullCycle = {
  span: PullSpan;
  merged: number;
  stages: CycleMedian[];
  months: { from: number; merged: number[]; medians: Record<CycleStage, (number | null)[]> } | null;
};
