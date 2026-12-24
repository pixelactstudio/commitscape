import type { Activity, CommitSizes, Days } from "@commitscape/data";
import { titleOf, WINDOW_SPANS } from "../commits/model";
import { barStep, binned, cutBar } from "../drawings/activityLayout";
import { MONTHS } from "../drawings/format";
import { grouped, many, short } from "../format";

const DAY = 86_400;

export type Show = "lines" | "commits" | "people";

export const showOf = (view: string | undefined): Show =>
  view === "commits" || view === "people" ? view : "lines";

/** The Window day by day, from the Days answer, or with less in it from the Activity answer. */
export type Series = {
  first: number;
  commits: number[];
  people: number[] | null;
  added: number[] | null;
  removed: number[] | null;
  releases: Days["releases"];
  marks: Days["marks"];
  largest: Days["largest"];
  bulk: number;
  kinds: string[];
  periods: { start: number; commits: number; kinds: number[] }[];
};

export function seriesOf(days: Days | null, activity: Activity | null): Series | null {
  if (days)
    return {
      first: days.first_day,
      commits: days.commits,
      people: days.people,
      added: days.added,
      removed: days.removed,
      releases: days.releases,
      marks: days.marks,
      largest: days.largest,
      bulk: days.uncounted_commits,
      kinds: days.kinds,
      periods: days.months,
    };
  if (!activity) return null;
  return {
    first: activity.first_day,
    commits: activity.days.map((d) => d.reduce((a, b) => a + b, 0)),
    people: null,
    added: null,
    removed: null,
    releases: activity.releases,
    marks: [],
    largest: null,
    bulk: 0,
    kinds: activity.over_time.kinds,
    periods: activity.over_time.periods,
  };
}

export const windowWords = (window: string, ranged: boolean): string => {
  if (ranged) return "in these dates";
  const span = WINDOW_SPANS[window];
  return span ? `in ${span.words}` : "since the first commit";
};

const UNITS: Record<number, string> = { 1: "day", 7: "week", 30: "month", 91: "quarter" };

export type Lead = {
  title: string;
  note: string;
  narrowNote: string;
  values: number[];
  removed?: number[];
  noun: string;
  plural: string;
  combine: "sum" | "max";
  cutNote?: { title: string; detail?: string };
};

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

const dateOf = (day: number) => new Date(day * DAY * 1000);

