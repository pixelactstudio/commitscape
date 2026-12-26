import {
  madeBy,
  upgradeStep,
  type LatelyEvent,
  type MyRepository,
  type NeedItem,
  type PersonDays,
  type PersonRepositoryDays,
} from "@commitscape/data";
import { withinDayAgo } from "../../format";
import { capital, grouped, longDate, percent, plural, word } from "../overview/words";

const DAY = 86_400;

const sum = (a: readonly number[]) => a.reduce((x, y) => x + y, 0);

export const repoName = (id: string): string => id.slice(id.indexOf("/") + 1);

/** How long something has waited, as short as a column. */
export function age(at: number | null, now: number): string {
  if (at === null) return "";
  const s = Math.max(0, now - at);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < DAY) return `${Math.round(s / 3600)}h`;
  const days = Math.round(s / DAY);
  if (days < 30) return `${days}d`;
  if (days < 730) return `${Math.round(days / 30)}mo`;
  return `${Math.floor(days / 365)}y`;
}

const listed = (names: readonly string[]) =>
  names.length <= 1
    ? (names[0] ?? "")
    : names.length === 2
      ? `${names[0]} and ${names[1]}`
      : `${names[0]}, ${names[1]} and ${plural(names.length - 2, "other")}`;

export type NeedWords = {
  title: string;
  reason: string;
  action: string;
  href: string;
};

/** What one thing that waits is, why it is the reader's, and where to do it. */
export function needWords(item: NeedItem): NeedWords {
  if (item.kind === "vulnerable") {
    const severity =
      item.severity === "unknown" ? "Severity not rated." : `${capital(item.severity)} severity.`;
    const step = item.version && item.fixed ? upgradeStep(item.version, item.fixed) : null;
    const fix = item.fixed
      ? `${item.fixed} fixes it${step ? `, a ${step} upgrade` : ""}.`
      : "No fixed version yet.";
    const more = item.advisories > 1 ? ` ${grouped(item.advisories)} advisories.` : "";
    return {
      title: `${item.name}${item.version ? ` ${item.version}` : ""} has a known vulnerability`,
      reason: `${severity} ${fix}${more}`,
      action: item.fixed ? "See the fix" : "See it",
      href: `/gh/${item.repo}?screen=deps`,
    };
  }
  if (item.kind === "hotspot")
    return {
      title: `${item.path} lost its main owner`,
      reason: `${item.owner} has gone. You made ${grouped(item.yours)} of its ${plural(item.commits, "commit")}.`,
      action: "See the file",
      href: `/gh/${item.repo}?screen=code&code=${encodeURIComponent(item.path)}`,
    };
  const { checks, who, title, url } = item;
  const failed = checks?.failed ?? 0;
  const lines =
    item.additions === null || item.deletions === null ? null : item.additions + item.deletions;
  const size = [
    item.files === null ? null : plural(item.files, "file"),
    lines === null ? null : plural(lines, "line"),
  ]
    .filter(Boolean)
    .join(", ");
  if (item.kind === "review")
    return {
      title,
      reason: `${who ? `${who} asked for your review.` : "Your review was asked for."}${size ? ` ${size}.` : ""}`,
      action: "Review",
      href: url,
    };
  if (item.kind === "changes")
    return {
      title,
      reason: `${who ? `${who} asked you for changes` : "Changes were asked of you"}${failed ? `, and ${plural(failed, "check")} failed` : ""}.`,
      action: "Answer",
      href: url,
    };
  if (item.kind === "checks")
    return {
      title,
      reason: checks
        ? `Yours. ${grouped(checks.failed)} of ${plural(checks.total, "check")} failed.`
        : "Yours. A check failed.",
      action: "Open",
      href: url,
    };
  const by = listed(item.approvers);
  const passed = checks && checks.total > 0 && checks.passed === checks.total;
  return {
    title,
    reason: `Yours, approved${by ? ` by ${by}` : ""}.${passed ? " Checks passed." : ""}`,
    action: "Open",
    href: url,
  };
}

