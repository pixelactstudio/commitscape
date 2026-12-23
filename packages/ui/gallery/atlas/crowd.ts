import type {
  Crowd,
  Life,
  PersonParts,
  PersonRef,
  PullList,
  PullRow,
  ReviewPairs,
} from "@commitscape/data";
import { DAY, END, N, rnd, sum, times, week, zeros } from "./random";
import { FOLDERS, PEOPLE, WEEKS_BY_PERSON } from "./history";
import { LIFE, REVIEWS, type Member } from "./repository";

const WEEK = 7 * DAY;

/** The first week of the sample repository, in Unix seconds. */
export const CROWD_START = Math.floor((END - (N - 1) * WEEK) / 1000);

const FIRST = "Ana Ben Carla Dmitri Elin Farid Greta Hugo Ife Jonas Kaja Luca".split(" ");
const LAST = "Moreau Okonkwo Petrov Quist Rahal Sato".split(" ");

const invented = (i: number) =>
  `${FIRST[i % FIRST.length]} ${LAST[Math.floor(i / FIRST.length) % LAST.length]}`;

const stateAt = (last: number): Life["state"] => {
  const ago = (END / 1000 - last) / 86_400;
  return ago <= 180 ? "active" : ago <= 365 ? "quiet" : "gone";
};

function lifeFrom(person: PersonRef, weeks: number[], total: number): Life {
  const from = weeks.findIndex((v) => v > 0);
  const to = weeks.findLastIndex((v) => v > 0);
  const inWindow = sum(weeks.slice(N - 52));
  const last = CROWD_START + to * 7 * 86_400;
  return {
    person,
    state: stateAt(last),
    first: CROWD_START + from * 7 * 86_400,
    last,
    commits: sum(weeks),
    in_window: inWindow,
    share: total > 0 ? inWindow / total : 0,
    from,
    counts: weeks.slice(from, to + 1),
    folders: [FOLDERS[person.id % FOLDERS.length]!, FOLDERS[(person.id + 3) % FOLDERS.length]!].map(
      (f) => ({ folder: f.name, commits: Math.round(sum(weeks) / 3) }),
    ),
  };
}

const NAMED = Object.keys(LIFE) as Member[];

const inYears = (list: [year: number, people: number][]) =>
  list.flatMap(([year, people]) => times(people, () => year));

const CAME = inYears([
  [2019, 5],
  [2020, 6],
  [2021, 6],
  [2022, 5],
  [2023, 5],
  [2024, 3],
  [2025, 3],
  [2026, 3],
]);

const LEFT_IN = inYears([
  [2020, 1],
  [2021, 2],
  [2022, 4],
  [2023, 4],
  [2024, 5],
  [2025, 5],
]);

const QUIET = 3;

const lastWeek = (i: number) => {
  const gone = LEFT_IN[i];
  if (gone !== undefined) return week(gone, 8);
  if (i < LEFT_IN.length + QUIET) return week(2026, 4, 1 + (i - LEFT_IN.length) * 7);
  return N - 1 - (i % 6) * 3;
};

const invention = (i: number) => {
  const r = rnd(700 + i);
  const first = week(CAME[i]!, 2);
  const last = lastWeek(i);
  const out = zeros(N);
  out[first] = 1;
  out[last] = out[last]! + 1;
  for (let k = (i * 7) % 10; k > 0; k--) {
    const at = first + Math.floor(r() * (last - first + 1));
    out[at] = out[at]! + 1;
  }
  return out;
};

const WEEKS: number[][] = [
  ...NAMED.map((id) => WEEKS_BY_PERSON[id as keyof typeof WEEKS_BY_PERSON]),
  ...times(CAME.length, invention),
];

const REFS: PersonRef[] = WEEKS.map((_, i) => {
  const named = NAMED[i];
  return {
    id: i + 1,
    name: named ? PEOPLE[named] : invented(i - NAMED.length),
    colour: null,
    login: named ?? null,
  };
});

const WINDOW_COMMITS = sum(WEEKS.map((w) => sum(w.slice(N - 52))));

export const CROWD_LIVES: Life[] = WEEKS.map((w, i) => lifeFrom(REFS[i]!, w, WINDOW_COMMITS));

export const CROWD_MAYA = CROWD_LIVES[NAMED.indexOf("maya")]!;

export const CROWD_JORDAN = CROWD_LIVES[NAMED.indexOf("jordan")]!;

const byCommits = (lives: readonly Life[]) => [...lives].sort((a, b) => b.commits - a.commits);

