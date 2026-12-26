import type {
  Affiliation,
  Comparison,
  ComparisonNumbers,
  ComparisonPerson,
  ComparisonSide,
  Lookup,
  ReleaseTide,
  Report,
  Responses,
  Signals,
  Vitals,
  VitalsStatus,
} from "@commitscape/data";
import { hours, MONTHS } from "../drawings/format";
import { compact, grouped } from "../format";
import { ago } from "../pulls/time";

export const NOT_READ = "Not read";
export const NOT_ASKED = "GitHub was not asked";
export const NOT_IN_LINK = "Not in this link";

export type SideState =
  | "ready"
  | "reading"
  | "queued"
  | "unread"
  | "failed"
  | "not_found"
  | "private";

export type Series = { from: number; step: "week" | "month"; values: number[] };

export type Measure = keyof ComparisonNumbers;

/** One repository as the comparison draws it, from the Site's answer or from a Report in a Shared bundle. */
export type Side = {
  id: string;
  owner: string;
  name: string;
  href: string | null;
  state: SideState;
  description: string | null;
  status: VitalsStatus | null;
  lastCommit: number | null;
  language: { name: string; share: number } | null;
  licence: string | null;
  /** Who leads it by the addresses used, which only a Shared bundle holds. */
  led: string | null;
  yours: number | null;
  numbers: ComparisonNumbers;
  /** The median days between the releases of the last twelve months, as the Overview tells it. */
  releaseGap: number | null;
  /** Why a number that is null is null, when the reason is not that it was not read. */
  why: Partial<Record<Measure, string>>;
  series: Series | null;
  people: ComparisonPerson[];
  peopleTotal: number;
  age: { year: number; lines: number }[];
  reviews: { waits: number[]; pulls: number; withinDay: number | null } | null;
  tide: ReleaseTide | null;
};

export const STATE_WORDS: Record<SideState, string> = {
  ready: "",
  reading: "Being read…",
  queued: "Waiting to be read…",
  unread: "Not read yet",
  failed: "Could not be read",
  not_found: "Not found",
  private: "Private: you cannot open it",
};

function stateOf(lookup: Lookup): SideState {
  if (lookup.status === "not_found") return "not_found";
  if (lookup.status === "private") return "private";
  if (lookup.report) return "ready";
  if (lookup.build?.state === "running") return "reading";
  if (lookup.build?.state === "queued") return "queued";
  if (lookup.build?.state === "failed") return "failed";
  return "unread";
}

export function sideOfAnswer(side: ComparisonSide): Side {
  const { lookup, words } = side;
  const state = stateOf(lookup);
  const id = `${lookup.owner}/${lookup.name}`;
  return {
    id,
    owner: lookup.owner,
    name: lookup.name,
    href: state === "ready" || state === "reading" ? `/gh/${id}` : null,
    state,
    description: words.description,
    status: words.status,
    lastCommit: words.lastCommit,
    language: words.language,
    licence: words.licence,
    led: null,
    yours: side.yours,
    numbers: side.numbers,
    releaseGap: side.releaseGap,
    why: {},
    series: side.weeks ? { from: side.weeks.from, step: "week", values: side.weeks.commits } : null,
    people: side.people,
    peopleTotal: side.peopleTotal,
    age: side.age,
    reviews: side.reviews,
    tide: side.tide,
  };
}

export const sidesOf = (comparison: Comparison): Side[] => comparison.sides.map(sideOfAnswer);

const answerOf = <T>(report: Report, key: string): T | null =>
  (report.data[key] as T | null | undefined) ?? null;

