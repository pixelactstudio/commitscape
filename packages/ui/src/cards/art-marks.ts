import { LOGO_SQUARE, LOGO_SWIRL } from "../ds/Logo";
import { layoutErosion } from "../drawings/erosionLayout";
import { layoutLanguages } from "../drawings/languagesLayout";
import { band, mono, peak, random, sum, type Point } from "../drawings/math";
import { areaPath } from "../ds/monotone";
import type { Palette, Token } from "./palette";
import { f, fill, group, path, rect, stroke } from "./svg";
import { EVERY_POINT } from "./curves";

export const logoArt = (p: Palette, x: number, y: number, size: number): string =>
  `<g transform="translate(${x} ${y}) scale(${size / 40})">${path(LOGO_SQUARE, fill(p, "brand-mark"))}<path d="${LOGO_SWIRL}" fill="#ffffff" fill-rule="evenodd"/></g>`;

/** A repository's last year as a small hill, as the Site's tiles draw it. */
export function tileArt(
  p: Palette,
  weeks: readonly number[] | null,
  x: number,
  y: number,
  size: number,
): string {
  const year = (weeks ?? []).slice(-52);
  const halves = Array.from(
    { length: 26 },
    (_, i) => ((year[i * 2] ?? 0) + (year[i * 2 + 1] ?? 0)) / 2,
  );
  const quiet = year.filter((week) => week > 0).length < 4;
  const inner =
    rect(0, 0, 28, 28, fill(p, "data-amount-2"), 6) +
    (quiet
      ? path("M5 27.5H23", stroke(p, "data-amount-5"))
      : path(areaPath(halves, 0, 28, 28, 19 / Math.max(1, ...halves)), fill(p, "data-amount-5")));
  return `<g transform="translate(${x} ${y}) scale(${size / 28})"><clipPath id="cs-tile"><rect width="28" height="28" rx="6"/></clipPath><g clip-path="url(#cs-tile)">${inner}</g></g>`;
}

export type Tag = { text: string; x: number; y: number; on: Token };

const onTone = (tone: string): Token =>
  /amount-[5-7]/.test(tone) ? "text-inverse" : "text-primary";

/** The languages year by year as layers of ground, with the thickest layers named on them. */
export function languagesArt(
  p: Palette,
  languages: readonly { name: string; values: number[] }[],
  o: { width: number; height: number; y: number },
): { art: string; tags: Tag[] } {
  const layout = layoutLanguages(
    languages,
    { width: o.width, height: o.height, legend: 0 },
    EVERY_POINT,
  );
  if (layout.n === 0) return { art: "", tags: [] };
  const single = layout.n === 1;
  const art = layout.layers
    .map((layer) => {
      const flat = single
        ? rect(
            0,
            o.height - (layer.hi[0]! * (o.height - 8)) / Math.max(1, layout.totals[0]!),
            o.width,
            ((layer.hi[0]! - layer.lo[0]!) * (o.height - 8)) / Math.max(1, layout.totals[0]!),
            fill(p, layer.tone as Token),
          )
        : "";
      return single
        ? flat
        : path(layer.area, fill(p, layer.tone as Token)) +
            path(layer.edge, stroke(p, "surface-sheet", 1.5));
    })
    .join("");
  const unit = (o.height - 8) / peak(layout.totals, 1);
  const tags: Tag[] = [];
  const thickest = [...layout.layers]
    .map((layer) => {
      let at = 0;
      let size = 0;
      layer.lo.forEach((lo, i) => {
        const x = single ? o.width / 2 : layout.x(i);
        const t = (layer.hi[i]! - lo) * unit;
        if (x >= 44 && x <= o.width - 44 && t > size) {
          size = t;
          at = i;
        }
      });
      return { layer, at, size };
    })
    .sort((a, b) => b.size - a.size);
  for (const { layer, at, size } of thickest) {
    if (tags.length === 3 || size < 16) break;
    const x = single ? o.width / 2 : layout.x(at);
    const y = o.height - ((layer.lo[at]! + layer.hi[at]!) / 2) * unit + o.y;
    if (tags.some((t) => Math.abs(t.x - x) < 70 && Math.abs(t.y - y) < 18)) continue;
    tags.push({ text: layer.name, x, y, on: onTone(layer.tone) });
  }
  return { art: group(0, o.y, art), tags };
}

