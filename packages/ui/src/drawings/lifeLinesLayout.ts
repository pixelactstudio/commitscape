import { band } from "./curve";
import { clamp, peak, smooth, spot, type Point } from "./math";

export type Presence = "Active" | "Quiet" | "Gone";

export type Life = {
  id: string;
  name: string;
  /** Commits in each week, from the first week of the drawing. */
  weeks: number[];
  you?: boolean;
  state?: Presence;
  /** "Last 14 Mar 2025", written by the end of a line that stopped. */
  last?: string;
};

/** The one scale every row shares: the busiest smoothed week of anybody. */
export const lifeScale = (lives: readonly Life[]): number =>
  lives.reduce((top, l) => Math.max(top, peak(smooth(l.weeks, 5))), 1);

export type Thread = {
  area: string;
  dot: boolean;
  stops: { offset: number; token: string }[];
  from: number;
  to: number;
  end: number;
  beads: { x: number; r: number }[];
};

const STOPS = 30;

function tone(life: Life, v: number, top: number, thick: number): string {
  if (life.you) return thick > 0.42 ? "data-you-line" : "data-you";
  if (life.state === "Gone") return "data-rest";
  return `data-amount-${4 + Math.min(3, Math.floor((v / top) * 4))}`;
}

/** One person's commits as a thread from the first to the last, as thick as the week was busy. */
export function thread(
  life: Life,
  o: { width: number; height: number; max: number; beads?: boolean },
): Thread | null {
  const n = life.weeks.length;
  const first = life.weeks.findIndex((v) => v);
  if (first < 0) return null;
  let last = n - 1;
  while (!life.weeks[last]) last--;
  const scale = (o.height - 4) / o.max;
  const v = smooth(life.weeks, 5);
  const x = (week: number) => spot(week, n, 0, o.width);
  const middle = o.height / 2;
  const at: number[] = [];
  for (let i = first; i < last; i += 3) at.push(i);
  at.push(last);
  const half = (i: number) => Math.max(1.4, (v[i]! * scale) / 2);
  const upper: Point[] = at.map((i) => [x(i), middle - half(i)]);
  const lower: Point[] = at.map((i) => [x(i), middle + half(i)]);
  const count = Math.min(STOPS, at.length - 1) || 1;
  const stops = Array.from({ length: count + 1 }, (_, j) => {
    const i = at[Math.round((j / count) * (at.length - 1))]!;
    return {
      offset: Math.round((j / count) * 1e4) / 1e4,
      token: tone(life, v[i]!, o.max, (v[i]! * scale) / o.height),
    };
  }).filter(
    ({ token }, j, all) =>
      j === 0 || j === count || token !== all[j - 1]!.token || token !== all[j + 1]!.token,
  );
  const beads = o.beads
    ? life.weeks.flatMap((w, i) =>
        w && !(i === last && life.state && life.state !== "Active")
          ? [{ x: x(i), r: 2.2 + Math.min(2, (w - 1) * 0.7) }]
          : [],
      )
    : [];
  return {
    area: band(upper, lower),
    dot: last - first < 4,
    stops,
    from: x(first),
    to: x(last),
    end: x(last),
    beads,
  };
}

export const weekUnder = (px: number, width: number, weeks: number): number =>
  clamp(Math.round((px / width) * (weeks - 1)), 0, weeks - 1);