/** A Report of a Shared compare bundle, which holds its Vitals and what GitHub said, and no more. */
export function sideOfReport(report: Report): Side {
  const vitals = answerOf<Vitals>(report, "/api/vitals?");
  const responses = answerOf<Responses>(report, "/api/responses?");
  const affiliation = answerOf<Affiliation>(report, "/api/affiliation?");
  const signals = answerOf<Signals>(report, "/api/signals?");
  const full = /^[\w.-]+\/[\w.-]+$/.test(report.meta.name);
  const [owner = "", name = report.meta.name] = full
    ? report.meta.name.split("/")
    : ["", report.meta.name];
  const months = vitals?.months ?? [];
  const knowledge = vitals?.knowledge;
  const asked = responses ? NOT_IN_LINK : NOT_ASKED;
  return {
    id: report.meta.name,
    owner,
    name,
    href: full ? `/gh/${report.meta.name}` : null,
    state: "ready",
    description: null,
    status: responses?.archived ? "archived" : (vitals?.status ?? null),
    lastCommit: vitals?.last_commit ?? null,
    language: null,
    licence: null,
    led:
      affiliation && affiliation.commits > 0
        ? affiliation.lead
          ? `Company-led, ${affiliation.lead}`
          : "Community"
        : null,
    yours: null,
    numbers: {
      maintainers: vitals?.maintainers.length ?? null,
      busFactor: vitals?.bus_factor ?? null,
      people: null,
      lines: vitals?.code_lines ?? null,
      stars: responses?.stars ?? null,
      commits: vitals ? months.slice(-12).reduce((n, m) => n + m.commits, 0) : null,
      merged: null,
      firstReview:
        responses?.pulls.typical_review_hours == null
          ? null
          : responses.pulls.typical_review_hours * 3600,
      releases: vitals?.releases.in_year ?? null,
      withoutActiveOwner: knowledge && knowledge.lines > 0 ? 1 - knowledge.active_share : null,
      oldCode: null,
      scorecard: signals?.scorecard?.score ?? null,
    },
    releaseGap: vitals?.releases.typical_gap_days ?? null,
    why: {
      people: NOT_IN_LINK,
      merged: NOT_IN_LINK,
      oldCode: NOT_IN_LINK,
      scorecard: asked,
      stars: asked,
      firstReview: asked,
    },
    series: months.length
      ? { from: months[0]!.start, step: "month", values: months.map((m) => m.commits) }
      : null,
    people: [],
    peopleTotal: 0,
    age: [],
    reviews: null,
    tide: null,
  };
}

/** A number where room is short: in full under 10,000, then in k and M with one decimal under a hundred. */
export function amount(n: number): string {
  if (n < 10_000) return grouped(n);
  const [unit, size] = n >= 1e6 ? ["M", 1e6] : ["k", 1e3];
  const v = n / Number(size);
  return v >= 100 ? compact(n) : `${Math.round(v * 10) / 10}${unit}`;
}

export const percent = (share: number): string => `${Math.round(share * 100)}%`;

export const wait = (seconds: number): string => hours(seconds / 3600);

const SPELLED = [
  "no",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];

export const spelled = (n: number): string => SPELLED[n] ?? grouped(n);

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

type Row = {
  key: Measure;
  name: string;
  note: string;
  words: (v: number) => string;
  /** What "has 8 times the …" counts. */
  what?: string;
};

/** The twelve numbers in the order they are told. */
export function measures(oldBefore: number): Row[] {
  return [
    {
      key: "maintainers",
      name: "Maintainers",
      note: "3 commits in 90 days",
      words: grouped,
      what: "Maintainers",
    },
    { key: "busFactor", name: "Bus Factor", note: "behind 80% of commits", words: grouped },
    { key: "people", name: "People", note: "in 12 months", words: grouped, what: "people" },
    { key: "lines", name: "Lines", note: "in the code now", words: amount, what: "code" },
    { key: "stars", name: "Stars", note: "on GitHub", words: amount, what: "stars" },
    { key: "commits", name: "Commits", note: "in 12 months", words: grouped, what: "commits" },
    {
      key: "merged",
      name: "Pull requests merged",
      note: "in 12 months",
      words: grouped,
      what: "merged pull requests",
    },
    { key: "firstReview", name: "First review", note: "median wait", words: wait },
    { key: "releases", name: "Releases", note: "in 12 months", words: grouped, what: "releases" },
    {
      key: "withoutActiveOwner",
      name: "Without an Active owner",
      note: "share of the lines",
      words: percent,
    },
    {
      key: "oldCode",
      name: `Written before ${oldBefore}`,
      note: "share of the lines",
      words: percent,
    },
    {
      key: "scorecard",
      name: "OpenSSF Scorecard",
      note: "of 10",
      words: (v) => v.toFixed(1),
    },
  ];
}

/** A side's number in words, and why when there is none. */
export function valueWords(side: Side, row: Row): { text: string; known: boolean } {
  const v = side.numbers[row.key];
  if (v !== null) return { text: row.words(v), known: true };
  return {
    text: side.state === "ready" ? (side.why[row.key] ?? NOT_READ) : STATE_WORDS[side.state],
    known: false,
  };
}

const timesOf = (t: number): string =>
  `${t >= 10 ? grouped(Math.round(t)) : Number(t.toFixed(1))} times`;

