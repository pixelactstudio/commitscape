import { f1, peak } from "./math";

export type HotFile = {
  id: string;
  name: string;
  commits: number;
  lines: number;
  state: "Active" | "Quiet" | "Gone";
  you?: boolean;
  /** One that changes most often among them, drawn a little larger. */
  big?: boolean;
};

/** Over this many the dots are small and only four have names. */
export const DENSE = 1000;

const LEFT = 46;
const BOTTOM = 24;
const TOP = 8;

const COMMIT_TICKS = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024];
const WIDE_TICKS = [1, 3, 10, 40, 160, 640, 2560];
const LINE_TICKS = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2000, 4000, 8000, 16000, 32000];

/** Where an axis begins: just under the smallest value drawn, so no value is pressed onto it. */
const below = (values: readonly number[]) => {
  const least = Math.max(
    1,
    values.reduce((a, b) => Math.min(a, b), values[0] ?? 1),
  );
  return Math.min(least * 0.9, least - 0.3);
};

export function layoutHotspots(files: readonly HotFile[], o: { width: number; height: number }) {
  const mostCommits = peak(files.map((f) => f.commits));
  const mostLines = peak(files.map((f) => f.lines));
  const cmax = Math.max(72, mostCommits * 1.12);
  const lmax = Math.max(2500, mostLines * 1.08);
  const cmin = below(files.map((f) => f.commits));
  const lmin = below(files.map((f) => f.lines));
  const plotW = Math.max(1, o.width - LEFT - 8);
  const plotH = Math.max(1, o.height - BOTTOM - TOP);
  const span = (lo: number, hi: number) => Math.log(hi) - Math.log(lo);
  const x = (c: number) =>
    LEFT + ((Math.log(Math.max(cmin, c)) - Math.log(cmin)) / span(cmin, cmax)) * plotW;
  const y = (l: number) =>
    TOP + plotH - ((Math.log(Math.max(lmin, l)) - Math.log(lmin)) / span(lmin, lmax)) * plotH;

  const huge = cmax * lmax > 1e6;
  const levels = huge ? [16000, 64000, 256000, 1024000] : [8000, 16000, 32000, 64000];
  const curve = (v: number) =>
    Array.from({ length: 41 }, (_, i) => {
      const c = Math.exp(Math.log(cmin) + (span(cmin, cmax) * i) / 40);
      return [x(c), Math.max(TOP, Math.min(TOP + plotH, y(v / c)))] as const;
    });
  const path = (points: readonly (readonly [number, number])[]) =>
    points.map(([px, py]) => `${f1(px)} ${f1(py)}`).join("L");
  const bands = levels.map((v) => `M${path(curve(v))}L${LEFT + plotW} ${TOP}L${LEFT} ${TOP}Z`);
  const contours = levels.map((v) => {
    const inside = curve(v).filter(([, py]) => py > TOP && py < TOP + plotH);
    return inside.length > 1 ? `M${path(inside)}` : "";
  });

  const dense = files.length > DENSE;
  const radius = dense ? 1.5 : files.length > 100 ? 2.6 : 3.4;
  const jitter = (f: HotFile) => (((f.lines * 7919) % 100) / 100 - 0.5) * 0.5;
  const ranked = [...files].sort((a, b) => b.commits * b.lines - a.commits * a.lines);
  const dots = ranked.map((f) => ({
    file: f,
    x: x(f.commits + jitter(f)),
    y: y(f.lines),
  }));

  const ticksX = (cmax > 100 ? WIDE_TICKS : COMMIT_TICKS).filter((v) => v <= cmax && v >= cmin);
  const ticksY = LINE_TICKS.filter((v) => v <= lmax && v >= lmin);
  const step = Math.ceil(ticksY.length / 4);

  const labels = placeNames(dots.slice(0, dense ? 4 : 8), dots, {
    left: LEFT,
    right: o.width - 4,
    top: TOP,
    bottom: TOP + plotH,
  });

  return {
    bands,
    contours,
    dots,
    ordered: ranked,
    radius,
    dense,
    labels,
    ticksX: ticksX.map((v) => ({ v, x: x(v) })),
    ticksY: ticksY.filter((_, i) => i % step === 0).map((v) => ({ v, y: y(v) })),
    plot: { x: LEFT, y: TOP, width: plotW, height: plotH },
    nearest(px: number, py: number) {
      let best: HotFile | null = null;
      let away = 12;
      for (const d of dots) {
        const distance = Math.hypot(d.x - px, d.y - py);
        if (distance < away) {
          away = distance;
          best = d.file;
        }
      }
      return best;
    },
  };
}

type Dot = { file: HotFile; x: number; y: number };

/** Each name where it covers the fewest dots and no other name. */
export function placeNames(
  named: readonly Dot[],
  dots: readonly Dot[],
  room: { left: number; right: number; top: number; bottom: number },
): { name: string; x: number; y: number; width: number }[] {
  const used: [number, number, number, number][] = [];
  const out: { name: string; x: number; y: number; width: number }[] = [];
  for (const d of named) {
    const w = d.file.name.length * 6 + 12;
    let best: { score: number; box: [number, number, number, number] } | null = null;
    for (const [dx, dy] of [
      [10, -9],
      [-10 - w, -9],
      [10, 6],
      [-10 - w, 6],
      [10, -22],
      [-10 - w, -22],
      [-w / 2, -27],
      [-w / 2, 11],
      [14, 18],
      [-14 - w, 18],
    ] as const) {
      const box: [number, number, number, number] = [
        d.x + dx,
        d.y + dy,
        d.x + dx + w,
        d.y + dy + 18,
      ];
      if (
        box[0] < room.left + 2 ||
        box[2] > room.right ||
        box[1] < room.top ||
        box[3] > room.bottom
      )
        continue;
      let score = Math.abs(dy + 9) * 0.05;
      for (const o of dots)
        if (o.x > box[0] - 3 && o.x < box[2] + 3 && o.y > box[1] - 3 && o.y < box[3] + 3)
          score += 4;
      for (const u of used)
        if (u[0] < box[2] && u[2] > box[0] && u[1] < box[3] && u[3] > box[1]) score += 1e4;
      if (!best || score < best.score) best = { score, box };
    }
    if (!best || best.score >= 1e4) continue;
    used.push(best.box);
    out.push({ name: d.file.name, x: best.box[0], y: best.box[1], width: w });
  }
  return out;
}
