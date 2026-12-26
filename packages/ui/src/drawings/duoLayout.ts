import { land, mono, polygon, straight } from "./curve";
import { clamp, heights, peak, random, smooth, spot, sum, type Point } from "./math";

const smoothed = (values: readonly number[]) => smooth(smooth(values, 2), 1);

export const weekPeak = (values: readonly number[]): number => peak(smoothed(values));

export function layoutWeeks(
  values: readonly number[],
  o: { width: number; height: number; max: number; head?: number },
) {
  const soft = smoothed(values);
  const scale = (o.height - (o.head ?? 8)) / Math.max(o.max, 1e-9);
  const points = heights(soft, 0, o.width, o.height, scale);
  return {
    area: land(points, o.height),
    line: mono(points),
    top: o.height - peak(soft) * scale,
    x: (i: number) => spot(i, values.length, 0, o.width),
  };
}

export type Circle = { x: number; y: number; r: number; index: number };

const DIAMETER = 0.62;
const SMALLEST = 1.6;

/** A circle for each value, as large as it, the largest first in the middle and the rest round it without touching. */
export function packCircles(
  values: readonly number[],
  o: { width: number; height: number; unit: number; seed?: number; all?: boolean },
): Circle[] {
  const next = random(o.seed ?? 2);
  const squeeze = (o.width / o.height) * DIAMETER;
  const root = Math.sqrt(squeeze);
  const reach = Math.min(400, o.width / 2 / root + 8);
  const placed: { x: number; y: number; r: number; index: number }[] = [];
  let blocking = 0;
  const free = (x: number, y: number, r: number, gap: number): boolean => {
    for (let k = 0; k < placed.length; k++) {
      const i = (blocking + k) % placed.length;
      const p = placed[i]!;
      const clear = p.r + r + gap;
      const dx = p.x - x;
      const dy = p.y - y;
      const square = dx * dx + dy * dy;
      if (square > clear * clear * 1.000001) continue;
      if (square < clear * clear * 0.999999 || !(Math.hypot(dx, dy) >= clear)) {
        blocking = i;
        return false;
      }
    }
    return true;
  };
  for (const [index, value] of values.entries()) {
    const r = Math.max(SMALLEST, Math.sqrt((value * o.unit) / Math.PI));
    const gap = r > 12 ? 2 : 1.2;
    let found: Circle | null = null;
    if (index === 0) found = r * 2 <= o.height + 1 ? { x: 0, y: 0, r, index } : null;
    for (let d = 2; d < reach && !found && index > 0; d += r > 10 ? 2.5 : 1.4) {
      const steps = Math.max(14, Math.round(d / (r > 10 ? 5 : 2.4)));
      const turn = next() * 6.28;
      for (let j = 0; j < steps && !found; j++) {
        const t = turn + (j / steps) * 6.283;
        const x = Math.cos(t) * d * root;
        const y = (Math.sin(t) * d) / root;
        if (Math.abs(y) + r > o.height / 2 - 1 || Math.abs(x) + r > o.width / 2) continue;
        if (free(x, y, r, gap)) found = { x, y, r, index };
      }
    }
    if (found) placed.push(found);
    else if (!o.all) break;
  }
  if (!placed.length) return [];
  const lo = Math.min(...placed.map((p) => p.x - p.r));
  const hi = Math.max(...placed.map((p) => p.x + p.r));
  const dx = o.width / 2 - (lo + hi) / 2;
  return placed.map((p) => ({ ...p, x: p.x + dx, y: p.y + o.height / 2 }));
}

const COMMIT_AREA = 6.4;
const units = new WeakMap<readonly number[], Map<string, number>>();

/** The area a commit stands for so that every value of one side fits: never more than `COMMIT_AREA` pixels. */
export function circleUnit(
  values: readonly number[],
  o: { width: number; height: number; seed?: number },
): number {
  const known = units.get(values) ?? new Map<string, number>();
  units.set(values, known);
  const box = `${o.width} ${o.height} ${o.seed}`;
  const unit = known.get(box) ?? fitted(values, o);
  known.set(box, unit);
  return unit;
}

function fitted(
  values: readonly number[],
  o: { width: number; height: number; seed?: number },
): number {
  const total = sum(values);
  if (total <= 0) return COMMIT_AREA;
  let unit = Math.min(COMMIT_AREA, (0.55 * o.width * o.height) / total);
  for (let i = 0; i < 14; i++) {
    if (packCircles(values, { ...o, unit }).length === values.length) return unit;
    unit *= 0.82;
  }
  return unit;
}

type Shape = Point[];

