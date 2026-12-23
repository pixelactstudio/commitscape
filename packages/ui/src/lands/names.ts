import type { Project } from "../terrain/camera";
import type { Place } from "../terrain/land";
import type { Box, NameAsk, NameForm, NamePlace } from "../terrain/lettering";

const FEWEST_LETTERS = 8;
const PAD = 8;
const LOOSE = { names: 4, columns: 1 };
const TIGHT = { names: 2, columns: 0 };
const HEIGHTS = [0, -0.15, -0.3, -0.45, -0.6, -0.75, -0.9, -1.05, -1.2, 0.15, 0.3] as const;
const ALONG = [0.5, 0.3, 0.7] as const;
const COLUMN_HALF = 0.92;
const STRAYS = 0.3;

/** A free stretch of water: how wide a name may be there with its middle still under its island. */
type Free = { left: number; right: number; y: number; widest: number };

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

/** How narrow a name may be cut: eight letters and the sign for the rest. */
const leastOf = (a: NameAsk) =>
  a.letters <= FEWEST_LETTERS + 1
    ? Infinity
    : ((a.short[0] - PAD) * (FEWEST_LETTERS + 1)) / a.letters + PAD;

/** The free stretches of water under an island for something of some height, the best spot first. */
function* freeUnder(
  a: NameAsk,
  height: number,
  columns: readonly Box[],
  names: readonly Box[],
  stage: Box,
  gaps: typeof LOOSE,
): Generator<Free> {
  const middle = (a.left + a.right) / 2;
  const stray = (a.right - a.left) * STRAYS;
  for (const lift of HEIGHTS) {
    const y = a.y + lift * height;
    if (y < stage[1] || y + height > stage[3]) continue;
    for (const part of ALONG) {
      const anchor = a.left + (a.right - a.left) * part;
      let [left, , right] = stage;
      const passes = (boxes: readonly Box[], gap: number) =>
        boxes.every((b) => {
          if (b[1] >= y + height + gap || b[3] + gap <= y) return true;
          if (b[2] + gap <= anchor) left = Math.max(left, b[2] + gap);
          else if (b[0] - gap >= anchor) right = Math.min(right, b[0] - gap);
          else return false;
          return true;
        });
      if (passes(columns, gaps.columns) && passes(names, gaps.names) && right > left) {
        const at = clamp((left + right) / 2, middle - stray, middle + stray);
        yield { left, right, y, widest: 2 * Math.min(at - left, right - at) };
      }
    }
  }
}

function placeOf(
  a: NameAsk,
  columns: readonly Box[],
  names: readonly Box[],
  stage: Box,
): NamePlace | null {
  const reach = a.full[1] * 2;
  const close = columns.filter((b) => b[3] > a.y - reach && b[1] < a.y + reach);
  const put = (form: NameForm, free: Free, width: number): NamePlace => ({
    form,
    x: clamp((a.left + a.right - width) / 2, free.left, free.right - width),
    y: free.y,
    width,
  });
  const within = (form: NameForm, gaps: typeof LOOSE): NamePlace | null => {
    const [width, height] = form === "full" ? a.full : a.short;
    if (form !== "cut") {
      for (const free of freeUnder(a, height, close, names, stage, gaps))
        if (free.widest >= width) return put(form, free, width);
      return null;
    }
    let best: Free | null = null;
    for (const free of freeUnder(a, height, close, names, stage, gaps))
      if (!best || free.widest > best.widest) best = free;
    const room = best ? Math.min(width, best.widest) : 0;
    return best && room >= leastOf(a) ? put(form, best, room) : null;
  };
  for (const form of ["full", "short", "cut"] as const) {
    const place = within(form, LOOSE) ?? (a.was === form ? within(form, TIGHT) : null);
    if (place) return place;
  }
  return null;
}

/**
 * Where the names of a small land lie: those that need the reader first, then those of the largest islands. Each is
 * tried in full, then alone in the smaller size, then cut to the water it has, and never lies over a column or another name.
 */
export function placeNames(
  asks: readonly NameAsk[],
  columns: readonly Box[],
  taken: readonly Box[],
  stage: Box,
): Map<string, NamePlace> {
  const out = new Map<string, NamePlace>();
  const names = [...taken];
  const order = [...asks].sort(
    (a, b) => Number(b.first) - Number(a.first) || b.weight - a.weight || (a.key < b.key ? -1 : 1),
  );
  for (const a of order) {
    const place = placeOf(a, columns, names, stage);
    if (!place) continue;
    out.set(a.key, place);
    const height = (place.form === "full" ? a.full : a.short)[1];
    names.push([place.x, place.y, place.x + place.width, place.y + height]);
  }
  return out;
}

/** What the columns of a land cover on the stage, each as a box from its foot to its top. */
export function columnBoxes(
  place: Place,
  height: ArrayLike<number>,
  at: Project,
  cam: { az: number; el: number },
): Box[] {
  const across = [Math.cos(cam.az) * COLUMN_HALF, -Math.sin(cam.az) * COLUMN_HALF] as const;
  const deep = Math.sin(cam.el);
  return Array.from({ length: place.count }, (_, rank): Box => {
    const x = place.x[rank]!;
    const z = place.z[rank]!;
    const tall = Math.max(0, height[rank]!);
    const top = at(x, tall, z);
    const foot = at(x, 0, z);
    const side = at(x + across[0], tall, z + across[1]);
    const half = Math.hypot(side[0] - top[0], side[1] - top[1]);
    return [top[0] - half, top[1] - half * deep, top[0] + half, foot[1] + half * deep];
  });
}
