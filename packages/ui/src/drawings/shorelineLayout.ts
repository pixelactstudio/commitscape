import { num } from "./format";
import {
  band,
  hill,
  land,
  mono,
  peak,
  samples,
  sum,
  type Point,
} from "./math";

export type YearRepository = {
  id: string;
  name: string;
  /** Commits and pull requests opened, each day. */
  made: number[];
  /** Reviews given, each day. */
  reviewed?: number[] | undefined;
};

export const LAYERS = 4;

const add = (series: (number[] | undefined)[], n: number): number[] =>
  Array.from({ length: n }, (_, i) =>
    series.reduce((a, s) => a + (s?.[i] ?? 0), 0),
  );

/** The largest repository at the bottom, four layers at most. */
export function layers(repositories: YearRepository[]): YearRepository[] {
  const sorted = [...repositories].sort(
    (a, b) => sum(b.made) - sum(a.made),
  );
  if (sorted.length <= LAYERS) return sorted;
  const rest = sorted.slice(LAYERS - 1);
  const n = peak(rest.map((r) => r.made.length));
  return [
    ...sorted.slice(0, LAYERS - 1),
    {
      id: "more",
      name: `${num(rest.length)} more`,
      made: add(
        rest.map((r) => r.made),
        n,
      ),
      reviewed: add(
        rest.map((r) => r.reviewed),
        n,
      ),
    },
  ];
}

/** The most made in any seven days. */
export function busiestWeek(days: number[]): { day: number; total: number } {
  let best = { day: 0, total: 0 };
  let rolling = 0;
  days.forEach((v, i) => {
    rolling += v - (days[i - 7] ?? 0);
    if (rolling > best.total) best = { day: i - 3, total: rolling };
  });
  return { day: Math.max(0, best.day), total: best.total };
}

export function layoutShoreline(
  repositories: YearRepository[],
  o: {
    width: number;
    amp: number;
    maxScale: number;
    head: number;
  },
) {
  const stack = layers(repositories);
  const n = peak(stack.map((r) => r.made.length));
  const at = samples(0, n, 2);
  const x = (day: number) => (day / Math.max(1, n - 1)) * o.width;
  const made = stack.map((r) => hill(r.made, at, 3.4));
  let acc = at.map(() => 0);
  const stacked = made.map((h) => {
    const lo = acc;
    acc = acc.map((v, i) => v + h[i]!);
    return [lo, acc] as const;
  });
  const top = peak(acc);
  const reviews = add(
    stack.map((r) => r.reviewed),
    n,
  );
  const under = hill(reviews, at, 3.4);
  const scale = Math.min(o.maxScale, o.amp / Math.max(top, peak(under), 1e-6));
  const line = Math.round(top * scale + o.head);
  const deep = Math.round(Math.max(peak(under) * scale, 10));
  const up = (values: number[]): Point[] =>
    values.map((v, i) => [x(at[i]!), line - v * scale]);
  const down = (values: number[]): Point[] =>
    values.map((v, i) => [x(at[i]!), line + 2 + v * scale]);
  const all = add(
    stack.map((r) => r.made),
    n,
  );
  const busiest = busiestWeek(all);
  let k = 0;
  while (k < at.length - 1 && at[k + 1]! <= busiest.day) k++;
  const pin = acc.indexOf(top);
  return {
    layers: stack.map((r, j) => ({
      id: r.id,
      name: r.name,
      area: band(up(stacked[j]![1]), up(stacked[j]![0])),
      edge: mono(up(stacked[j]![1])),
      under: r.reviewed
        ? land(down(hill(r.reviewed, at, 3.4)), line + 2)
        : "",
    })),
    skyline: mono(up(acc)),
    underArea: land(down(under), line + 2),
    underLine: mono(down(under)),
    line,
    deep,
    height: line + deep + 30,
    top: line - top * scale,
    pin: { x: x(at[pin] ?? 0), y: line - top * scale, total: busiest.total },
    x,
    days: n,
    total: sum(all),
    reviews: sum(reviews),
    day: (px: number) =>
      Math.max(0, Math.min(n - 1, Math.round((px / o.width) * (n - 1)))),
    /** The layer under a height on a day, the bottom one for anything under the line. */
    layer(day: number, y: number): number {
      let i = 0;
      while (i < at.length - 1 && at[i + 1]! <= day) i++;
      const value = (line - y) / scale;
      const j = stacked.findIndex(([, hi]) => value <= hi[i]!);
      return j < 0 ? stacked.length - 1 : j;
    },
  };
}
