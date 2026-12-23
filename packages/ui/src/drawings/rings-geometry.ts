import { round } from "./land-curves";

export type RingYear = { year: number; total: number; days: readonly number[] };

export type RingTone = "amount" | "you" | "ink";

export type RingShape = { index: number; d: string; tone: string; opacity: number };

export type RingLayout = {
  size: number;
  centre: [number, number];
  radii: number[][];
  rings: RingShape[];
  edge: number;
  years: RingYear[];
  first?: { radius: number; d: string; tone: string };
  softened: boolean;
};

export const RING_DAYS = 364;
const STEPS = 180;
const FIRST_STEPS = 240;
const MOST_RINGS = 30;
const SMALL = 40;
const FLOOR = 0.5;
const THINNEST = 0.3;
const ROOT = 0.4;
const CORE = 0.08;
const SLEW = 1 / 36;
const SIGMA = 12;
const REACH = 36;
const LABEL_REACH = 8;
const SOFTENED_AT = 3;

const wrapped = (days: readonly number[], at: number): number =>
  days[((at % RING_DAYS) + RING_DAYS) % RING_DAYS] ?? 0;

const spread = (days: readonly number[], at: number, sigma: number, reach: number) => {
  let sum = 0;
  let weight = 0;
  for (let j = -reach; j <= reach; j++) {
    const g = Math.exp((-j * j) / 2 / sigma / sigma);
    sum += wrapped(days, Math.round(at) + j) * g;
    weight += g;
  }
  return { sum, weight };
};

const angle = (i: number, steps: number) => (i / steps) * Math.PI * 2 - Math.PI / 2;

const smoothed = (days: readonly number[], steps: number, sigma: number, reach: number) =>
  Array.from({ length: steps }, (_, i) => {
    const { sum, weight } = spread(days, (i / steps) * RING_DAYS, sigma, reach);
    return sum / weight;
  });

const reined = (t: readonly number[], step: number): number[] => {
  const n = t.length;
  const out = [...t];
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < n; i++) out[(i + 1) % n] = Math.max(out[(i + 1) % n]!, out[i]! - step);
    for (let i = n - 1; i >= 0; i--)
      out[(i + n - 1) % n] = Math.max(out[(i + n - 1) % n]!, out[i]! - step);
  }
  return out;
};

const rounded = (t: readonly number[], sigma: number): number[] => {
  const n = t.length;
  const reach = Math.ceil(sigma * 3);
  return t.map((_, i) => {
    let sum = 0;
    let weight = 0;
    for (let j = -reach; j <= reach; j++) {
      const g = Math.exp((-j * j) / 2 / sigma / sigma);
      sum += t[(i + j + n * 4) % n]! * g;
      weight += g;
    }
    return sum / weight;
  });
};

function fullness(year: RingYear): { t: number[]; lift: number } {
  const w = smoothed(year.days, STEPS, SIGMA, REACH);
  const top = Math.max(0, ...w);
  if (!(top > 0)) return { t: w.map(() => 0), lift: 1 };
  const mean = w.reduce((a, b) => a + b, 0) / w.length;
  const t = rounded(
    reined(
      w.map((v) => Math.sqrt(v / top)),
      SLEW,
    ),
    2,
  );
  return { t, lift: top / mean };
}

const weightsOf = (years: readonly RingYear[]): number[] => {
  const top = Math.max(0, ...years.map((y) => y.total));
  return years.map(
    (y) => THINNEST + (1 - THINNEST) * (top > 0 ? Math.pow(Math.max(0, y.total) / top, ROOT) : 0),
  );
};

/** Whether the rings are drawn softer than the numbers: a stretch of a year much busier than the rest of it, or a year much fuller than another. */
export function ringsSoftened(input: readonly RingYear[]): boolean {
  const years = ringsOfYears(input);
  const totals = years.map((y) => Math.max(0, y.total)).filter((v) => v > 0);
  if (totals.length > 1 && Math.max(...totals) / Math.min(...totals) > SOFTENED_AT) return true;
  return years.some((y) => fullness(y).lift > SOFTENED_AT);
}

