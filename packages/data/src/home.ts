import type { Severity } from "./types";

export type CheckCounts = { passed: number; failed: number; running: number; total: number };

export type NeedPull = {
  kind: "review" | "changes" | "checks" | "approved";
  key: string;
  repo: string;
  private?: boolean | undefined;
  number: number;
  title: string;
  url: string;
  who: string | null;
  at: number;
  files: number | null;
  additions: number | null;
  deletions: number | null;
  checks: CheckCounts | null;
  approvers: string[];
};

export type NeedItem =
  | NeedPull
  | {
      kind: "vulnerable";
      key: string;
      repo: string;
      name: string;
      ecosystem: string;
      version: string | null;
      severity: Severity;
      fixed: string | null;
      advisories: number;
      at: number | null;
    }
  | {
      kind: "hotspot";
      key: string;
      repo: string;
      path: string;
      owner: string;
      ownerLast: number | null;
      yours: number;
      commits: number;
      at: number | null;
    };

export type NeedGroup = "review" | "answer" | "merge" | "fix" | "care";

export const NEED_GROUPS: readonly NeedGroup[] = ["review", "answer", "merge", "fix", "care"];

const GROUP: Record<NeedItem["kind"], NeedGroup> = {
  review: "review",
  changes: "answer",
  checks: "answer",
  approved: "merge",
  vulnerable: "fix",
  hotspot: "care",
};

/** What there is to do about something that waits: review it, answer it, merge it, fix it, or take care of a file nobody holds. */
export const needGroupOf = (item: Pick<NeedItem, "kind">): NeedGroup => GROUP[item.kind];

export type Needs = {
  items: NeedItem[];
  done: number;
  github: "read" | "kept" | "failed" | "not_asked";
  checkedAt: number | null;
  repos: string[];
  failed: string[];
};

export type LatelyKind =
  | "opened"
  | "merged"
  | "closed"
  | "review"
  | "approved"
  | "changes"
  | "release"
  | "push"
  | "first_commit";

export type LatelyEvent = {
  kind: LatelyKind;
  repo: string;
  at: number;
  who: string | null;
  number: number | null;
  title: string | null;
  url: string | null;
  count: number | null;
  yours: boolean;
  tag: string | null;
  yourCommits: number | null;
};

export type LatelyTotals = Record<"opened" | "merged" | "reviews" | "releases", number>;

export type LatelyFeed = {
  since: number;
  until: number;
  first: boolean;
  repositories: number;
  totals: LatelyTotals;
  events: LatelyEvent[];
  more: number;
};

export type RepositoryWeek = {
  commits: number;
  /** How many of the commits Bots made. */
  bots: number;
  people: number;
  newcomers: number;
  opened: number;
  merged: number;
  reviews: number;
  releases: number;
};

/** Who made some commits, in words: the people, and what Bots made of them. */
export function madeBy(people: number, bots: number): string {
  if (people === 0 && bots > 0) return "by bots";
  const by = `by ${people.toLocaleString("en-US")} ${people === 1 ? "person" : "people"}`;
  return bots > 0 ? `${by}, ${bots.toLocaleString("en-US")} by bots` : by;
}

export type MyRepository = {
  id: string;
  owner: string;
  name: string;
  private: boolean;
  description: string | null;
  language: string | null;
  stars: number | null;
  account: string;
  sources: ("installed" | "viewed" | "committed" | "pinned")[];
  state: "ready" | "reading" | "queued" | "unread" | "failed" | "gone";
  progress: number | null;
  readAt: number | null;
  viewedAt: number | null;
  pinned: boolean;
  followed: boolean;
  left: boolean;
  days: number[] | null;
  yours: number[] | null;
  commits: number | null;
  yourCommits: number | null;
  lastCommit: number | null;
  week: RepositoryWeek | null;
  open: number | null;
  waiting: number;
};

export type MyRepositories = {
  firstDay: number;
  chosen: boolean;
  repositories: MyRepository[];
};
