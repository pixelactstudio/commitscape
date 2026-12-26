import {
  VERSUS_SPANS,
  type VersusFull,
  type VersusPerson,
  type VersusView,
} from "@commitscape/data";
import { hours, num } from "../drawings/format";
import { capital, firstName, SECONDS_A_DAY, word } from "../person/words";

export type Span = "30d" | "90d" | "1y" | "all";

export type Side = "a" | "b";

export type ViewRow = {
  id: VersusView;
  label: string;
  detail: string;
  a: number | null;
  b: number | null;
  winner: Side | "tie" | null;
  words: (value: number) => string;
};

export function winnerOf(
  a: number | null,
  b: number | null,
  lowerWins = false,
): Side | "tie" | null {
  if (a === null || b === null || (a === 0 && b === 0)) return null;
  if (a === b) return "tie";
  return a > b !== lowerWins ? "a" : "b";
}

export const spanDays = (span: Span): number => (span === "all" ? 365 : VERSUS_SPANS[span]);

export const spanWords: Record<Span, string> = {
  "30d": "in 30 days",
  "90d": "in 90 days",
  "1y": "in 12 months",
  all: "in all",
};

/** The eight views of two people in a Window, each with its own winner: the higher number, or the lower time to merge. */
export function viewRows(v: VersusFull, span: Span): ViewRow[] {
  const { a, b } = v.people;
  const windowed = span !== "all" && a.windows && b.windows;
  const read = (p: VersusPerson, id: VersusView): number | null => {
    if (id === "surviving") return p.surviving;
    if (!windowed) return p.totals[id];
    if (id === "commits" || id === "reviews") return p.counted?.[span]?.[id] ?? null;
    return p.windows![span][id];
  };
  const when = windowed ? spanWords[span] : "in all";
  const days = `of ${num(spanDays(span))}`;
  const views: [VersusView, string, string, ((n: number) => string)?][] = [
    ["commits", "Commits", when],
    ["activeDays", "Active days", windowed ? days : "in all"],
    ["longestStreak", "Longest streak", "days in a row"],
    ["hoursToMerge", "Time to merge", "median, shorter leads", hours],
    ["prsMerged", "Pull requests merged", when],
    ["reviews", "Reviews given", when],
    ["linesAdded", "Lines added", "in merged pull requests"],
    ["surviving", "Lines that still run", "of all they wrote"],
  ];
  return views.map(([id, label, detail, words = num]) => {
    const x = read(a, id);
    const y = read(b, id);
    return { id, label, detail, a: x, b: y, winner: winnerOf(x, y, id === "hoursToMerge"), words };
  });
}

export const nameOf = (p: VersusPerson): string => p.identity.name ?? p.identity.login;

export const shortName = (p: VersusPerson, you: boolean): string =>
  you ? "You" : firstName(nameOf(p));

/** Whether everything a Versus counts of both people was read, though a newer copy may be on its way: until then nobody leads. */
export const isRead = (v: VersusFull): boolean =>
  [v.people.a, v.people.b].every(
    (p) => p.read.complete && (p.counted !== undefined || !p.read.reading),
  );

/** "You lead four, Jordan leads four": how many views each leads, and never one winner. */
export function score(
  rows: readonly ViewRow[],
  a: VersusPerson,
  b: VersusPerson,
  you: Side | null,
): string {
  const count = (side: Side) => rows.filter((r) => r.winner === side).length;
  if (rows.every((r) => r.winner === null)) return "Nothing to compare yet";
  const say = (p: VersusPerson, side: Side) => {
    const n = count(side);
    const name = shortName(p, you === side);
    return `${side === "b" && name === "You" ? "you" : name} ${name === "You" ? "lead" : "leads"} ${n === 0 ? "none" : word(n)}`;
  };
  return `${capital(say(a, "a"))}, ${say(b, "b")}`;
}

/** The days of a side in the Window, the newest last, from its public calendar. */
export function sideDays(p: VersusPerson, span: Span, today: number): number[] {
  const { firstDay, days } = p.lastYear;
  const keep = spanDays(span);
  return Array.from({ length: keep }, (_, i) => days[today - keep + 1 + i - firstDay] ?? 0);
}

/** The busiest run of seven days, in words; the latest one when two are as busy. */
export function busiest(days: readonly number[], today: number): string | null {
  let best = 0;
  let end = -1;
  let week = 0;
  for (let i = 0; i < days.length; i++) {
    week += (days[i] ?? 0) - (days[i - 7] ?? 0);
    if (week > 0 && week >= best) {
      best = week;
      end = i;
    }
  }
  if (end < 0) return null;
  if (days.length - 1 - end < 14) return "busiest in the last two weeks";
  const date = new Date((today - days.length + 1 + end) * SECONDS_A_DAY * 1000);
  return `busiest in the week to ${date.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" })}`;
}

export const sumOf = (days: readonly number[]): number => days.reduce((s, n) => s + n, 0);