export function waitTitle(count: number): string {
  if (count === 0) return "Nothing waits for you";
  return `${capital(word(count))} ${count === 1 ? "thing waits" : "things wait"} for you`;
}

/** Where the list of what waits comes from: pull requests wherever they are on GitHub, and the rest from the repositories Home follows that have a Report. */
export const waitNote = (reports: number, checked: string | null): string =>
  `Pull requests from all of GitHub${reports === 0 ? "" : `, the rest from ${plural(reports, "repository", "repositories")} with a Report`}${checked === null ? "" : `, checked ${checked}`}.`;

const startOfDay = (at: number) => {
  const d = new Date(at * 1000);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

const daysApart = (at: number, now: number) =>
  Math.round((startOfDay(now) - startOfDay(at)) / (DAY * 1000));

const weekday = (at: number) =>
  new Date(at * 1000).toLocaleDateString("en-GB", { weekday: "long" });

export const clock = (at: number) =>
  new Date(at * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** How long ago, in words. */
export function ago(at: number, now: number): string {
  const s = Math.max(0, now - at);
  if (s < DAY) return withinDayAgo(s);
  return `${plural(Math.round(s / DAY), "day")} ago`;
}

/** The day a heading of the feed names, on the reader's own clock. */
export function dayLabel(at: number, now: number): string {
  const days = daysApart(at, now);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return weekday(at);
  return longDate(at);
}

export function sinceTitle(since: number, first: boolean, now: number): string {
  if (first) return "The last seven days";
  const days = daysApart(since, now);
  if (days <= 0) return `Since you were here at ${clock(since)}`;
  if (days === 1) return "Since you were here yesterday";
  if (days < 7) return `Since you were here on ${weekday(since)}`;
  return `Since you were here on ${longDate(since)}`;
}

export function when(event: Pick<LatelyEvent, "at" | "repo">, now: number): string {
  const time = daysApart(event.at, now) > 0 ? clock(event.at) : ago(event.at, now);
  return `${time} in ${repoName(event.repo)}`;
}

const DID: Record<"opened" | "merged" | "closed" | "review" | "approved" | "changes", string> = {
  opened: "opened",
  merged: "merged",
  closed: "closed",
  review: "reviewed",
  approved: "approved",
  changes: "asked for changes on",
};

/** One thing that happened, as one sentence, who first. */
export function feedText(event: LatelyEvent): string {
  const who = event.yours ? "You" : (event.who ?? "Somebody");
  if (event.kind === "release") {
    const held = event.count ? ` with ${plural(event.count, "commit")}` : "";
    const yours =
      event.count && event.yourCommits
        ? event.yourCommits === event.count
          ? ", all yours"
          : `, ${grouped(event.yourCommits)} of them yours`
        : "";
    return `${repoName(event.repo)}${event.title ? ` ${event.title}` : ""} was released${held}${yours}`;
  }
  if (event.kind === "push")
    return `${who} pushed ${event.count ? plural(event.count, "commit") : "commits"}`;
  if (event.kind === "first_commit") return `${who} made their first commit`;
  const what = event.title ? `“${event.title}”` : `pull request ${event.number ?? ""}`.trim();
  return `${who} ${DID[event.kind]} ${what}`;
}

export function feedHref(event: LatelyEvent): string | null {
  if (event.kind === "release")
    return `/gh/${event.repo}?screen=releases${event.tag ? `&tag=${encodeURIComponent(event.tag)}` : ""}`;
  return event.url;
}

export type YearTotals = { made: number; reviewed: number; count: string; title: string };

export function yearTotals(days: PersonDays): YearTotals {
  const made = sum(days.made);
  const reviewed = sum(days.reviewed);
  const total = made + reviewed;
  const before = days.before ? days.before.made + days.before.reviewed : 0;
  const change = before > 0 ? (total - before) / before : null;
  const against =
    change === null || Math.round(change * 100) === 0
      ? ""
      : `, ${percent(Math.abs(change))} ${change > 0 ? "more" : "fewer"} than the year before`;
  return {
    made,
    reviewed,
    count: plural(total, "contribution"),
    title: `${plural(total, "contribution")} in 12 months${against}`,
  };
}

export type YourRepository = {
  id: string;
  owner: string;
  name: string;
  weeks: number[] | null;
  lastWeek: string;
  commits: number | null;
  pulls: number | null;
  reviews: number | null;
  year: number | null;
  week: number | null;
  open: number | null;
  waiting: number;
  days: number[] | null;
};

export function weekWords(repo: MyRepository): string {
  const week = repo.week;
  if (!week) return repo.state === "ready" ? "Not read" : "Not read yet";
  if (week.commits === 0)
    return week.merged ? `${grouped(week.merged)} merged, no commit` : "Nothing in seven days";
  const yours = repo.yours ? sum(repo.yours.slice(-7)) : 0;
  const by = yours >= week.commits ? ", all yours" : ` ${madeBy(week.people, week.bots)}`;
  const merged = week.merged ? `, ${grouped(week.merged)} merged` : "";
  const first = week.newcomers ? `, ${plural(week.newcomers, "first-timer")}` : "";
  return `${plural(week.commits, "commit")}${by}${merged}${first}`;
}

const weeksOf = (days: readonly number[] | null) =>
  days
    ? Array.from({ length: 52 }, (_, i) => {
        const end = days.length - (51 - i) * 7;
        return sum(days.slice(Math.max(0, end - 7), Math.max(0, end)));
      })
    : null;

const idOf = (r: Pick<PersonRepositoryDays, "owner" | "name">) =>
  `${r.owner}/${r.name}`.toLowerCase();

/** The repositories the reader worked in most over twelve months, and what is left of them. */
export function yourRepositories(
  repositories: readonly MyRepository[],
  days: PersonDays | null,
  shown = 6,
): { rows: YourRepository[]; rest: number; restContributions: number | null } {
  const mine = new Map(repositories.map((r) => [r.id.toLowerCase(), r]));
  const row = (repo: MyRepository | undefined, theirs?: PersonRepositoryDays): YourRepository => ({
    id: repo?.id ?? idOf(theirs!),
    owner: repo?.owner ?? theirs!.owner,
    name: repo?.name ?? theirs!.name,
    weeks: weeksOf(repo?.days ?? null),
    lastWeek: repo ? weekWords(repo) : "Not read",
    commits: theirs?.commits ? sum(theirs.commits) : (repo?.yourCommits ?? null),
    pulls: theirs?.opened ? sum(theirs.opened) : null,
    reviews: theirs ? sum(theirs.reviewed) : null,
    year: theirs?.total ?? null,
    week: theirs ? sum(theirs.made.slice(-7)) + sum(theirs.reviewed.slice(-7)) : null,
    open: repo?.open ?? null,
    waiting: repo?.waiting ?? 0,
    days: theirs ? theirs.made.map((v, i) => v + (theirs.reviewed[i] ?? 0)) : null,
  });
  if (days) {
    const sorted = [...days.repositories].sort((a, b) => b.total - a.total);
    const rest = sorted.slice(shown);
    return {
      rows: sorted.slice(0, shown).map((r) => row(mine.get(idOf(r)), r)),
      rest: rest.length + days.others.repositories,
      restContributions:
        rest.reduce((a, r) => a + r.total, 0) + days.others.made + days.others.reviewed,
    };
  }
  const followed = repositories
    .filter((r) => r.followed && !r.left)
    .sort((a, b) => (b.yourCommits ?? 0) - (a.yourCommits ?? 0));
  return {
    rows: followed.slice(0, shown).map((r) => row(r)),
    rest: Math.max(0, followed.length - shown),
    restContributions: null,
  };
}

export function mostWords(rows: readonly YourRepository[], total: number): string {
  const top = rows[0];
  if (!top) return "Your repositories";
  if (top.year !== null && total > 0)
    return top.year * 2 > total
      ? `Most of it went into ${top.name}`
      : `${top.name} had the most of it`;
  return `${top.name} is where you made the most commits`;
}
