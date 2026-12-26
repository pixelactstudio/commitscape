import { num } from "./format";
import { crest, land } from "./curve";
import { clamp, f1, hill, lift, peak, rests, samples, sum, type Point } from "./math";

export type HillRow = {
  id: string;
  name: string;
  /** Commits on each day, the first day first. */
  days: number[];
  /** Yours among them. */
  mine?: number[] | undefined;
  you?: boolean;
  /** Many folders drawn together: it never sets the scale of the others and has one of its own. */
  rest?: boolean;
};

export type RankedRow = HillRow & { total: number };

export const HILL_ROWS = 11;

/** The fewest commits a week the scale reaches, so little looks little. */
export const HILL_FLOOR = 12;

const FLAT = 16;

const ROW_FLOOR = 4;

const added = (series: (number[] | undefined)[]): number[] => {
  const n = peak(series.map((s) => s?.length ?? 0));
  return Array.from({ length: n }, (_, i) => series.reduce((a, s) => a + (s?.[i] ?? 0), 0));
};

/** The quietest row first, so the busiest is drawn in front, and the rows drawn together last. Past `max` rows the quietest become one. */
const rested = (rows: RankedRow[]): RankedRow[] => [
  ...rows.filter((r) => !r.rest).sort((a, b) => a.total - b.total),
  ...rows.filter((r) => r.rest),
];

export function rankRows(rows: HillRow[], from: number, to: number, max = HILL_ROWS): RankedRow[] {
  const all = rested(rows.map((r) => ({ ...r, total: sum(r.days.slice(from, to)) })));
  if (all.length <= max) return all;
  const rest = all.slice(0, all.length - (max - 1));
  const merged: RankedRow = {
    id: "more",
    name: `${num(rest.length)} more`,
    days: added(rest.map((r) => r.days)),
    mine: rest.some((r) => r.mine) ? added(rest.map((r) => r.mine)) : undefined,
    total: sum(rest.map((r) => r.total)),
    rest: true,
  };
  return rested([...all.slice(rest.length), merged]);
}

export type Cut = { row: number; day: number; ceiling: number };

/** A week more than four times the next is cut. "The next" is the highest week that is not part of it. */
export function findCut(rows: number[][], at: number[], sigma: number): Cut | null {
  let top = 0;
  let row = 0;
  let day = 0;
  rows.forEach((values, j) =>
    values.forEach((v, i) => {
      if (v > top) {
        top = v;
        row = j;
        day = at[i]!;
      }
    }),
  );
  let next = 0;
  rows.forEach((values, j) =>
    values.forEach((v, i) => {
      if (j !== row || Math.abs(at[i]! - day) > 3 * sigma + 7) next = Math.max(next, v);
    }),
  );
  if (top <= HILL_FLOOR || top <= 4 * next) return null;
  return { row, day, ceiling: Math.max(HILL_FLOOR, next * 1.15) };
}

export type HillsScale = "all" | "row" | "auto";

export type HillsOptions = {
  width: number;
  from: number;
  to: number;
  amp: number;
  rowMin: number;
  labelWidth: number;
  valueWidth: number;
  /** One scale for every row, one for each row, or each on its own when the shared one leaves a good part of them flat. */
  by?: HillsScale | undefined;
  /** How high the busiest week of a row stands when each row has a scale of its own. */
  rowAmp?: number | undefined;
  /** Where the rows stand and how tall a commit is in each, while another Window is on the way. */
  bases?: number[] | undefined;
  scales?: number[] | undefined;
  scale?: number | undefined;
  marks?: boolean | undefined;
};

const STRETCH_MOST = 2.2;

/** How many times further apart the rows stand so the plot is `room` high when they would take less: up to 2.2 times, never less than 1. The hills grow with the rows. */
export function stretchFactor(bases: readonly number[], room: number | undefined): number {
  const natural = (bases.at(-1) ?? 0) + 10;
  if (!room || natural <= 10 || room <= natural) return 1;
  return Math.min(STRETCH_MOST, (room - 10) / (natural - 10));
}

export type LaidHill = {
  id: string;
  name: string;
  total: number;
  you: boolean;
  base: number;
  /** Commits a week at each sample. */
  values: number[];
  area: string;
  line: string;
  quiet: string;
  mineArea: string;
  mineLine: string;
  marks: string;
  myMarks: string;
};

/** Whether the shared scale leaves a good part of the rows flat, so each row is better told on a scale of its own. */
export function leavesFlat(rows: number[][], ceiling: number, amp: number): boolean {
  if (rows.length < 3) return false;
  const flat = rows.filter((v) => (peak(v) * amp) / ceiling < FLAT).length;
  return flat * 5 >= rows.length * 2;
}

/** How tall the hills of these rows are and what scale they share, without the shapes. */
export function scaleHills(rows: RankedRow[], o: HillsOptions) {
  const span = Math.max(1, o.to - o.from);
  const plot = Math.max(1, o.width - o.labelWidth - o.valueWidth);
  const step = Math.max(2, Math.round(span / (plot / 2)));
  const sigma = Math.max(4, span / 91);
  const at = samples(o.from, o.to, step);

  const raw = rows.map((r) => hill(r.days, at, sigma));
  const solo = (j: number) => !!rows[j]?.rest;
  const kept = raw.map((v, j) => (solo(j) ? v.map(() => 0) : v));
  const sharedCut = findCut(kept, at, sigma);
  const sharedCeiling = sharedCut
    ? sharedCut.ceiling
    : peak(
        kept.map((v) => peak(v)),
        HILL_FLOOR,
      );
  const own =
    o.by === "row" ||
    (o.by === "auto" &&
      leavesFlat(
        kept.filter((_, j) => !solo(j)),
        sharedCeiling,
        o.amp,
      ));
  const cut = own ? null : sharedCut;
  const ceiling = own ? peak(raw.map((v) => peak(v))) : sharedCeiling;
  return { span, plot, sigma, at, raw, solo, own, cut, ceiling };
}

