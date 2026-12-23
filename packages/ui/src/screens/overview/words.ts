import type {
  Dependencies,
  Hills,
  Outline,
  PersonRef,
  PullStats,
  PullWaits,
  River,
} from "@commitscape/data";

const DAY = 86_400;

export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

export const grouped = (n: number): string => Math.round(n).toLocaleString("en-US");

/** A number where room is short: in full under 10,000, then in k or M. */
export function short(n: number): string {
  const [size, unit] = n >= 1e6 ? [1e6, "M"] : n >= 1e4 ? [1e3, "k"] : [1, ""];
  if (!unit) return grouped(n);
  const v = n / size;
  return `${v >= 100 ? Math.round(v) : Number(v.toFixed(v >= 10 && unit === "k" ? 0 : 1))}${unit}`;
}

export const word = (n: number): string => WORDS[n] ?? grouped(n);

export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export const plural = (n: number, one: string, many = `${one}s`): string =>
  `${grouped(n)} ${n === 1 ? one : many}`;

export const percent = (share: number): string => `${Math.round(share * 100)}%`;

/** A share in a sentence: the round parts have names. */
export function partOf(share: number): string {
  if (share >= 0.73 && share <= 0.77) return "three quarters";
  if (share >= 0.48 && share <= 0.52) return "half";
  return percent(share);
}

