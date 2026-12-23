import { f1, peak } from "./math";

const AXIS = 44;
/** A bar this many times the largest rise, or more, is cut off at it. */
const CUT = 1.2;

/** A round step for the grid: 1, 2 or 5 times a power of ten, at most `most` of them. */
export function gridStep(top: number, most = 2): number {
  for (let ten = 1; ; ten *= 10)
    for (const k of [1, 2, 5])
      if (top / (k * ten) <= most + 0.45) return k * ten;
}

export function layoutActivity(
  added: readonly number[],
  removed: readonly number[] | undefined,
  o: { width: number; up: number; from: number; to: number },
) {
  const span = Math.max(1, o.to - o.from);
  const plot = Math.max(1, o.width - AXIS);
  const bar = plot / span;
  const x = (day: number) => AXIS + (day - o.from) * bar;
  const rise = added.slice(o.from, o.to);
  const fall = removed?.slice(o.from, o.to) ?? [];
  const highest = peak(rise, 1);
  const cutAt = highest * CUT;
  const scale = o.up / highest;
  const down = removed ? Math.min(cutAt, peak(fall)) * scale : 0;
  const zero = o.up;
  const thin = Math.max(0.6, bar - 0.7);
  let up = "";
  rise.forEach((v, i) => {
    if (v)
      up += `M${f1(x(o.from + i))} ${zero}V${f1(zero - Math.max(1, v * scale))}h${f1(thin)}V${zero}Z`;
  });
  let below = "";
  fall.forEach((v, i) => {
    if (v)
      below += `M${f1(x(o.from + i))} ${zero + 1}V${f1(zero + 1 + Math.min(down, Math.max(1, v * scale)))}h${f1(thin)}V${zero + 1}Z`;
  });
  const longest = fall.indexOf(peak(fall));
  const cut =
    removed && (fall[longest] ?? 0) > cutAt
      ? { day: o.from + longest, value: fall[longest]!, x: x(o.from + longest) }
      : null;
  const step = gridStep(highest);
  const grid: number[] = [];
  for (let v = step; v <= highest * 1.05; v += step) grid.push(v);
  return {
    up,
    below,
    zero,
    down,
    scale,
    cut,
    grid,
    x,
    bar,
    plot,
    day: (px: number) =>
      Math.max(o.from, Math.min(o.to - 1, o.from + Math.floor((px - AXIS) / bar))),
  };
}
