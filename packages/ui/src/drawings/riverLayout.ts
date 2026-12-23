import { num } from "./format";
import {
  band,
  clamp,
  hill,
  mono,
  peak,
  samples,
  spread,
  sum,
  type Point,
} from "./math";

export type RiverPerson = {
  id: string;
  name: string;
  days: number[];
  you?: boolean;
  /** Set when this band already stands for that many people. */
  others?: number;
};

export type RiverBand = RiverPerson & { total: number };

const add = (series: number[][]): number[] =>
  Array.from({ length: peak(series.map((s) => s.length)) }, (_, i) =>
    series.reduce((a, s) => a + (s[i] ?? 0), 0),
  );

/** At most four people by name, you always among them; everybody else is one band at the foot. */
export function bands(
  people: RiverPerson[],
  from: number,
  to: number,
  max = 4,
): RiverBand[] {
  const all = people
    .map((p) => ({ ...p, total: sum(p.days.slice(from, to)) }))
    .filter((p) => p.total > 0)
    .sort((a, b) => b.total - a.total);
  const single = all.filter((p) => !p.others);
  let named = single.slice(0, max);
  const you = single.find((p) => p.you);
  if (you && !named.includes(you)) named = [...named.slice(0, max - 1), you];
  const rest = all.filter((p) => !named.includes(p));
  const only = rest[0];
  if (!only) return named;
  const behind = sum(rest.map((p) => p.others ?? 1));
  if (rest.length === 1 && !only.others) return [...named, only];
  return [
    ...named,
    {
      id: "others",
      name: `${num(behind)} others`,
      days: add(rest.map((p) => p.days)),
      total: sum(rest.map((p) => p.total)),
      others: behind,
    },
  ];
}

const TONES = [
  ["data-amount-4", "data-amount-6"],
  ["data-amount-5", "data-amount-7"],
  ["data-amount-3", "data-amount-5"],
  ["data-amount-2", "data-amount-4"],
] as const;

export function tone(
  person: RiverPerson,
  index: number,
): readonly [fill: string, edge: string] {
  if (person.you) return ["data-you", "data-you-line"];
  if (person.others) return ["data-amount-1", "data-amount-3"];
  return TONES[index] ?? ["data-amount-1", "data-amount-3"];
}

export function layoutRiver(
  people: RiverBand[],
  o: {
    width: number;
    height: number;
    from: number;
    to: number;
    labelWidth: number;
  },
) {
  const plot = Math.max(1, o.width - o.labelWidth);
  const span = Math.max(1, o.to - o.from);
  const at = samples(o.from, o.to, Math.max(4, Math.round(span / (plot / 4))));
  const sigma = Math.max(8, span / 45);
  const x = (day: number) => ((day - o.from) / Math.max(1, span - 1)) * plot;
  const values = people.map((p) => hill(p.days, at, sigma));
  const totals = at.map((_, i) => sum(values.map((v) => v[i]!)));
  const top = peak(totals, 1e-6);
  const scale = (o.height - 6) / top;
  let edge = totals.map((t) => o.height / 2 - (t * scale) / 2);
  const out = people.map((p, k) => {
    const lo = edge;
    const hi = lo.map((v, i) => v + values[k]![i]! * scale);
    edge = hi;
    const upper: Point[] = lo.map((v, i) => [x(at[i]!), v]);
    const lower: Point[] = hi.map((v, i) => [x(at[i]!), v]);
    return {
      id: p.id,
      name: p.name,
      you: !!p.you,
      tone: tone(p, k),
      lo,
      hi,
      path: band(upper, lower),
      line: mono(upper),
      end: ((lo.at(-1) ?? 0) + (hi.at(-1) ?? 0)) / 2,
    };
  });
  const labels = spread(
    out.map((b) => b.end),
    20,
    8,
    o.height + 2,
  );
  return {
    bands: out,
    labels,
    at,
    x,
    plot,
    span,
    day: (px: number) =>
      Math.round(o.from + clamp(px / plot, 0, 1) * (span - 1)),
    band(day: number, y: number): number {
      let i = 0;
      while (i < at.length - 1 && at[i + 1]! <= day) i++;
      let best = 0;
      let away = Infinity;
      out.forEach((b, j) => {
        const d = Math.max(b.lo[i]! - y, y - b.hi[i]!, 0);
        if (d < away) {
          away = d;
          best = j;
        }
      });
      return best;
    },
  };
}
