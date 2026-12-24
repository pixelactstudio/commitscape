import { land, mono } from "./curve";
import { f1, peak, type Point } from "./math";

export type PeakCommit = {
  id: string;
  title: string;
  /** Milliseconds on the clock of whoever made it. */
  at: number;
  /** Lines it added; null when they are not counted. */
  lines: number | null;
  you?: boolean;
};

const HOUR = 36e5;
const DAY = 864e5;
const HALF = 46;
const SIGMA = 6.4;
const SAMPLES = 41;
const CHAR = 7.2;
const SMALL = 6.2;
const MOST_NAMED = 6;

export const PEAK_STEPS = [HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 4 * DAY];

/** The axis around some commits and now: a little before the first, a little past now, on half hours. */
export function peakRange(times: readonly number[], now: number): readonly [number, number] {
  const first = Math.min(now, ...times);
  const from = Math.floor((first - 0.2 * HOUR) / (HOUR / 2)) * (HOUR / 2);
  const to = Math.ceil((now + 0.3 * HOUR) / HOUR) * HOUR;
  return [from, Math.max(to, from + HOUR)];
}

export type PeakName = { id: string; x: number; y: number; end: boolean; title: string };

export function layoutCommitPeaks(
  commits: readonly PeakCommit[],
  o: { width: number; height: number; from: number; to: number },
) {
  const { width, height: H, from, to } = o;
  const span = Math.max(1, to - from);
  const x = (t: number) => ((t - from) / span) * width;
  const most = peak(
    commits.map((c) => c.lines ?? 1),
    1,
  );
  const scale = (H * (128 / 132)) / most;
  const peaks = commits.map((c) => {
    const at = x(c.at);
    const tall = Math.max(8, (c.lines ?? most / 2) * scale);
    const points: Point[] = Array.from({ length: SAMPLES }, (_, i) => [
      at - HALF + (2 * HALF * i) / (SAMPLES - 1),
      H - tall * Math.exp(-(((i - (SAMPLES - 1) / 2) / SIGMA) ** 2)),
    ]);
    return { id: c.id, x: at, top: H - tall, area: land(points, H), line: mono(points) };
  });
  const step = PEAK_STEPS.find((s) => span / s <= 8) ?? 7 * DAY;
  const marks: number[] = [];
  for (let t = Math.ceil(from / step) * step; t < to; t += step) marks.push(t);

  const names: PeakName[] = [];
  const taken: [number, number, number, number][] = peaks.map((p) => [
    p.x - 12,
    p.top,
    p.x + 12,
    H,
  ]);
  if (commits.length <= MOST_NAMED)
    commits.forEach((c, i) => {
      const p = peaks[i]!;
      const title = c.title.length > 44 ? `${c.title.slice(0, 43)}…` : c.title;
      const w = Math.max(title.length * CHAR, 22 * SMALL);
      const beside = Math.min(p.top - 2, H - 46);
      const tries: PeakName[] = [
        { id: c.id, x: p.x + 26, y: beside, end: false, title },
        { id: c.id, x: p.x - 26, y: beside, end: true, title },
        { id: c.id, x: p.x - 26, y: p.top - 44, end: true, title },
        { id: c.id, x: p.x + 26, y: p.top - 44, end: false, title },
        { id: c.id, x: width - w, y: p.top - 44, end: false, title },
      ];
      for (const name of tries) {
        const left = name.end ? name.x - w : name.x;
        const top = Math.max(0, name.y);
        const box: [number, number, number, number] = [left, top, left + w, top + 36];
        if (left < 0 || left + w > width) continue;
        if (taken.some(([a, b, d, e]) => box[0] < d && box[2] > a && box[1] < e && box[3] > b))
          continue;
        taken.push(box);
        names.push({ ...name, y: top });
        break;
      }
    });

  return {
    peaks,
    names,
    marks,
    step,
    x,
    ticks: peaks.map((p) => `M${f1(p.x)} ${H + 3}v5`).join(""),
    nearest(px: number): number {
      let best = 0;
      peaks.forEach((p, i) => {
        if (Math.abs(p.x - px) < Math.abs(peaks[best]!.x - px)) best = i;
      });
      return best;
    },
  };
}