export function longDate(seconds: number): string {
  const d = new Date(seconds * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** A month by its name, with its year once it is eleven months or more behind. */
export function monthName(seconds: number, anchor: number): string {
  const d = new Date(seconds * 1000);
  const a = new Date(anchor * 1000);
  const behind = (a.getUTCFullYear() - d.getUTCFullYear()) * 12 + a.getUTCMonth() - d.getUTCMonth();
  const name = MONTHS[d.getUTCMonth()]!;
  return behind >= 12 ? `${name} ${d.getUTCFullYear()}` : name;
}

export function ago(time: number, anchor: number): string {
  const days = Math.floor(anchor / DAY) - Math.floor(time / DAY);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  if (days < 730) return `${Math.floor(days / 30)} months ago`;
  return `${Math.floor(days / 365)} years ago`;
}

export type Span = "30d" | "90d" | "1y" | "all" | "range";

export const inSpan: Record<Span, string> = {
  "30d": "in 30 days",
  "90d": "in 90 days",
  "1y": "in 12 months",
  all: "in all of it",
  range: "in these dates",
};

/** A number beside the same one of the Window before: a percentage once the older one is large enough to make one mean something. */
export function change(now: number, before: number | null | undefined): string | null {
  if (before === null || before === undefined) return null;
  const by = now - before;
  if (by === 0) return null;
  const sign = by > 0 ? "+" : "−";
  if (before >= 100) {
    const p = Math.round((Math.abs(by) * 100) / before);
    return p === 0 ? null : `${sign}${grouped(p)}%`;
  }
  return `${sign}${grouped(Math.abs(by))}`;
}

export function hillsTitle(hills: Hills, span: Span, anchor: number): string {
  const { passed, busiest } = hills;
  if (passed)
    return `${passed.folder} passed ${passed.other} in ${monthName(passed.month, anchor)}`;
  if (busiest && busiest.commits > 0) {
    const [first = "", second] = busiest.folders;
    if (second) return `${first} and ${second} took ${percent(busiest.share)} of the commits`;
    return busiest.share >= 0.995
      ? `Every commit changed ${first}`
      : `${first} took ${percent(busiest.share)} of the commits`;
  }
  return span === "all"
    ? "No commit changed a folder"
    : `Nothing changed ${span === "range" ? "in these dates" : `in these ${inSpan[span].slice(3)}`}`;
}

export type Named = (person: PersonRef) => string;

/** A person by their first name, and you as "You". */
export const namer =
  (you: number | null): Named =>
  (person) =>
    person.id === you ? "You" : (person.name.split(" ")[0] ?? person.name);

export type Run = { person: PersonRef; from: number; months: number };

/** Who made the most commits month after month, neighbouring months of one person joined. */
export function runs(river: River): Run[] {
  const out: Run[] = [];
  for (const month of river.led) {
    if (!month.person) continue;
    const last = out.at(-1);
    if (last && last.person.id === month.person.id) last.months += 1;
    else out.push({ person: month.person, from: month.start, months: 1 });
  }
  return out;
}

export const MANY_PEOPLE = 1000;

export const sharesTold = (river: River): number =>
  river.commits > 0 ? river.held / river.commits : 0;

const LED_MONTHS = 24;

function led(river: River, who: Named, anchor: number): string | null {
  const last = runs(river).slice(-3);
  if (last.length < 2) return null;
  return last
    .map((r, i) => {
      const name = who(r.person);
      if (i === 0) return `${name} led in ${monthName(r.from, anchor)}`;
      if (i === last.length - 1) return `${name} since`;
      return `${name} in ${monthName(r.from, anchor)}`;
    })
    .join(", ");
}

export type RiverWords = { title: string; list: string; note: string };

/** What the river and the list beside it say: who led when, or who made how much of it. */
export function riverWords(
  river: River,
  you: number | null,
  span: Span,
  anchor: number,
): RiverWords {
  const who = namer(you);
  const during = span === "all" ? "over all time" : inSpan[span];
  const share = percent(sharesTold(river));
  const set = river.rows.slice(0, river.bus_factor);
  const held =
    river.bus_factor === 1 && set[0]
      ? `${who(set[0].person)} made ${share}`
      : `${capital(word(river.bus_factor))} people made ${share}`;
  const counted = `Commits ${during}, and their share.`;
  if (river.people === 0)
    return { title: `Nobody committed ${during}`, list: "Nobody", note: counted };
  if (river.people > MANY_PEOPLE) {
    const band = river.bands.find((b) => b.people > 0);
    const top = river.rows[0]?.share ?? 0;
    return {
      title: band
        ? `${grouped(band.people)} of ${grouped(river.people)} authors made ${partOf(band.commits / Math.max(1, river.commits))} of it`
        : `${grouped(river.people)} authors made it`,
      list: top < 0.05 ? `Nobody made more than ${Math.max(1, Math.ceil(top * 100))}%` : held,
      note: `The ${word(Math.min(6, river.rows.length))} with the most, of ${grouped(river.commits)}.`,
    };
  }
  const only = river.rows[0];
  if (river.people === 1 && only) {
    const name = who(only.person);
    return {
      title: `${name} made every commit`,
      list: `One author ${during}`,
      note: "Commits, and their share.",
    };
  }
  const told = river.led.length <= LED_MONTHS ? led(river, who, anchor) : null;
  if (told) return { title: told, list: held, note: counted };
  const names = set.map((r) => who(r.person));
  return {
    title:
      river.bus_factor === 2 && names.length === 2
        ? `${names[0]} and ${names[1]} made ${share}`
        : held,
    list: `${capital(word(river.people))} authors ${during}`,
    note: "Commits, and their share.",
  };
}

/** The year the age of the code is told from: three before the newest, or the newest of a young repository. */
export function seamOf(newestFirst: readonly number[]): number {
  return newestFirst[Math.min(3, Math.max(0, newestFirst.length - 3))] ?? newestFirst[0] ?? 0;
}

export function ageTitle(
  newestFirst: readonly number[],
  lines: readonly number[],
  seam: number,
  byFile = false,
): string {
  const made = byFile ? "is in files added" : "was written";
  const total = lines.reduce((a, b) => a + b, 0);
  const older = lines.reduce((a, b, i) => a + (newestFirst[i]! < seam ? b : 0), 0);
  if (newestFirst.length < 2) return `All of the code ${made} in ${newestFirst[0]}`;
  if (older === 0) return `All of the code ${made} since ${seam}`;
  if (older === total) return `All of the code ${made} before ${seam}`;
  return `${Math.max(1, Math.min(99, Math.round((older * 100) / total)))}% of the code ${made} before ${seam}`;
}

export type FindingFact = {
  key: "left" | "people" | "packages" | "idle" | "review";
  level: "act" | "watch" | "good";
  title: string;
  reason: string;
  action: string;
  to: { screen: "code" | "people" | "deps" | "pulls"; code?: string; tab?: string };
};

const YEAR = 365 * DAY;
const SLOW_REVIEW = 12 * 3600;

export function waitWords(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${Math.max(1, minutes)}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours}h ${minutes % 60}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days}d ${hours % 24}h` : `${days}d`;
}

const names = (list: readonly string[]): string =>
  list.length === 1
    ? list[0]!
    : list.length <= 3
      ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`
      : `${list.slice(0, 2).join(", ")} and ${grouped(list.length - 2)} more`;

const beforeWords = (span: Span, waited: PullWaits["span"]): string =>
  span === "1y"
    ? "in the 12 months before"
    : waited.until - (waited.since ?? 0) > YEAR
      ? "in the same time before"
      : "on the same days a year before";

/** What in a repository is worth opening first, from written rules, the most pressing first. */
export function findings({
  outline,
  you,
  anchor,
  span,
  deps,
  stats,
  waits,
}: {
  outline: Outline;
  you: number | null;
  anchor: number;
  span: Span;
  deps?: Dependencies | null;
  stats?: PullStats | null;
  waits?: PullWaits | null;
}): FindingFact[] {
  const out: FindingFact[] = [];
  const left = outline.left_behind;
  if (left) {
    const { owner } = left;
    const mine = owner.person.id === you;
    out.push({
      key: "left",
      level: "act",
      title: `${left.folder.replace(/\/$/, "")} has no Active owner`,
      reason: `${mine ? "You" : owner.person.name} made ${percent(owner.share)} of its commits and ${owner.state === "gone" ? (mine ? "are Gone" : "has gone") : mine ? "are Quiet" : "is Quiet"}. ${left.since === 0 ? "No commit has changed it since." : `${plural(left.since, "commit")} changed it since.`}`,
      action: left.next ? "See who knows it next" : "Open the folder",
      to: { screen: "code", code: `${left.folder.replace(/\/$/, "")}/` },
    });
  }
  const bus = outline.bus_factor;
  if (!left && bus !== null && bus <= 2 && outline.year.people > bus) {
    const set = outline.year_people.slice(0, bus);
    const held = set.reduce((a, p) => a + p.commits, 0);
    out.push({
      key: "people",
      level: "watch",
      title: `${capital(word(bus))} ${bus === 1 ? "person" : "people"} made ${percent(held / Math.max(1, outline.year.commits))} of the commits`,
      reason: `${set.map((p) => `${p.person.id === you ? "You" : p.person.name} ${grouped(p.commits)}`).join(" and ")}, of ${grouped(outline.year.commits)}.`,
      action: "See who else knows it",
      to: { screen: "people" },
    });
  }
  const stale = (deps?.packages ?? []).filter(
    (p) => !p.dev && p.latest_at !== null && anchor - p.latest_at > YEAR,
  );
  if (stale.length)
    out.push({
      key: "packages",
      level: "watch",
      title: `${plural(stale.length, "package has", "packages have")} had no release in a year`,
      reason: `${names(stale.map((p) => p.name))}, ${stale.length === 1 ? "" : stale.length === 2 ? "both " : "all "}in production.`,
      action: "Open dependencies",
      to: { screen: "deps" },
    });
  if (stats && stats.idle > 0)
    out.push({
      key: "idle",
      level: "watch",
      title: `${plural(stats.idle, "pull request is", "pull requests are")} Idle`,
      reason: `Nobody has touched ${stats.idle === 1 ? "it" : "them"} for 90 days.`,
      action: "Open pull requests",
      to: { screen: "pulls" },
    });
  const pickup = waits?.read ? waits.steps.find((s) => s.stage === "pickup") : undefined;
  if (pickup && pickup.median !== null) {
    const before = pickup.before?.median ?? null;
    const slower =
      pickup.median > SLOW_REVIEW || (before !== null && pickup.median > before * 1.25);
    out.push({
      key: "review",
      level: slower ? "watch" : "good",
      title: `First reviews come in ${waitWords(pickup.median)}`,
      reason:
        before !== null && span !== "all"
          ? `It was ${waitWords(before)} ${beforeWords(span, waits!.span)}.`
          : `By the median, of ${plural(pickup.n, "merged pull request")} somebody reviewed.`,
      action: "See how long each step takes",
      to: { screen: "pulls", tab: "insights" },
    });
  }
  return out;
}

export const firstNames = (people: readonly PersonRef[], you: number | null): string => {
  const who = namer(you);
  return people.map((p, i) => (p.id === you && i > 0 ? "you" : who(p))).join(", ");
};
