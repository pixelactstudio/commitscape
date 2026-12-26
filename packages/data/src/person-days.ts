import type { Profile } from "./profile";

export const PERSON_DAYS = 365;

export type PersonRepositoryDays = {
  owner: string;
  name: string;
  private: boolean;
  made: number[];
  reviewed: number[];
  /** Commits, each day, already counted in `made`, which holds issues opened and repositories created too. */
  commits?: number[];
  /** Pull requests opened, each day, already counted in `made`; missing where the days were kept before they were counted apart. */
  opened?: number[];
  total: number;
  place: { place: number; of: number } | null;
};

export type PersonDays = {
  login: string;
  scope: "public" | "self";
  firstDay: number;
  made: number[];
  reviewed: number[];
  before: { made: number; reviewed: number } | null;
  repositories: PersonRepositoryDays[];
  others: { repositories: number; made: number; reviewed: number };
  unnamed: { repositories: number; made: number; reviewed: number };
  /** How many contributions of the 12 months were in private, named by GitHub or not; only for the person themselves. */
  inPrivate?: number;
  source: "github" | "stored";
  readAt: number;
  /** A newer copy is being read behind this one; with nothing read before, every list here is empty until then. */
  reading?: boolean;
};

export type PersonDaysRead = {
  firstDay: number;
  before: PersonDays["before"];
  repositories: Pick<
    PersonRepositoryDays,
    "owner" | "name" | "private" | "made" | "reviewed" | "commits" | "opened"
  >[];
};

export type Ring = {
  from: number;
  to: number;
  total: number;
  months: { start: number; total: number }[];
};

const DAY = 86_400;

const stepped = (day: number, months: number): number => {
  const d = new Date(day * DAY * 1000);
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return Math.floor(first.getTime() / 1000 / DAY) + Math.min(d.getUTCDate(), last) - 1;
};

/** A person's whole calendar as rings, the newest first: each is twelve months that end on the last day of the calendar or a whole number of years before it, with a total for each of its months. */
export function ringsOf(calendar: Profile["calendar"]): Ring[] {
  const { firstDay, days } = calendar;
  if (days.length === 0) return [];
  const end = firstDay + days.length;
  const sum = (from: number, to: number) => {
    let total = 0;
    for (let d = Math.max(from, firstDay); d < Math.min(to, end); d++)
      total += days[d - firstDay] ?? 0;
    return total;
  };
  const rings: Ring[] = [];
  for (let year = 0; ; year++) {
    const to = stepped(end, -12 * year);
    if (to <= firstDay) break;
    const months = Array.from({ length: 12 }, (_, i) => {
      const from = stepped(end, -12 * year - 12 + i);
      return { start: from * DAY, total: sum(from, stepped(end, -12 * year - 11 + i)) };
    });
    const from = stepped(end, -12 * (year + 1));
    rings.push({
      from: from * DAY,
      to: to * DAY - 1,
      total: months.reduce((n, m) => n + m.total, 0),
      months,
    });
  }
  return rings;
}

export type LongestStreak = { days: number; from: number; to: number };

/** The longest run of days in a row with a contribution, the latest when two are as long, with its first and last day; null when there is none. */
export function longestStreakOf(calendar: Profile["calendar"]): LongestStreak | null {
  let best: LongestStreak | null = null;
  let run = 0;
  calendar.days.forEach((n, i) => {
    run = n > 0 ? run + 1 : 0;
    if (run > 0 && run >= (best?.days ?? 0))
      best = {
        days: run,
        from: (calendar.firstDay + i - run + 1) * DAY,
        to: (calendar.firstDay + i) * DAY,
      };
  });
  return best;
}

export type Together = {
  a: string;
  b: string;
  since: number;
  repositories: { owner: string; name: string; a: number; b: number }[];
  files?: { owner: string; name: string; a: number; b: number; both: number } | null;
  reviews: {
    a: { pulls: number; median: number | null };
    b: { pulls: number; median: number | null };
  };
  read: number;
};