/** Years put two to a ring once there are more than thirty. */
export function ringsOfYears(years: readonly RingYear[]): RingYear[] {
  if (years.length <= MOST_RINGS) return [...years];
  const out: RingYear[] = [];
  for (let i = years.length; i > 0; i -= 2) {
    const pair = years.slice(Math.max(0, i - 2), i);
    out.unshift({
      year: pair[pair.length - 1]!.year,
      total: pair.reduce((a, y) => a + y.total, 0),
      days: Array.from({ length: RING_DAYS }, (_, d) =>
        pair.reduce((a, y) => a + (y.days[d] ?? 0), 0),
      ),
    });
  }
  return out;
}

const toneAt = (tone: RingTone, t: number): { tone: string; opacity: number } =>
  tone === "you"
    ? { tone: "data-you", opacity: 0.1 + t * 0.9 }
    : tone === "ink"
      ? { tone: "text-primary", opacity: 0.08 + t * 0.8 }
      : { tone: `data-amount-${1 + Math.min(6, Math.floor(t * 7))}`, opacity: 1 };

const closed = (points: readonly (readonly [number, number])[]): string => {
  const n = points.length;
  const at = (i: number) => points[(i + n) % n]!;
  let d = `M${round(at(0)[0])} ${round(at(0)[1])}`;
  for (let i = 0; i < n; i++) {
    const a = at(i - 1);
    const b = at(i);
    const c = at(i + 1);
    const e = at(i + 2);
    d += `C${round(b[0] + (c[0] - a[0]) / 6)} ${round(b[1] + (c[1] - a[1]) / 6)} ${round(c[0] - (e[0] - b[0]) / 6)} ${round(c[1] - (e[1] - b[1]) / 6)} ${round(c[0])} ${round(c[1])}`;
  }
  return `${d}Z`;
};

function firstRing(year: RingYear, size: number, tone: RingTone): RingLayout {
  const R = size / 2;
  const radius = R * 0.56;
  const fill = tone === "you" ? "data-you" : "data-amount-5";
  const base: RingLayout = {
    size,
    centre: [R, R],
    radii: [],
    rings: [],
    edge: 0,
    years: [year],
    first: { radius, d: "", tone: fill },
    softened: ringsSoftened([year]),
  };
  const days = year.days;
  const from = days.findIndex((v) => v > 0);
  if (from < 0) return base;
  let last = from;
  for (let i = from; i < days.length; i++) if (days[i]! > 0) last = i;
  const widths = smoothed(days, FIRST_STEPS, 7, 28);
  const peak = Math.max(...widths);
  const unit = R - 4.5 - radius;
  const i0 = Math.floor((from / RING_DAYS) * FIRST_STEPS) - 6;
  const i1 = Math.min(FIRST_STEPS - 1, Math.ceil((last / RING_DAYS) * FIRST_STEPS) + 5);
  const outer: string[] = [];
  const inner: string[] = [];
  for (let i = i0; i <= i1; i++) {
    const t = angle(i, FIRST_STEPS);
    const ease = Math.min(1, (i - i0) / 4, (i1 - i) / 4);
    const share = peak > 0 ? Math.sqrt(widths[(i + FIRST_STEPS) % FIRST_STEPS]! / peak) : 0;
    const r = radius + (unit * (0.2 + 0.8 * share) + 2.5) * Math.max(0, ease);
    outer.push(`${round(R + Math.cos(t) * r)} ${round(R + Math.sin(t) * r)}`);
    inner.push(`${round(R + Math.cos(t) * radius)} ${round(R + Math.sin(t) * radius)}`);
  }
  base.first!.d = `M${outer.join("L")}L${inner.reverse().join("L")}Z`;
  return base;
}

