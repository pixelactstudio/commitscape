import { num } from "./format";
import { band, land, mono } from "./curve";
import { clamp, hill, peak, samples, sum, type Point } from "./math";

export type YearRepository = {
  id: string;
  name: string;
  /** Commits and pull requests opened, each day. */
  made: number[];
  /** Reviews given, each day. */
  reviewed?: number[] | undefined;
};

export const LAYERS = 4;

const CHAR = 6.4;
const PEAK_WORDS = 210;

type Box = { x: number; y: number; w: number };

const clear = (a: Box, b: Box) =>
  Math.abs(a.x - b.x) * 2 > a.w + b.w + 12 || Math.abs(a.y - b.y) > 14;

const add = (series: (number[] | undefined)[], n: number): number[] =>
  Array.from({ length: n }, (_, i) => series.reduce((a, s) => a + (s?.[i] ?? 0), 0));

/** The largest repository at the bottom, four layers at most. */
export function layers(repositories: YearRepository[]): YearRepository[] {
  const sorted = [...repositories].sort((a, b) => sum(b.made) - sum(a.made));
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
  const up = (values: number[]): Point[] => values.map((v, i) => [x(at[i]!), line - v * scale]);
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
  const pinX = x(at[pin] ?? 0);
  const pinAt = clamp(pinX, PEAK_WORDS / 2, o.width - PEAK_WORDS / 2);
  const placed: Box[] = [{ x: pinAt, y: line - top * scale - 12, w: PEAK_WORDS }];
  const names = stack.flatMap((r, j) => {
    const total = sum(r.made);
    const [lo, hi] = stacked[j]!;
    const w = (r.name.length + num(total).length + 1) * CHAR;
    const thick = at.map((_, i) => (hi[i]! - lo[i]!) * scale);
    for (const i of at.map((_, k) => k).sort((a, b) => thick[b]! - thick[a]!)) {
      if (thick[i]! < 12) break;
      const cx = x(at[i]!);
      if (cx < w / 2 || cx > o.width - w / 2) continue;
      const over = acc.filter((_, k) => Math.abs(x(at[k]!) - cx) <= w / 2);
      const box = { x: cx, y: line - Math.max(...over) * scale - 12, w };
      if (!placed.every((p) => clear(p, box))) continue;
      placed.push(box);
      const dot = line - ((lo[i]! + hi[i]!) / 2) * scale;
      return [{ id: r.id, name: r.name, total, x: cx, y: box.y, dot }];
    }
    return [];
  });
  return {
    layers: stack.map((r, j) => ({
      id: r.id,
      name: r.name,
      area: band(up(stacked[j]![1]), up(stacked[j]![0])),
      edge: mono(up(stacked[j]![1])),
      under: r.reviewed ? land(down(hill(r.reviewed, at, 3.4)), line + 2) : "",
    })),
    skyline: mono(up(acc)),
    underArea: land(down(under), line + 2),
    underLine: mono(down(under)),
    line,
    deep,
    height: line + deep + 30,
    top: line - top * scale,
    pin: {
      x: pinX,
      at: pinAt,
      y: line - top * scale,
      total: busiest.total,
      day: Math.min(n - 1, busiest.day + 3),
    },
    names,
    x,
    days: n,
    total: sum(all),
    reviews: sum(reviews),
    day: (px: number) => Math.max(0, Math.min(n - 1, Math.round((px / o.width) * (n - 1)))),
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
