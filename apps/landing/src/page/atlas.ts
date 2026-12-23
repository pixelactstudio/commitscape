import type { Landscape, Outline, Yours } from "@commitscape/data";
import {
  DAY,
  DAYS_ALL,
  DAYS_BY_FOLDER,
  END,
  FILES,
  FOLDERS,
  LINES_BY_DAY,
  MY_DAYS_BY_FOLDER,
  PEOPLE,
  PULL_REQUESTS,
  RELEASES,
  RISK,
  rnd,
  sum,
  TOTAL,
  WIN,
} from "@commitscape/ui/atlas";

export const WEEKS = TOTAL.slice(-52);

const SECONDS = DAY / 1000;
const ANCHOR_DAY = Math.floor(END / DAY);
const FIRST_DAY = ANCHOR_DAY - 363;
export const ANCHOR = END / 1000;

const weekly = (days: readonly number[]) =>
  Array.from({ length: 52 }, (_, w) => sum(days.slice(w * 7, w * 7 + 7)));

const PERIODS = {
  step: "week",
  starts: Array.from({ length: 52 }, (_, i) => (FIRST_DAY + i * 7) * SECONDS),
};

const change = (values: readonly number[]) => {
  const now = sum(values.slice(WIN));
  const before = sum(values.slice(WIN - 52, WIN));
  return `${now >= before ? "+" : "−"}${Math.round(Math.abs(now / before - 1) * 100)}%`;
};

export const COMMITS_IN_YEAR = sum(WEEKS);
export const COMMITS_CHANGE = change(TOTAL);
export const MERGED_IN_YEAR = sum(PULL_REQUESTS.slice(WIN));
export const MERGED_CHANGE = change(PULL_REQUESTS);

export const LINES_ADDED = sum(LINES_BY_DAY.added);

/** The last 12 months of atlas as the Overview reads them. */
export const LANDSCAPE = {
  periods: PERIODS,
  first_day: FIRST_DAY,
  to: ANCHOR,
  hills: {
    folders: FOLDERS.length,
    commits: COMMITS_IN_YEAR,
    most: 0,
    rows: FOLDERS.map((f) => ({
      path: `${f.name}/`,
      files: f.files,
      lines: f.kiloLines * 1000,
      commits: sum(DAYS_BY_FOLDER[f.name]),
      days: DAYS_BY_FOLDER[f.name],
      counts: weekly(DAYS_BY_FOLDER[f.name]),
    })),
    more: null,
    passed: { folder: "Render", other: "router", month: Date.UTC(2026, 7, 15) / 1000, months: 3 },
    busiest: null,
  },
  releases: RELEASES.filter((r) => r.at >= END - 363 * DAY).map((r) => ({
    name: r.version,
    time: r.at / 1000,
  })),
} as unknown as Landscape;

export const YOURS = {
  first_day: FIRST_DAY,
  periods: PERIODS,
  folders: FOLDERS.map((f) => ({
    path: `${f.name}/`,
    commits: sum(MY_DAYS_BY_FOLDER[f.name]),
    counts: weekly(MY_DAYS_BY_FOLDER[f.name]),
    days: MY_DAYS_BY_FOLDER[f.name],
  })),
  more: null,
} as unknown as Yours;

export const WHOLE_HISTORY = { firstDay: ANCHOR_DAY - DAYS_ALL.length + 1, days: DAYS_ALL };

const who = (id: number, key: "maya" | "jordan" | "priya") => ({
  id,
  name: PEOPLE[key],
  colour: null,
  login: null,
});

export const YOU = 1;

/** Atlas's 47 open pull requests, by how many hours each has waited. */
export const OPEN_PULLS = (() => {
  const r = rnd(1187);
  const between = (a: number, b: number) =>
    Math.exp(Math.log(a) + r() * (Math.log(b) - Math.log(a)));
  return [
    1,
    3,
    5,
    48,
    ...[72, 48, 24, 24, 5, 4.5, 4, 3.6, 3, 3, 2, 2, 1.2, 1],
    ...[216, 144, 72, 70, 60, 48, 44, 30, 26, 20, 9],
    ...Array.from({ length: 18 }, (_, i) => (i ? between(2160, 8100) : 8184)),
  ].map((hours, i) => ({ id: `pr${i}`, hours }));
})();

export const IDLE_PULLS = OPEN_PULLS.filter((p) => p.hours >= 90 * 24).length;

const owned = (who: string) => sum(FILES.filter((f) => f.owner === who).map((f) => f.lines));
const nobody = RISK.gone + RISK.quiet;
const named = (["jordan", "priya", "maya", "riley"] as const).map((id) => ({
  name: PEOPLE[id].split(" ")[0]!,
  lines: owned(id),
}));
const percent = (lines: number) => Math.round((lines * 100) / RISK.all);

/** Every line of atlas, by who made most of the commits in its file. */
export const HOLDERS = [
  ...named,
  { name: "Others", lines: RISK.all - nobody - sum(named.map((p) => p.lines)) },
  { name: "Nobody any more", lines: nobody },
].map((p) => ({ ...p, share: percent(p.lines) }));

export const NOBODY_SHARE = percent(nobody);
export const LINES = RISK.all;

/** What the Overview says about atlas beside its drawing. */
export const OUTLINE = {
  language: { name: "TypeScript", share: 0.91 },
  releases: {
    events: RELEASES.length,
    in_year: 9,
    typical_gap_days: 41,
    typical_gap_days_all: 41,
    last: { name: "v3.4.0", time: ANCHOR - SECONDS },
  },
  maintainers_total: 8,
  last_commit: ANCHOR - 3600,
  first_commit: null,
  bus_factor: 3,
  bus_factor_before: 4,
  year_people: [
    { person: who(2, "jordan"), commits: 771 },
    { person: who(YOU, "maya"), commits: 612 },
    { person: who(3, "priya"), commits: 398 },
  ],
  code_lines: LINES,
  files: FILES.length,
  folders: FOLDERS.length,
} as unknown as Outline;

/** Commits a week around every second day, each commit spread over the days near it. */
export function spread(days: readonly number[], sigma: number): number[] {
  const reach = Math.ceil(sigma * 3.2);
  const out: number[] = [];
  const at = (t: number) => {
    let total = 0;
    let weight = 0;
    for (let k = -reach; k <= reach; k++) {
      const v = days[t + k];
      if (v === undefined) continue;
      const g = Math.exp((-k * k) / 2 / sigma / sigma);
      total += v * g;
      weight += g;
    }
    return (total / weight) * 7;
  };
  for (let t = 0; t < days.length; t += 2) out.push(at(t));
  if ((days.length - 1) % 2) out.push(at(days.length - 1));
  return out;
}
