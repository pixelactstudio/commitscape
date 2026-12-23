import { dayName, MONTHS, num } from "../drawings/format";

export const SECONDS_A_DAY = 86_400;

/** A part of a page that is here, still coming, or could not be read. */
export type Loaded<T> = T | "loading" | "failed";

export const ready = <T>(part: Loaded<T>): part is T => part !== "loading" && part !== "failed";

const UNITS = [
  "none",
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
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
];

/** A small number as a word, "thirteen", and a larger one in digits. */
export const word = (n: number): string => UNITS[n] ?? num(n);

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export const lower = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

export const firstName = (name: string): string => name.split(/\s+/)[0] ?? name;

export const plural = (n: number, one: string, many = `${one}s`): string => (n === 1 ? one : many);

export const times = (n: number, one: string, many = `${one}s`): string =>
  `${num(n)} ${plural(n, one, many)}`;

/** "19 September", with the year when it is not this one. */
export function dayWords(seconds: number, now: number): string {
  const date = new Date(seconds * 1000);
  return dayName(date, date.getUTCFullYear() !== new Date(now * 1000).getUTCFullYear());
}

export const monthWords = (seconds: number): string =>
  MONTHS[new Date(seconds * 1000).getUTCMonth()]!;

export const monthAndYear = (iso: string): string => {
  const date = new Date(iso);
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
};

/** A list as words: "one, two and three". */
export function joined(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

export const ordinal = (n: number): string => {
  const tens = n % 100;
  const last = n % 10;
  const tail =
    tens >= 11 && tens <= 13
      ? "th"
      : last === 1
        ? "st"
        : last === 2
          ? "nd"
          : last === 3
            ? "rd"
            : "th";
  return `${num(n)}${tail}`;
};

export const site = (address: string): string =>
  address.replace(/^https?:\/\//, "").replace(/\/$/, "");

export const siteHref = (address: string): string =>
  /^https?:\/\//i.test(address) ? address : `https://${address}`;
