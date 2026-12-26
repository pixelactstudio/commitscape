import { mono } from "./curve";
import { f1, peak, spot, type Point } from "./math";

export type Release = { day: number; name: string };

export type Segment = {
  name: string | null;
  commits: number;
  points: [day: number, waiting: number][];
};

/** Commits since the last release, day by day; the last segment is what waits now. */
export function tideSegments(days: readonly number[], releases: readonly Release[]): Segment[] {
  const named = new Map(releases.map((r) => [r.day, r.name]));
  const out: Segment[] = [];
  let count = 0;
  let points: Segment["points"] = [];
  days.forEach((v, day) => {
    count += v;
    points.push([day, count]);
    const name = named.get(day);
    if (name !== undefined) {
      out.push({ name, commits: count, points });
      count = 0;
      points = [];
    }
  });
  out.push({ name: null, commits: count, points });
  return out;
}

/** Round numbers below the highest, about three of them, to measure by. */
export function gridOf(most: number): number[] {
  const raw = most / 4;
  if (raw < 1) return [];
  const unit = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * unit).find((v) => v >= raw)!;
  return Array.from({ length: Math.floor((most - 1) / step) }, (_, i) => (i + 1) * step);
}

const TOP = 44;
const BAR = 34;

/** Where names would touch, the newest release keeps its own, then the largest nearby. */
export function namedReleases(marks: { x: number; commits: number; name: string }[]): Set<number> {
  const kept: [number, number][] = [];
  const out = new Set<number>();
  [...marks.entries()]
    .sort(
      ([i, a], [j, b]) =>
        Number(j === marks.length - 1) - Number(i === marks.length - 1) || b.commits - a.commits,
    )
    .forEach(([i, m]) => {
      const w = Math.max(m.name.length, String(m.commits).length) * 6.4;
      const left = m.x - w - 8;
      const right = m.x + 8;
      if (kept.some(([a, b]) => left < b && right > a)) return;
      kept.push([left, right]);
      out.add(i);
    });
  return out;
}

export function layoutTide(
  days: readonly number[],
  releases: readonly Release[],
  o: { width: number; height: number },
) {
  const segments = tideSegments(days, releases);
  const plot = Math.max(1, o.width - BAR);
  const x = (day: number) => spot(day, days.length, 0, plot);
  const top = peak(
    segments.map((s) => s.commits),
    1,
  );
  const scale = (o.height - TOP - 6) / top;
  const step = segments.length > 20 ? 2 : 3;
  let area = "";
  let line = "";
  let stems = "";
  const marks: {
    x: number;
    y: number;
    commits: number;
    name: string;
    day: number;
  }[] = [];
  segments.forEach((segment, k) => {
    const first = segment.points[0];
    if (!first) return;
    const drawn: Point[] = [
      [x(Math.max(0, first[0] - (k ? 1 : 0))), o.height - (k ? 0 : first[1] * scale)],
      ...segment.points
        .filter((_, i) => i % step === step - 1 || i === segment.points.length - 1)
        .map(([day, v]): Point => [x(day), o.height - v * scale]),
    ];
    const points = drawn.filter((p, i, all) => !i || p[0] > all[i - 1]![0]);
    if (points.length < 2) return;
    const d = mono(points);
    const end = points.at(-1)![0];
    area += `${d}L${f1(end)} ${o.height}L${f1(points[0]![0])} ${o.height}Z`;
    line += d;
    if (segment.name !== null) {
      const y = o.height - segment.commits * scale - 8;
      stems += `M${f1(end)} ${o.height}V${f1(y)}`;
      marks.push({
        x: end,
        y,
        commits: segment.commits,
        name: segment.name,
        day: segment.points.at(-1)![0],
      });
    }
  });
  const waiting = segments.at(-1)!.commits;
  return {
    area,
    line,
    stems,
    marks,
    named: namedReleases(marks),
    waiting,
    bar: {
      x: x(Math.max(0, days.length - 1)) + 4,
      y: o.height - waiting * scale - 3,
      height: waiting * scale + 3,
    },
    top: o.height - top * scale,
    grid: gridOf(top).map((v) => ({ value: v, y: o.height - v * scale })),
    x,
    plot,
    /** The release, or what waits, under a day. `marks.length` stands for what waits. */
    at(px: number): number {
      const i = marks.findIndex((m) => px <= m.x + 4);
      return i < 0 ? marks.length : i;
    },
  };
}