/** How much more or less `other` is than `base`: "7.8 times", "69 times smaller", "the same". */
export function timesWords(base: number | null, other: number | null): string {
  if (base === null || other === null) return "";
  if (base === other) return "the same";
  if (base === 0) return "more";
  if (other === 0) return "none";
  const t = other / base;
  if (t > 1.05) return timesOf(t);
  if (t < 0.95) return `${timesOf(1 / t)} smaller`;
  return "the same";
}

const soonerWords = (base: number | null, other: number | null): string => {
  if (base === null || other === null) return "";
  if (base === other) return "the same";
  return other < base ? "sooner" : "later";
};

const distance = (base: number | null, other: number | null): number => {
  if (base === null || other === null) return -1;
  if (base === other) return 0;
  if (base <= 0 || other <= 0) return 10;
  return Math.abs(Math.log(other / base));
};

export type NumberRow = {
  key: Measure;
  name: string;
  note: string;
  values: { text: string; known: boolean }[];
  times: string;
};

/** Every number of each side, the furthest apart first; rows nobody has are left out. */
export function numberRows(sides: Side[], oldBefore: number): NumberRow[] {
  const [a, b] = sides;
  return measures(oldBefore)
    .filter((m) => sides.some((s) => s.numbers[m.key] !== null))
    .map((m, i) => ({
      row: m,
      order: i,
      far: distance(a?.numbers[m.key] ?? null, b?.numbers[m.key] ?? null),
    }))
    .sort((x, y) => y.far - x.far || x.order - y.order)
    .map(({ row }) => ({
      key: row.key,
      name: row.name,
      note: row.note,
      values: sides.map((s) => valueWords(s, row)),
      times:
        row.key === "firstReview"
          ? soonerWords(a?.numbers[row.key] ?? null, b?.numbers[row.key] ?? null)
          : timesWords(a?.numbers[row.key] ?? null, b?.numbers[row.key] ?? null),
    }));
}

export type ApartData = {
  rows: { id: string; name: string; what: string; values: (number | null)[]; words: string[] }[];
  /** Numbers that cannot be measured from the first repository, told in words. */
  outside: { name: string; words: string }[];
  /** The first repository's numbers that no other has one to stand against yet. */
  alone: string[];
};

/** The numbers measured from the first repository, which is the line down the page. */
export function apartData(sides: Side[], oldBefore: number): ApartData {
  const out: ApartData = { rows: [], outside: [], alone: [] };
  for (const m of measures(oldBefore)) {
    if (!sides.some((s) => s.numbers[m.key] !== null)) continue;
    const values = sides.map((s) => s.numbers[m.key]);
    const words = sides.map((s) => valueWords(s, m).text);
    if (values[0] !== null && values.slice(1).every((v) => v === null))
      out.alone.push(`${m.name} ${words[0]}`);
    else if (values[0]) out.rows.push({ id: m.key, name: m.name, what: m.note, values, words });
    else
      out.outside.push({
        name: m.name,
        words: sides
          .flatMap((s, i) => (s.state === "ready" ? [`${s.name} ${words[i]}`] : []))
          .join(", "),
      });
  }
  return out;
}

const names = (sides: Side[]) =>
  sides.length === 2
    ? `${sides[0]!.name} and ${sides[1]!.name}`
    : `${sides
        .slice(0, -1)
        .map((s) => s.name)
        .join(", ")} and ${sides.at(-1)!.name}`;

type Furthest = { side: Side; what: string; times: number };

function furthest(sides: Side[]): Furthest | null {
  const base = sides[0]!;
  let best: Furthest | null = null;
  for (const m of measures(0)) {
    if (!m.what) continue;
    const from = base.numbers[m.key];
    for (const side of sides.slice(1)) {
      const to = side.numbers[m.key];
      if (!from || !to) continue;
      const times = to / from;
      if (!best || Math.abs(Math.log(times)) > Math.abs(Math.log(best.times)))
        best = { side, what: m.what, times };
    }
  }
  return best;
}

const whole = (times: number): string => {
  const n = Math.round(times);
  return n <= 12 ? spelled(n) : grouped(n);
};

/** A sentence about one side beside another; `about` is null when it is about both. */
type Said = { text: string; about: Side | null; beside: Side };

function furthestWords(found: Furthest, base: Side): Said {
  const { side, what } = found;
  const more = found.times >= 1;
  const [about, beside, by] = more ? [side, base, found.times] : [base, side, 1 / found.times];
  if (by < 1.8) return { text: `${names([base, side])} are much of a size`, about: null, beside };
  return {
    text: `${about.name} has ${whole(by)} times the ${what} of ${beside.name}`,
    about,
    beside,
  };
}

