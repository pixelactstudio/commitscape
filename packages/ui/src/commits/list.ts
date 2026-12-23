export const DAY_FIRST = 5;
export const DAY_FEW = 3;
export const DAY_STEP = 40;
export const SPINE_DAYS = 364;

const EDGE_DAYS = 14;

export const SIZES = { day: 40, row: 44, more: 40, end: 72 } as const;

export type DayOf<R> = { day: number; count: number; rows: readonly R[]; cut: boolean };

export type Flat<R> =
  | { kind: "day"; key: string; day: number }
  | { kind: "row"; key: string; day: number; row: R }
  | { kind: "more"; key: string; day: number; left: number; step: number }
  | { kind: "end"; key: string };

/** How many commits of a day show before it is opened: all of a short day, about five, and three when a day holds hundreds. */
export function firstOf(count: number): number {
  if (count <= DAY_FIRST + 1) return count;
  return count >= 100 ? DAY_FEW : DAY_FIRST;
}

/** How many commits of a day show: the first few, and more once it was opened step by step, always as far as the picked one. */
export function shownOf(count: number, opened: number, picked: number): number {
  return Math.min(count, Math.max(firstOf(count) + opened, picked + 1));
}

/** The words of the button that opens more of a day. */
export function moreWords(left: number, step: number): string {
  const n = left.toLocaleString("en-US");
  return left <= step + step / 4 ? `Show the other ${n}` : `Show ${step} of ${n} more`;
}

/** The loaded days as one flat list of what stands in the document: each day's heading, its first commits, and the button that opens the rest; a day that is folded is only its heading. */
export function flatten<R extends { sha: string }>(
  days: readonly DayOf<R>[],
  {
    shut,
    opened,
    selected,
  }: {
    shut: ReadonlySet<number>;
    opened: ReadonlyMap<number, number>;
    selected: string | null;
  },
): Flat<R>[] {
  const out: Flat<R>[] = [];
  for (const d of days) {
    out.push({ kind: "day", key: `day-${d.day}`, day: d.day });
    if (shut.has(d.day)) continue;
    const at = selected === null ? -1 : d.rows.findIndex((r) => r.sha === selected);
    const count = Math.max(d.count, d.rows.length);
    const shown = shownOf(count, opened.get(d.day) ?? 0, at);
    for (const row of d.rows.slice(0, shown))
      out.push({ kind: "row", key: `row-${row.sha}`, day: d.day, row });
    const left = count - shown;
    if (left > 0)
      out.push({
        kind: "more",
        key: `more-${d.day}`,
        day: d.day,
        left,
        step: Math.min(DAY_STEP, left),
      });
  }
  return out;
}

/** The last day of the year the strip beside the list shows: it stays while the day at the top of the list is inside it, and moves once the list leaves it, never past the newest day or before the first. */
export function spineEnd({
  newest,
  first,
  top,
  end,
  span = SPINE_DAYS,
}: {
  newest: number;
  first: number;
  top: number | null;
  end: number | null;
  span?: number;
}): number {
  const fit = (value: number) => Math.min(newest, Math.max(value, first + span - 1));
  const last = fit(end ?? newest);
  if (top === null) return last;
  const start = last - span + 1;
  const leaving = top > last || (start > first && top < start + EDGE_DAYS);
  return leaving ? fit(top + Math.round(span * 0.3)) : last;
}

/** The part of the strip the list shows, as indexes of its days, the oldest first; null when none of it is in the year. */
export function spineShown(
  days: readonly [number, number] | null,
  first: number,
  length: number,
): [number, number] | null {
  if (!days || length === 0) return null;
  const lo = Math.max(0, Math.min(days[0], days[1]) - first);
  const hi = Math.min(length - 1, Math.max(days[0], days[1]) - first);
  return lo > hi ? null : [lo, hi];
}
