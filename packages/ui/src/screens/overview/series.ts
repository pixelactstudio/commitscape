const DAY = 86_400;

export const dayNumber = (seconds: number): number => Math.floor(seconds / DAY);

export const isoDay = (day: number): string => new Date(day * DAY * 1000).toISOString().slice(0, 10);

export const isMonthly = (step: string): boolean => step === "month";

const nextMonth = (seconds: number): number => {
  const d = new Date(seconds * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000;
};

/**
 * A count for each day of a series that begins at `base`, known only from `from` to `to`: days
 * outside stay holes, which the drawings skip, or keep what a wider Window said before.
 */
export function daySeries(o: {
  base: number;
  length: number;
  from: number;
  to: number;
  days?: { first: number; counts: readonly number[] } | undefined;
  periods?: { step: string; starts: readonly number[]; counts: readonly number[] } | undefined;
  before?: readonly number[] | undefined;
}): number[] {
  const out = o.before?.length === o.length ? o.before.slice() : new Array<number>(o.length);
  const lo = Math.max(0, o.from - o.base);
  const hi = Math.min(o.length, o.to - o.base + 1);
  for (let i = lo; i < hi; i++) out[i] = 0;
  if (o.days) {
    const shift = o.days.first - o.base;
    o.days.counts.forEach((n, i) => {
      const at = shift + i;
      if (at >= lo && at < hi) out[at] = n;
    });
  } else if (o.periods) {
    const { starts, counts, step } = o.periods;
    starts.forEach((start, p) => {
      const first = Math.max(lo, dayNumber(start) - o.base);
      const next =
        starts[p + 1] ?? (step === "month" ? nextMonth(start) : start + 7 * DAY);
      const end = Math.min(hi, dayNumber(next) - o.base);
      const each = (counts[p] ?? 0) / Math.max(1, end - first);
      for (let i = first; i < end; i++) out[i] = each;
    });
  }
  return out;
}

export type History = { firstDay: number; days: readonly number[] };

export type HistoryWeeks = { weeks: number[]; startDay: number };

/** The whole history in weeks, the last of them ending on the last day. */
export function historyWeeks({ firstDay, days }: History): HistoryWeeks {
  const weeks: number[] = [];
  for (let end = days.length; end > 0; end -= 7) {
    let n = 0;
    for (let i = Math.max(0, end - 7); i < end; i++) n += days[i]!;
    weeks.unshift(n);
  }
  return { weeks, startDay: firstDay + days.length - weeks.length * 7 };
}

/** The weeks of the history a Window covers, as the strip counts them. */
export function weekSpan(h: HistoryWeeks, from: number, to: number): [number, number] {
  const n = h.weeks.length;
  const a = Math.max(0, Math.min(n - 1, Math.floor((from - h.startDay) / 7)));
  const b = Math.max(a + 1, Math.min(n, Math.ceil((to + 1 - h.startDay) / 7)));
  return [a, b];
}

/** The days the two ends of the strip stand for, inside the history. */
export function daysOfWeeks(
  h: HistoryWeeks,
  history: History,
  from: number,
  to: number,
): [number, number] {
  const last = history.firstDay + history.days.length - 1;
  const lo = Math.max(history.firstDay, h.startDay + from * 7);
  return [lo, Math.min(last, Math.max(lo, h.startDay + to * 7 - 1))];
}
