import {
  pullSizeOf,
  type BoardGroup,
  type BoardPull,
  type GitTree,
  type Hotspot,
  type PullBoard,
  type PullHeader,
  type PullInsight,
  type PullList,
  type PullLive,
  type PullWaits,
  type PullRow,
  type ReviewPairs,
} from "@commitscape/data";
import { PULL_2852 } from "./repository";
import { END, rnd, times } from "./random";

const HOUR = 3600;
const DAY = 24 * HOUR;

export const PULLS_NOW = Math.round(END / 1000);

const PEOPLE = ["jordan", "maya", "priya", "sam", "riley", "kenji"] as const;

const NAMES: Record<string, string> = {
  jordan: "Jordan Reyes",
  maya: "Maya Chen",
  priya: "Priya Nair",
  sam: "Sam Okafor",
  riley: "Riley Novak",
  kenji: "Kenji Mori",
};

const TITLES = [
  "Keep scroll position across a soft reload",
  "Read the manifest once for each request",
  "Say which loader timed out",
  "Drop the old cookie parser",
  "Let a layout declare its own error boundary",
  "Cache parsed route patterns",
  "Fix a double slash in asset paths",
  "Warn when a head tag repeats",
  "Move the dev overlay into its own package",
  "Shorten the startup banner",
  "Retry a failed chunk once",
  "Type the context of an action",
];

const FOLDERS = [
  "router/loaders",
  "server/http",
  "server/actions",
  "render/stream",
  "cli",
  "build",
];

type Spec = {
  number: number;
  title: string;
  group: BoardGroup;
  author: string;
  lines: number;
  waited: number;
  checks?: "success" | "failure" | "pending" | undefined;
  reviewers?: string[];
  asked?: string[];
  folders?: string[];
  label?: string;
  draft?: boolean;
};

export function boardRow(s: Spec): BoardPull {
  const since = PULLS_NOW - Math.round(s.waited * HOUR);
  const checks = s.checks ?? "success";
  return {
    number: s.number,
    title: s.title,
    state: "open",
    author: s.author,
    createdAt: since - 2 * HOUR,
    mergedAt: null,
    closedAt: null,
    updatedAt: since,
    additions: Math.round(s.lines * 0.8),
    deletions: Math.round(s.lines * 0.2),
    changedFiles: Math.max(1, Math.round(s.lines / 30)),
    commits: 3,
    comments: 2,
    draft: s.draft ?? false,
    head: "nested-form-actions",
    headOwner: "northwind",
    fork: false,
    base: "main",
    labels: s.label ? [{ name: s.label, colour: "8a8a8a" }] : [],
    decision: null,
    mergedBy: null,
    mergeCommit: null,
    reviewers: s.reviewers ?? [],
    reviewStates: (s.reviewers ?? []).map(() => "commented" as const),
    firstReviewAt: s.reviewers?.length ? since : null,
    group: s.group,
    since,
    yours: s.author === "maya",
    asked: (s.asked ?? []).map((login) => ({ login, at: since })),
    checks,
    checkCounts: {
      passed: checks === "success" ? 14 : 12,
      failed: checks === "failure" ? 1 : 0,
      running: checks === "pending" ? 2 : 0,
      total: 14,
    },
    size: pullSizeOf(s.lines),
    folders: s.folders ?? ["router/loaders"],
  };
}

const filled = (
  group: BoardGroup,
  count: number,
  from: number,
  waited: (i: number) => number,
): BoardPull[] => {
  const r = rnd(from);
  const labels = ["router", "render", "server", "i18n", "build", "adapters"];
  return times(count, (i) =>
    boardRow({
      number: from - i * 7,
      title: TITLES[(from + i) % TITLES.length] as string,
      group,
      author: PEOPLE[(i + from) % PEOPLE.length] as string,
      lines: Math.round(8 + r() ** 3 * 900),
      waited: waited(i),
      checks: r() > 0.9 ? "failure" : r() > 0.86 ? "pending" : "success",
      label: labels[(i + from) % labels.length] as string,
      reviewers: group === "first_review" ? [] : [PEOPLE[(i + from + 2) % PEOPLE.length] as string],
      folders: [FOLDERS[(i + from) % FOLDERS.length] as string],
    }),
  );
};

