export type Point = readonly [number, number];

export const round = (x: number): number => Math.round(x * 10) / 10;

export const seeded = (seed: number): (() => number) => {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** A path through the points that never bulges past them: monotone cubic between each pair. */
export function monotone(points: readonly Point[]): string {
  const n = points.length;
  const at = (i: number) => points[i] as Point;
  if (n === 0) return "";
  let d = `M${round(at(0)[0])} ${round(at(0)[1])}`;
  if (n === 1) return d;
  const dx: number[] = [];
  const m: number[] = [];
  const t: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = at(i + 1)[0] - at(i)[0];
    m[i] = (at(i + 1)[1] - at(i)[1]) / dx[i]!;
  }
  t[0] = m[0]!;
  for (let i = 1; i < n - 1; i++) {
    t[i] =
      m[i - 1]! * m[i]! <= 0
        ? 0
        : (3 * (dx[i - 1]! + dx[i]!)) /
          ((2 * dx[i]! + dx[i - 1]!) / m[i - 1]! + (dx[i]! + 2 * dx[i - 1]!) / m[i]!);
  }
  t[n - 1] = m[n - 2]!;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = at(i);
    const [x1, y1] = at(i + 1);
    const h = dx[i]!;
    d += `C${round(x0 + h / 3)} ${round(y0 + (t[i]! * h) / 3)} ${round(x1 - h / 3)} ${round(y1 - (t[i + 1]! * h) / 3)} ${round(x1)} ${round(y1)}`;
  }
  return d;
}

/** The outline of weekly values as a ridge from `x0` to `x1`, `zero` at the foot and `unit` pixels for one. */
export function ridge(
  values: readonly number[],
  x0: number,
  x1: number,
  zero: number,
  unit: number,
) {
  return monotone(
    values.map((v, i) => [x0 + ((x1 - x0) * i) / Math.max(1, values.length - 1), zero - v * unit]),
  );
}

/** The same ridge closed down to its foot. */
export function mound(
  values: readonly number[],
  x0: number,
  x1: number,
  zero: number,
  unit: number,
) {
  return `${ridge(values, x0, x1, zero, unit)}L${round(x1)} ${round(zero)}L${round(x0)} ${round(zero)}Z`;
}

/** Each value averaged with `reach` neighbours on each side. */
export function smoothed(values: readonly number[], reach: number): number[] {
  return values.map((_, i) => {
    let sum = 0;
    let n = 0;
    for (let j = -reach; j <= reach; j++) {
      const v = values[i + j];
      if (v !== undefined) {
        sum += v;
        n++;
      }
    }
    return sum / n;
  });
}

export function areaOf(points: readonly Point[]): number {
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i] as Point;
    const b = points[(i + 1) % points.length] as Point;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s) / 2;
}

/** A closed outline with soft corners of radius `r`. */
export function softened(points: readonly Point[], r: number): string {
  const n = points.length;
  let d = "";
  for (let i = 0; i < n; i++) {
    const a = points[(i + n - 1) % n] as Point;
    const b = points[i] as Point;
    const c = points[(i + 1) % n] as Point;
    const la = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const q = Math.min(r, la / 2.1, lc / 2.1);
    if (la < 0.01 || lc < 0.01) continue;
    const u = [b[0] + ((a[0] - b[0]) * q) / la, b[1] + ((a[1] - b[1]) * q) / la] as const;
    const v = [b[0] + ((c[0] - b[0]) * q) / lc, b[1] + ((c[1] - b[1]) * q) / lc] as const;
    d += `${d ? "L" : "M"}${round(u[0])} ${round(u[1])}Q${round(b[0])} ${round(b[1])} ${round(v[0])} ${round(v[1])}`;
  }
  return d ? `${d}Z` : "";
}

export function inside(points: readonly Point[], x: number, y: number): boolean {
  let odd = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i] as Point;
    const b = points[j] as Point;
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) {
      odd = !odd;
    }
  }
  return odd;
}
