export type Point = readonly [number, number];

/** A token of the design as a paint. */
export const paint = (token: string): string => `var(--${token})`;

export const f1 = (x: number): number => Math.round(x * 10) / 10;

export const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

export const peak = (values: readonly number[], floor = 0): number =>
  values.reduce((a, b) => (b > a ? b : a), floor);

export const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/** A smooth path through the points that never overshoots them (monotone cubic). */
export function mono(points: readonly Point[]): string {
  const n = points.length;
  if (n === 0) return "";
  const [first] = points as [Point];
  if (n === 1) return `M${f1(first[0])} ${f1(first[1])}`;
  const dx: number[] = [];
  const m: number[] = [];
  const t: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = points[i + 1]![0] - points[i]![0] || 1e-6;
    m[i] = (points[i + 1]![1] - points[i]![1]) / dx[i]!;
  }
  t[0] = m[0]!;
  for (let i = 1; i < n - 1; i++)
    t[i] =
      m[i - 1]! * m[i]! <= 0
        ? 0
        : (3 * (dx[i - 1]! + dx[i]!)) /
          ((2 * dx[i]! + dx[i - 1]!) / m[i - 1]! + (dx[i]! + 2 * dx[i - 1]!) / m[i]!);
  t[n - 1] = m[n - 2]!;
  let d = `M${f1(first[0])} ${f1(first[1])}`;
  for (let i = 0; i < n - 1; i++) {
    const [ax, ay] = points[i]!;
    const [bx, by] = points[i + 1]!;
    const h = dx[i]! / 3;
    d += `C${f1(ax + h)} ${f1(ay + t[i]! * h)} ${f1(bx - h)} ${f1(by - t[i + 1]! * h)} ${f1(bx)} ${f1(by)}`;
  }
  return d;
}

/** The x of value `i` of `n` spread from x0 to x1. */
export const spot = (i: number, n: number, x0: number, x1: number): number =>
  x0 + ((x1 - x0) * i) / Math.max(1, n - 1);

export const heights = (
  values: readonly number[],
  x0: number,
  x1: number,
  base: number,
  scale: number,
): Point[] => values.map((v, i) => [spot(i, values.length, x0, x1), base - v * scale]);

/** The points' curve closed down to the line at `base`. */
export function land(points: readonly Point[], base: number): string {
  if (points.length === 0) return "";
  return `${mono(points)}L${f1(points.at(-1)![0])} ${f1(base)}L${f1(points[0]![0])} ${f1(base)}Z`;
}

/** A band between two curves over the same x positions. */
export function band(upper: readonly Point[], lower: readonly Point[]): string {
  if (upper.length === 0) return "";
  return `${mono(upper)}L${mono([...lower].reverse()).slice(1)}Z`;
}

/** The line of a hill, only where there is a hill. */
export function crest(values: readonly number[], points: readonly Point[], min = 0.02): string {
  let d = "";
  let from = -1;
  for (let i = 0; i <= values.length; i++) {
    const on = i < values.length && values[i]! > min;
    if (on && from < 0) from = i;
    if (!on && from >= 0) {
      if (i - from > 2) d += mono(points.slice(from, i));
      from = -1;
    }
  }
  return d;
}

/** The dotted line between two hills: along the base from where one stops to where the next starts, nothing before the first or after the last. */
export function rests(
  values: readonly number[],
  points: readonly Point[],
  base: number,
  min = 0.02,
): string {
  let d = "";
  let stop = -1;
  let from = -1;
  for (let i = 0; i <= values.length; i++) {
    const on = i < values.length && values[i]! > min;
    if (on && from < 0) {
      from = i;
      if (stop >= 0) d += `M${f1(points[stop]![0])} ${f1(base)}H${f1(points[from]![0])}`;
    }
    if (!on && from >= 0) {
      stop = i - 1;
      from = -1;
    }
  }
  return d;
}

export const smooth = (values: readonly number[], k = 1): number[] =>
  values.map((_, i) => {
    let total = 0;
    let n = 0;
    for (let j = -k; j <= k; j++) {
      const v = values[i + j];
      if (v !== undefined) {
        total += v;
        n++;
      }
    }
    return total / n;
  });

/** The days a hill is sampled at between `from` and `to`, on a grid that stands still while the Window moves. */
export function samples(from: number, to: number, step: number): number[] {
  const last = to - 1;
  if (last < from) return [];
  const out = [from];
  for (let t = Math.floor(from / step) * step + step; t < last; t += step) out.push(t);
  if (last > from) out.push(last);
  return out;
}

/** Commits a week around each sampled day: every commit is spread over the days near it. */
export function hill(days: readonly number[], at: readonly number[], sigma: number): number[] {
  const reach = Math.ceil(sigma * 3.2);
  const weight: number[] = [];
  for (let k = 0; k <= reach; k++) weight[k] = Math.exp((-k * k) / 2 / sigma / sigma);
  return at.map((t) => {
    let v = 0;
    let m = 0;
    for (let k = -reach; k <= reach; k++) {
      const day = days[t + k];
      if (day === undefined) continue;
      const w = weight[Math.abs(k)]!;
      v += day * w;
      m += w;
    }
    return m ? (v / m) * 7 : 0;
  });
}

/** A week on its own stands at least `floor` pixels high, anything else at least one. */
export function lift(values: readonly number[], scale: number, floor = 2.5, min = 0.02): number[] {
  const out = [...values];
  let from = -1;
  for (let i = 0; i <= out.length; i++) {
    const on = i < out.length && out[i]! > min;
    if (on && from < 0) from = i;
    if (on || from < 0) continue;
    const run = out.slice(from, i);
    const top = peak(run) * scale;
    const grow = top > 0 && top < floor ? floor / top : 1;
    for (let j = from; j < i; j++) out[j] = Math.max(out[j]! * grow, scale > 0 ? 1 / scale : 0);
    from = -1;
  }
  return out;
}

/** Pushes positions apart until neighbours are `gap` apart, keeping their order. */
export function spread(
  positions: readonly number[],
  gap: number,
  lo = -Infinity,
  hi = Infinity,
): number[] {
  const out = [...positions];
  for (let round = 0; round < 40; round++) {
    let moved = false;
    for (let i = 1; i < out.length; i++) {
      const short = gap - (out[i]! - out[i - 1]!);
      if (short > 0.01) {
        out[i - 1]! -= short / 2;
        out[i]! += short / 2;
        moved = true;
      }
    }
    if (!moved) break;
  }
  let edge = lo;
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.max(out[i]!, edge);
    edge = out[i]! + gap;
  }
  edge = hi;
  for (let i = out.length - 1; i >= 0; i--) {
    out[i] = Math.min(out[i]!, edge);
    edge = out[i]! - gap;
  }
  return out;
}

/** A small seeded generator, so a rough edge is the same edge every time. */
export function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The first and last day of the calendar month or Monday week a day falls in, as days after `start`, cut to `from` and `to`. */
export function periodOf(
  start: string,
  day: number,
  unit: "week" | "month",
  from: number,
  to: number,
): readonly [number, number] {
  const origin = Date.parse(start);
  const date = new Date(origin + day * 864e5);
  const [y, m, d] = [date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()];
  const lo =
    unit === "month" ? Date.UTC(y, m, 1) : Date.UTC(y, m, d - ((date.getUTCDay() + 6) % 7));
  const hi = unit === "month" ? Date.UTC(y, m + 1, 1) : lo + 7 * 864e5;
  const at = (t: number) => Math.round((t - origin) / 864e5);
  return [Math.max(from, at(lo)), Math.min(to, at(hi))];
}
