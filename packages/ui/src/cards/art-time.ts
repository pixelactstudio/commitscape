import { layoutBackToBack } from "../drawings/backToBackLayout";
import { hill, mono, peak, samples, smooth, sum, type Point } from "../drawings/math";
import { ringLayout, type RingYear } from "../drawings/rings-geometry";
import { blend, type Palette, type Token } from "./palette";
import { f, fill, group, path, stroke, type Gradients } from "./svg";
import { EVERY_POINT } from "./curves";

const DAY = 86_400_000;

const dayOfYear = (day: number): number => {
  const date = new Date(day * DAY);
  return Math.min(363, Math.floor((date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 1)) / DAY));
};

/** A calendar as years of twelve months that end with its last day, oldest first, each day at its place in the year. */
export function ringYears(days: readonly number[], end: number): RingYear[] {
  const first = days.findIndex((v) => v > 0);
  if (first < 0) return [];
  const years: RingYear[] = [];
  for (let stop = days.length; stop > first; stop -= 364) {
    const ring = Array<number>(364).fill(0);
    for (let i = Math.max(0, stop - 364); i < stop; i++) {
      const at = dayOfYear(end - (days.length - 1 - i));
      ring[at] = (ring[at] ?? 0) + (days[i] ?? 0);
    }
    years.unshift({
      year: new Date((end - (days.length - stop)) * DAY).getUTCFullYear(),
      total: sum(ring),
      days: ring,
    });
  }
  return years;
}

export function ringArt(
  p: Palette,
  years: readonly RingYear[],
  size: number,
  x: number,
  y: number,
): string {
  if (years.length === 0) return "";
  const layout = ringLayout(years, size, "amount", EVERY_POINT);
  if (layout.first) {
    const tone = layout.first.tone as Token;
    const r = size / 2;
    return group(
      x,
      y,
      `<circle cx="${r}" cy="${r}" r="${f(layout.first.radius)}" fill="none" ${stroke(p, "line-control", 1.25)} stroke-dasharray="2 4"/>` +
        path(layout.first.d, `${fill(p, tone)} ${stroke(p, tone, 1.5)} stroke-linejoin="round"`),
    );
  }
  const sheet = p.of("surface-sheet").color;
  const edge = layout.edge ? ` ${stroke(p, "surface-sheet", layout.edge)}` : "";
  return group(
    x,
    y,
    layout.rings
      .map((ring) => {
        const ink = p.of(ring.tone as Token);
        return path(ring.d, `fill="${blend(sheet, ink.color, ink.opacity * ring.opacity)}"${edge}`);
      })
      .join(""),
  );
}

const curve = (
  values: readonly number[],
  x0: number,
  x1: number,
  base: number,
  unit: number,
): Point[] =>
  values.map((v, i) => [x0 + ((x1 - x0) * i) / Math.max(1, values.length - 1), base - v * unit]);

const closed = (top: readonly Point[], x0: number, x1: number, base: number) =>
  top.length ? `${mono(top)}L${f(x1)} ${f(base)}L${f(x0)} ${f(base)}Z` : "";

const MONTH_STARTS = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

const monthTicks = (end: number, days: number): number[] => {
  const out: number[] = [];
  for (let i = 0; i < days; i++)
    if (MONTH_STARTS.includes(dayOfYear(end - (days - 1 - i)))) out.push(i);
  return out;
};

const DEEPEST = 12;

