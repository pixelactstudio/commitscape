import type {
  Achievement,
  ArchetypeCheck,
  Identity,
  PersonDays,
  Profile,
  Together,
  WorkItem,
} from "@commitscape/data";
import {
  DAY,
  ELEVEN,
  END,
  JORDAN_YEAR,
  JORDAN_YEARS,
  LANGUAGES,
  LINES_WRITTEN,
  MILESTONES,
  MY_YEAR,
  MY_YEARS,
  STANDING,
  sum,
  type Year,
} from "../../gallery/atlas";
import type { Calendar, MergedPull, MergedRead, Twelve } from "./profile/model";
import type { StillRuns } from "./profile/panes";

export const NOW = END / 1000 + 43_200;
const END_DAY = END / DAY;

export const identity = (over: Partial<Identity> = {}): Identity => ({
  login: "mayachen",
  githubId: 1,
  name: "Maya Chen",
  avatar: "",
  bio: null,
  company: null,
  location: "Lisbon",
  website: "https://mayachen.dev",
  twitter: null,
  followers: 214,
  createdAt: "2014-03-04T00:00:00Z",
  kind: "user",
  ...over,
});

export const JORDAN = identity({
  login: "jordanellis",
  githubId: 2,
  name: "Jordan Ellis",
  location: "Rotterdam",
  website: null,
  createdAt: "2016-04-02T00:00:00Z",
});

export const HIROKO = identity({
  login: "hirokod",
  githubId: 3,
  name: "Hiroko Dallas",
  location: null,
  website: null,
  createdAt: "2026-08-14T00:00:00Z",
});

export const calendarOf = (years: readonly Year[]): Calendar => {
  const days = years.flatMap((y) => y.days);
  return { firstDay: END_DAY - days.length + 1, days };
};

export const MAYA_CALENDAR = calendarOf(MY_YEARS);
export const JORDAN_CALENDAR = calendarOf(JORDAN_YEARS);

export const MAYA_YEARS: Profile["years"] = LANGUAGES.years.map((year, i) => ({
  year,
  commits: LANGUAGES.totals[i] ?? 0,
  prs: 0,
  reviews: 0,
  issues: 0,
  hidden: 0,
  languages: LANGUAGES.names
    .map((name, k) => ({ name, colour: null, commits: LANGUAGES.values[k]?.[i] ?? 0 }))
    .filter((l) => l.commits > 0),
}));

export const MAYA_TWELVE: Twelve = {
  contributions: 1658,
  activeDays: 295,
  days: 364,
  streak: { days: 21, from: Date.UTC(2026, 7, 30) / 1000, to: Date.UTC(2026, 8, 19) / 1000 },
  commits: 1231,
  reviews: 236,
  opened: 191,
  merged: 180,
};

export const JORDAN_TWELVE: Twelve = {
  contributions: 1833,
  activeDays: 281,
  days: 364,
  streak: { days: 14, from: Date.UTC(2026, 3, 2) / 1000, to: Date.UTC(2026, 3, 15) / 1000 },
  commits: 1080,
  reviews: 368,
  opened: 385,
  merged: 361,
};

const check = (id: ArchetypeCheck["id"], title: string, numbers: string): ArchetypeCheck => ({
  id,
  title,
  rule: "",
  met: true,
  numbers,
  evidence: [],
});

export const MAYA_CHECKS: ArchetypeCheck[] = [
  check("reviewer", "Reviewer", "1,204 reviews given, 902 pull requests opened"),
  check("marathoner", "Marathoner", "Longest streak 46 days"),
];

export const JORDAN_CHECKS: ArchetypeCheck[] = [
  check("builder", "Builder", "1,604 merged, 210,000 lines added to 92,000 removed"),
];

export const MAYA_ACHIEVEMENTS: Achievement[] = MILESTONES.map(([title, , , year, month], i) => ({
  id: "prs-100",
  title,
  rule: "",
  earned: true,
  at: `${year}-${String(month + 1).padStart(2, "0")}-${String(10 + i).padStart(2, "0")}`,
  detail: null,
}));

export const MAYA_RUNS: StillRuns = {
  surviving: Math.round(sum(LINES_WRITTEN.map(([, , left]) => left)) * 1000),
  added: Math.round(sum(LINES_WRITTEN.map(([, added]) => added)) * 1000),
  years: LINES_WRITTEN.map(([year, , left]) => [year, Math.round(left * 1000)]),
  repositories: 9,
  counting: 0,
};

