import { land, mono } from "./curve";
import { f1, peak, smooth, spot, type Point } from "./math";

/** One person's counts and everybody's along the same periods, on the one scale of everybody's busiest. */
export function layoutAmongAll(
  mine: readonly number[],
  all: readonly number[],
  o: { width: number; height: number },
) {
  const everybody = smooth(all, 1);
  const own = smooth(mine, 1).map((v, i) => Math.min(v, everybody[i] ?? 0));
  const top = peak(everybody, 1);
  const scale = (o.height - 6) / top;
  const points = (values: readonly number[]): Point[] =>
    values.map((v, i) => [spot(i, values.length, 0, o.width), o.height - v * scale]);
  const a = points(everybody);
  const b = points(own);
  return {
    all: land(a, o.height),
    allLine: mono(a),
    mine: land(b, o.height),
    mineLine: mono(b),
    top: o.height - top * scale,
    most: peak(all),
    ticks: (marks: readonly { at: number }[], periods: number) =>
      marks
        .map((m) => `M${f1((m.at / Math.max(1, periods - 1)) * o.width)} ${o.height}v5`)
        .join(""),
  };
}