const dayMonth = (day: number, long: boolean): string => {
  const d = dateOf(day);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${long ? ` ${d.getUTCFullYear()}` : ""}`;
};

const peakAt = (values: readonly number[]): [number, number] => {
  let at = 0;
  for (let i = 1; i < values.length; i++) if (values[i]! > values[at]!) at = i;
  return [at, values[at] ?? 0];
};

/** The page's leading finding and the values its drawing shows. */
export function leadOf(series: Series, show: Show, inWindow: string): Lead {
  const span = series.commits.length;
  const long = span > 366;
  const total = sum(series.commits);
  const unit = (narrow: boolean) => UNITS[barStep(span, narrow)] ?? "bar";
  const [busy, most] = peakAt(series.commits);
  const none = total === 0 ? `No commits ${inWindow}` : null;
  const lines = series.added && series.removed ? [series.added, series.removed] : null;

  if (show === "people" && series.people) {
    const [at, people] = peakAt(series.people);
    const note = (narrow: boolean) =>
      unit(narrow) === "day"
        ? "A bar is a day: how many people committed."
        : `A bar is a ${unit(narrow)}, as tall as its busiest day.`;
    return {
      title:
        none ??
        `${many(people, "person", "people")} committed on ${dayMonth(series.first + at, long)}, the most in a day`,
      note: note(false),
      narrowNote: note(true),
      values: series.people,
      noun: "person",
      plural: "people",
      combine: "max",
    };
  }

  if (show === "lines" && lines) {
    const [added, removed] = lines as [number[], number[]];
    const [cutDay, fell] = peakAt(removed);
    const outlier = cutBar(added, removed) !== null;
    const largest = series.largest;
    const largestLines = (largest?.added ?? 0) + (largest?.removed ?? 0);
    const month = `${MONTHS[dateOf(series.first + cutDay).getUTCMonth()]}${long ? ` ${dateOf(series.first + cutDay).getUTCFullYear()}` : ""}`;
    const leftOut =
      series.bulk > 0 ? ` ${many(series.bulk, "big commit", "big commits")} not counted.` : "";
    const note = (narrow: boolean) => {
      const step = barStep(span, narrow);
      const cut = cutBar(binned(added, 0, span, step), binned(removed, 0, span, step)) !== null;
      return `${short(sum(added))} lines were added ${inWindow} and ${short(sum(removed))} removed.${leftOut} A bar is a ${unit(narrow)}${
        cut ? `${narrow ? "," : ";"} the longest one is cut.` : "."
      }`;
    };
    const main =
      largest?.main && largest.day - series.first === cutDay ? titleOf(largest.main.subject) : null;
    const detail = main ? `${main.title}${main.pull === null ? "" : ` (#${main.pull})`}` : null;
    return {
      title:
        none ??
        (outlier
          ? `One day in ${month} removed ${short(fell)} lines`
          : largest && largestLines > 0
            ? `The largest day, ${dayMonth(largest.day, long)}, changed ${short(largestLines)} lines${leftOut && ", big commits aside"}`
            : `${many(total, "commit", "commits")} ${inWindow}`),
      note: note(false),
      narrowNote: note(true),
      values: added,
      removed,
      noun: "line",
      plural: "lines",
      combine: "sum",
      cutNote: outlier
        ? {
            title: `${short(fell)} lines on ${dayMonth(series.first + cutDay, false)}`,
            detail: detail ? (detail.length > 52 ? `${detail.slice(0, 51)}…` : detail) : undefined,
          }
        : undefined,
    };
  }

  const uncounted = show === "lines" && !lines ? "Lines are not counted here yet. " : "";
  const note = (narrow: boolean) =>
    `${uncounted}${grouped(total)} ${total === 1 ? "commit" : "commits"} ${inWindow}. A bar is a ${unit(narrow)}.`;
  return {
    title:
      none ??
      `${many(most, "commit", "commits")} on ${dayMonth(series.first + busy, long)}, the most in a day`,
    note: note(false),
    narrowNote: note(true),
    values: series.commits,
    noun: "commit",
    plural: "commits",
    combine: "sum",
  };
}

/** The finding over the week's hills: how much of the work falls in office hours. */
export function weekFinding(week: readonly (readonly number[])[]): {
  title: string;
  narrowTitle: string;
} {
  const total = sum(week.map(sum));
  if (total === 0) {
    const none = "No commits in this Window";
    return { title: none, narrowTitle: none };
  }
  const office = sum(week.slice(0, 5).map((d) => sum(d.slice(9, 18))));
  const share = Math.round((office * 100) / total);
  const title = `${share}% of the commits fall between 9 and 18 on a weekday`;
  return {
    title,
    narrowTitle: share > 50 ? "Most of it falls between 9 and 18 on a weekday" : title,
  };
}

/** Where a kind of work sits in the Commit List's kinds, which are told from the message alone. */
const LIST_KIND: Record<string, number> = {
  features: 0,
  fixes: 1,
  docs: 2,
  refactors: 3,
  tests: 4,
  performance: 5,
  style: 6,
  dependencies: 7,
  CI: 7,
  build: 7,
  chores: 8,
  reverts: 9,
};

const PLURALS: Record<string, string> = {
  features: "Features",
  fixes: "Fixes",
  refactors: "Refactors",
  performance: "Performance commits",
  style: "Style commits",
  tests: "Tests",
  docs: "Docs",
  dependencies: "Dependency commits",
  CI: "CI commits",
  build: "Build commits",
  chores: "Chores",
  reverts: "Reverts",
};

export type KindRow = {
  name: string;
  share: number;
  commits: number;
  months: number[];
  /** The most in one period: the height of the row's tallest bar. */
  peak: number;
  listKind: number | null;
};

export type Kinds = { title: string; note: string; rows: KindRow[] };

const NAMED = 4;

/** The kinds of work, the four largest by name and the rest together, each month by month, or year by year over long Windows. */
export function kindsOf(series: Series): Kinds {
  const monthOf = (start: number) => {
    const d = new Date(start * 1000);
    return d.getUTCFullYear() * 12 + d.getUTCMonth();
  };
  const months = new Set(series.periods.map((p) => monthOf(p.start)));
  const years = months.size > 24;
  const keyOf = (start: number) =>
    years ? new Date(start * 1000).getUTCFullYear() : monthOf(start);
  const keys = [...new Set(series.periods.map((p) => keyOf(p.start)))].sort((a, b) => a - b);
  const byKind = series.kinds.map((kind, i) => {
    const each = new Array<number>(keys.length).fill(0);
    for (const p of series.periods) {
      const at = keys.indexOf(keyOf(p.start));
      each[at] = each[at]! + (p.kinds[i] ?? 0);
    }
    return { kind, months: each, commits: sum(each) };
  });
  const total = sum(series.periods.map((p) => p.commits));
  const named = byKind
    .filter((k) => k.kind !== "unclassified" && k.commits > 0)
    .sort((a, b) => b.commits - a.commits)
    .slice(0, NAMED);
  const row = (name: string, listKind: number | null, months: number[]): KindRow => {
    const commits = sum(months);
    return {
      name,
      listKind,
      months,
      peak: Math.max(1, ...months),
      commits,
      share: total ? Math.round((commits * 100) / total) : 0,
    };
  };
  const rows = named.map((k) =>
    row(PLURALS[k.kind] ?? k.kind, LIST_KIND[k.kind] ?? null, k.months),
  );
  const rest = keys.map(
    (key, at) =>
      sum(series.periods.filter((p) => keyOf(p.start) === key).map((p) => p.commits)) -
      sum(named.map((k) => k.months[at]!)),
  );
  if (sum(rest) > 0) rows.push(row("Everything else", null, rest));
  const nameOf = (key: number) => (years ? String(key) : MONTHS[key % 12]!);
  const first = keys.at(0);
  const last = keys.at(-1);
  const range =
    first === undefined || last === undefined
      ? "Commits"
      : first === last
        ? `Commits in ${nameOf(first)}`
        : `Commits a ${years ? "year" : "month"}, ${nameOf(first)} to ${nameOf(last)}`;
  const [a, b] = named;
  const lower = (name: string) => (name.startsWith("CI") ? name : name.toLowerCase());
  const nameAt = (k: { kind: string }) => PLURALS[k.kind] ?? k.kind;
  const title = !a
    ? "No commits to sort by kind"
    : !b
      ? `${nameAt(a)} are the one kind of work named`
      : a.commits === b.commits
        ? `As many ${lower(nameAt(a))} as ${lower(nameAt(b))}`
        : `${nameAt(a)} outnumber ${lower(nameAt(b))}`;
  return {
    title,
    note: `${range}, told from the message first and then from the files. Each kind has a scale of its own.`,
    rows,
  };
}

/** How many files a commit usually changes, in one sentence; nothing without commits. */
export function sizeSentence(sizes: CommitSizes | null): string | null {
  if (!sizes || sizes.commits === 0) return null;
  return `Half of the commits change ${many(sizes.median, "file", "files")} or fewer; one in ten changes more than ${grouped(sizes.p90)}.`;
}
