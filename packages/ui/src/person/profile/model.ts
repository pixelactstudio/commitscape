import {
  longestStreakOf,
  ringsOf,
  type Achievement,
  type ArchetypeCheck,
  type ArchetypeId,
  type LongestStreak,
  type PersonDays,
  type PersonRepositoryDays,
  type Profile,
  type ProfileMonth,
  type ProfileYear,
  type Ring,
} from "@commitscape/data";
import type { RingYear } from "../../drawings/rings-geometry";
import {
  capital,
  joined as listed,
  lower,
  monthWords,
  ordinal,
  SECONDS_A_DAY,
  ready,
  times,
  word,
  type Loaded,
} from "../words";

export type Calendar = Profile["calendar"];

export type MergedPull = {
  repo: string;
  number: number;
  title: string;
  at: string;
  url: string;
  ours: boolean;
};

export type MergedRead = { items: MergedPull[]; total: number };

/** Where a merged pull request opens: on the Site's own page when it holds that repository, else on GitHub. */
export const pullHref = (pull: Pick<MergedPull, "repo" | "number" | "url" | "ours">): string =>
  pull.ours ? `/gh/${pull.repo}?screen=pulls&pr=${pull.number}` : pull.url;

const RING_SLOTS = 364;
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

const dayOfYear = (day: number): number => {
  const date = new Date(day * SECONDS_A_DAY * 1000);
  return day - Math.floor(Date.UTC(date.getUTCFullYear(), 0, 1) / 1000 / SECONDS_A_DAY);
};

export type Year = {
  year: number;
  total: number;
  from: number;
  to: number;
  months: number[];
  days: number[];
};

/** Each ring of a calendar with what was done in each calendar month of it and on each day of the year, the newest first. */
export function yearsOf(calendar: Calendar): Year[] {
  return ringsOf(calendar).map((ring: Ring) => {
    const months = new Array<number>(12).fill(0);
    const days = new Array<number>(RING_SLOTS).fill(0);
    const from = ring.from / SECONDS_A_DAY;
    const to = Math.floor(ring.to / SECONDS_A_DAY);
    for (let day = from; day <= to; day++) {
      const n = calendar.days[day - calendar.firstDay] ?? 0;
      if (n <= 0) continue;
      months[new Date(day * SECONDS_A_DAY * 1000).getUTCMonth()]! += n;
      days[dayOfYear(day) % RING_SLOTS]! += n;
    }
    return {
      year: new Date(ring.to * 1000).getUTCFullYear(),
      total: ring.total,
      from: ring.from,
      to: ring.to,
      months,
      days,
    };
  });
}

/** The years as the Rings drawing takes them: the oldest first, January at the top. */
export const ringYears = (years: readonly Year[]): RingYear[] =>
  [...years].reverse().map((y) => ({ year: y.year, total: y.total, days: y.days }));

export function ringsFinding(years: readonly Year[]): {
  title: string;
  note: string;
  thisYear: string;
} {
  const newest = years[0];
  if (!newest)
    return {
      title: "No contributions yet",
      note: "A ring is a year of GitHub contributions.",
      thisYear: "",
    };
  const fullest = years.reduce((a, b) => (b.total > a.total ? b : a), newest);
  const span = years.length === 1 ? "One year so far" : `${capital(word(years.length))} years`;
  const title =
    years.length === 1
      ? span
      : newest.total === fullest.total
        ? `${span}, and this one is the fullest`
        : `${span}, and ${fullest.year} was the fullest`;
  const best = Math.max(...newest.months);
  const month = newest.months.indexOf(best);
  const thisYear =
    best > 0
      ? ` This year it was ${monthWords(Date.UTC(2000, month, 1) / 1000)}, with ${times(best, "contribution")}.`
      : "";
  return { title, note: "A ring is a year, wide where it was busy, the newest outside.", thisYear };
}

/** What happened in each year: what was reached then, and when they joined GitHub, keyed by the year. */
export function yearWords(
  years: readonly Year[],
  achievements: readonly Achievement[],
  joined: string,
): Map<number, string> {
  const at = (iso: string) => {
    const seconds = Date.parse(iso) / 1000;
    return years.find((y) => seconds >= y.from && seconds <= y.to)?.year;
  };
  const by = new Map<number, string[]>();
  const add = (year: number | undefined, text: string) => {
    if (year === undefined) return;
    by.set(year, [...(by.get(year) ?? []), text]);
  };
  for (const a of [...achievements].sort((x, y) => (x.at ?? "").localeCompare(y.at ?? "")))
    if (a.earned && a.at) add(at(`${a.at}T00:00:00Z`), a.title);
  add(at(joined), `Joined GitHub in ${monthWords(Date.parse(joined) / 1000)}`);
  return new Map(
    [...by].map(([year, list]) => [year, list.map((t, i) => (i === 0 ? t : lower(t))).join(", ")]),
  );
}

