import { FEWEST, type Curves } from "./curve";
import { f1, peak, random, type Point } from "./math";

export type Written = {
  year: number;
  /** Lines added that year, when it was counted; without it only what still runs is drawn. */
  added?: number;
  /** Of those, how many are still in the code. */
  left: number;
};

export function layoutErosion(
  years: readonly Written[],
  o: { width: number; height: number; gap: number; widest: number; spread?: boolean },
  { mono }: Curves = FEWEST,
) {
  const n = Math.max(1, years.length);
  const width = Math.min(o.widest, (o.width - o.gap * (n - 1)) / n);
  const gap = o.spread && n > 1 ? (o.width - width * n) / (n - 1) : o.gap;
  const first = o.spread && n === 1 ? (o.width - width) / 2 : 0;
  const top = peak(
    years.map((y) => y.added ?? y.left),
    1,
  );
  const scale = (o.height - 20) / top;
  const rough = random(7);
  return years.map((y, i) => {
    const x = first + i * (width + gap);
    const added = (y.added ?? y.left) * scale;
    const left = Math.max(y.left * scale, y.left ? 1.5 : 0);
    const share = y.added ? y.left / y.added : y.added === undefined ? 1 : 0;
    const edge: Point[] = Array.from({ length: 10 }, (_, j) => [
      x + (width * j) / 9,
      o.height -
        left +
        (j === 0 || j === 9 || share > 0.97
          ? 0
          : (rough() - 0.5) * Math.min(9, (added - left) * 0.5, left * 0.5)),
    ]);
    return {
      year: y.year,
      x,
      width,
      share,
      top: o.height - added,
      outline:
        y.added === undefined
          ? ""
          : `M${f1(x + 0.75)} ${o.height}V${f1(o.height - added + 0.75)}H${f1(x + width - 0.75)}V${o.height}`,
      solid: left ? `${mono(edge)}V${o.height}H${f1(x)}Z` : "",
    };
  });
}
