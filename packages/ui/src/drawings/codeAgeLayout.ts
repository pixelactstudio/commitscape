import { fitPath, spaced, textWidth } from "./format";
import { clamp, peak, sum } from "./math";

export type AgePlace = {
  id: string;
  name: string;
  /** Lines still in the code, by period, the oldest period first. */
  lines: number[];
  /** Lines written more than a year before the end. */
  before: number;
  /** How old the middle line is, in days. */
  middle: number | null;
};

export const TONES = [
  "data-new-5",
  "data-new-4",
  "data-new-3",
  "data-new-2",
  "data-new-1",
  "data-old-1",
  "data-old-2",
  "data-old-3",
  "data-old-4",
] as const;

/** One colour for each period, the oldest first: the newest is the strongest teal, then it grows paler, then the olive of the old code. A colour is an age, in the bars and in every row. */
export function periodTones(n: number): string[] {
  return Array.from({ length: n }, (_, i) => {
    if (n === 1) return "data-amount-4";
    const rank = n - 1 - i;
    return TONES[Math.round((rank * (TONES.length - 1)) / (n - 1))]!;
  });
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** How old something is, in words: 9 days, 7 weeks, 8 months, 2.5 years. */
export function ageWords(days: number): string {
  if (days < 14) return plural(Math.max(1, Math.round(days)), "day");
  if (days < 70) return plural(Math.round(days / 7), "week");
  if (days < 730) return plural(Math.round(days / 30.44), "month");
  const years = Math.round((days / 365.25) * 2) / 2;
  return `${Number.isInteger(years) ? years : years.toFixed(1)} years`;
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** Where the middle line stands, in words that go after "Half of the code was written": since October, since October 2025 from another year, or in the last 3 weeks while it is under a month. */
export function halfWords(at: number, middle: number): string {
  if (middle < 30) return `in the last ${ageWords(middle)}`;
  const d = new Date((at - middle * 86_400) * 1000);
  const year =
    d.getUTCFullYear() === new Date(at * 1000).getUTCFullYear() ? "" : ` ${d.getUTCFullYear()}`;
  return `since ${MONTH_NAMES[d.getUTCMonth()]}${year}`;
}

const WIDE = 1000;
const NAME_MAX = 200;
const NAME_MIN = 96;
const LINES_W = 52;
const OLDER_W = 64;
const MIDDLE_W = 84;
const GAP = 14;
export const ROW = 36;
export const BAR = 14;
const HEAD = 30;
const FOOT = 26;
const SLICE = 150;
const BAR_MAX = 56;

export type Bar = { x: number; y: number; width: number; height: number; tone: string };

export type Segment = { x: number; width: number; band: number; tone: string };

export type RowGeometry = {
  id: string;
  name: string;
  shown: string;
  y: number;
  total: number;
  older: number;
  middle: string | null;
  segments: Segment[];
};

export type Mark = { x: number; text: string };

export type AgeOptions = {
  width: number;
  labels: string[];
  whole: number[];
  places: AgePlace[];
};

/** Two drawings side by side, or one over the other when the room is short: a bar for every period, and a row of equal length for every folder. */
export function layoutAge(o: AgeOptions) {
  const n = o.labels.length;
  const stacked = o.width < WIDE;
  const rowsHeight = o.places.length * ROW;
  const tones = periodTones(n);
  const names = o.places.map((p) => Math.ceil(textWidth(p.name, 6.6)) + 10);
  const nameW = clamp(Math.max(NAME_MIN, ...names), NAME_MIN, NAME_MAX);
  const chartW = stacked ? o.width : clamp(Math.round(o.width * 0.36), 300, 560);
  const blockX = stacked ? 0 : chartW + 64;
  const blockW = o.width - blockX;
  const hasMiddle = o.places.some((p) => p.middle !== null);
  const hasOlder = o.places.some((p) => p.before > 0);
  const columns = LINES_W + GAP + (hasOlder ? OLDER_W + GAP : 0) + (hasMiddle ? MIDDLE_W + GAP : 0);
  const barX = blockX + nameW + GAP;
  const barW = Math.max(60, blockW - nameW - columns - GAP);
  const linesX = barX + barW + GAP + LINES_W;
  const olderX = linesX + (hasOlder ? GAP + OLDER_W : 0);
  const middleX = olderX + GAP + MIDDLE_W;
  const chartTop = HEAD;
  const chartH = stacked ? SLICE : Math.max(rowsHeight, 200);
  const rowsTop = stacked ? chartTop + chartH + FOOT + 24 : HEAD;

  const most = peak(o.whole);
  const slot = chartW / Math.max(1, n);
  const gap = slot > 8 ? 2 : 1;
  const bars: Bar[] = o.whole.map((v, i) => {
    const height = most > 0 && v > 0 ? Math.max(2, (v / most) * (chartH - 18)) : 0;
    const width = clamp(slot - gap, 1.5, BAR_MAX);
    return {
      x: i * slot + (slot - width) / 2,
      y: chartTop + chartH - height,
      width,
      height,
      tone: tones[i]!,
    };
  });
  const boxes = o.labels.map((text, i) => {
    const w = textWidth(text);
    const mid = i * slot + slot / 2;
    return [mid - w / 2, mid + w / 2] as const;
  });
  const kept = spaced(boxes, 10);
  const marks: Mark[] = o.labels.flatMap((text, i) =>
    kept[i] ? [{ x: i * slot + slot / 2, text }] : [],
  );

  const rows: RowGeometry[] = o.places.map((p, j) => {
    const total = sum(p.lines);
    let x = 0;
    const segments = p.lines.flatMap((v, band) => {
      if (v <= 0 || total <= 0) return [];
      const width = (v / total) * barW;
      const seg = {
        x: barX + x,
        width: Math.max(1, width - (width > 4 ? 1 : 0)),
        band,
        tone: tones[band]!,
      };
      x += width;
      return [seg];
    });
    return {
      id: p.id,
      name: p.name,
      shown: fitPath(p.name, nameW - 8, 6.6),
      y: rowsTop + j * ROW,
      total,
      older: total > 0 ? p.before / total : 0,
      middle: p.middle === null ? null : ageWords(p.middle),
      segments,
    };
  });

  const height = stacked
    ? rowsTop + rowsHeight + FOOT
    : Math.max(chartTop + chartH, rowsTop + rowsHeight) + FOOT;
  return {
    stacked,
    hasMiddle,
    hasOlder,
    height,
    chart: { x: 0, width: chartW, top: chartTop, height: chartH, bars, marks, most, slot },
    block: { x: blockX, width: blockW, top: rowsTop, nameW, barX, barW, linesX, olderX, middleX },
    rows,
  };
}

export type AgeLayout = ReturnType<typeof layoutAge>;

export type AgeTarget = { row: string; band: number | null };

export function periodAt(layout: AgeLayout, x: number, n: number): number | null {
  const { slot, width } = layout.chart;
  if (n === 0 || x < 0 || x > width) return null;
  return clamp(Math.floor(x / slot), 0, n - 1);
}

export function rowAt(layout: AgeLayout, x: number, y: number): AgeTarget | null {
  const row = layout.rows.find((r) => y >= r.y && y < r.y + ROW);
  if (!row || x < layout.block.x) return null;
  const hit = row.segments.find((s) => x >= s.x && x <= s.x + s.width + 1);
  return { row: row.id, band: hit && x >= layout.block.barX ? hit.band : null };
}

export const WHOLE = "all";
