export const DAY = 864e5;
export const END = Date.UTC(2026, 11, 10);
export const N = 404;
export const WIN = N - 52;
export const PREV = N - 104;

export type Bump = [centre: number, width: number, height: number];

export const rnd = (seed: number) => {
  let s = seed;
  return () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const sum = (a: readonly number[]) => a.reduce((x, y) => x + y, 0);

export const date = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);

export const week = (y: number, m = 1, d = 1) =>
  Math.max(0, Math.min(N - 1, N - 1 - Math.floor((END - date(y, m, d)) / DAY / 7)));

export const times = <T>(n: number, make: (i: number) => T): T[] =>
  Array.from({ length: n }, (_, i) => make(i));

export const zeros = (n: number): number[] => Array<number>(n).fill(0);

export const alloc = (weights: readonly number[], total: number) => {
  const s = sum(weights);
  if (!s) return weights.map(() => 0);
  const exact = weights.map((x) => (x / s) * total);
  const out = exact.map((x) => Math.floor(x));
  const left = total - sum(out);
  const order = exact
    .map((x, i) => [x - out[i], i] as const)
    .sort((a, b) => b[0] - a[0]);
  for (let i = 0; i < left; i++) out[order[i % order.length][1]]++;
  return out;
};

export const shape = (seed: number, n: number, jitter = 0.35) => {
  const r = rnd(seed);
  const waves = times(9, (i) => {
    const f = (i + 1) * (0.6 + r() * 0.8);
    const p = r() * 6.28;
    return [f, p, 0.55 / Math.sqrt(i + 1)] as const;
  });
  return times(n, (i) => {
    const t = (i / n) * 6.28 * (n / 110);
    let v = 0;
    for (const [f, p, a] of waves) v += a * Math.sin(t * f * 0.8 + p);
    return Math.exp(v * 1.05) * (1 - jitter / 2 + jitter * r());
  });
};

export const bumped = (i: number, bumps: readonly Bump[]) =>
  1 + sum(bumps.map(([c, w, h]) => h * Math.exp(-(((i - c) / w) ** 2))));

export const weekly = (weeks: readonly number[], seed: number) => {
  const r = rnd(seed);
  return weeks.flatMap((v) =>
    alloc(
      [0.85, 0.16, 0.13, 1, 1.1, 1.1, 1].map((x) => x * Math.exp((r() - 0.5) * 2.4)),
      v,
    ),
  );
};
