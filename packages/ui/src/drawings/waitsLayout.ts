import { f1, peak } from "./math";

export type Waiting = {
  id: string;
  /** How long it has waited. */
  hours: number;
  /** That wait as the page writes it. */
  words?: string;
  mine?: boolean;
  name?: string;
  who?: string;
};

/** Over this many the dots become columns. */
export const DOTS_UNDER = 220;

export const TICKS = [
  ["1 hour", 1],
  ["1 day", 24],
  ["1 week", 168],
  ["1 month", 730],
  ["1 year", 8760],
] as const;

const FIRST = 0.7;

export function layoutWaits(
  items: readonly Waiting[],
  o: { width: number; height: number; max?: number | undefined; dot?: number | undefined },
) {
  const max = o.max ?? Math.max(24 * 400, peak(items.map((i) => i.hours)) * 1.1);
  const lo = Math.log(FIRST);
  const span = Math.log(max) - lo;
  const x = (h: number) => ((Math.log(Math.max(FIRST, h)) - lo) / span) * (o.width - 8) + 4;
  const many = items.length > DOTS_UNDER;
  const bin = many ? 6 : (o.dot ?? 8);
  const n = Math.max(1, Math.floor(o.width / bin));
  const bins: Waiting[][] = Array.from({ length: n }, () => []);
  for (const item of items)
    bins[Math.max(0, Math.min(n - 1, Math.floor(x(item.hours) / bin)))]!.push(item);
  for (const b of bins) b.sort((a, z) => Number(!!z.mine) - Number(!!a.mine) || a.hours - z.hours);
  const tallest = peak(
    bins.map((b) => b.length),
    1,
  );
  const gap = Math.min(many ? 99 : bin, (o.height - 4) / tallest);
  const radius = Math.min(bin * 0.4, gap / 2 - 0.4);

  let mine = "";
  let others = "";
  const spot = new Map<string, { x: number; y: number }>();
  bins.forEach((b, i) => {
    const cx = i * bin + bin / 2;
    if (many) {
      const unit = (o.height - 4) / tallest;
      const me = b.filter((w) => w.mine).length;
      const rest = b.length - me;
      if (me) mine += rect(cx - 2, o.height - me * unit, 4, Math.max(1.5, me * unit));
      if (rest)
        others += rect(
          cx - 2,
          o.height - b.length * unit,
          4,
          Math.max(1.5, rest * unit - (me ? 1 : 0)),
        );
      for (const w of b) spot.set(w.id, { x: cx, y: o.height - b.length * unit });
      return;
    }
    b.forEach((w, k) => {
      const cy = o.height - bin / 2 - k * gap;
      const dot = `M${f1(cx - radius)} ${f1(cy)}a${f1(radius)} ${f1(radius)} 0 1 0 ${f1(radius * 2)} 0a${f1(radius)} ${f1(radius)} 0 1 0 ${f1(-radius * 2)} 0z`;
      if (w.mine) mine += dot;
      else others += dot;
      spot.set(w.id, { x: cx, y: cy });
    });
  });

  return {
    mine,
    others,
    many,
    x,
    max,
    ordered: [...items].sort((a, b) => a.hours - b.hours),
    spot,
    hit(px: number, py: number): Waiting[] {
      const i = Math.max(0, Math.min(n - 1, Math.floor(px / bin)));
      for (const j of [i, i - 1, i + 1]) {
        const b = bins[j];
        if (!b?.length) continue;
        if (many) return b;
        const k = Math.round((o.height - bin / 2 - py) / gap);
        const found = b[Math.max(0, Math.min(b.length - 1, k))];
        if (found) return [found];
      }
      return [];
    },
  };
}

const rect = (x: number, y: number, w: number, h: number): string =>
  `M${f1(x)} ${f1(y)}h${w}v${f1(h)}h${-w}z`;