/** A year as a shoreline: what was made above the line, a layer a repository, reviews below it. */
export function shorelineArt(
  p: Palette,
  g: Gradients,
  o: {
    repositories: readonly { made: readonly number[]; reviewed: readonly number[] }[];
    width: number;
    base: number;
    amp: number;
    end: number;
  },
): string {
  const days = Math.max(0, ...o.repositories.map((r) => r.made.length));
  if (!days) return "";
  const add = (series: (readonly number[])[]) =>
    Array.from({ length: days }, (_, i) => series.reduce((a, s) => a + (s[i] ?? 0), 0));
  const stack =
    o.repositories.length > 4
      ? [
          ...o.repositories.slice(0, 3),
          {
            made: add(o.repositories.slice(3).map((r) => r.made)),
            reviewed: add(o.repositories.slice(3).map((r) => r.reviewed)),
          },
        ]
      : o.repositories;
  const at = samples(0, days, 2);
  const made = stack.map((r) => hill(r.made, at, 4));
  const reviews = hill(add(stack.map((r) => r.reviewed)), at, 4);
  let acc = at.map(() => 0);
  const layers = made.map((h) => {
    const lo = acc;
    acc = acc.map((v, i) => v + h[i]!);
    return [lo, acc] as const;
  });
  const top = peak(acc);
  const unit = o.amp / Math.max(top, peak(reviews), 0.5);
  const fall = Math.min(unit, DEEPEST / Math.max(peak(reviews), 0.5));
  const deep = Math.max(peak(reviews) * fall, 10);
  const x = (i: number) => (o.width * i) / Math.max(1, days - 1);
  let out = monthTicks(o.end, days)
    .map((i) => path(`M${f(x(i))} ${f(o.base + DEEPEST + 5)}v6`, stroke(p, "line-strong")))
    .join("");
  const body = g.add("amount", o.base, o.base - top * unit);
  layers.forEach(([lo, hi], k) => {
    const upper = curve(hi, 0, o.width, o.base, unit);
    const lower = curve(lo, 0, o.width, o.base, unit).reverse();
    const area = `${mono(upper)}L${mono(lower).slice(1)}Z`;
    out += path(area, `fill="${body}"`);
    for (let j = 0; j < k; j++) out += path(area, fill(p, "data-veil"));
    if (k < layers.length - 1) out += path(mono(upper), stroke(p, "surface-sheet", 1.25));
  });
  out += path(mono(curve(acc, 0, o.width, o.base, unit)), stroke(p, "data-amount-6", 1.5));
  const under = g.add("amount", o.base + 2 + deep * 1.6, o.base + 2 - deep * 0.9);
  const below = curve(reviews, 0, o.width, o.base + 2, -fall);
  out += path(closed(below, 0, o.width, o.base + 2), `fill="${under}"`);
  out += path(mono(below), stroke(p, "data-amount-5", 1, 0.7));
  out += path(`M0 ${f(o.base + 1)}H${o.width}`, stroke(p, "text-primary", 1, 0.6));
  return out;
}

/** Every week since the first one, as one ridge standing on `base`. */
export function ridgeArt(
  p: Palette,
  g: Gradients,
  weeks: readonly number[],
  o: { width: number; base: number; height: number; reach?: number },
): string {
  if (weeks.length < 2) return "";
  const values = smooth(smooth(weeks, o.reach ?? 4), 2);
  const unit = (o.height - 6) / Math.max(peak(values), 1e-6);
  const top = curve(values, 0, o.width, o.base, unit);
  return (
    path(
      closed(top, 0, o.width, o.base),
      `fill="${g.add("amount", o.base, o.base - o.height + 6)}"`,
    ) +
    path(
      mono(top),
      `stroke="${g.add("crest", o.base, o.base - o.height + 6)}" stroke-width="1.5"`,
    ) +
    path(`M0 ${f(o.base + 0.5)}H${o.width}`, stroke(p, "line-strong"))
  );
}

/** Folders as hills behind each other, the busiest in front. */
export function hillsArt(
  p: Palette,
  g: Gradients,
  folders: readonly { counts: readonly number[] }[],
  o: { width: number; first: number; step: number; amp: number; foot: number },
): string {
  const rows = folders.map((r) => smooth(r.counts, 1));
  const most = Math.max(1e-6, ...rows.map((r) => peak(r)));
  const unit = o.amp / most;
  return (
    rows
      .map((values, j) => {
        const base = o.first + j * o.step;
        const top = curve(values, 0, o.width, base, unit);
        const area = closed(top, 0, o.width, base);
        return (
          path(area, fill(p, "surface-sheet")) +
          path(area, `fill="${g.add("amount", base, base - most * unit)}"`) +
          path(mono(top), `stroke="${g.add("crest", base, base - most * unit)}" stroke-width="1.5"`)
        );
      })
      .join("") + path(`M0 ${f(o.foot)}H${o.width}`, stroke(p, "line-strong"))
  );
}