const YOURS = [
  boardRow({
    number: 2852,
    title: "Server actions for nested forms",
    group: "you",
    author: "priya",
    lines: 412,
    waited: 6,
    asked: ["maya", "jordan"],
    label: "router",
    folders: ["server/actions", "server/http", "router/loaders"],
  }),
  boardRow({
    number: 2847,
    title: "Stream errors past the shell",
    group: "you",
    author: "sam",
    lines: 96,
    waited: 26,
    checks: "failure",
    asked: ["maya"],
    folders: ["render/stream"],
    label: "bug",
  }),
  boardRow({
    number: 2838,
    title: "Cache the route manifest between builds",
    group: "you",
    author: "jordan",
    lines: 230,
    waited: 50,
    asked: ["maya"],
    folders: ["build"],
    label: "adapters",
  }),
  boardRow({
    number: 2833,
    title: "Fix double revalidation on back navigation",
    group: "you",
    author: "riley",
    lines: 38,
    waited: 96,
    reviewers: ["maya"],
    label: "router",
  }),
];

export function boardOf(rows: BoardPull[], over: Partial<PullBoard> = {}): PullBoard {
  const count = (group: BoardGroup) => rows.filter((r) => r.group === group).length;
  return {
    read: true,
    readAt: PULLS_NOW - 300,
    at: PULLS_NOW,
    you: "maya",
    counts: { open: rows.length, merged: 3511, closed: 212, drafts: 2 },
    forks: { pulls: 6, owners: 4 },
    groups: {
      you: count("you"),
      first_review: count("first_review"),
      reviewers: count("reviewers"),
      author: count("author"),
      merge: count("merge"),
      idle: count("idle"),
    },
    rows,
    more: 0,
    ...over,
  };
}

export const ATLAS_BOARD = boardOf([
  ...YOURS,
  ...filled("first_review", 14, 2849, (i) => 40 - i * 2.6),
  ...filled("author", 11, 2829, (i) => 500 - i * 44),
  ...filled("idle", 18, 2740, (i) => 9000 - i * 420),
]);

export const HUGE_BOARD = boardOf(
  [
    ...filled("you", 38, 19_800, (i) => 900 - i * 22),
    ...filled("first_review", 190, 19_500, (i) => 4000 - i * 20),
    ...filled("reviewers", 92, 18_100, (i) => 700 - i * 7),
    ...filled("author", 100, 17_400, (i) => 800 - i * 7),
    ...filled("merge", 22, 16_600, (i) => 90 - i * 3),
    ...filled("idle", 58, 16_300, (i) => 30_000 - i * 400),
  ],
  { counts: { open: 1284, merged: 48_211, closed: 9604, drafts: 51 }, more: 784 },
);

export const EMPTY_BOARD = boardOf([], { counts: { open: 0, merged: 0, closed: 0, drafts: 0 } });

export const TINY_BOARD = boardOf(YOURS.slice(0, 1), {
  counts: { open: 1, merged: 3, closed: 0, drafts: 0 },
});

export const PULL_HOTSPOTS = [
  { path: "server/actions/actions.ts", churn: 61, fixes: 9 },
  { path: "router/loaders/loaders.ts", churn: 88, fixes: 14 },
] as Hotspot[];

const person = (login: string) => ({
  id: PEOPLE.indexOf(login as (typeof PEOPLE)[number]),
  name: NAMES[login] ?? login,
  colour: null,
  login,
});

const changes = PULL_2852.map(([folder, name, added, removed]) => ({
  path: `${folder}/${name}`,
  added,
  removed,
  head: true,
}));

