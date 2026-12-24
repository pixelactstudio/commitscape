import { written } from "./format";
import { f1, peak } from "./math";

export type ApartRow = {
  id: string;
  name: string;
  what: string;
  /** The first repository's value, then each of the others'; null where one was not read. */
  values: (number | null)[];
  words?: string[];
};

const clampRatio = (v: number, base: number): number => {
  if (v === base) return 1;
  if (!base) return 1000;
  return Math.min(1000, Math.max(0.001, v / base));
};

const ratios = (row: ApartRow): number[] =>
  row.values.slice(1).flatMap((v) => (v === null ? [] : [clampRatio(v, row.values[0] ?? 0)]));

const far = (row: ApartRow): number => peak(ratios(row).map((r) => Math.abs(Math.log(r))));

/** The furthest rows first; less than twice apart is grey and last. */
export function sortRows(rows: readonly ApartRow[]): {
  apart: ApartRow[];
  alike: ApartRow[];
} {
  const sorted = [...rows].sort((a, b) => far(b) - far(a));
  return {
    apart: sorted.filter((r) => far(r) > Math.log(2)),
    alike: sorted.filter((r) => far(r) <= Math.log(2)),
  };
}

const TIMES = [
  [0.01, "a hundredth"],
  [0.1, "a tenth"],
  [0.25, "a quarter"],
  [0.5, "half"],
  [2, "twice"],
  [5, "5 times"],
  [10, "10 times"],
  [20, "20 times"],
  [50, "50 times"],
  [100, "100 times"],
  [1000, "1,000 times"],
] as const;

export type Box = [number, number, number, number];

export function layoutApart(
  rows: readonly ApartRow[],
  o: {
    width: number;
    labelWidth: number;
    valueWidth: number;
    rowHeight: number;
    pad: number;
    tickGap: number;
  },
) {
  const { apart, alike } = sortRows(rows);
  const all = rows.flatMap((r) => ratios(r).map((v) => Math.log(v)));
  const low = Math.min(0, ...all);
  const high = Math.max(0, ...all);
  const start = o.labelWidth + o.valueWidth + 16;
  const plot = Math.max(1, o.width - start - o.pad * 2);
  const unit = plot / (high - low || 1);
  const x = (t: number) => start + o.pad + (t - low) * unit;
  const zero = x(0);
  const used = [zero];
  const ticks: { x: number; text: string }[] = [];
  for (const [value, text] of TIMES.map(([v, t]) => [Math.log(v), t] as const)
    .filter(([v]) => v > low - 0.12 && v < high + 0.3)
    .sort(([a], [b]) => Math.abs(a) - Math.abs(b))) {
    const at = x(value);
    if (used.some((u) => Math.abs(u - at) < o.tickGap)) continue;
    used.push(at);
    ticks.push({ x: at, text });
  }

  const top = 30;
  const gap = apart.length && alike.length ? 46 : 0;
  const height = top + rows.length * o.rowHeight + gap + 6;
  let y = top + o.rowHeight / 2;
  const place = (row: ApartRow, quiet: boolean) => {
    const middle = Math.round(y);
    y += o.rowHeight;
    const points = row.values.slice(1).flatMap((v, i) =>
      v === null
        ? []
        : [
            {
              x: x(Math.log(clampRatio(v, row.values[0] ?? 0))),
              text: row.words?.[i + 1] ?? written(v),
              mark: i + 1,
            },
          ],
    );
    const lo = Math.min(zero, ...points.map((p) => p.x));
    const hi = Math.max(zero, ...points.map((p) => p.x));
    return {
      row,
      quiet,
      y: middle,
      lo,
      hi,
      points,
      labels: placeValues(points, middle, o.rowHeight, {
        zero,
        lo,
        hi,
        width: o.width,
        start,
      }),
    };
  };
  const first = apart.map((r) => place(r, false));
  const note = gap ? Math.round(y - o.rowHeight / 2 + 14) : null;
  y += gap;
  const rest = alike.map((r) => place(r, true));
  return { rows: [...first, ...rest], ticks, zero, top, height, note };
}

function placeValues(
  points: { x: number; text: string; mark: number }[],
  y: number,
  rowHeight: number,
  o: { zero: number; lo: number; hi: number; width: number; start: number },
): { x: number; y: number; text: string; mark: number }[] {
  const boxes: Box[] = points.map((p) => [p.x - 10, y - 10, p.x + 10, y + 10]);
  boxes.push([o.zero - 3, y - rowHeight / 2, o.zero + 3, y + rowHeight / 2]);
  return points
    .map((p, i) => ({ ...p, i }))
    .sort((a, b) => b.x - a.x)
    .map((p) => {
      const w = p.text.length * 6.2;
      const through = o.hi > p.x + 1 ? 400 : 0;
      const back = o.lo < p.x - 1 ? 400 : 0;
      let best: { score: number; box: Box } | null = null;
      for (const [dx, dy, cost] of [
        [12, -8, through],
        [-12 - w, -8, back],
        [-w / 2, -25, 5],
        [-w / 2, 9, 6],
        [-w + 4, -25, 7],
        [-4, -25, 7],
        [-w - 2, 9, 8],
        [2, 9, 8],
      ] as const) {
        const box: Box = [p.x + dx, y + dy, p.x + dx + w, y + dy + 16];
        const hits = boxes.filter(
          (q, j) =>
            j !== p.i &&
            q[0] < box[2] + 2 &&
            q[2] > box[0] - 2 &&
            q[1] < box[3] - 2 &&
            q[3] > box[1] + 2,
        ).length;
        const score =
          hits * 100 + cost + (box[2] > o.width ? 200 : 0) + (box[0] < o.start - 6 ? 200 : 0);
        if (!best || score < best.score) best = { score, box };
      }
      boxes.push(best!.box);
      return {
        x: Math.round(best!.box[0]),
        y: Math.round(best!.box[1]),
        text: p.text,
        mark: p.mark,
      };
    });
}

export const markPath = (mark: number, x: number, y: number): string =>
  mark === 2
    ? `M${f1(x)} ${y - 7.5}L${f1(x + 7.5)} ${y}L${f1(x)} ${y + 7.5}L${f1(x - 7.5)} ${y}Z`
    : mark === 3
      ? `M${f1(x - 4.5)} ${y - 4.5}h9v9h-9z`
      : `M${f1(x - 5.5)} ${y}a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0 -11 0z`;
