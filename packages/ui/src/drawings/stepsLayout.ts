import { mono } from "./curve";
import { f1, peak, type Point } from "./math";

export type Step = {
  id: string;
  name: string;
  /** The median wait, in hours. */
  median: number;
  /** The median of the 12 months before. */
  was?: number;
  /** Every wait, in hours. */
  waits: number[];
  /** How many there are in all, when `waits` is a sample of them. */
  total?: number;
  before?: number[];
};

/** Under this many, each pull request is a dot and there is no hill. */
export const FEW = 10;

export const CLOCK_FROM = 1 / 12;
export const CLOCK_TO = 24 * 30;

const BINS = 260;
const BANDWIDTH = 0.3;

const SHORT_TICKS = [
  ["5 minutes", 1 / 12],
  ["1 hour", 1],
  ["1 day", 24],
  ["1 week", 168],
  ["1 month", 720],
] as const;

const LONG_TICKS = [
  ["5 minutes or less", 1 / 12],
  ["30 minutes", 0.5],
  ["1 hour", 1],
  ["4 hours", 4],
  ["12 hours", 12],
  ["1 day", 24],
  ["3 days", 72],
  ["1 week", 168],
  ["1 month", 720],
] as const;

/** How many waited about how long, on an axis whose steps grow. */
export function density(waits: readonly number[]): number[] {
  const lo = Math.log(CLOCK_FROM);
  const span = Math.log(CLOCK_TO) - lo;
  const out = Array.from({ length: BINS + 1 }, () => 0);
  const reach = Math.ceil(((BANDWIDTH * 3) / span) * BINS);
  for (const h of waits) {
    if (h > CLOCK_TO) continue;
    const q = ((Math.log(Math.max(h, CLOCK_FROM)) - lo) / span) * BINS;
    for (
      let i = Math.max(0, Math.round(q - reach));
      i <= Math.min(BINS, Math.round(q + reach));
      i++
    )
      out[i] = out[i]! + Math.exp(-((((i - q) * span) / BINS / BANDWIDTH) ** 2) / 2);
  }
  return out.map((v) => (waits.length ? v / waits.length : 0));
}

export function layoutSteps(
  steps: readonly Step[],
  o: { width: number; labelWidth: number; rowHeight: number; head?: number },
) {
  const lw = o.labelWidth;
  const plot = Math.max(1, o.width - lw - 8);
  const lo = Math.log(CLOCK_FROM);
  const span = Math.log(CLOCK_TO) - lo;
  const x = (h: number) =>
    lw + ((Math.log(Math.max(CLOCK_FROM, Math.min(CLOCK_TO, h))) - lo) / span) * plot;
  const top = 14;
  const rowHeight = o.rowHeight;
  const amp = o.head ? rowHeight - o.head - 6 : rowHeight * 0.76;
  const height = top + rowHeight * steps.length;
  const shapes = steps.map((s) =>
    s.waits.length < FEW
      ? null
      : {
          now: density(s.waits),
          was: s.before?.length ? density(s.before) : null,
        },
  );
  const most = shapes.reduce((a, g) => Math.max(a, peak(g?.now ?? []), peak(g?.was ?? [])), 1e-6);
  const rows = steps.map((step, k) => {
    const base = top + rowHeight * (k + 1) - 2;
    const points = (d: number[]): Point[] =>
      d.map((v, i) => [lw + (plot * i) / BINS, base - (v / most) * amp]);
    const rise = (d: number[], h: number) =>
      (d[Math.round(((x(h) - lw) / plot) * BINS)]! / most) * amp;
    const shape = shapes[k];
    const line = shape ? mono(points(shape.now)) : "";
    return {
      step,
      base,
      area: shape ? `${line}L${f1(lw + plot)} ${base}L${lw} ${base}Z` : "",
      line,
      before: shape?.was ? mono(points(shape.was)) : "",
      pin: { x: x(step.median), y: base - amp - 4 },
      was:
        shape?.was && step.was !== undefined
          ? { x: x(step.was), y: base - rise(shape.was, step.was) }
          : null,
      dots: shape ? [] : step.waits.map((h) => x(h)),
    };
  });
  const ticks = (plot > 700 ? LONG_TICKS : SHORT_TICKS).map(([text, h]) => ({
    text,
    x: x(h),
  }));
  return {
    rows,
    ticks,
    x,
    top,
    amp,
    height,
    hoursAt: (px: number) => Math.exp(lo + Math.max(0, Math.min(1, (px - lw) / plot)) * span),
    row: (y: number) => Math.max(0, Math.min(steps.length - 1, Math.floor((y - top) / rowHeight))),
  };
}
