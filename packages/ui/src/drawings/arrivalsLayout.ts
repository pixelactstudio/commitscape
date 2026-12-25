import { band, mono } from "./curve";
import { peak, smooth, spot, sum, type Point } from "./math";

export type ArrivalYear = {
  /** The year of the first commit. */
  year: number;
  came: number;
  /** How many of them committed in the Window. */
  here: number;
  /** How many of them committed in each month, from the first month of the drawing. */
  months: number[];
};

const NEWEST = 6;

export const arrivalTone = (year: number, last: number): number =>
  Math.max(2, Math.min(7, 2 + Math.floor((last - year + 1) / 2)));

export function layoutArrivals(
  years: readonly ArrivalYear[],
  start: string,
  o: { width: number; height: number; tableWidth: number },
) {
  const plot = Math.max(1, o.width - o.tableWidth);
  const n = peak(years.map((y) => y.months.length));
  const last = years.at(-1)?.year ?? 0;
  const smoothed = years.map((y) => smooth(y.months, 1));
  const totals = Array.from({ length: n }, (_, i) => sum(smoothed.map((v) => v[i] ?? 0)));
  const top = peak(totals, 1);
  const scale = (o.height - 22) / top;
  const x = (i: number) => spot(i, n, 0, plot);
  const sampled = Array.from({ length: n }, (_, i) => i).filter(
    (i) => n < 70 || i % 2 === 0 || i === n - 1,
  );
  let acc = Array.from({ length: n }, () => 0);
  const inside: { year: number; x: number; y: number }[] = [];
  const ends: { year: ArrivalYear; y: number }[] = [];
  const layers = years.map((y, k) => {
    const v = smoothed[k]!;
    const lo = acc;
    const hi = lo.map((z, i) => z + (v[i] ?? 0));
    const line = (values: number[]): Point[] =>
      sampled.map((i) => [x(i), o.height - values[i]! * scale]);
    const half = Math.ceil((14 / plot) * Math.max(1, n - 1));
    let room = { at: 0, under: 0, over: 0 };
    for (let i = 0; i < n; i++) {
      if (x(i) < 16 || x(i) > plot - 19) continue;
      const under = Math.max(...lo.slice(Math.max(0, i - half), i + half + 1));
      const over = Math.min(...hi.slice(Math.max(0, i - half), i + half + 1));
      if (over - under > room.over - room.under) room = { at: i, under, over };
    }
    if ((room.over - room.under) * scale >= 13)
      inside.push({
        year: y.year,
        x: x(room.at),
        y: o.height - ((room.under + room.over) / 2) * scale,
      });
    ends.push({
      year: y,
      y: o.height - ((lo.at(-1)! + hi.at(-1)!) / 2) * scale,
    });
    acc = hi;
    return {
      year: y.year,
      tone: arrivalTone(y.year, last),
      area: band(line(hi), line(lo)),
      edge: mono(line(hi)),
      lo,
      hi,
    };
  });

  const placed: { year: number; x: number; y: number }[] = [];
  for (const label of [...inside].reverse()) {
    if (placed.some((p) => Math.abs(p.x - label.x) < 32 && Math.abs(p.y - label.y) < 15)) continue;
    placed.push(label);
  }

  const origin = new Date(Date.parse(start));
  const january = (12 - origin.getUTCMonth()) % 12;
  const januaries: { year: number; at: number }[] = [];
  for (let i = january || 12; i < n - 3; i += 12)
    januaries.push({
      year: origin.getUTCFullYear() + Math.floor((origin.getUTCMonth() + i) / 12),
      at: i,
    });
  const every = januaries.length > 9 ? 2 : 1;

  const monthly = Array.from({ length: n }, (_, i) => sum(years.map((y) => y.months[i] ?? 0)));
  const most = peak(monthly);
  const newest = [...ends].reverse();
  const recent = newest.filter((e) => e.year.year > last - NEWEST);
  const older = newest.filter((e) => e.year.year <= last - NEWEST);
  const table = recent.map((e) => ({
    name: String(e.year.year),
    here: e.year.here,
    came: e.year.came,
    from: e.y,
  }));
  if (older.length)
    table.push({
      name: `${older.at(-1)!.year.year} to ${older[0]!.year.year}`,
      here: sum(older.map((e) => e.year.here)),
      came: sum(older.map((e) => e.year.came)),
      from: (older[0]!.y + o.height) / 2,
    });

  return {
    layers,
    labels: placed,
    januaries: januaries.filter((j) => (last - j.year) % every === 0),
    outline: mono(totals.map((t, i) => [x(i), o.height - t * scale])),
    most,
    mostAt: x(totals.indexOf(top)),
    table,
    x,
    plot,
    n,
    month: (px: number) => Math.max(0, Math.min(n - 1, Math.round((px / plot) * (n - 1)))),
    /** The layer under a height in a month. */
    layer(i: number, y: number): number {
      const value = (o.height - y) / scale;
      const j = layers.findIndex((l) => value <= l.hi[i]!);
      return j < 0 ? layers.length - 1 : j;
    },
  };
}

/** Rows of the table 20 apart, each as near its layer as the others let it be. */
export function tableRows(from: readonly number[], height: number): number[] {
  const out: number[] = [];
  let y = 0;
  from.forEach((f, i) => {
    y = Math.max(i ? y + 20 : 0, f);
    out.push(y);
  });
  let floor = height - 8;
  for (let i = out.length - 1; i >= 0; i--) {
    out[i] = Math.min(out[i]!, floor);
    floor = out[i]! - 20;
  }
  return out;
}