const keep = (shape: Shape, nx: number, ny: number, d: number): Shape => {
  const out: Point[] = [];
  for (let i = 0; i < shape.length; i++) {
    const a = shape[i]!;
    const b = shape[(i + 1) % shape.length]!;
    const u = nx * a[0] + ny * a[1] - d;
    const v = nx * b[0] + ny * b[1] - d;
    if (u <= 0) out.push(a);
    if ((u < 0 && v > 0) || (u > 0 && v < 0)) {
      const t = u / (u - v);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
};

export const shapeSize = (shape: readonly Point[]): number => {
  let s = 0;
  for (let i = 0; i < shape.length; i++) {
    const a = shape[i]!;
    const b = shape[(i + 1) % shape.length]!;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s) / 2;
};

const middle = (shape: readonly Point[]): Point => {
  let s = 0;
  let x = 0;
  let y = 0;
  for (let i = 0; i < shape.length; i++) {
    const a = shape[i]!;
    const b = shape[(i + 1) % shape.length]!;
    const c = a[0] * b[1] - b[0] * a[1];
    s += c;
    x += (a[0] + b[0]) * c;
    y += (a[1] + b[1]) * c;
  }
  return [x / 3 / s, y / 3 / s];
};

export const inShape = (shape: readonly Point[], x: number, y: number): boolean => {
  let inside = false;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [ax, ay] = shape[i]!;
    const [bx, by] = shape[j]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
};

const HARMONICS = [
  [2, 0.04],
  [3, 0.06],
  [4, 0.05],
  [5, 0.034],
  [7, 0.02],
] as const;

const WIDE = 1.42;
const HIGH = 0.68;
const ROOM = 1.16;

function coast(seed: number): Shape {
  const next = random(seed);
  const waves = HARMONICS.map(([k, m]) => [k, next() * 6.28, m] as const);
  return Array.from({ length: 96 }, (_, i): Point => {
    const t = (i / 96) * 6.283;
    const z = 1 + waves.reduce((a, [k, p, m]) => a + m * Math.sin(k * t + p), 0);
    return [Math.cos(t) * z * WIDE, Math.sin(t) * z * HIGH];
  });
}

/** The area one line stands for so that this much code fits the box. */
export function isleUnit(
  lines: number,
  o: { width: number; height: number; seed: number },
): number {
  const room = Math.min(o.width / (2 * WIDE * ROOM), (o.height - 16) / (2 * HIGH * ROOM));
  return (room * room * shapeSize(coast(o.seed))) / Math.max(1, lines);
}

/** A piece of land as large as the lines of code, with the share nobody Active looks after cut off to lie flat. */
export function layoutIsle(
  lines: number,
  unowned: number | null,
  o: { width: number; height: number; unit: number; seed: number; cx?: number },
) {
  const plan = coast(o.seed);
  const k = Math.max(5, Math.sqrt((lines * o.unit) / shapeSize(plan)));
  const cx = o.cx ?? o.width / 2;
  const cy = o.height / 2 + 4;
  const whole = plan.map(([x, y]): Point => [cx + x * k, cy + y * k]);
  const share = unowned === null ? 0 : clamp(unowned, 0, 1);
  const norm = Math.hypot(1, 0.3);
  const nx = 1 / norm;
  const ny = 0.3 / norm;
  let lo = Math.min(...whole.map(([x, y]) => x * nx + y * ny));
  let hi = Math.max(...whole.map(([x, y]) => x * nx + y * ny));
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (shapeSize(keep(whole, nx, ny, m)) < shapeSize(whole) * (1 - share)) lo = m;
    else hi = m;
  }
  const gone = share >= 0.005;
  const held = share <= 0.995;
  const owned = !gone ? whole : held ? keep(whole, nx, ny, lo - 1.5) : [];
  const flat = !gone ? [] : held ? keep(whole, -nx, -ny, -lo - 1.5) : whole;
  const top = owned.map(([x, y]): Point => [x, y - 9]);
  const centre = top.length ? middle(top) : ([cx, cy] as const);
  const step = (q: number, dx: number) =>
    top.map(([x, y]): Point => [
      centre[0] + (x - centre[0]) * q - dx,
      centre[1] + (y - centre[1]) * q - dx * 0.35,
    ]);
  return {
    flat,
    side: owned,
    top,
    middle: step(0.7, k * 0.05),
    core: step(0.36, k * 0.12),
    centre,
  };
}

export const shapePath = (shape: readonly Point[]): string => polygon(shape);

/** The code cut open: a layer a bin, the first on top, each as thick as its share of the lines. */
export function layoutLayers(
  lines: readonly number[],
  o: { width: number; height: number; seed?: number },
) {
  const total = sum(lines) || 1;
  const next = random(o.seed ?? 3);
  const cuts = [0];
  for (const v of lines) cuts.push(cuts.at(-1)! + (v / total) * o.height);
  const waves = lines.map((v, i) => {
    if (i === 0) return null;
    const room = Math.min(lines[i - 1]!, v) / total;
    const amplitude = Math.min(7, room * o.height * 0.3);
    const points = Array.from({ length: 9 }, (_, j): Point => [
      (o.width * j) / 8,
      cuts[i]! + amplitude * (next() - 0.5) * 1.6,
    ]);
    const off = sum(points.map((p) => p[1])) / 9 - cuts[i]!;
    return points.map(([x, y]): Point => [x, y - off]);
  });
  return {
    layers: lines.map((_, i) => {
      const top = waves[i] ? mono(waves[i]!) : `M0 0H${o.width}`;
      return `${top}L${o.width} ${o.height}L0 ${o.height}Z`;
    }),
    centres: lines.map((_, i) => (cuts[i]! + cuts[i + 1]!) / 2),
    cuts,
  };
}

export const WAIT_FROM = 1 / 12;
export const WAIT_TO = 24 * 14;
const BINS = 160;
const SPREAD = 0.28;

const hourOf = (seconds: number) => clamp(seconds / 3600, WAIT_FROM, WAIT_TO);

const logPlace = (hours: number) =>
  (Math.log(hours) - Math.log(WAIT_FROM)) / (Math.log(WAIT_TO) - Math.log(WAIT_FROM));

/** How the waits for a first review are spread over a log axis of time: a share per bin, adding up to one. */
export function waitDensity(seconds: readonly number[]): number[] {
  const counts = Array.from({ length: BINS }, () => 0);
  for (const s of seconds) {
    const at = Math.round(logPlace(hourOf(s)) * (BINS - 1));
    counts[at] = counts[at]! + 1;
  }
  const width = (SPREAD / (Math.log(WAIT_TO) - Math.log(WAIT_FROM))) * (BINS - 1);
  const reach = Math.ceil(width * 3);
  const soft = counts.map((_, i) => {
    let v = 0;
    for (let k = -reach; k <= reach; k++)
      v += (counts[i + k] ?? 0) * Math.exp((-k * k) / (2 * width * width));
    return v;
  });
  const total = sum(soft) || 1;
  return soft.map((v) => v / total);
}

export function layoutWaits(
  density: readonly number[],
  median: number,
  o: { width: number; height: number; max: number },
) {
  const scale = (o.height - 18) / Math.max(o.max, 1e-9);
  const points = density.map((v, i): Point => [(o.width * i) / (BINS - 1), o.height - v * scale]);
  const curve = mono(points.filter((_, i) => i % 3 === 0 || i === BINS - 1));
  const x = (seconds: number) => logPlace(hourOf(seconds)) * o.width;
  return {
    curve,
    area: `${curve}L${o.width} ${o.height}L0 ${o.height}Z`,
    median: x(median),
    x,
  };
}

export type PileRelease = { name: string; at: number; waited: number };

/** Commits that wait, a day at a time, rising until a release takes them. `waiting` is what waits at the end of each day. */
export function layoutPile(
  waiting: readonly number[],
  releases: readonly PileRelease[],
  firstDay: number,
  o: { width: number; height: number; max: number },
) {
  const n = waiting.length;
  const scale = (o.height - 6) / Math.max(o.max, 1);
  const x = (day: number) => spot(day, n, 0, o.width);
  const y = (v: number) => o.height - v * scale;
  const days = releases
    .map((r) => ({ ...r, day: Math.floor(r.at / 86_400) - firstDay }))
    .filter((r) => r.day >= 0 && r.day < n);
  let stems = "";
  const points: Point[] = [];
  for (let day = 0; day < n; day++) {
    for (const r of days.filter((d) => d.day === day)) {
      points.push([x(day), y(r.waited)], [x(day), o.height]);
      stems += straight([
        [x(day), y(r.waited)],
        [x(day), o.height],
      ]);
    }
    points.push([x(day), y(waiting[day]!)]);
  }
  return {
    line: straight(points),
    area: n ? polygon([...points, [x(n - 1), o.height], [0, o.height]]) : "",
    stems,
    releases: days.map((r) => ({ ...r, x: x(r.day), y: y(r.waited) })),
    x,
  };
}

export const pilePeak = (waiting: readonly number[], releases: readonly PileRelease[]): number =>
  peak([...waiting, ...releases.map((r) => r.waited)]);
