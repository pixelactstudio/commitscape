import { num } from "./format";
import { peak, sum } from "./math";

export type CodeFolder = {
  id: string;
  name: string;
  /** Lines still in the code, by the year they were written, newest first. */
  lines: number[];
};

export const BANDS = 7;
const GAP = 3;

/** Seven bands at most: the years past the sixth are one. */
export function mergeYears(
  years: number[],
  folders: CodeFolder[],
  andBefore = false,
): { labels: string[]; folders: CodeFolder[] } {
  const oldest = years.at(-1);
  if (years.length <= BANDS)
    return {
      labels: years.map((y, i) =>
        andBefore && i === years.length - 1 ? `${y} and before` : String(y),
      ),
      folders,
    };
  const head = years.slice(0, BANDS - 1).map(String);
  return {
    labels: [...head, `${oldest} to ${years[BANDS - 1]}`],
    folders: folders.map((f) => ({
      ...f,
      lines: [
        ...f.lines.slice(0, BANDS - 1),
        sum(f.lines.slice(BANDS - 1)),
      ],
    })),
  };
}

/** How strong a band is: by age, turning at the year the title talks about. */
export function bandTone(
  band: number,
  bands: number,
  seam: number | undefined,
): string {
  if (bands === 1) return "data-amount-3";
  if (seam === undefined)
    return band < 5
      ? `data-new-${5 - band}`
      : `data-old-${Math.min(4, band - 4)}`;
  return band <= seam
    ? `data-new-${Math.max(1, 5 - (seam - band))}`
    : `data-old-${Math.min(4, band - seam)}`;
}

export type Column = {
  id: string;
  name: string;
  total: number;
  x: number;
  width: number;
};

/** A column a folder, as wide as its share of the lines and never narrower than `minWidth`. */
export function columns(
  folders: CodeFolder[],
  width: number,
  minWidth: number,
): { shown: CodeFolder[]; columns: Column[] } {
  const room = Math.max(1, Math.floor((width + GAP) / (minWidth + GAP)));
  let shown = folders.filter((f) => sum(f.lines) > 0);
  if (shown.length > room) {
    const bySize = [...shown].sort((a, b) => sum(b.lines) - sum(a.lines));
    const kept = bySize.slice(0, room - 1);
    const rest = bySize.slice(room - 1);
    const n = peak(rest.map((f) => f.lines.length));
    shown = [
      ...shown.filter((f) => kept.includes(f)),
      {
        id: "more",
        name: `${num(rest.length)} more`,
        lines: Array.from({ length: n }, (_, i) =>
          sum(rest.map((f) => f.lines[i] ?? 0)),
        ),
      },
    ];
  }
  const totals = shown.map((f) => sum(f.lines));
  const all = sum(totals);
  const free = width - GAP * (shown.length - 1);
  const small = totals.map((t) => (t / all) * free < minWidth);
  const rest = free - small.filter(Boolean).length * minWidth;
  const large = sum(totals.filter((_, i) => !small[i]));
  let x = 0;
  const out = shown.map((f, i) => {
    const w = small[i]
      ? minWidth
      : Math.max(minWidth, (rest * totals[i]!) / (large || 1));
    const column = {
      id: f.id,
      name: f.name,
      total: totals[i]!,
      x,
      width: w,
    };
    x += w + GAP;
    return column;
  });
  return { shown, columns: out };
}

export type Segment = {
  column: number;
  band: number;
  y: number;
  height: number;
  share: number;
};

export function segments(
  shown: CodeFolder[],
  height: number,
  seam: number | undefined,
): Segment[] {
  return shown.flatMap((f, column) => {
    const total = sum(f.lines);
    let y = 0;
    return f.lines.flatMap((v, band) => {
      const share = total ? v / total : 0;
      const h = share * height;
      const top = y;
      y += h;
      return v
        ? [
            {
              column,
              band,
              y: top,
              height: Math.max(1, h - (band === seam ? 5 : 1)),
              share,
            },
          ]
        : [];
    });
  });
}

/** The year names beside the first column: where a band is 14 high, and an oldest band too thin shares the label above it. */
export function yearLabels(
  first: CodeFolder,
  labels: string[],
  height: number,
): { band: number; text: string; y: number }[] {
  const total = sum(first.lines) || 1;
  const n = first.lines.length;
  const last = first.lines.at(-1) ?? 0;
  const merge =
    n > 1 &&
    last > 0 &&
    (last / total) * height < 14 &&
    !/before|to/.test(labels[n - 1] ?? "");
  let y = 0;
  return first.lines.flatMap((v, band) => {
    const h = (v / total) * height;
    const middle = y + h / 2 - 8;
    y += h;
    if (h < 14 && n > 1) return [];
    const text =
      merge && band === n - 2 ? `${labels[band]} and before` : labels[band]!;
    return [{ band, text, y: Math.round(middle) }];
  });
}
