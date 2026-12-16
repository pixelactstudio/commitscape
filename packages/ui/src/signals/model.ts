import type { CountPoint, SignalPart, Signals } from "@commitscape/data";

export type MonthCount = { start: number; count: number };

const monthStart = (seconds: number) => {
  const d = new Date(seconds * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
};

const nextMonth = (start: number) => {
  const d = new Date(start * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000;
};

/** A rising count at a moment, drawn straight between the readings it falls between: none before the first, the last after it. */
export function countAt(points: readonly CountPoint[], at: number): number {
  let before: CountPoint | null = null;
  for (const p of points) {
    if (p.at > at)
      return before === null
        ? 0
        : Math.round(
            before.count + ((p.count - before.count) * (at - before.at)) / (p.at - before.at || 1),
          );
    before = p;
  }
  return before?.count ?? 0;
}

/** A rising count read at uneven dates as its value at the end of each month, from the first reading's month to `until`'s; the last month ends at `until`. */
export function monthly(points: readonly CountPoint[], until: number): MonthCount[] {
  const first = points[0];
  if (!first) return [];
  const out: MonthCount[] = [];
  for (let start = monthStart(first.at); start <= until; start = nextMonth(start))
    out.push({ start, count: countAt(points, Math.min(nextMonth(start) - 1, until)) });
  return out;
}

/** Why a part of the Signals was not read, or null when it was. */
export function missing(signals: Signals, part: SignalPart): string | null {
  return signals.unavailable.find((u) => u.part === part)?.reason ?? null;
}
