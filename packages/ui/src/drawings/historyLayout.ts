import { land, mono } from "./curve";
import { clamp, heights, peak, sum } from "./math";

/** Weeks to a point. */
export const BUCKET = 4;

/** The narrowest the Window is drawn, so both ends can be held. */
export const HOLDABLE = 14;

/** Younger than this and all of it is in the Window: nothing to drag. */
export const YOUNGEST = 9;

export function layoutHistory(weeks: number[], width: number, height: number) {
  const points: number[] = [];
  for (let i = 0; i < weeks.length; i += BUCKET) {
    const part = weeks.slice(i, i + BUCKET);
    points.push((sum(part) * BUCKET) / part.length);
  }
  const top = peak(points, 1);
  const line = heights(points, 0, width, height, (height - 5) / top);
  const x = (week: number) => (week / Math.max(1, weeks.length)) * width;
  return {
    area: land(line, height),
    line: mono(line),
    x,
    week: (px: number) => clamp(Math.round((px / width) * weeks.length), 0, weeks.length),
  };
}

export type End = "from" | "to" | "all";

/** Moves an end of the Window, or all of it, by whole weeks, never past the history or each other. */
export function move(
  window: readonly [number, number],
  end: End,
  by: number,
  weeks: number,
): [number, number] {
  const [from, to] = window;
  if (end === "from") return [clamp(from + by, 0, to - 1), to];
  if (end === "to") return [from, clamp(to + by, from + 1, weeks)];
  const shift = clamp(by, -from, weeks - to);
  return [from + shift, to + shift];
}

/** Which part of the Window a press at `px` takes hold of. */
export function grabbed(px: number, x0: number, x1: number): End {
  if (Math.abs(px - x0) <= 10 && Math.abs(px - x0) <= Math.abs(px - x1)) return "from";
  if (Math.abs(px - x1) <= 10) return "to";
  if (px > x0 && px < x1) return "all";
  return px < x0 ? "from" : "to";
}
