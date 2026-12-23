import {
  DAY,
  DAYS_BY_FOLDER,
  END,
  FILES,
  FOLDERS,
  LINES_BY_DAY,
  MY_DAYS_BY_FOLDER,
  N,
  PEOPLE,
  PULL_REQUESTS,
  RELEASES,
  RISK,
  rnd,
  sum,
  TOTAL,
  WEEKS_BY_PERSON,
  WIN,
} from "@commitscape/ui/atlas";

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

export const YEAR_START = iso(END - 363 * DAY);
export const HISTORY_START = iso(END - (N - 1) * 7 * DAY);

/** The releases of the Window, each on its day. */
export const YEAR_RELEASES = RELEASES.filter((r) => r.at >= END - 363 * DAY).map((r) => ({
  day: Math.round((r.at - END) / DAY) + 363,
  name: r.version,
}));

export const FOLDER_ROWS = FOLDERS.map((f) => ({
  id: f.name,
  name: f.name,
  days: DAYS_BY_FOLDER[f.name],
  mine: MY_DAYS_BY_FOLDER[f.name],
}));

export const WEEKS = TOTAL.slice(-52);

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
export const LINES_REMOVED = sum(LINES_BY_DAY.removed);

const busiest = Object.entries(WEEKS_BY_PERSON)
  .filter(([id]) => id !== "others")
  .map(([, weeks]) => sum(weeks.slice(WIN)))
  .sort((a, b) => b - a);
export const TOP_THREE_SHARE = Math.round((sum(busiest.slice(0, 3)) * 100) / COMMITS_IN_YEAR);

export const LIVES = Object.entries(WEEKS_BY_PERSON)
  .filter(([id]) => id !== "others")
  .map(([id, weeks]) => ({
    id,
    name: PEOPLE[id as keyof typeof PEOPLE],
    weeks,
    you: id === "maya",
  }))
  .sort((a, b) => a.weeks.findIndex((v) => v) - b.weeks.findIndex((v) => v));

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