/** What still runs of what was written each year. */
export function erosionArt(
  p: Palette,
  years: readonly [year: number, lines: number][],
  o: { x: number; y: number; width: number; height: number },
): string {
  if (!years.length) return "";
  const layout = layoutErosion(
    years.map(([year, lines]) => ({ year, added: lines, left: lines })),
    { width: o.width, height: o.height, gap: 5, widest: 56 },
    EVERY_POINT,
  );
  const used = layout.length * layout[0]!.width + (layout.length - 1) * 5;
  return group(
    o.x + (o.width - used),
    o.y,
    layout.map((bar) => path(bar.solid, fill(p, "data-amount-5"))).join("") +
      path(`M0 ${o.height + 0.5}H${f(used)}`, stroke(p, "line-strong")),
  );
}

const GOLDEN = 2.39996;

/** One mark for each, the newest outside. */
export function seedsArt(
  p: Palette,
  count: number,
  o: { x: number; y: number; size: number; radius?: number; tones?: readonly [number, Token][] },
): string {
  if (count <= 0) return "";
  const R = o.size / 2;
  const r = o.radius ?? Math.max(0.9, (R / Math.sqrt(count)) * 0.62);
  const tones = o.tones ?? [
    [0.24, "data-amount-3"],
    [0.5, "data-amount-4"],
    [0.76, "data-amount-5"],
    [1, "data-amount-6"],
  ];
  let out = "";
  let k = 0;
  for (const [share, tone] of tones) {
    let d = "";
    for (; k < Math.round(count * share); k++) {
      const far = (R - r - 1) * Math.sqrt((k + 0.5) / count);
      const x = R + Math.cos(k * GOLDEN) * far;
      const y = R + Math.sin(k * GOLDEN) * far;
      d += `M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0`;
    }
    out += path(d, fill(p, tone));
  }
  return group(o.x, o.y, out);
}

const MOST_BARS = 96;

/** Everybody's commits, the most first, the one who is meant marked. */
export function standingArt(
  p: Palette,
  commits: readonly number[],
  at: number | null,
  width: number,
): string {
  if (!commits.length) return "";
  let shown = commits.slice(0, MOST_BARS);
  let mine = at;
  if (at !== null && at >= MOST_BARS) {
    shown = [...shown.slice(0, MOST_BARS - 1), commits[at]!];
    mine = MOST_BARS - 1;
  }
  const most = Math.max(1, ...shown);
  const wide = width / Math.max(shown.length, 12);
  return (
    shown
      .map((v, i) => {
        const height = Math.max(3, (v / most) * 118);
        return rect(
          i * wide + 1,
          196 - height,
          Math.max(1, wide - 2),
          height,
          fill(p, i === mine ? "data-amount-6" : "data-held"),
          Math.min(2, wide / 3),
        );
      })
      .join("") + path(`M0 196.5H${width}`, stroke(p, "line-strong"))
  );
}

const STRATA: readonly Token[] = [
  "data-amount-7",
  "data-amount-6",
  "data-amount-5",
  "data-amount-4",
  "data-old-1",
  "data-old-2",
  "data-old-3",
];

export type Stratum = { year: number; label: string; count: number; before: boolean };

/** The newest years on top, the oldest ones together at the bottom, seven layers at most. */
export function strataOf(
  years: readonly number[],
  counts: readonly number[],
  labels?: readonly string[],
): Stratum[] {
  const all = years
    .map((year, i) => ({
      year,
      label: labels?.[i] ?? String(year),
      count: counts[i] ?? 0,
      before: false,
    }))
    .filter((y) => y.count > 0)
    .sort((a, b) => b.year - a.year);
  if (all.length <= STRATA.length) return all;
  const rest = all.slice(STRATA.length - 1);
  return [
    ...all.slice(0, STRATA.length - 1),
    {
      year: rest[0]!.year,
      label: rest[0]!.label,
      count: sum(rest.map((r) => r.count)),
      before: true,
    },
  ];
}