export const INSIGHT_2852: PullInsight = {
  number: 2852,
  source: "kept",
  touched: changes.length,
  known: changes.length - 1,
  together: 3,
  holders: [
    {
      person: person("priya"),
      files: 9,
      commits: 140,
      last: PULLS_NOW - DAY,
      maintainer: true,
      state: "active",
    },
    {
      person: person("maya"),
      files: 2,
      commits: 88,
      last: PULLS_NOW - 3 * DAY,
      maintainer: true,
      state: "active",
    },
    {
      person: person("jordan"),
      files: 2,
      commits: 51,
      last: PULLS_NOW - 90 * DAY,
      maintainer: false,
      state: "quiet",
    },
  ],
  partners: [],
  landed: [],
  files: changes,
  filesTotal: changes.length,
  owners: PULL_2852.filter(([, , , , , kind]) => kind !== "New").map(
    ([folder, name, , , owner]) => ({
      path: `${folder}/${name}`,
      person: person(owner),
      commits: 20,
      share: 0.7,
      state: "active",
    }),
  ),
  companion: {
    window: "1y",
    hotspots: PULL_HOTSPOTS,
    missing: [
      {
        changed: "server/actions/nested-form.ts",
        partner: "docs/forms.md",
        together: 13,
        commits: 18,
        probability: 0.72,
      },
    ],
    islands: [],
    gone: [],
    gone_files: 0,
    tests: {
      code_files: 9,
      commits: 40,
      with_tests: 32,
      share: 0.8,
      usual: true,
      changed_tests: true,
    },
    notes: [],
  },
};

export const HEADER_2852: PullHeader = {
  ...(YOURS[0] as BoardPull),
  createdAt: PULLS_NOW - 6 * HOUR,
  additions: 356,
  deletions: 56,
  changedFiles: changes.length,
  checks: "success",
  git: true,
  reviews: [],
  closes: [{ issue: 2710, title: "A form inside a form loses its action", state: "open" }],
};

export const LIVE_2852: PullLive = {
  read: true,
  at: PULLS_NOW,
  mergeable: "yes",
  behind: 3,
  asked: [{ login: "maya", at: PULLS_NOW - 6 * HOUR }],
  runs: ["typecheck", "unit / node", "unit / edge", "browser tests", "lint"].map((name, i) => ({
    name,
    state: "passed",
    startedAt: PULLS_NOW - 6 * HOUR,
    finishedAt: PULLS_NOW - 6 * HOUR + 60 * (i + 2),
    url: "https://github.com/northwind/atlas/actions",
  })),
  counts: { passed: 14, failed: 0, running: 0, total: 14 },
  issues: [
    {
      number: 2710,
      title: "A form inside a form loses its action",
      openedAt: PULLS_NOW - 40 * DAY,
      people: 7,
    },
  ],
};

const PATHS = [
  ...changes.map((c) => c.path),
  ...["server/actions", "server/http", "router/loaders"].flatMap((folder, k) =>
    times(22 + k * 6, (i) => `${folder}/part-${i}.ts`),
  ),
];

export const PULL_TREE = {
  v: 1,
  builtAt: PULLS_NOW,
  head: "a91f3c2",
  branch: "main",
  logged: 2184,
  complete: true,
  people: PEOPLE.map((login) => ({ name: NAMES[login] as string, login })),
  langs: [],
  paths: PATHS,
  size: PATHS.map(() => 2000),
  sha: PATHS.map(() => ""),
  lang: PATHS.map(() => 0),
  flags: PATHS.map(() => 0),
  lines: PATHS.map((_, i) =>
    Math.round(
      Math.min(
        2_100,
        120 * Math.exp((((i * 0.618) % 1) + ((i * 0.755) % 1) + ((i * 0.57) % 1) - 1.5) * 2.1),
      ),
    ),
  ),
  churn: PATHS.map((_, i) => 2 + ((i * 31) % 60)),
  first: PATHS.map((_, i) => i),
  last: PATHS.map(() => PULLS_NOW),
  owners: PATHS.map((_, i) => [i % PEOPLE.length]),
} as unknown as GitTree;

