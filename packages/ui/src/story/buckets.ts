export type Bucket<T> = { start: number; from: number; to: number; items: T[] };

/** Consecutive items, each with a start in seconds, grouped by the calendar month or quarter their start falls in; `from` and `to` are the first and last item's index. */
export function bucketed<T extends { start: number }>(
  items: readonly T[],
  by: "month" | "quarter",
): Bucket<T>[] {
  const out: Bucket<T>[] = [];
  items.forEach((item, i) => {
    const d = new Date(item.start * 1000);
    const month = by === "quarter" ? d.getUTCMonth() - (d.getUTCMonth() % 3) : d.getUTCMonth();
    const start = Date.UTC(d.getUTCFullYear(), month, 1) / 1000;
    const last = out.at(-1);
    if (last && last.start === start) {
      last.to = i;
      last.items.push(item);
    } else out.push({ start, from: i, to: i, items: [item] });
  });
  return out;
}
