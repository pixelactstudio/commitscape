import type { NeedGroup, NeedItem } from "@commitscape/data";
import { NEED_GROUPS, needGroupOf } from "@commitscape/data";

const DAY = 86_400;

const MONTHS = [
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
];

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

export const numberWord = (n: number) => WORDS[n] ?? n.toLocaleString("en-US");

export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const counted = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

const dayOf = (at: number) => Math.floor(at / DAY);

export const dateWords = (at: number, now: number) => {
  const d = new Date(at * 1000);
  return d.getUTCFullYear() === new Date(now * 1000).getUTCFullYear()
    ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
    : `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

/** How long ago a moment was, in words; days are UTC days, so the server and the browser say the same. */
export function whenWords(at: number, now: number): string {
  const s = Math.max(0, now - at);
  const days = dayOf(now) - dayOf(at);
  if (s < 3600) return counted(Math.max(1, Math.round(s / 60)), "minute") + " ago";
  if (days <= 0) return s < 6 * 3600 ? counted(Math.round(s / 3600), "hour") + " ago" : "Today";
  if (days === 1) return "Yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return dateWords(at, now);
}

/** The same words inside a sentence. */
export const inSentence = (when: string) =>
  when === "Today" || when === "Yesterday" ? when.toLowerCase() : when;

/** When something was last opened, to say which of the pinned has waited longest. */
export function openedWords(at: number | null, now: number): string {
  if (at === null) return "not opened yet";
  const days = dayOf(now) - dayOf(at);
  if (days <= 0) return "opened today";
  if (days === 1) return "opened yesterday";
  if (days < 7) return `opened on ${WEEKDAYS[new Date(at * 1000).getUTCDay()]}`;
  return `opened on ${dateWords(at, now)}`;
}

const GROUP_WORDS: Record<NeedGroup, string> = {
  review: "to review",
  answer: "to answer",
  merge: "to merge",
  fix: "to fix",
  care: "to look after",
};

const ONE: Record<NeedItem["kind"], string> = {
  review: "A review",
  changes: "Changes asked for",
  checks: "Checks failed",
  approved: "Ready to merge",
  vulnerable: "A known vulnerability",
  hotspot: "A file nobody looks after",
};

export type Waits = { reason: string; action: string; href: string };

/** Why a repository waits, the one thing to do about it and where that leads; `at` is the repository's page. */
export function waitsIn(items: readonly NeedItem[], at: string): Waits | null {
  const [first] = items;
  if (!first) return null;
  if (items.length === 1) {
    if (first.kind === "vulnerable")
      return {
        reason: ONE.vulnerable,
        action: first.fixed ? "See the fix" : "See it",
        href: `${at}?screen=deps`,
      };
    if (first.kind === "hotspot")
      return {
        reason: ONE.hotspot,
        action: "See the file",
        href: `${at}?screen=code&code=${encodeURIComponent(first.path)}`,
      };
    return {
      reason: ONE[first.kind],
      action: "See it",
      href: `${at}?screen=pulls&pr=${first.number}`,
    };
  }
  const by = NEED_GROUPS.map((group) => ({
    group,
    n: items.filter((item) => needGroupOf(item) === group).length,
  })).filter((g) => g.n > 0);
  const lead = by[0]!;
  const rest = items.length - lead.n;
  return {
    reason: `${lead.n} ${GROUP_WORDS[lead.group]}${rest > 0 ? `, ${rest} more` : ""}`,
    action: "See them",
    href: items.every((item) => "number" in item) ? `${at}?screen=pulls` : "/dashboard",
  };
}

/** The sentence over the list of repositories, and the one under it. */
export function waitingWords(
  waiting: readonly { name: string; things: number }[],
  total: number,
): { title: string; line: string } {
  const yours =
    total === 1 ? "your repository" : `your ${total.toLocaleString("en-US")} repositories`;
  if (waiting.length === 0)
    return {
      title: `Nothing waits for you in ${yours}`,
      line: "Their last 12 months are below, yours in blue.",
    };
  const named = waiting.slice(0, 3).map((r, i) => {
    const things = `${numberWord(r.things)}${i === 0 ? (r.things === 1 ? " thing" : " things") : ""}`;
    return `${r.name} for ${things}`;
  });
  const more = waiting.length - named.length;
  return {
    title:
      total === 1
        ? "Your repository waits for you"
        : `${capital(numberWord(waiting.length))} of ${yours} ${waiting.length === 1 ? "waits" : "wait"} for you`,
    line: `${named.join(", ")}${more > 0 ? ` and ${numberWord(more)} more` : ""}.`,
  };
}