const yearOf = (seconds: number) => new Date(seconds * 1000).getUTCFullYear();

function crowdOf(lives: Life[], window = "1y"): Crowd {
  const inState = (state: Life["state"]) =>
    byCommits(lives)
      .filter((l) => l.state === state)
      .sort((a, b) => b.in_window - a.in_window);
  const years = [...new Set(lives.map((l) => yearOf(l.first)))].sort((a, b) => a - b);
  return {
    window,
    people: lives.length,
    active: inState("active").length,
    quiet: inState("quiet").length,
    gone: inState("gone").length,
    window_people: lives.filter((l) => l.in_window > 0).length,
    window_commits: sum(lives.map((l) => l.in_window)),
    weeks_start: CROWD_START,
    weeks: N,
    lives,
    busiest: byCommits(lives).map((l) => l.person.id),
    by_state: {
      active: inState("active").map((l) => l.person.id),
      quiet: inState("quiet").map((l) => l.person.id),
      gone: inState("gone").map((l) => l.person.id),
    },
    rest: null,
    years: years.map((year) => ({
      year,
      joined: lives.filter((l) => yearOf(l.first) === year).length,
      left: inState("gone").filter((l) => yearOf(l.last) === year).length,
    })),
    month_starts: [],
    month_people: [],
    cohorts: [],
    bands: [],
  };
}

export const CROWD_48: Crowd = crowdOf(CROWD_LIVES);

export const CROWD_TINY: Crowd = crowdOf(CROWD_LIVES.slice(0, 4));

export const CROWD_NOBODY: Crowd = crowdOf([]);

const MONTHS = times(96, (i) => Date.UTC(2019, i, 1) / 1000);

const COHORTS = times(8, (y) => {
  const came = [120, 210, 260, 340, 420, 520, 760, 1370][y]!;
  const here = [6, 14, 22, 48, 70, 150, 320, 900][y]!;
  const from = y * 12;
  const r = rnd(900 + y);
  return {
    year: 2019 + y,
    came,
    here,
    from,
    counts: times(96 - from, (m) =>
      Math.round(here + (came * 0.6 - here) * Math.exp(-m / 9) * (0.8 + r() * 0.4)),
    ),
  };
});

export const CROWD_4000: Crowd = {
  ...crowdOf(CROWD_LIVES),
  people: 4000,
  active: 1530,
  quiet: 610,
  gone: 1860,
  window_people: 1874,
  window_commits: 61_200,
  month_starts: MONTHS,
  month_people: MONTHS.map((_, m) => sum(COHORTS.map((c) => c.counts[m - c.from] ?? 0))),
  cohorts: COHORTS,
  bands: [
    { from: 101, to: null, people: 186, commits: 47_000 },
    { from: 11, to: 100, people: 410, commits: 7284 },
    { from: 2, to: 10, people: 1498, commits: 5050 },
    { from: 1, to: 1, people: 1906, commits: 1906 },
  ],
};

const OTHER_REVIEWERS = ["devon", "elin", "farid"];

const PAIRS = Object.entries(REVIEWS.given).flatMap(([reviewer, given]) =>
  Object.entries(given).flatMap(([wrote, pulls]) => {
    const author = wrote === "others" ? "devon" : wrote;
    if (reviewer !== "others") return [{ reviewer, author, pulls }];
    return OTHER_REVIEWERS.filter((name) => name !== author).map((name) => ({
      reviewer: name,
      author,
      pulls: Math.round(pulls / (author === "devon" ? 2 : 3)),
    }));
  }),
);

const REVIEWERS = [...new Set(PAIRS.map((p) => p.reviewer))];

export const CROWD_REVIEWS: ReviewPairs = {
  span: { since: END / 1000 - 365 * 86_400, until: END / 1000 },
  read: true,
  people: REVIEWERS.map((login) => ({
    login,
    opened: 0,
    merged: 0,
    reviewed: sum(PAIRS.filter((p) => p.reviewer === login).map((p) => p.pulls)),
  })),
  peopleTotal: REVIEWERS.length,
  pairs: PAIRS,
  pairsTotal: PAIRS.length,
};

const LAST_YEAR = (weeks: readonly number[]) => weeks.slice(N - 52);