export type Twelve = {
  contributions: number;
  activeDays: number;
  days: number;
  streak: LongestStreak | null;
  commits: number | null;
  reviews: number | null;
  opened: number | null;
  merged: number | null;
};

const lastDays = (calendar: Calendar, n: number): Calendar => {
  const start = Math.max(0, calendar.days.length - n);
  return { firstDay: calendar.firstDay + start, days: calendar.days.slice(start) };
};

/** Why a Profile lacks some years: GitHub did not answer for them. Empty when it lacks none. */
export const missingWords = (missing: readonly number[] | undefined): string =>
  missing && missing.length > 0
    ? ` GitHub did not answer for ${listed([...missing].sort((a, b) => a - b).map(String))}, so ${missing.length === 1 ? "that year is" : "those years are"} left out.`
    : "";

/** What was counted for exactly the last twelve months. */
export type AskedTwelve = {
  commits: number | null;
  reviews: number | null;
  prsOpened?: number | null;
  prsMerged?: number | null;
};

/** What the last twelve months hold: contributions and active days from the calendar, commits, reviews and pull requests as they were counted for exactly those days, else from the months. */
export function twelveMonths(
  calendar: Calendar,
  months: readonly ProfileMonth[],
  asked: AskedTwelve | null,
  now: number,
): Twelve {
  const year = lastDays(calendar, 365);
  const today = new Date(now * 1000);
  const first = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 11, 1))
    .toISOString()
    .slice(0, 7);
  const recent = months.filter((m) => m.month >= first);
  const prs = recent.flatMap((m) => (m.prs ? [m.prs] : []));
  const kinds = recent.flatMap((m) => (m.kinds ? [m.kinds] : []));
  return {
    contributions: sum(year.days),
    activeDays: year.days.filter((n) => n > 0).length,
    days: year.days.length,
    streak: longestStreakOf(year),
    commits: asked?.commits ?? (kinds.length > 0 ? sum(kinds.map((k) => k.commits)) : null),
    reviews: asked?.reviews ?? (kinds.length > 0 ? sum(kinds.map((k) => k.reviews)) : null),
    opened:
      asked?.prsOpened ??
      (prs.length > 0 ? sum(prs.map((p) => p.merged + p.open + p.closed)) : null),
    merged: asked?.prsMerged ?? (prs.length > 0 ? sum(prs.map((p) => p.merged)) : null),
  };
}

const RULE_SHORT: Record<ArchetypeId, string> = {
  reviewer: "more reviews than pull requests, and at least 20",
  janitor: "more lines removed than added in merged pull requests, and at least 1,000",
  firefighter: "half of the merged pull requests are fixes, and at least 10",
  polyglot: "five languages at 5% of commits or more",
  marathoner: "30 days or more in a row",
  builder: "25 pull requests merged or more, adding twice what is removed",
};

export const WORKS_LIKE: Record<ArchetypeId, string> = {
  reviewer: "reviews more than opens",
  janitor: "removes more than adds",
  firefighter: "half of it is fixes",
  polyglot: "five languages or more",
  marathoner: "30 days in a row or more",
  builder: "adds twice what is removed",
};

export const firstMet = (checks: readonly ArchetypeCheck[]): ArchetypeCheck | null =>
  checks.find((c) => c.met) ?? null;

export const article = (title: string): string => `${/^[AEIOU]/.test(title) ? "An" : "A"} ${title}`;

const RULE = "An Archetype is a written rule over public work.";

/** What somebody's twelve months say of how they work, and the Archetype that fits, told once it is read. */
export function howFinding(
  twelve: Twelve,
  checks: Loaded<ArchetypeCheck[]>,
  self: boolean,
): { title: string; note: string } {
  const who = self ? "You" : "They";
  const { reviews, opened } = twelve;
  const title =
    reviews === null || opened === null || reviews + opened === 0
      ? `How ${who.toLowerCase()} work`
      : reviews > opened
        ? `${who} review more than ${who.toLowerCase()} open`
        : reviews === opened
          ? `${who} review as much as ${who.toLowerCase()} open`
          : `${who} open more than ${who.toLowerCase()} review`;
  if (!ready(checks))
    return { title, note: checks === "loading" ? `${RULE} Reading which one fits.` : RULE };
  const met = firstMet(checks);
  return {
    title,
    note: met
      ? `That makes ${self ? "you" : "them"} ${article(met.title).replace(/^A/, "a")}: ${RULE_SHORT[met.id]}.`
      : `${RULE} None fits yet.`,
  };
}

