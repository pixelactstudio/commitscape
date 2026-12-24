import { hours } from "../drawings/format";
import { grouped } from "../format";

const HOUR = 3600;
const DAY = 24 * HOUR;

/** A wait in a row, in the fewest letters: "45m", "5h", "88d". Like `lasted` and `ago` it counts only what is over, so all three name the same number. */
export function waited(seconds: number): string {
  if (seconds < HOUR) return `${Math.max(1, Math.floor(seconds / 60))}m`;
  if (seconds < DAY) return `${Math.floor(seconds / HOUR)}h`;
  return `${grouped(Math.floor(seconds / DAY))}d`;
}

/** A length of time the way the timing page reads it: "3h 40m", "1d 2h". */
export const took = (seconds: number): string => hours(seconds / HOUR);

/** A short length of time in a sentence: "under a minute", "3h 40m". */
export const briefly = (seconds: number): string =>
  seconds < 60 ? "under a minute" : took(seconds);

/** The limit of a wait in a sentence: "a minute", "3h 40m". */
export const atMost = (seconds: number): string => (seconds < 60 ? "a minute" : took(seconds));

const unit = (n: number, one: string) => `${grouped(n)} ${n === 1 ? one : `${one}s`}`;

/** A length of time in a sentence: "40 minutes", "6 hours", "341 days", "6 years". */
export function lasted(seconds: number): string {
  if (seconds < HOUR) return unit(Math.max(1, Math.floor(seconds / 60)), "minute");
  if (seconds < DAY) return unit(Math.floor(seconds / HOUR), "hour");
  if (seconds < 730 * DAY) return unit(Math.floor(seconds / DAY), "day");
  return unit(Math.floor(seconds / (365.25 * DAY)), "year");
}

/** How long before `now` a time was: "1 hour ago", "3 days ago", "2 months ago". */
export function ago(now: number, at: number): string {
  const s = Math.max(0, now - at);
  if (s < 90) return "just now";
  if (s < 60 * DAY) return `${lasted(s)} ago`;
  if (s < 730 * DAY) return `${unit(Math.round(s / (30.44 * DAY)), "month")} ago`;
  return `${lasted(s)} ago`;
}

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

/** A small count in words, a large one in figures. */
export const spelled = (n: number): string => SPELLED[n] ?? grouped(n);

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