function sizeWords(a: Side, b: Side): Said | null {
  const ratios = (["lines", "commits", "people"] as const).map((k) => {
    const from = a.numbers[k];
    const to = b.numbers[k];
    return from && to ? to / from : null;
  });
  if (ratios.some((r) => r === null)) return null;
  const all = ratios as number[];
  if (all.every((r) => r < 1 / 1.5)) return sizeWords(b, a);
  if (!all.every((r) => r >= 1.5))
    return all.every((r) => r <= 1.5 && r >= 1 / 1.5)
      ? { text: `${names([a, b])} are much of a size`, about: null, beside: b }
      : null;
  const low = whole(Math.min(...all));
  const high = whole(Math.max(...all));
  const times = low === high ? low : `${low} to ${high}`;
  return {
    text: `${b.name} has ${times} times the code, commits and people of ${a.name}`,
    about: b,
    beside: a,
  };
}

/** What two repositories are headed with, and which of them it is about. */
function headed(sides: Side[]): Said | null {
  const [a, b] = sides as [Side, Side];
  if (sides.some((s) => s.state !== "ready" && s.state !== "reading")) return null;
  const size = sizeWords(a, b);
  if (size) return size;
  const found = furthest(sides);
  return found ? furthestWords(found, a) : null;
}

/** The sentence a comparison is headed with. */
export function leadOf(sides: Side[]): string {
  const ready = sides.filter((s) => s.state === "ready" || s.state === "reading");
  if (ready.length < sides.length) return `${names(sides)}, side by side`;
  if (sides.length === 2) return headed(sides)?.text ?? `${names(sides)}, side by side`;
  const measured = (["lines", "commits"] as const).find((k) =>
    sides.every((s) => s.numbers[k] !== null),
  );
  if (!measured) return `${names(sides)}, side by side`;
  const by = [...sides].sort((a, b) => a.numbers[measured]! - b.numbers[measured]!);
  const smallest = by[0]!;
  const reviewed = sides.filter((s) => s.numbers.firstReview !== null);
  if (reviewed.length < 2)
    return `${smallest.name} is the smallest, ${by.at(-1)!.name} the largest`;
  const fastest = [...reviewed].sort((a, b) => a.numbers.firstReview! - b.numbers.firstReview!)[0]!;
  return fastest === smallest
    ? `${smallest.name} is the smallest and reviews the fastest`
    : `${smallest.name} is the smallest, ${fastest.name} reviews the fastest`;
}

/** The line under the heading: how what stands below was counted. */
export function subOf(sides: Side[], phone = false): string {
  if (sides.length > 2)
    return phone
      ? `Two fit beside each other. Choose which one stands beside ${sides[0]!.name}, the others keep their marks on the lines.`
      : "Every row is counted the same way for each. Nothing is added up to a score.";
  const counted = phone
    ? "Every pair below has one scale."
    : "Both are counted the same way, over the same 12 months.";
  const said = sides.length === 2 ? headed(sides) : null;
  const own = said?.about?.numbers.withoutActiveOwner;
  const other = said?.beside.numbers.withoutActiveOwner;
  if (own == null || other == null || Math.abs(own - other) < 0.05) return counted;
  return own < other
    ? `More of its code is looked after, too. ${counted}`
    : `Less of its code is looked after, though. ${counted}`;
}

export function apartFinding(sides: Side[]): string {
  const found = furthest(sides);
  const base = sides[0]!;
  if (!found || (found.times < 1.95 && found.times > 0.55))
    return `How far the others are from ${base.name}`;
  const { text, about, beside } = furthestWords(found, base);
  const from = beside.numbers.firstReview;
  const to = about?.numbers.firstReview;
  return from && to && to / from >= 1.95 ? `${text} and ${whole(to / from)} times the wait` : text;
}