const PARTS: [
  folder: string,
  lines: number,
  commits: number,
  files: number,
  share: number,
  next: number,
  nextShare: number,
][] = [
  ["render/tree", 31_313, 499, 96, 0.71, 5, 0.14],
  ["devtools/panel", 20_181, 160, 64, 0.84, 5, 0.06],
  ["router/manifest", 17_891, 179, 60, 0.62, 3, 0.21],
  ["router/history", 16_852, 121, 56, 0.77, 5, 0.11],
  ["server/workers", 15_583, 135, 54, 0.74, 5, 0.16],
  ["render/cache", 15_283, 113, 50, 0.66, 5, 0.23],
  ["adapters/static", 13_247, 113, 40, 0.81, 5, 0.08],
  ["cli/prompts", 11_558, 67, 33, 0.79, 5, 0.09],
  ["devtools/bridge", 9168, 46, 28, 0.86, 5, 0.07],
  ["router/links", 8184, 102, 22, 0.9, 5, 0.04],
];

const LAND = (folder: string, files: number, hot: boolean, seed: number) => {
  const r = rnd(seed);
  return times(Math.min(48, files), (i) => ({
    path: `${folder}/file-${String(i + 1).padStart(2, "0")}.ts`,
    lines: Math.round(Math.min(2_100, Math.max(4, 160 * Math.exp((r() + r() + r() - 1.5) * 2.1)))),
    commits: r() < 0.45 ? 0 : Math.round(r() ** 3 * (hot ? 40 : 12)),
    person: CROWD_JORDAN.person.id,
    state: "active" as const,
  }));
};

export const PERSON_JORDAN: PersonParts = {
  window: "1y",
  person: CROWD_JORDAN.person,
  state: CROWD_JORDAN.state,
  first: CROWD_JORDAN.first,
  last: CROWD_JORDAN.last,
  commits: CROWD_JORDAN.commits,
  in_window: CROWD_JORDAN.in_window,
  share: CROWD_JORDAN.share,
  files: 503,
  files_all: 1906,
  lines: sum(PARTS.map((p) => p[1])),
  lines_all: 637_000,
  periods: { step: "week", starts: times(52, (w) => CROWD_START + (N - 52 + w) * 7 * 86_400) },
  counts: LAST_YEAR(WEEKS_BY_PERSON.jordan),
  everybody: LAST_YEAR(times(N, (w) => sum(WEEKS.map((p) => p[w]!)))),
  lately: { days: 28, commits: 134, of: 210, share: 134 / 210 },
  parts: PARTS.map(([folder, lines, commits, files, share, next, nextShare], i) => {
    const land = LAND(folder, files, i === 0, 40 + i);
    return {
      part: {
        folder,
        lines,
        held: Math.round(lines * share),
        files,
        commits,
        theirs: Math.round(commits * share),
        share,
        next: {
          person: CROWD_LIVES[next]!.person,
          commits: Math.round(commits * nextShare),
          share: nextShare,
        },
      },
      land,
      land_total: land.length,
    };
  }),
  parts_total: PARTS.length,
  next: { person: CROWD_LIVES[5]!.person, parts: 9, lines: 141_000 },
};

export const PERSON_NEW: PersonParts = {
  ...PERSON_JORDAN,
  person: CROWD_LIVES[20]!.person,
  state: "gone",
  first: CROWD_LIVES[20]!.first,
  last: CROWD_LIVES[20]!.last,
  commits: CROWD_LIVES[20]!.commits,
  in_window: 0,
  share: 0,
  files: 0,
  lines: 0,
  counts: times(52, () => 0),
  lately: { days: 28, commits: 0, of: 210, share: 0 },
  parts: [],
  parts_total: 0,
  next: null,
};

const merged = (number: number, title: string, days: number): PullRow => ({
  number,
  title,
  state: "merged",
  author: "jordan",
  createdAt: END / 1000 - (days + 1) * 86_400,
  mergedAt: END / 1000 - days * 86_400,
  closedAt: END / 1000 - days * 86_400,
  updatedAt: END / 1000 - days * 86_400,
  additions: 120,
  deletions: 30,
  changedFiles: 6,
  commits: 3,
  comments: 4,
  draft: false,
  head: null,
  headOwner: null,
  fork: false,
  base: "main",
  labels: [],
  decision: "approved",
  mergedBy: "priya",
  mergeCommit: null,
  reviewers: ["priya"],
  firstReviewAt: null,
});

export const PERSON_MERGED: PullList = {
  total: 361,
  counts: { open: 0, merged: 361, closed: 0 },
  page: 1,
  pages: 37,
  rows: [
    merged(2852, "Stream the shell before the router resolves", 2),
    merged(2839, "Keep the scroll position across a locale change", 6),
    merged(2821, "Drop the second copy of the manifest", 11),
    merged(2804, "Read adapter options once", 19),
  ],
  read: true,
};
