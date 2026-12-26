import type { BuildFailure } from "./builds";

export type Identity = {
  login: string;
  githubId: number;
  name: string | null;
  avatar: string;
  bio: string | null;
  company: string | null;
  location: string | null;
  website: string | null;
  twitter: string | null;
  followers: number;
  createdAt: string;
  kind: "user" | "organization";
};

export type ProfileRepo = {
  owner: string;
  name: string;
  private: boolean;
  stars: number;
  language: string | null;
  colour: string | null;
  commits: number;
  prsOpened: number;
  prsMerged: number;
  reviews: number;
  linesAdded: number;
  linesRemoved: number;
  first: string | null;
  last: string | null;
};

export type ProfileYear = {
  year: number;
  commits: number;
  prs: number;
  reviews: number;
  issues: number;
  hidden: number;
  languages: { name: string; colour: string | null; commits: number }[];
  top?: { repo: string; commits: number; private: boolean }[];
};

export type ProfileMonth = {
  month: string;
  contributions: number;
  prsMerged: number;
  prs?: { merged: number; open: number; closed: number };
  kinds?: { commits: number; prs: number; reviews: number; issues: number; hidden: number };
};

export type Partner = {
  login: string;
  avatar: string;
  reviewedTheirs: number;
  reviewedYours: number;
};

export type ProfilePr = {
  repo: string;
  number: number;
  title: string;
  state: "OPEN" | "MERGED" | "CLOSED";
  createdAt: string;
  mergedAt: string | null;
  additions: number;
  deletions: number;
  private: boolean;
  stars: number;
  promotion?: boolean;
};

export type ProfileTotals = {
  prsOpened: number;
  prsMerged: number;
  prsClosed: number;
  prsOpen: number;
  reviews: number;
  commits: number;
  issues: number;
  hidden: number;
  linesAdded: number | null;
  linesRemoved: number | null;
  hoursToMerge: number | null;
  activeDays: number;
  longestStreak: number;
  currentStreak: number;
  contributions: number;
};

export type Profile = {
  identity: Identity;
  fetchedAt: number;
  scope: "public" | "self";
  totals: ProfileTotals;
  years: ProfileYear[];
  months: ProfileMonth[];
  calendar: { firstDay: number; days: number[] };
  /** Commits and reviews in public repositories on each of the last 365 days, when GitHub listed them by day. */
  year?: {
    firstDay: number;
    commits: number[];
    reviews: number[];
    /** Pull requests opened and merged in public repositories in those days, as GitHub counts them. */
    pulls?: { opened: number; merged: number };
  };
  repositories: ProfileRepo[];
  partners: Partner[];
  prs: ProfilePr[];
  read: {
    prs: number;
    prsTotal: number;
    requests: number;
    complete: boolean;
    reviewed?: number;
    since?: number;
    branches?: boolean;
    /** Years GitHub did not answer for: nothing here counts them. */
    missing?: number[];
    /** More is being read behind this copy: a newer one, or its pull requests. */
    reading?: boolean;
    /** Nothing but who they are is stored yet: every number and list here is empty until it is read. */
    waiting?: boolean;
    /** What was to be read behind this copy could not be: GitHub did not answer. */
    failed?: boolean;
  };
  privateWork?: PrivateWork;
};

export type PrivateWork = {
  repositories: number;
  named: number;
  commits: number;
  prsMerged: number;
  reviews: number;
};

export type PrivateShow = "hidden" | "counts" | "named";

export type ProfileLookup =
  | { status: "ok"; identity: Identity; hidden: boolean; self: boolean; fetchedAt: number | null }
  | { status: "not_found" | "hidden" | "organization"; login: string; identity?: Identity };

/** Lines that still stand by the year they were written, oldest year first; years with none are left out. */
export type LinesByYear = [year: number, lines: number][];

export type EngineRepo = {
  owner: string;
  name: string;
  private: boolean;
  builtAt: number;
  commits: number;
  linesAdded: number | null;
  linesRemoved: number | null;
  first: number | null;
  last: number | null;
  surviving: {
    status: "counting" | "counted" | "over_budget" | "not_counted" | "failed" | "stale";
    lines: number | null;
    added: number | null;
    years?: LinesByYear | null;
  };
};

export type UnreadRepo = {
  owner: string;
  name: string;
  private: boolean;
  commits: number;
  state: "not_read" | "reading" | "failed" | "not_in_it";
  reason: BuildFailure | null;
  canRead: boolean;
};

/** What is counted of a person's lines: the sums are over public repositories, the same for every reader. */
export type EngineView = {
  repos: EngineRepo[];
  surviving: number | null;
  added: number | null;
  years: LinesByYear | null;
  counting: number;
  /** Lines that still run in private repositories, apart from every sum above; only for the person themselves. */
  inPrivate?: number;
  unread?: UnreadRepo[];
};
