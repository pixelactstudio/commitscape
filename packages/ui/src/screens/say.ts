import { date, grouped } from "../format";

const WORDS = [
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

/** A count as it stands in a sentence: a word up to twelve, figures from there. */
export const inWords = (n: number): string => WORDS[n] ?? grouped(n);

export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export const firstName = (name: string): string => name.trim().split(/\s+/)[0] || name;

const HOUR = 3600;
const DAY = 24 * HOUR;

const some = (n: number, one: string) => (n === 1 ? `a ${one}` : `${n} ${one}s`);

/** How long before `now` a moment was, such as "12 minutes ago" or "yesterday"; the date from a month on, on a clock `offset` minutes east of UTC. */
export function ago(now: number, at: number, offset = 0): string {
  const s = Math.max(0, now - at);
  if (s < HOUR) return `${some(Math.max(1, Math.round(s / 60)), "minute")} ago`;
  if (s < DAY) return s < 1.5 * HOUR ? "an hour ago" : `${Math.round(s / HOUR)} hours ago`;
  const days = Math.round(s / DAY);
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  return `on ${date(at, offset)}`;
}