const busiest = (series: Series): string | null => {
  const months = new Map<string, number>();
  series.values.forEach((v, i) => {
    const d = new Date((series.from + i * (series.step === "week" ? 7 : 30.44) * 86_400) * 1000);
    const key = `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
    months.set(key, (months.get(key) ?? 0) + v);
  });
  const [top] = [...months].sort((a, b) => b[1] - a[1]);
  return top && top[1] > 0 ? top[0] : null;
};

export function commitsFinding(sides: Side[]): { title: string; note: string } {
  const [a, b] = sides as [Side, Side];
  const each =
    a.series?.step === "month" ? "Each month of two years." : "Each week of three years.";
  const busy = [a, b].flatMap((s) => {
    const month = s.series ? busiest(s.series) : null;
    return month ? [{ name: s.name, month }] : [];
  });
  const note =
    busy.length === 2
      ? `${each} ${busy[0]!.name} was busiest in ${busy[0]!.month}, ${busy[1]!.name} in ${busy[1]!.month}.`
      : each;
  const from = a.numbers.commits;
  const to = b.numbers.commits;
  if (from === null || to === null) return { title: "How often they commit", note };
  const none = from === 0 ? a : to === 0 ? b : null;
  if (none) return { title: `${none.name} had no commit in 12 months`, note };
  const [more, times] = to >= from ? [b, to / from] : [a, from / to];
  return {
    title:
      times >= 1.5
        ? `${more.name} makes ${times >= 10 ? grouped(times) : Number(times.toFixed(1))} times the commits`
        : `${names([a, b])} commit about as often`,
    note,
  };
}

export function peopleFinding(sides: Side[]): { title: string; note: string } {
  const [a, b] = sides as [Side, Side];
  const cut = sides
    .filter((s) => s.peopleTotal > s.people.length)
    .map((s) => ` Of ${s.name}’s people, the ${grouped(s.people.length)} with the most are drawn.`)
    .join("");
  const note = `A circle is a person, as large as their commits. The strong ones made 80% together: that is the Bus Factor.${cut}`;
  const x = a.numbers.busFactor;
  const y = b.numbers.busFactor;
  if (x === null || y === null) return { title: "Who makes the commits", note };
  return {
    title: `${grouped(x)} ${x === 1 ? "person makes" : "people make"} 80% of ${a.name}, ${grouped(y)} ${y === 1 ? "makes" : "make"} 80% of ${b.name}`,
    note,
  };
}

/** "A quarter", "Half", "Most": a share as it is said at the start of a sentence. */
export function fraction(share: number): string {
  if (share >= 0.9995) return "All";
  if (share >= 0.95) return "Nearly all";
  if (share >= 0.72) return "Most";
  if (share >= 0.6) return "Two thirds";
  if (share >= 0.45) return "Half";
  if (share >= 0.3) return "A third";
  if (share >= 0.22) return "A quarter";
  if (share >= 0.17) return "A fifth";
  return percent(share);
}

const larger = (sides: Side[], key: Measure): { side: Side; value: number } | null => {
  const known = sides.flatMap((side) => {
    const value = side.numbers[key];
    return value === null ? [] : [{ side, value }];
  });
  return known.sort((a, b) => b.value - a.value)[0] ?? null;
};

export function landFinding(sides: Side[], phone = false): { title: string; note: string } {
  const note = `The land is as large as the code. The flat grey part ${
    phone ? "has nobody Active." : "was mostly written by people who are Quiet or Gone."
  }`;
  const most = larger(sides, "withoutActiveOwner");
  if (!most) return { title: "Who looks after the code", note };
  return {
    title:
      most.value < 0.05
        ? "Somebody Active looks after almost all of both"
        : `${fraction(most.value)} of ${most.side.name} has no Active owner`,
    note,
  };
}

export function ageFinding(
  sides: Side[],
  oldBefore: number,
  phone = false,
): { title: string; note: string } {
  const note = phone
    ? "A layer is a year, as thick as its share of the lines."
    : "The code cut open: a layer is a year, as thick as its share of the lines, the oldest at the bottom.";
  const most = larger(sides, "oldCode");
  if (!most) return { title: "When it was written", note };
  return {
    title:
      most.value < 0.05
        ? `Nearly all of both was written since ${oldBefore}`
        : `${fraction(most.value)} of ${most.side.name} is older than ${oldBefore}`,
    note,
  };
}

export function reviewFinding(sides: Side[], phone = false): { title: string; note: string } {
  const note = phone
    ? "How long the first review took. The line is the median."
    : "How long the first review took, for every pull request opened in 12 months that got one.";
  const [a, b] = sides as [Side, Side];
  const x = a.numbers.firstReview;
  const y = b.numbers.firstReview;
  if (x === null || y === null) return { title: "The first review", note };
  const [fast, times] = x <= y ? [a, y / Math.max(1, x)] : [b, x / Math.max(1, y)];
  return {
    title:
      times >= 1.15
        ? `${fast.name} answers a pull request sooner`
        : "Both answer a pull request about as fast",
    note,
  };
}

/** How often a side releases: the median days between its releases, else the year shared out between them. */
function period(side: Side): { every: string; unit: string } {
  const releases = side.numbers.releases ?? 0;
  if (releases <= 1) return { every: "once a year", unit: "" };
  const days = side.releaseGap ?? 365 / releases;
  if (days < 2) return { every: "every day or so", unit: "" };
  if (Math.round(days) === 7) return { every: "every week", unit: "" };
  if (days < 14) return { every: `every ${spelled(Math.round(days))}`, unit: "days" };
  if (days < 75) return { every: `every ${spelled(Math.round(days / 7))}`, unit: "weeks" };
  return { every: `every ${spelled(Math.round(days / 30))}`, unit: "months" };
}

export function releaseFinding(sides: Side[]): { title: string; note: string } {
  const note = "Commits wait and pile up until a release takes them. A strong line is a release.";
  const [a, b] = sides as [Side, Side];
  const x = a.numbers.releases;
  const y = b.numbers.releases;
  if (x === null || y === null) return { title: "How they release", note };
  const none = x === 0 ? a : y === 0 ? b : null;
  if (none)
    return {
      title:
        x === 0 && y === 0
          ? "Neither has released in 12 months"
          : `${none.name} has not released in 12 months`,
      note,
    };
  const [first, second] = y > x ? [b, a] : [a, b];
  const p = period(first);
  const q = period(second);
  const said = (words: { every: string; unit: string }) =>
    words.unit ? `${words.every} ${words.unit}` : words.every;
  return {
    title: `${first.name} releases ${said(p)}, ${second.name} ${p.unit && p.unit === q.unit ? q.every : said(q)}`,
    note,
  };
}

/** The lines by year as the layers drawn: the six newest years and everything before them. */
export function ageBins(age: Side["age"], at: number): { name: string; lines: number }[] {
  const year = new Date(at * 1000).getUTCFullYear();
  const lines = (keep: (y: number) => boolean) =>
    age.reduce((n, q) => n + (keep(q.year) ? q.lines : 0), 0);
  return [
    ...Array.from({ length: 6 }, (_, i) => ({
      name: String(year - i),
      lines: lines((y) => y === year - i || (i === 0 && y > year)),
    })),
    { name: `${year - 6} and before`, lines: lines((y) => y <= year - 6) },
  ];
}

export type WordRow = {
  label: string;
  short: string;
  cells: { text: string; kind: "word" | "you" | "none"; status?: VitalsStatus; href?: string }[];
};

export const STATUS_WORDS: Record<VitalsStatus, string> = {
  active: "Active",
  quiet: "Quiet",
  abandoned: "No commits in a year",
  archived: "Archived",
};

/** What is a word and not an amount. */
export function wordRows(sides: Side[], at: number): WordRow[] {
  const cell = (side: Side, text: string | null, missing = NOT_READ): WordRow["cells"][number] =>
    text === null
      ? { text: side.state === "ready" ? missing : STATE_WORDS[side.state], kind: "none" }
      : { text, kind: "word" };
  const rows: WordRow[] = [
    {
      label: "Status",
      short: "Status",
      cells: sides.map((s) =>
        s.status ? { text: STATUS_WORDS[s.status], kind: "word", status: s.status } : cell(s, null),
      ),
    },
    {
      label: "Last commit",
      short: "Last commit",
      cells: sides.map((s) => cell(s, s.lastCommit === null ? null : ago(at, s.lastCommit))),
    },
    {
      label: "Mostly written in",
      short: "Written in",
      cells: sides.map((s) =>
        cell(s, s.language ? `${s.language.name}, ${percent(s.language.share)}` : null),
      ),
    },
    {
      label: "Licence",
      short: "Licence",
      cells: sides.map((s) =>
        cell(s, s.licence, s.numbers.stars === null ? NOT_READ : "None named"),
      ),
    },
  ];
  if (sides.some((s) => s.led !== null))
    rows.push({ label: "Led by", short: "Led by", cells: sides.map((s) => cell(s, s.led)) });
  if (sides.some((s) => s.yours !== null))
    rows.push({
      label: "Yours in 12 months",
      short: "Yours in 12 months",
      cells: sides.map((s) =>
        s.yours === null
          ? cell(s, null)
          : s.yours === 0
            ? { text: "None", kind: "none" }
            : {
                text: `${grouped(s.yours)} ${s.yours === 1 ? "commit" : "commits"}`,
                kind: "you",
                ...(s.href ? { href: s.href } : {}),
              },
      ),
    });
  return rows.filter((r) => r.cells.some((c) => c.kind !== "none"));
}