/** The code cut open: a layer a year, as thick as what is left of it. */
export function strataArt(
  p: Palette,
  strata: readonly Stratum[],
  o: { x: number; y: number; width: number; height: number },
): { art: string; tags: Tag[] } {
  const total = sum(strata.map((s) => s.count));
  if (!total) return { art: "", tags: [] };
  const rough = random(9);
  const cut = [0];
  for (const s of strata) cut.push(cut.at(-1)! + (s.count / total) * o.height);
  let art = "";
  strata.forEach((_, i) => {
    let top = `M0 0H${o.width}`;
    if (i > 0) {
      const thin = Math.min(strata[i - 1]!.count, strata[i]!.count);
      const amp = Math.min(7, (thin / total) * o.height * 0.3);
      const points = Array.from({ length: 9 }, (_, j): Point => [
        (o.width * j) / 8,
        cut[i]! + amp * (rough() - 0.5) * 1.6,
      ]);
      const off = sum(points.map((q) => q[1])) / 9 - cut[i]!;
      top = mono(points.map(([x, y]): Point => [x, y - off]));
    }
    art += path(`${top}L${o.width} ${o.height}L0 ${o.height}Z`, fill(p, STRATA[i]!));
  });
  const tags: Tag[] = strata.flatMap((s, i) =>
    i % 2 === 0 && !s.before && cut[i + 1]! - cut[i]! >= 18
      ? [
          {
            text: s.label,
            x: o.x + (s.label.length > 4 ? 8 + s.label.length * 3.4 : 16),
            y: o.y + (i === 0 ? 14 : (cut[i]! + cut[i + 1]!) / 2),
            on: i < 3 ? ("text-inverse" as const) : ("text-on-mid" as const),
          },
        ]
      : [],
  );
  return { art: group(o.x, o.y, art), tags };
}

const KINDS: readonly { name: string; match: RegExp; tone: Token }[] = [
  { name: "Others", match: /^$/, tone: "data-amount-2" },
  { name: "Docs", match: /doc/, tone: "data-amount-3" },
  { name: "Refactors", match: /refactor/, tone: "data-amount-4" },
  { name: "Features", match: /feat/, tone: "data-amount-6" },
  { name: "Fixes", match: /fix/, tone: "data-amount-5" },
  { name: "Performance", match: /perf/, tone: "data-amount-7" },
];

const MOST_COLUMNS = 720;

/** How a release's commits came together, day by day, stacked by kind. */
export function releaseArt(
  p: Palette,
  build: readonly { day: number; kinds: readonly { kind: string; count: number }[] }[],
  o: { width: number; height: number; y: number },
): { art: string; tags: Tag[] } {
  const given = build.filter((d) => Number.isFinite(d.day));
  if (!given.length) return { art: "", tags: [] };
  const first = Math.min(...given.map((d) => d.day));
  const span = Math.max(...given.map((d) => d.day)) - first + 1;
  const step = Math.max(1, Math.ceil(span / MOST_COLUMNS));
  const days = Math.max(2, Math.ceil(span / step));
  const series = KINDS.map(() => Array<number>(days).fill(0));
  for (const d of given)
    for (const { kind, count } of d.kinds) {
      const k = Math.max(
        0,
        KINDS.findIndex((q, i) => i > 0 && q.match.test(kind.toLowerCase())),
      );
      const at = Math.min(days - 1, Math.floor((d.day - first) / step));
      series[k]![at] = (series[k]![at] ?? 0) + count;
    }
  for (const values of series)
    for (let i = 1; i < days; i++) values[i] = (values[i] ?? 0) + (values[i - 1] ?? 0);
  const total = sum(series.map((values) => values[days - 1]!));
  const unit = (o.height - 8) / Math.max(1, total);
  const x = (i: number) => (o.width * i) / (days - 1);
  const edge = (values: readonly number[], at: number) => {
    const day = (at * (days - 1)) / o.width;
    const i = Math.min(days - 2, Math.floor(day));
    return o.height - (values[i]! + (values[i + 1]! - values[i]!) * (day - i)) * unit;
  };
  let lo = Array<number>(days).fill(0);
  let art = "";
  const tags: Tag[] = [];
  series.forEach((values, k) => {
    if (!values[days - 1]) return;
    const hi = lo.map((v, i) => v + values[i]!);
    const line = (of: number[]): Point[] => of.map((v, i) => [x(i), o.height - v * unit]);
    art +=
      path(band(line(hi), line(lo)), fill(p, KINDS[k]!.tone)) +
      path(mono(line(hi)), stroke(p, "surface-sheet", 1.5));
    if (k > 0) {
      const { name, tone } = KINDS[k]!;
      const half = name.length * 2.75;
      let best = { room: 10, x: 0, y: 0 };
      for (let at = o.width - half - 16; at >= o.width * 0.6; at -= 4) {
        const top = edge(hi, at - half);
        const room = edge(lo, at + half) - top;
        if (room > best.room) best = { room, x: at, y: o.y + top + room / 2 };
      }
      if (best.x) tags.push({ text: name, x: best.x, y: best.y, on: onTone(tone) });
    }
    lo = hi;
  });
  return { art: group(0, o.y, art), tags };
}
