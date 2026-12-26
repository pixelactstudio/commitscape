import { crest, land } from "./curve";
import { peak, sum, type Point } from "./math";

/** Under this many commits every one is a mark: a hill would invent the hours between them. */
export const MARKS_UNDER = 40;

const smoothDay = (day: readonly number[]): number[] => {
  const out: number[] = [];
  for (let t = 0; t <= 23; t += 0.25) {
    let v = 0;
    let m = 0;
    for (let h = 0; h < 24; h++) {
      const w = Math.exp(-(((h - t) / 0.85) ** 2));
      v += (day[h] ?? 0) * w;
      m += w;
    }
    out.push(v / m);
  }
  return out;
};

export function layoutWeek(
  hours: readonly (readonly number[])[],
  o: { width: number; peak: number; gap: number },
) {
  const all = sum(hours.map((d) => sum(d)));
  const few = all < MARKS_UNDER;
  const hill = hours.map(smoothDay);
  const top = peak(
    hill.map((d) => peak(d)),
    0.01,
  );
  const scale = o.peak / top;
  const base = (day: number) => (few ? o.gap - 10 : o.peak + 12) + day * o.gap;
  const height = base(6) + 4;
  const x0 = (o.width * 0.5) / 24;
  const x1 = (o.width * 23.5) / 24;
  const rows = hill.map((values, day) => {
    const b = base(day);
    const points: Point[] = values.map((v, i) => [
      x0 + ((x1 - x0) * i) / (values.length - 1),
      b - v * scale,
    ]);
    return {
      base: b,
      total: sum(hours[day]!),
      area: few ? "" : land(points, b),
      line: few ? "" : crest(values, points, top * 0.012),
    };
  });
  return {
    few,
    rows,
    height,
    hour: (px: number) => Math.max(0, Math.min(23, Math.floor((px / o.width) * 24))),
    day: (y: number) => {
      let best = 0;
      for (let d = 1; d < 7; d++)
        if (Math.abs(base(d) - 8 - y) < Math.abs(base(best) - 8 - y)) best = d;
      return best;
    },
    ridge: (day: number, hour: number) =>
      base(day) - (hill[day]![Math.min(92, hour * 4 + 2)] ?? 0) * scale,
  };
}
