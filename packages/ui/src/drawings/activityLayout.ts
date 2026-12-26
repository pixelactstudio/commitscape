import { f1, peak } from "./math";

const AXIS = 44;
/** A bar this many times the largest rise, or more, is cut off at it. */
const CUT = 1.2;

/** A round step for the grid: 1, 2 or 5 times a power of ten, at most `most` of them. */
export function gridStep(top: number, most = 2): number {
  for (let ten = 1; ; ten *= 10)
    for (const k of [1, 2, 5]) if (top / (k * ten) <= most + 0.45) return k * ten;
}

/** How many days one bar stands for, so a bar never gets thinner than it can be seen. */
export function barStep(span: number, narrow: boolean): number {
  if (narrow) return span <= 62 ? 1 : span <= 420 ? 7 : span <= 1900 ? 30 : 91;
  return span <= 400 ? 1 : span <= 2800 ? 7 : span <= 12_000 ? 30 : 91;
}

/** The days from `from` to `to` in bars of `step` days: added up, or the largest day of each. */
export function binned(
  values: readonly number[],
  from: number,
  to: number,
  step: number,
  combine: "sum" | "max" = "sum",
): number[] {
  const out: number[] = [];
  for (let first = from; first < to; first += step) {
    let total = 0;
    for (let d = first; d < Math.min(to, first + step); d++) {
      const value = values[d] ?? 0;
      total = combine === "max" ? Math.max(total, value) : total + value;
    }
    out.push(total);
  }
  return out;
}

/** The bar that removed so much more than any added that it is cut off, or null. */
export function cutBar(added: readonly number[], removed: readonly number[]): number | null {
  const most = peak(removed);
  return most > peak(added, 1) * CUT ? removed.indexOf(most) : null;
}

export type Placed<T> = T & { anchor: "start" | "end" };

/** The marks that can be written beside their lines without touching, the newest first, at most `most` of them. */
export function besideLines<T extends { x: number; width: number }>(
  marks: readonly T[],
  lo: number,
  hi: number,
  most: number,
): Placed<T>[] {
  const out: Placed<T>[] = [];
  const taken: [number, number][] = [];
  for (const mark of [...marks].sort((a, b) => b.x - a.x)) {
    if (out.length >= most) break;
    for (const anchor of ["start", "end"] as const) {
      const left = anchor === "start" ? mark.x + 8 : mark.x - 8 - mark.width;
      const right = left + mark.width;
      if (left < lo || right > hi) continue;
      if (taken.some(([a, b]) => left < b + 6 && right > a - 6)) continue;
      if (out.some((o) => o.x > left - 2 && o.x < right + 2)) continue;
      if (taken.some(([a, b]) => mark.x > a - 2 && mark.x < b + 2)) continue;
      taken.push([left, right]);
      out.push({ ...mark, anchor });
      break;
    }
  }
  return out;
}

/** The marks whose names, centred on their lines and kept inside `lo` to `hi`, do not touch, the newest first. */
export function onLines<T extends { x: number; width: number }>(
  marks: readonly T[],
  lo: number,
  hi: number,
): (T & { at: number })[] {
  const out: (T & { at: number })[] = [];
  let edge = Infinity;
  for (const mark of [...marks].sort((a, b) => b.x - a.x)) {
    const at = Math.min(hi - mark.width / 2, Math.max(lo + mark.width / 2, mark.x));
    if (at + mark.width / 2 > edge - 8) continue;
    edge = at - mark.width / 2;
    out.push({ ...mark, at });
  }
  return out;
}

export function layoutActivity(
  added: readonly number[],
  removed: readonly number[] | undefined,
  o: {
    width: number;
    up: number;
    from: number;
    to: number;
    axis?: number;
    depth?: number;
    room?: number;
  },
) {
  const span = Math.max(1, o.to - o.from);
  const axis = o.axis ?? AXIS;
  const plot = Math.max(1, o.width - axis);
  const bar = plot / span;
  const x = (day: number) => axis + (day - o.from) * bar;
  const rise = added.slice(o.from, o.to);
  const fall = removed?.slice(o.from, o.to) ?? [];
  const highest = peak(rise, 1);
  const step = gridStep(highest);
  const ceiling = axis === 0 ? Math.ceil(highest / step) * step : highest;
  const cutAt = highest * (o.depth ?? CUT);
  const below = removed ? Math.min(cutAt, peak(fall)) : 0;
  const scale = o.room ? o.room / (ceiling + below) : o.up / ceiling;
  const down = below * scale;
  const zero = f1(o.room ? ceiling * scale : o.up);
  const thin = Math.max(0.6, bar - (bar > 4 ? 1.4 : 0.7));
  let up = "";
  rise.forEach((v, i) => {
    if (v)
      up += `M${f1(x(o.from + i))} ${zero}V${f1(zero - Math.max(1, v * scale))}h${f1(thin)}V${zero}Z`;
  });
  let under = "";
  fall.forEach((v, i) => {
    if (v)
      under += `M${f1(x(o.from + i))} ${zero + 1}V${f1(zero + 1 + Math.min(down, Math.max(1, v * scale)))}h${f1(thin)}V${zero + 1}Z`;
  });
  const longest = fall.indexOf(peak(fall));
  const cut =
    removed && (fall[longest] ?? 0) > cutAt
      ? { day: o.from + longest, value: fall[longest]!, x: x(o.from + longest) }
      : null;
  const grid: number[] = [];
  for (let v = step; v <= ceiling * 1.05; v += step) grid.push(v);
  return {
    up,
    below: under,
    zero,
    down,
    scale,
    cut,
    grid,
    x,
    bar,
    plot,
    day: (px: number) =>
      Math.max(o.from, Math.min(o.to - 1, o.from + Math.floor((px - axis) / bar))),
  };
}