const padded = (days: readonly number[]) => [0, ...days.slice(-364)];

function personDays(
  login: string,
  rows: readonly { owner: string; name: string; made: number[]; reviewed: number[] }[],
  self: boolean,
): PersonDays {
  const named = rows.filter((r) => r.owner !== "");
  const rest = rows.filter((r) => r.owner === "");
  const repositories = named.map((r) => {
    const made = padded(r.made);
    const reviewed = padded(r.reviewed);
    const standing = STANDING.find(([name]) => name === r.name)?.[1];
    const match = standing?.match(/^(\d+)\w+ of (\d+)/);
    return {
      owner: r.owner,
      name: r.name,
      private: r.name === "ledger",
      made,
      reviewed,
      total: sum(made) + sum(reviewed),
      place:
        standing === "Only you"
          ? { place: 1, of: 1 }
          : match
            ? { place: Number(match[1]), of: Number(match[2]) }
            : null,
    };
  });
  repositories.sort((a, b) => b.total - a.total);
  const daily = (of: "made" | "reviewed") =>
    Array.from({ length: 365 }, (_, i) => sum(repositories.map((r) => r[of][i] ?? 0)));
  return {
    login,
    scope: self ? "self" : "public",
    firstDay: END_DAY - 364,
    made: daily("made"),
    reviewed: daily("reviewed"),
    before: null,
    repositories,
    others: {
      repositories: rest.length ? 11 : 0,
      made: sum(rest.flatMap((r) => r.made)),
      reviewed: sum(rest.flatMap((r) => r.reviewed)),
    },
    unnamed: { repositories: 0, made: 0, reviewed: 0 },
    source: "github",
    readAt: NOW,
  };
}

export const MAYA_DAYS = personDays("mayachen", MY_YEAR, true);
export const JORDAN_DAYS = personDays("jordanellis", JORDAN_YEAR, false);

export const TOGETHER: Together = {
  a: "mayachen",
  b: "jordanellis",
  since: NOW - 365 * 86_400,
  repositories: [
    { owner: "northwind", name: "atlas", a: 612, b: 771 },
    { owner: "northwind", name: "atlas-cli", a: 71, b: 88 },
    { owner: "northwind", name: "cloud", a: 9, b: 41 },
    { owner: "lumen-ui", name: "lumen", a: 32, b: 14 },
  ],
  files: { owner: "northwind", name: "atlas", a: 164, b: 231, both: 98 },
  reviews: { a: { pulls: 71, median: 7800 }, b: { pulls: 64, median: 12_300 } },
  read: 4,
};

const merged = (
  title: string,
  repo: string,
  number: number,
  daysAgo: number,
  ours = true,
): MergedPull => ({
  repo,
  number,
  title,
  url: `https://github.com/${repo}/pull/${number}`,
  at: new Date(END - daysAgo * DAY).toISOString(),
  ours,
});

export const MERGED_LAST: MergedRead = {
  total: 2851,
  items: [
    merged("Cache the route manifest", "northwind/atlas", 2851, 0),
    merged("Keep asset names stable across builds", "northwind/atlas", 2839, 1),
    merged("One session store", "northwind/atlas", 2826, 3),
    merged("Links that know the route", "northwind/atlas", 2810, 7),
    merged("Ask before writing over a file", "northwind/atlas-cli", 318, 9, false),
  ],
};

export const ELEVEN_ITEMS: WorkItem[] = ELEVEN.map((e, i) => {
  const number = e.number ? Number(e.number.slice(1)) : null;
  return {
    kind: number === null ? "commit" : "pr",
    repo: e.repository,
    private: false,
    title: e.title,
    url: `https://github.com/${e.repository}/${number === null ? `commit/${i}` : `pull/${number}`}`,
    at: new Date(e.at + 43_200_000).toISOString(),
    number,
    sha: number === null ? `${i}`.repeat(40).slice(0, 40) : null,
    additions: e.lines,
    deletions: 0,
  };
});

export const HIROKO_CALENDAR: Calendar = (() => {
  const days = new Array<number>(365).fill(0);
  for (const item of ELEVEN_ITEMS) {
    const i = Math.floor(Date.parse(item.at) / DAY) - (END_DAY - 364);
    days[i] = (days[i] ?? 0) + 1;
  }
  return { firstDay: END_DAY - 364, days };
})();