const TONES: readonly Token[] = [
  "surface-selected",
  "data-amount-2",
  "data-amount-3",
  "data-amount-4",
  "data-amount-5",
  "data-amount-6",
];

/** A year as land, a block a day, as tall as what was done that day. */
export function daysArt(p: Palette, days: readonly number[]): string {
  const unit = 8.4;
  const lean = [4.6, -6.2] as const;
  const wide = 0.84;
  const most = Math.max(1, peak(days));
  const at = (a: number, b: number, z: number) =>
    `${f(2 + a * unit + b * lean[0])} ${f(190 + b * lean[1] - z)}`;
  const face = (...points: string[]) => `M${points.join("L")}Z`;
  let out = "";
  for (let b = 6; b >= 0; b--)
    for (let w = 0; w < 52; w++) {
      const v = days[days.length - 364 + w * 7 + 6 - b] ?? 0;
      const height = v ? 3 + (v / most) * 46 : 1;
      const tone = TONES[v ? Math.min(5, 1 + Math.floor(Math.sqrt(v / most) * 4.99)) : 0]!;
      const x2 = w + wide;
      const y2 = b + wide;
      if (v) {
        const side = face(at(x2, b, 0), at(x2, y2, 0), at(x2, y2, height), at(x2, b, height));
        const front = face(at(w, b, 0), at(x2, b, 0), at(x2, b, height), at(w, b, height));
        out +=
          path(side, fill(p, tone)) +
          path(side, fill(p, "data-shade-far")) +
          path(front, fill(p, tone)) +
          path(front, fill(p, "data-shade-near"));
      }
      out += path(
        face(at(w, b, height), at(x2, b, height), at(x2, y2, height), at(w, y2, height)),
        fill(p, tone),
      );
    }
  return out;
}

/** A year with little in it: a post for each day something was done, taller the more there was. */
export function postsArt(
  p: Palette,
  days: readonly number[],
  o: { width: number; base: number; up: number; end: number },
): string {
  const from = Math.max(0, days.findIndex((v) => v > 0) - 20);
  const span = Math.max(1, days.length - 1 - from);
  const x = (i: number) => 4 + ((o.width - 8) * (i - from)) / span;
  const most = Math.max(1, peak(days));
  const ticks = monthTicks(o.end, days.length)
    .filter((i) => i >= from)
    .map((i) => path(`M${f(x(i))} ${o.base}v5`, stroke(p, "line-strong")))
    .join("");
  const posts = days
    .map((v, i) =>
      v && i >= from
        ? path(
            `M${f(x(i))} ${o.base}V${f(o.base - 16 - Math.sqrt(v / most) * o.up)}`,
            `${stroke(p, "data-amount-5", 3)} stroke-linecap="round"`,
          )
        : "",
    )
    .join("");
  return (
    ticks + posts + path(`M0 ${f(o.base + 0.5)}H${o.width}`, stroke(p, "text-primary", 1, 0.6))
  );
}

/** Two years back to back on one spine; time runs down. */
export function spineArt(
  p: Palette,
  g: Gradients,
  a: readonly number[],
  b: readonly number[],
  o: { width: number; height: number },
): string {
  const layout = layoutBackToBack(
    a,
    b,
    { width: o.width, height: o.height, gap: 2, pad: 100 },
    EVERY_POINT,
  );
  const side = (s: (typeof layout)["left"], spine: number) =>
    path(s.area, `fill="${g.add("amount", spine, s.edge, true)}"`) +
    path(s.line, `stroke="${g.add("crest", spine, s.edge, true)}" stroke-width="1.5"`);
  return (
    side(layout.left, layout.x1) +
    side(layout.right, layout.x2) +
    path(
      `M${f(layout.x1 + 0.5)} 0V${o.height}M${f(layout.x2 - 0.5)} 0V${o.height}`,
      stroke(p, "line-strong"),
    )
  );
}
