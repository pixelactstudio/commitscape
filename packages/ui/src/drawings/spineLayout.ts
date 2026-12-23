import { f1, hill, mono, peak, samples, type Point } from "./math";

export const SPINE_WIDTH = 112;
const BASE = 40;
const TOP = 16;
const FOOT = 16;
const SWELL = 5;

/** A year standing upright: the newest day at the top, the busiest week the widest. */
export function layoutSpine(days: readonly number[], height: number) {
  const n = days.length;
  const last = Math.max(1, n - 1);
  const run = Math.max(1, height - TOP - FOOT);
  const y = (day: number) => TOP + (run * (n - 1 - day)) / last;
  const at = samples(0, n, 2);
  const values = hill(days, at, SWELL);
  const reach = (SPINE_WIDTH - BASE - 8) / peak(values, 0.01);
  const points: Point[] = at
    .map((day, i): Point => [y(day), BASE + values[i]! * reach])
    .reverse();
  const curve = mono(points).replace(
    /(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g,
    (_, a: string, b: string) => `${b} ${a}`,
  );
  const bottom = f1(y(0));
  return {
    y,
    line: curve,
    area: n ? `${curve}L${BASE} ${bottom}L${BASE} ${TOP}Z` : "",
    base: BASE,
    top: TOP,
    bottom,
    day: (py: number) =>
      Math.max(0, Math.min(n - 1, Math.round(n - 1 - ((py - TOP) / run) * last))),
  };
}