const waitsOf = (median: number, spread: number, seed: number) => {
  const r = rnd(seed);
  return times(160, () =>
    Math.round(
      median * Math.exp(Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(6.2832 * r()) * spread),
    ),
  );
};

const step = (
  stage: PullWaits["steps"][number]["stage"],
  hours: number,
  before: number,
  seed: number,
) => ({
  stage,
  n: 812,
  median: Math.round(hours * HOUR),
  waits: waitsOf(hours * HOUR, 1.3, seed),
  before: {
    n: 700,
    median: Math.round(before * HOUR),
    waits: waitsOf(before * HOUR, 1.3, seed + 1),
  },
});

const MONTH_HOURS = [8.4, 7.6, 7.9, 6.1, 5.2, 4.8, 3.9, 4.1, 3.2, 2.9, 3.1, 2.8];

export const ATLAS_WAITS: PullWaits = {
  span: { since: PULLS_NOW - 365 * DAY, until: PULLS_NOW },
  read: true,
  merged: 909,
  mergedBefore: 784,
  sampled: false,
  steps: [
    step("coding", 26, 29, 1),
    step("pickup", 3.67, 9, 3),
    step("review", 8.5, 11, 5),
    step("merge", 0.83, 1.17, 7),
  ],
  sizes: [
    { size: "xs", merged: 142, median: Math.round(1.83 * HOUR) },
    { size: "s", merged: 231, median: Math.round(5.33 * HOUR) },
    { size: "m", merged: 318, median: 17 * HOUR },
    { size: "l", merged: 164, median: 42 * HOUR },
    { size: "xl", merged: 54, median: 102 * HOUR },
  ],
  checks: 480,
  folders: (
    [
      ["adapters", 26],
      ["devtools", 20],
      ["i18n", 14],
      ["build", 7],
      ["scripts", 5],
      ["server", 4],
      ["utils", 2.5],
    ] as const
  ).map(([folder, hours]) => ({ folder, pulls: 40, median: hours * HOUR })),
  months: MONTH_HOURS.map((hours, i) => ({
    start: Date.UTC(2026, i, 1) / 1000,
    pulls: 70,
    median: hours * HOUR,
  })),
  late: {
    past: Math.round(3.67 * HOUR),
    total: 11,
    folder: "adapters",
    longest: ATLAS_BOARD.rows
      .filter((r) => r.group === "first_review")
      .slice(0, 5)
      .map((r) => ({
        number: r.number,
        title: r.title,
        author: r.author,
        createdAt: r.createdAt,
        folders: r.folders,
      })),
  },
};

export const PULL_PAIRS: ReviewPairs = {
  span: { since: null, until: PULLS_NOW },
  read: true,
  people: [],
  peopleTotal: 0,
  pairs: [
    { reviewer: "maya", author: "priya", pulls: 41 },
    { reviewer: "jordan", author: "priya", pulls: 22 },
  ],
  pairsTotal: 2,
};

export const MERGED_LIST: PullList = {
  total: 1206,
  counts: { open: 47, merged: 3511, closed: 212 },
  page: 1,
  pages: 25,
  read: true,
  rows: times(12, (i): PullRow => {
    const row = boardRow({
      number: 2830 - i * 3,
      title: TITLES[i % TITLES.length] as string,
      group: "merge",
      author: PEOPLE[i % PEOPLE.length] as string,
      lines: 20 + ((i * 173) % 700),
      waited: 8 + i * 9,
      reviewers: [PEOPLE[(i + 1) % PEOPLE.length] as string],
    });
    return { ...row, state: "merged", mergedAt: row.since, closedAt: row.since };
  }),
};
