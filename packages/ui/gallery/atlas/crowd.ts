import type {
  Crowd,
  Life,
  PersonParts,
  PersonRef,
  PullList,
  PullRow,
  ReviewPairs,
} from "@commitscape/data";
import { DAY, END, N, rnd, sum, times } from "./random";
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

const WEEKS: number[][] = [
  ...NAMED.map((id) => WEEKS_BY_PERSON[id as keyof typeof WEEKS_BY_PERSON]),
  ...times(36, (i) => {
    const r = rnd(700 + i);
    const from = Math.floor(r() * (N - 20));
    const long = 1 + Math.floor(r() * 18);
    return times(N, (w) => (w === from || (w > from && w < from + long && r() < 0.3) ? 1 : 0));
  }),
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
  const inState = (state: Life["state"]) => byCommits(lives).filter((l) => l.state === state);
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
    { from: 1, to: 1, people: 1720, commits: 1720 },
    { from: 2, to: 9, people: 1540, commits: 5900 },
    { from: 10, to: 99, people: 610, commits: 18_400 },
    { from: 100, to: 999, people: 118, commits: 27_100 },
    { from: 1000, to: null, people: 12, commits: 31_600 },
  ],
};

const PAIRS = Object.entries(REVIEWS.given).flatMap(([reviewer, given]) =>
  Object.entries(given)
    .filter(([author]) => reviewer !== "others" && author !== "others")
    .map(([author, pulls]) => ({ reviewer, author, pulls })),
);

export const CROWD_REVIEWS: ReviewPairs = {
  span: { since: END / 1000 - 365 * 86_400, until: END / 1000 },
  read: true,
  people: REVIEWS.by
    .filter((login) => login !== "others")
    .map((login) => ({
      login,
      opened: 0,
      merged: 0,
      reviewed: sum(PAIRS.filter((p) => p.reviewer === login).map((p) => p.pulls)),
    })),
  peopleTotal: REVIEWS.by.length - 1,
  pairs: PAIRS,
  pairsTotal: PAIRS.length,
};

const MONTHLY = (weeks: readonly number[]) =>
  times(24, (m) =>
    sum(
      weeks.slice(N - 104 + Math.floor((m * 104) / 24), N - 104 + Math.floor(((m + 1) * 104) / 24)),
    ),
  );

const PART_NAMES: [folder: string, files: number, share: number, next: number][] = [
  ["packages/render", 38, 0.78, 3],
  ["packages/router", 26, 0.71, 6],
  ["packages/server", 19, 0.66, 4],
  ["packages/adapters", 14, 0.64, 9],
  ["packages/build", 11, 0.59, 4],
  ["packages/i18n", 8, 0.55, 5],
  ["scripts", 6, 0.83, 9],
];

const LAND = (folder: string, files: number, seed: number) => {
  const r = rnd(seed);
  return times(files, (i) => ({
    path: `${folder}/src/file-${String(i + 1).padStart(2, "0")}.ts`,
    lines: Math.round(30 + r() ** 2 * 900),
    commits: Math.round(r() ** 3 * 34),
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
  files: 122,
  files_all: 404,
  lines: 41_300,
  lines_all: 96_800,
  periods: { step: "month", starts: times(24, (m) => Date.UTC(2025, m, 1) / 1000) },
  counts: MONTHLY(WEEKS_BY_PERSON.jordan),
  everybody: MONTHLY(times(N, (w) => sum(WEEKS.map((p) => p[w]!)))),
  lately: { days: 30, commits: 92, of: 210, share: 92 / 210 },
  parts: PART_NAMES.map(([folder, files, share, next], i) => {
    const land = LAND(folder, files, 40 + i);
    const lines = sum(land.map((f) => f.lines));
    const who = CROWD_LIVES[next]!.person;
    return {
      part: {
        folder,
        lines,
        held: Math.round(lines * share),
        files,
        commits: 40 + files * 9,
        theirs: Math.round((40 + files * 9) * share),
        share,
        next: i === 6 ? null : { person: who, commits: 30, share: (1 - share) * 0.7 },
      },
      land,
      land_total: files,
    };
  }),
  parts_total: PART_NAMES.length,
  next: { person: CROWD_MAYA.person, parts: 3, lines: 14_200 },
};

export const PERSON_NEW: PersonParts = {
  ...PERSON_JORDAN,
  person: CROWD_LIVES[20]!.person,
  state: "gone",
  commits: 2,
  in_window: 0,
  share: 0,
  files: 0,
  lines: 0,
  counts: times(24, () => 0),
  lately: { days: 30, commits: 0, of: 210, share: 0 },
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
