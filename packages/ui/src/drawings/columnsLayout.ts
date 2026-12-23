import { f1, peak, sum } from "./math";

/** No week above this is drawn as columns: a hill would invent a slope between them. */
export const COLUMNS_UNDER = 8;

/** Commits of each week from days, the last week ending on the last day. */
export function weeksOf(days: readonly number[]): number[] {
  const out: number[] = [];
  for (let end = days.length; end > 0; end -= 7)
    out.unshift(sum(days.slice(Math.max(0, end - 7), end)));
  return out;
}

export const fewEnoughForColumns = (weeks: readonly number[]): boolean =>
  peak(weeks) <= COLUMNS_UNDER;

export function layoutColumns(
  weeks: readonly number[],
  mine: readonly number[] | undefined,
  width: number,
  height: number,
) {
  const top = peak(weeks, 1);
  const step = width / Math.max(1, weeks.length);
  const unit = Math.min((height - 1) / top, 16);
  let all = "";
  let yours = "";
  weeks.forEach((v, i) => {
    if (!v) return;
    const x = f1(i * step + 0.5);
    const w = f1(Math.max(1, step - 1.5));
    const me = Math.min(v, mine?.[i] ?? 0);
    if (v > me) {
      const h = Math.max(1, (v - me) * unit);
      all += `M${x} ${f1(height - 1 - me * unit)}v${f1(-h)}h${w}v${f1(h)}z`;
    }
    if (me) yours += `M${x} ${height - 1}v${f1(-me * unit)}h${w}v${f1(me * unit)}z`;
  });
  return {
    all,
    yours,
    week: (px: number) =>
      Math.max(0, Math.min(weeks.length - 1, Math.floor(px / step))),
    middle: (i: number) => i * step + step / 2,
    top: (i: number) => height - 1 - (weeks[i] ?? 0) * unit,
  };
}
