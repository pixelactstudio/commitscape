import type { VersusFull, VersusPerson } from "@commitscape/data";
import { compact, grouped } from "../format";

export type VersusSpan = "30d" | "90d" | "1y" | "all";

const DAY = 86_400;
const SPAN_DAYS: Record<Exclude<VersusSpan, "all">, number> = { "30d": 30, "90d": 90, "1y": 365 };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const date = (d: number) => new Date(d * DAY * 1000);
const dayOf = (y: number, m: number, d = 1) => Math.floor(Date.UTC(y, m, d) / 1000 / DAY);

export const first = (p: VersusPerson) =>
  (p.identity.name ?? p.identity.login).split(/\s+/)[0] ?? p.identity.login;

export const hours = (h: number) =>
  h < 1
    ? `${Math.max(1, Math.round(h * 60))}m`
    : h < 48
      ? `${Math.round(h)}h`
      : `${Math.round(h / 24)}d`;

export const daysWord = (n: number) => `${grouped(n)} ${n === 1 ? "day" : "days"}`;

/** How a view's numbers read: hours for time to merge, days for streaks, short thousands for big counts. */
export const formatOf = (
  view: string,
  a: number | null,
  b: number | null,
): ((n: number) => string) => {
  if (view === "hoursToMerge") return hours;
  if (view === "longestStreak") return daysWord;
  return Math.max(a ?? 0, b ?? 0) >= 10_000 ? compact : grouped;
};

/** A person's days in the Window: the last 30, 90 or 365 of their last year, or all of it. */
export function shownDays(p: VersusPerson, span: VersusSpan): { firstDay: number; days: number[] } {
  const { firstDay, days } = p.lastYear;
  const keep = span === "all" ? days.length : Math.min(days.length, SPAN_DAYS[span]);
  return { firstDay: firstDay + days.length - keep, days: days.slice(days.length - keep) };
}

export function streakOf(days: readonly number[]): number {
  let best = 0;
  let run = 0;
  for (const n of days) {
    run = n > 0 ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

/** The longest run of days with work, its first and last day; the latest one when two are as long; null with no work. */
export function streakSpan(d: {
  firstDay: number;
  days: readonly number[];
}): { from: number; to: number } | null {
  let best: { from: number; to: number } | null = null;
  let start = -1;
  for (let i = 0; i < d.days.length; i++) {
    if ((d.days[i] ?? 0) <= 0) {
      start = -1;
      continue;
    }
    if (start < 0) start = i;
    if (!best || i - start >= best.to - best.from)
      best = { from: d.firstDay + start, to: d.firstDay + i };
  }
  return best;
}

/** Active days by weekday, Monday first. */
export function weekdays(d: { firstDay: number; days: readonly number[] }): number[] {
  const out = [0, 0, 0, 0, 0, 0, 0];
  d.days.forEach((n, i) => {
    if (n > 0) out[(d.firstDay + i + 3) % 7]! += 1;
  });
  return out;
}

export type Period = { label: string; long: string; from: number; to: number };

/** The months or Monday weeks that cover `from` to `to`, each cut to that range; the first month and every January carry their year. */
export function periodsOf(from: number, to: number, unit: "week" | "month"): Period[] {
  const out: Period[] = [];
  if (unit === "week") {
    for (let d = from - ((from + 3) % 7); d <= to; d += 7) {
      const t = date(d);
      out.push({
        label: `${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]}`,
        long: `Week of ${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]}`,
        from: Math.max(d, from),
        to: Math.min(d + 6, to),
      });
    }
    return out;
  }
  let y = date(from).getUTCFullYear();
  let m = date(from).getUTCMonth();
  while (dayOf(y, m) <= to) {
    const name = MONTHS[m] ?? "";
    out.push({
      label: m === 0 || out.length === 0 ? `${name} ${y}` : name,
      long: `${name} ${y}`,
      from: Math.max(dayOf(y, m), from),
      to: Math.min(dayOf(y, m + 1) - 1, to),
    });
    m += 1;
    if (m === 12) {
      m = 0;
      y += 1;
    }
  }
  return out;
}

/** The Window in four equal parts, each named by its months, or by its days when shorter than two months. */
export function quartersOf(from: number, to: number): Period[] {
  const len = to - from + 1;
  return [0, 1, 2, 3].map((q) => {
    const a = from + Math.floor((len * q) / 4);
    const b = from + Math.floor((len * (q + 1)) / 4) - 1;
    const ta = date(a);
    const tb = date(b);
    const wide = len >= 240;
    const label = wide
      ? `${MONTHS[ta.getUTCMonth()]}–${MONTHS[tb.getUTCMonth()]}`
      : `${ta.getUTCDate()} ${MONTHS[ta.getUTCMonth()]}`;
    const long = `${ta.getUTCDate()} ${MONTHS[ta.getUTCMonth()]} – ${tb.getUTCDate()} ${MONTHS[tb.getUTCMonth()]} ${tb.getUTCFullYear()}`;
    return { label, long, from: a, to: b };
  });
}

export type Bucket = { key: string; label: string; long: string; a: number; b: number };

/** Both people's contributions a month (a week in a short Window, a year for all time); the month still running says so. */
export function buckets(
  v: VersusFull,
  span: VersusSpan,
  now: number,
): { list: Bucket[]; unit: string } {
  const { a, b } = v.people;
  if (span === "all") {
    const years = new Map<number, Bucket>();
    for (const [side, p] of [["a", a] as const, ["b", b] as const])
      for (const y of p.years) {
        const k = years.get(y.year) ?? {
          key: String(y.year),
          label: String(y.year),
          long: String(y.year),
          a: 0,
          b: 0,
        };
        k[side] += y.contributions;
        years.set(y.year, k);
      }
    const list = [...years.values()].sort((x, y) => Number(x.key) - Number(y.key));
    const from = list.findIndex((y) => y.a + y.b > 0);
    return { list: from < 0 ? [] : list.slice(from), unit: "a year" };
  }
  const da = shownDays(a, span);
  const db = shownDays(b, span);
  const start = Math.min(da.firstDay, db.firstDay);
  const end = Math.max(da.firstDay + da.days.length, db.firstDay + db.days.length) - 1;
  if (end < start) return { list: [], unit: span === "1y" ? "a month" : "a week" };
  const periods = periodsOf(start, end, span === "1y" ? "month" : "week");
  const today = Math.floor(now / DAY);
  const sum = (d: typeof da, p: Period) =>
    d.days.reduce((s, n, i) => (d.firstDay + i >= p.from && d.firstDay + i <= p.to ? s + n : s), 0);
  const list = periods.map((p) => {
    const running =
      span === "1y" && p.to >= today && date(p.from).getUTCMonth() === date(today).getUTCMonth();
    return {
      key: String(p.from),
      label: running ? `${p.label.split(" ")[0]}, so far` : p.label,
      long: running ? `${p.long}, so far` : p.long,
      a: sum(da, p),
      b: sum(db, p),
    };
  });
  return { list, unit: span === "1y" ? "a month" : "a week" };
}