/** What the second Archetype that fits says about itself, when one does; the year of a streak needs the public calendar it was told from. */
export function alsoFits(
  checks: readonly ArchetypeCheck[],
  calendar: Calendar | null,
): { name: string; value: string } | null {
  const [, second] = checks.filter((c) => c.met);
  if (!second) return null;
  if (second.id !== "marathoner" || calendar === null)
    return {
      name: `Also ${article(second.title).replace(/^A/, "a")}`,
      value:
        second.id === "builder" || second.id === "janitor"
          ? `${second.numbers}, as GitHub counts them in pull requests`
          : second.numbers,
    };
  const best = longestStreakOf(calendar);
  return best
    ? {
        name: `Also ${article(second.title).replace(/^A/, "a")}`,
        value: `${times(best.days, "day")} in a row in ${new Date(best.to * 1000).getUTCFullYear()}`,
      }
    : null;
}

export function languagesByYear(years: readonly ProfileYear[]): {
  years: number[];
  languages: { name: string; values: number[] }[];
} {
  const used = years.filter((y) => y.languages.some((l) => l.commits > 0));
  const names = new Set(used.flatMap((y) => y.languages.map((l) => l.name)));
  return {
    years: used.map((y) => y.year),
    languages: [...names].map((name) => ({
      name,
      values: used.map((y) => y.languages.find((l) => l.name === name)?.commits ?? 0),
    })),
  };
}

export function languagesFinding(years: readonly ProfileYear[]): string {
  const leaders = years.flatMap((y) => {
    const top = y.languages.reduce<{ name: string; commits: number } | null>(
      (best, l) => (l.commits > (best?.commits ?? 0) ? l : best),
      null,
    );
    return top ? [top.name] : [];
  });
  const path = leaders.filter((name, i) => name !== leaders[i - 1]);
  if (path.length === 0) return "No languages yet";
  const now = path.at(-1)!;
  if (path.length === 1) return `Mostly ${now}`;
  if (path.length === 2) return `First ${path[0]}, now ${now}`;
  return `First ${path[0]}, then ${path.at(-2)}, and now ${now}`;
}

export type Repository = {
  owner: string;
  name: string;
  private: boolean;
  days: number[];
  total: number;
  place: { place: number; of: number } | null;
};

export const daysOfRepository = (r: PersonRepositoryDays): number[] =>
  r.made.map((v, i) => v + (r.reviewed[i] ?? 0));

export const repositoriesOf = (days: PersonDays): Repository[] =>
  days.repositories.map((r) => ({
    owner: r.owner,
    name: r.name,
    private: r.private,
    days: daysOfRepository(r),
    total: r.total,
    place: r.place,
  }));

/** The rows shown and, in one number, what is left of the rest. */
export function firstRepositories(
  days: PersonDays,
  shown: number,
): { rows: Repository[]; more: number; moreTotal: number; all: number } {
  const all = repositoriesOf(days);
  const rows = all.slice(0, shown);
  const rest = all.slice(shown);
  const more = rest.length + days.others.repositories;
  return {
    rows,
    more,
    moreTotal: sum(rest.map((r) => r.total)) + days.others.made + days.others.reviewed,
    all: all.length + days.others.repositories,
  };
}

export function repositoriesFinding(days: PersonDays): string {
  const top = days.repositories[0];
  if (!top) return "Nothing in the last 12 months";
  const whole = sum(days.made) + sum(days.reviewed);
  return top.total * 2 > whole
    ? `Most of it went into ${top.name}`
    : `More went into ${top.name} than anywhere else`;
}

export const placeWords = (
  place: Repository["place"],
  self: boolean,
  first: string,
): string | null =>
  place === null
    ? null
    : place.of <= 1
      ? `Only ${self ? "you" : first}`
      : `${ordinal(place.place)} of ${place.of.toLocaleString("en-US")} by commits`;

/** The private work of the last twelve months: how much there was, and the names of the repositories that are known. */
export function privateWork(days: PersonDays): { total: number; names: string[] } {
  const own = days.repositories.filter((r) => r.private);
  const named = sum(own.map((r) => r.total));
  return {
    total: days.inPrivate ?? named + days.unnamed.made + days.unnamed.reviewed,
    names: own.map((r) => r.name),
  };
}

/** A week is a day's sum over seven days, for the small hill of a repository. */
export const weeksOfDays = (days: readonly number[]): number[] =>
  Array.from({ length: Math.floor(days.length / 7) }, (_, w) =>
    sum(
      days.slice(
        days.length - (Math.floor(days.length / 7) - w) * 7,
        days.length - (Math.floor(days.length / 7) - w - 1) * 7,
      ),
    ),
  );

/** Under 40 contributions in twelve months is drawn as posts, one a piece of work. */
export const isFew = (calendar: Calendar): boolean => sum(lastDays(calendar, 365).days) < 40;
