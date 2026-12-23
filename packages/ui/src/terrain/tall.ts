/** How lines become height on a land: `top` lines stand at nine tenths of it, `most` at all of it. */
export type Scale = { top: number; most: number };

const LEAST_TOP = 60;
const NINE_TENTHS = 0.9;
const TOP_AT = 0.985;
const RISE = 7;

/** The scale of a land, from the lines of its columns: a few very long files never flatten the rest. */
export function scaleOf(lines: ArrayLike<number>): Scale {
  const sorted = Array.from(lines).sort((a, b) => a - b);
  const most = sorted[sorted.length - 1] ?? 0;
  const top = Math.max(LEAST_TOP, sorted[Math.floor((sorted.length - 1) * TOP_AT)] ?? 0);
  return { top: Math.min(top, Math.max(LEAST_TOP, most)), most: Math.max(top, most) };
}

/** Where some lines stand between the lowest and the tallest column, from 0 to 1: more lines are always taller, twice the lines never twice the height. */
export function partOf(lines: number, { top, most }: Scale): number {
  if (lines <= 0) return 0;
  if (lines <= top) return NINE_TENTHS * Math.sqrt(lines / top);
  const over = Math.log(lines / top) / Math.log(Math.max(most / top, 1.0001));
  return NINE_TENTHS + (1 - NINE_TENTHS) * Math.min(1, over);
}

/** How far the tallest column of a land rises over the lowest, in ground units: a small land has shorter ones, so it is never all towers. */
export const riseOf = (cells: number): number => Math.min(RISE, 2.6 + Math.sqrt(cells) * 0.13);

/** The height of a column: the lowest is an eighth of the tallest. */
export const heightOf = (lines: number, scale: Scale, rise: number): number =>
  rise / 7 + partOf(lines, scale) * rise;

const NICE = [1, 2, 3, 5];

const readable = (v: number): number => {
  let best = 1;
  for (let ten = 1; ten <= 1e7; ten *= 10)
    for (const n of NICE)
      if (Math.abs(Math.log((n * ten) / v)) < Math.abs(Math.log(best / v))) best = n * ten;
  return best;
};

/** Three amounts of lines that show how a land is measured: a short, an ordinary and a long file. */
export function examplesOf(scale: Scale): [number, number, number] {
  const long = readable(scale.top);
  const middle = readable(Math.max(3, long / 9));
  return [readable(Math.max(1, long / 90)), middle, long];
}