/**
 * A person's years as a cut through a tree: a year is a ring, wide where it was busy, January at the
 * top and clockwise, the newest outside, round one centre. Widths follow the root of the busy-ness, a
 * ring is never thinner than half its widest and cannot change faster than a month allows, so the
 * shape holds for anybody. A first year is a ring still open. Pure and deterministic.
 */
export function ringLayout(
  input: readonly RingYear[],
  size: number,
  tone: RingTone = "amount",
): RingLayout {
  if (input.length === 1) return firstRing(input[0]!, size, tone);
  const years = ringsOfYears(input);
  const R = size / 2;
  const n = years.length;
  const centre: [number, number] = [R, R];
  if (!n) return { size, centre, radii: [], rings: [], edge: 0, years, softened: false };
  const weight = weightsOf(years);
  let acc = Array<number>(STEPS).fill(CORE * weight.reduce((a, b) => a + b, 0));
  const layers = years.map((year, k) => {
    const { t } = fullness(year);
    acc = acc.map((v, i) => v + weight[k]! * (FLOOR + (1 - FLOOR) * t[i]!));
    return acc;
  });
  const reach = Math.max(...layers[n - 1]!);
  const k = Math.max(1, R - 2) / reach;
  const radii = layers.map((layer) => layer.map((v) => v * k));
  const few = size < SMALL;
  const rings: RingShape[] = [];
  for (let i = n - 1; i >= 0; i--) {
    if (few && (n - 1 - i) % 3) continue;
    const d = closed(
      radii[i]!.map((r, j) => {
        const a = angle(j, STEPS);
        return [centre[0] + Math.cos(a) * r, centre[1] + Math.sin(a) * r] as const;
      }),
    );
    const shade = toneAt(tone, few ? 1 - ((n - 1 - i) / n) * 1.05 : (i + 0.5) / n);
    rings.push({ index: i, d, ...shade });
  }
  return {
    size,
    centre,
    radii,
    rings,
    edge: few ? 0 : Math.max(0.6, Math.min(1.6, size / 260)),
    years,
    softened: ringsSoftened(input),
  };
}

/** The year whose ring a point falls in, or -1 outside the outline. */
export function ringAt(layout: RingLayout, x: number, y: number): number {
  const dx = x - layout.centre[0];
  const dy = y - layout.centre[1];
  const turn = ((Math.atan2(dy, dx) + Math.PI / 2) / (Math.PI * 2) + 1) % 1;
  const at = turn * STEPS;
  const lo = Math.floor(at) % STEPS;
  const hi = (lo + 1) % STEPS;
  const f = at - Math.floor(at);
  const r = Math.hypot(dx, dy);
  return layout.radii.findIndex((layer) => r <= layer[lo]! * (1 - f) + layer[hi]! * f);
}

export const RING_MONTHS: readonly { name: string; turn: number }[] = [
  { name: "Jan", turn: 0.0575 },
  { name: "Apr", turn: 0.304 },
  { name: "Jul", turn: 0.554 },
  { name: "Oct", turn: 0.807 },
];

/** Where a month's word stands round the outline: `margin` pixels outside the widest the outline gets within a sixteenth of a turn of it, so it never lies on the shape. */
export function monthAt(layout: RingLayout, turn: number, margin: number): [number, number] {
  const outer = layout.radii[layout.radii.length - 1];
  const at = Math.round(turn * STEPS);
  let reach = 0;
  if (outer)
    for (let j = -LABEL_REACH; j <= LABEL_REACH; j++)
      reach = Math.max(reach, outer[(((at + j) % STEPS) + STEPS) % STEPS]!);
  const r = reach + margin;
  const t = turn * Math.PI * 2 - Math.PI / 2;
  return [round(layout.centre[0] + Math.cos(t) * r), round(layout.centre[1] + Math.sin(t) * r)];
}
