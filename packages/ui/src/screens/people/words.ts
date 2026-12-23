import type { ReviewPairs, YearOfPeople } from "@commitscape/data";
import { grouped, withinDayAgo } from "../../format";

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
];

/** A count in words up to ten, in figures past it. */
export const spelled = (n: number): string => SPELLED[n] ?? grouped(n);

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export const firstName = (name: string): string => name.split(/\s+/)[0] || name;

const SPANS: Record<string, string> = { "30d": "30 days", "90d": "90 days", "1y": "12 months" };

/** The Window as a column head: "12 months", "Your dates"; null for all time. */
export const windowName = (window: string): string | null =>
  window === "all" ? null : (SPANS[window] ?? "Your dates");

/** The Window after a count: "in 12 months", "in all", "in these dates". */
export const inWindow = (window: string): string =>
  window === "all" ? "in all" : `in ${SPANS[window] ?? "these dates"}`;

/** A share of something as "35%", "4.0%" or "<0.1%". */
export function percent(part: number): string {
  const p = part * 100;
  if (p === 0) return "0%";
  if (p < 0.1) return "<0.1%";
  return p < 10 ? `${p.toFixed(1)}%` : `${Math.round(p)}%`;
}

const FRACTIONS: [number, string][] = [
  [1 / 4, "a quarter"],
  [1 / 3, "a third"],
  [1 / 2, "half"],
  [2 / 3, "two thirds"],
  [3 / 4, "three quarters"],
];

/** A share as people say it: "a quarter", else "41%". */
export function fraction(part: number): string {
  const found = FRACTIONS.find(([at]) => Math.abs(part - at) < 0.025);
  if (found) return found[1];
  return part > 0 && part < 0.01 ? "less than 1%" : `${Math.round(part * 100)}%`;
}

export function peopleTitle(c: { people: number; active: number }, repo: string): string {
  const { people, active } = c;
  if (people === 0) return `Nobody has committed to ${repo} yet`;
  if (active === people) return `All ${grouped(people)} people who built ${repo} still commit`;
  if (active === 0) return `Nobody who built ${repo} still commits`;
  return `${grouped(active)} of the ${grouped(people)} people who built ${repo} still ${active === 1 ? "commits" : "commit"}`;
}

export function presenceNote(c: { active: number; quiet: number; gone: number }): string {
  const parts: string[] = [];
  if (c.quiet > 0)
    parts.push(
      `${grouped(c.quiet)}${c.active > 0 ? " more" : ""} ${c.quiet === 1 ? "is" : "are"} Quiet, with a last commit 6 to 12 months ago.`,
    );
  if (c.gone > 0)
    parts.push(
      `${grouped(c.gone)} ${c.gone === 1 ? "has" : "have"} been Gone for longer${c.quiet > 0 ? "" : " than a year"}.`,
    );
  return parts.join(" ");
}

export function restNote(
  people: number,
  least: number,
  most: number,
): { count: string; commits: string } {
  return {
    count: `${grouped(people)} more`,
    commits:
      least === most
        ? `${grouped(most)} ${most === 1 ? "commit" : "commits"} each`
        : `${grouped(least)} to ${grouped(most)} commits each`,
  };
}

/** The phone's finding: how few people made most of the Window's commits, from each person's share. */
export function busFactorTitle(shares: readonly number[], people: number): string | null {
  if (people === 0) return "Nobody committed in this Window";
  let held = 0;
  let factor = 0;
  for (const share of [...shares].sort((a, b) => b - a)) {
    if (held > 0.8) break;
    held += share;
    factor++;
  }
  if (held <= 0.8) return null;
  if (people === 1) return "One person made all of it";
  if (factor === people) return `${capital(spelled(people))} people made all of it`;
  return `${capital(spelled(factor))} of ${grouped(people)} people made ${Math.min(100, Math.round(held * 100))}% of it`;
}

/** The finding over "Who reviews whom": the two who review each other most, else the busiest one way. */
export function reviewTitle(
  pairs: ReviewPairs["pairs"],
  nameOf: (login: string) => string,
): string {
  const by = new Map(pairs.map((p) => [`${p.reviewer} ${p.author}`, p.pulls]));
  let mutual: { a: string; b: string; pulls: number } | null = null;
  let tied = false;
  for (const p of pairs) {
    const back = by.get(`${p.author} ${p.reviewer}`);
    if (back === undefined || (mutual && mutual.a === p.author && mutual.b === p.reviewer))
      continue;
    if (mutual && p.pulls + back === mutual.pulls) tied = true;
    if (!mutual || p.pulls + back > mutual.pulls) {
      mutual = { a: p.reviewer, b: p.author, pulls: p.pulls + back };
      tied = false;
    }
  }
  if (mutual && !tied) {
    const [a, b] = [nameOf(mutual.a), nameOf(mutual.b)];
    const you = b === "You" ? [b, a] : [a, b];
    return `${you[0]} and ${you[1]} review each other most`;
  }
  const [top, next] = pairs;
  if (!top) return "Nobody has reviewed anything here";
  if (tied || next?.pulls === top.pulls) return "Who reviews whom";
  const who = nameOf(top.reviewer);
  const whose = nameOf(top.author);
  return `${who} ${who === "You" ? "review" : "reviews"} ${whose === "You" ? "you" : whose} most`;
}

/** The finding over "Joined and left": the last year somebody left, else the last year somebody joined. */
export function joinedTitle(years: readonly YearOfPeople[]): string {
  const left = [...years].reverse().find((y) => y.left > 0);
  if (left) return `In ${left.year} ${spelled(left.left)} left and ${spelled(left.joined)} joined`;
  const joined = [...years].reverse().find((y) => y.joined > 0);
  if (!joined) return "Nobody has joined yet";
  return `${capital(spelled(joined.joined))} ${joined.joined === 1 ? "person" : "people"} joined in ${joined.year}, and nobody has left`;
}

export function joinedNote(years: readonly YearOfPeople[], anchorYear: number): string {
  const rule = "Somebody counts as Gone a year after their last commit";
  const now = years.find((y) => y.year === anchorYear);
  return now && now.left > 0 ? `${rule}.` : `${rule}, so nobody has left in ${anchorYear} yet.`;
}

/** When a commit was, against the moment the Report looks from: "12 minutes ago", "yesterday", else the day. */
export function ago(time: number, anchor: number, day: (seconds: number) => string): string {
  const s = Math.max(0, anchor - time);
  if (s < 86_400) return withinDayAgo(s);
  if (s < 2 * 86_400) return "yesterday";
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)} days ago`;
  return day(time);
}

/** How many of those who came before the newest year still commit; when nobody came before it, how many of all of them do. */
export function stillHereNote(
  crowd: { people: number; active: number },
  newest: { year: number; came: number; here: number },
): string {
  const before = crowd.people - newest.came;
  if (before <= 0)
    return `All of them came in ${newest.year}, and ${grouped(crowd.active)} are still here.`;
  return `Of the ${grouped(before)} who came before ${newest.year}, ${grouped(Math.max(0, crowd.active - newest.here))} are still here. Choose a layer to see its people in the list.`;
}
