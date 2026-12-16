import type { Achievement, EngineView, Profile } from "@commitscape/data";
import type { YouSpan } from "#/lib/you-span";

export const DAY = 86_400;

const SPAN: Record<Exclude<YouSpan, "all">, number> = { "30d": 30, "90d": 90, "1y": 365 };

export type Days = { firstDay: number; days: number[] };

/** The calendar's days a span covers, ending on the last day read. */
export function daysIn(calendar: Profile["calendar"], span: YouSpan): Days {
  if (span === "all") return { firstDay: calendar.firstDay, days: calendar.days };
  const start = Math.max(0, calendar.days.length - SPAN[span]);
  return { firstDay: calendar.firstDay + start, days: calendar.days.slice(start) };
}

/** The contributions in the same number of days just before a span, or null when the calendar does not reach back that far. */
export function beforeIn(calendar: Profile["calendar"], span: YouSpan): number | null {
  if (span === "all") return null;
  const end = Math.max(0, calendar.days.length - SPAN[span]);
  const start = end - SPAN[span];
  if (start < 0) return null;
  return calendar.days.slice(start, end).reduce((a, b) => a + b, 0);
}

export type Run = { length: number; from: number; to: number };

/** The longest run of days with a contribution, and the run that reaches the last day (or the day before it). */
export function streaks({ firstDay, days }: Days): { longest: Run | null; current: Run | null } {
  let longest: Run | null = null;
  let start = -1;
  for (let i = 0; i <= days.length; i++) {
    if (i < days.length && (days[i] ?? 0) > 0) {
      if (start < 0) start = i;
      continue;
    }
    if (start >= 0) {
      const run = { length: i - start, from: firstDay + start, to: firstDay + i - 1 };
      if (!longest || run.length > longest.length) longest = run;
      start = -1;
    }
  }
  let end = days.length - 1;
  if (end >= 0 && (days[end] ?? 0) === 0) end--;
  let from = end;
  while (from >= 0 && (days[from] ?? 0) > 0) from--;
  const current =
    end >= 0 && end - from > 0
      ? { length: end - from, from: firstDay + from + 1, to: firstDay + end }
      : null;
  return { longest, current };
}

/** The busiest day: its number and its day. */
export function busiest({ firstDay, days }: Days): { n: number; day: number } | null {
  let best = -1;
  days.forEach((n, i) => {
    if (n > 0 && (best < 0 || n > (days[best] ?? 0))) best = i;
  });
  return best < 0 ? null : { n: days[best] ?? 0, day: firstDay + best };
}

/** Monday first: 0 for Monday, 6 for Sunday. */
export const weekday = (day: number) => (day + 3) % 7;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "14 Oct" for a day number. */
export function shortDay(day: number): string {
  const d = new Date(day * DAY * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** "Jan 2026" at a year's start, else "Feb". */
export function monthWord(year: number, month: number, withYear = false): string {
  return month === 0 || withYear ? `${MONTHS[month]} ${year}` : (MONTHS[month] ?? "");
}

/** A month's anchor on the Proof of Work page. */
export const monthAnchor = (month: string) => `m-${month}`;

export type Progress = {
  id: string;
  title: string;
  value: number;
  goal: number;
  text: string;
  note: string;
};

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

/** How far a person is towards each Achievement they have not reached, closest first. */
export function nextAchievements(
  achievements: readonly Achievement[],
  totals: Profile["totals"],
  engine: Pick<EngineView, "surviving"> | null,
  oldest: number | null,
  now: number,
): Progress[] {
  const surviving = engine?.surviving ?? null;
  const years = oldest !== null ? (now - oldest) / (365.25 * DAY) : null;
  const of = (a: Achievement): Progress | null => {
    switch (a.id) {
      case "prs-100":
      case "prs-1000": {
        const goal = a.id === "prs-100" ? 100 : 1000;
        return {
          id: a.id,
          title: a.title,
          value: totals.prsMerged,
          goal,
          text: `${fmt(totals.prsMerged)} of ${fmt(goal)}`,
          note: "All time",
        };
      }
      case "reviews-100":
      case "reviews-1000": {
        const goal = a.id === "reviews-100" ? 100 : 1000;
        return {
          id: a.id,
          title: a.title,
          value: totals.reviews,
          goal,
          text: `${fmt(totals.reviews)} of ${fmt(goal)}`,
          note: "Reviews of others' pull requests",
        };
      }
      case "streak-30":
      case "streak-100": {
        const goal = a.id === "streak-30" ? 30 : 100;
        return {
          id: a.id,
          title: a.title,
          value: totals.longestStreak,
          goal,
          text: `${fmt(totals.longestStreak)} of ${goal} days`,
          note: "Your longest so far",
        };
      }
      case "surviving-10k":
        return surviving === null
          ? null
          : {
              id: a.id,
              title: a.title,
              value: surviving,
              goal: 10_000,
              text: `${fmt(surviving)} of 10,000`,
              note: "Lines of yours at the heads read",
            };
      case "survivor-5y":
        return years === null
          ? null
          : {
              id: a.id,
              title: a.title,
              value: years,
              goal: 5,
              text: `${years.toFixed(1)} of 5 years`,
              note: "Your oldest line still running",
            };
      default:
        return null;
    }
  };
  return achievements
    .filter((a) => !a.earned)
    .map(of)
    .filter((p): p is Progress => p !== null && p.goal > 0)
    .sort((a, b) => b.value / b.goal - a.value / a.goal);
}

/** A heat level from 1 to 5 for each count, cut at the 20th, 40th, 60th and 80th percentiles of the person's own days with work, so most active days show clearly and one huge day dims none; 0 for no work. */
export function heatLevels(values: readonly number[]): (n: number) => number {
  const on = values.filter((v) => v > 0).sort((a, b) => a - b);
  const cuts = [0.2, 0.4, 0.6, 0.8].map((q) => on[Math.floor((on.length - 1) * q)] ?? 0);
  return (n) => (n <= 0 ? 0 : 1 + cuts.filter((c) => n > c).length);
}