export function layoutHills(rows: RankedRow[], o: HillsOptions) {
  const { span, plot, sigma, at, raw, solo, own, cut, ceiling } = scaleHills(rows, o);
  const x = (day: number) => ((day - o.from) / Math.max(1, span - 1)) * plot;
  const alone = (j: number) => own || solo(j);
  const rowAmp = o.rowAmp ?? clamp(Math.round(420 / Math.max(1, rows.length)), 44, 72);
  const scales =
    o.scales ??
    raw.map((v, j) =>
      alone(j) ? rowAmp / Math.max(peak(v), ROW_FLOOR) : (o.scale ?? o.amp / ceiling),
    );
  const values = raw.map((v, j) =>
    lift(
      v.map((q) => (alone(j) ? q : Math.min(q, ceiling))),
      scales[j]!,
    ),
  );
  const reach = raw.map((v, j) => (alone(j) ? Math.max(peak(v), ROW_FLOOR) : ceiling) * scales[j]!);

  let bases = o.bases;
  if (!bases) {
    let y = 0;
    const steps = values.map(
      (v, j) => (y += j ? Math.max(o.rowMin, peak(v) * scales[j]! * 0.66) : 0),
    );
    const lead =
      peak(
        values.map((v, j) => peak(v) * scales[j]! - steps[j]!),
        16,
      ) + 6;
    bases = steps.map((p) => Math.round(p + lead));
  }
  const height = (bases.at(-1) ?? 0) + 10;

  const laid: LaidHill[] = rows.map((r, j) => {
    const base = bases[j]!;
    const v = values[j]!;
    const scale = scales[j]!;
    const points: Point[] = at.map((day, i) => [x(day), base - v[i]! * scale]);
    const mineValues =
      r.mine && !r.you
        ? hill(r.mine, at, sigma).map((q) =>
            alone(j) ? Math.min(q, peak(raw[j]!)) : Math.min(q, ceiling),
          )
        : null;
    const minePoints: Point[] = mineValues
      ? at.map((day, i) => [x(day), base - mineValues[i]! * scale])
      : [];
    let marks = "";
    let myMarks = "";
    for (let day = Math.floor(o.from); o.marks !== false && day < o.to; day++) {
      if (!r.days[day]) continue;
      const tick = `M${f1(x(day))} ${base + 3}v4`;
      if (r.you || r.mine?.[day]) myMarks += tick;
      else marks += tick;
    }
    return {
      id: r.id,
      name: r.name,
      total: r.total,
      you: !!r.you,
      base,
      values: v,
      area: land(points, base),
      line: crest(v, points),
      quiet: rests(v, points, base),
      mineArea: mineValues ? land(minePoints, base) : "",
      mineLine: mineValues ? crest(mineValues, minePoints, 0.1) : "",
      marks,
      myMarks,
    };
  });

  let giant: { x: number; y: number; week: number } | null = null;
  if (cut) {
    const days = rows[cut.row]!.days;
    let week = 0;
    const reach = o.marks === false ? 15 : 3;
    for (let d = cut.day - 7; d <= cut.day + 7; d++)
      week = Math.max(week, sum(days.slice(Math.max(0, d - reach), d + reach + 1)));
    giant = { x: x(cut.day), y: bases[cut.row]! - ceiling * scales[cut.row]!, week };
  }

  return {
    rows: laid,
    at,
    x,
    scale: scales[0] ?? o.amp / ceiling,
    scales,
    reach,
    own,
    ceiling,
    height,
    plot,
    span,
    giant,
  };
}

export type HillsLayout = ReturnType<typeof layoutHills>;

const valueAt = (layout: HillsLayout, row: number, day: number): number => {
  let i = 0;
  while (i < layout.at.length - 1 && layout.at[i + 1]! <= day) i++;
  return layout.rows[row]!.values[i] ?? 0;
};

export const ridge = (layout: HillsLayout, row: number, day: number): number =>
  layout.rows[row]!.base - valueAt(layout, row, day) * layout.scales[row]!;

export const dayAt = (layout: HillsLayout, plotX: number, from: number): number =>
  Math.round(from + clamp(plotX / layout.plot, 0, 1) * Math.max(0, layout.span - 1));

/** The row under a point: the frontmost whose hill covers it, else the nearest line. */
export function rowAt(layout: HillsLayout, day: number, y: number): number {
  let nearest = 0;
  for (let j = layout.rows.length - 1; j >= 0; j--) {
    const { base } = layout.rows[j]!;
    const high = Math.max(14, valueAt(layout, j, day) * layout.scales[j]!);
    if (y >= base - high && y <= base + 8) return j;
    if (Math.abs(base - y) < Math.abs(layout.rows[nearest]!.base - y)) nearest = j;
  }
  return nearest;
}
