import { FEWEST, type Curves } from "./curve";
import { clamp, hill, peak, samples } from "./math";

/** Both sides of the spine on one scale, widest where the most was done in a week. */
export function layoutBackToBack(
  a: readonly number[],
  b: readonly number[],
  o: { width: number; height: number; gap: number; pad: number },
  { sideways }: Curves = FEWEST,
) {
  const n = Math.max(a.length, b.length);
  const at = samples(0, n, 2);
  const ha = hill(a, at, 5);
  const hb = hill(b, at, 5);
  const x1 = (o.width - o.gap) / 2;
  const x2 = (o.width + o.gap) / 2;
  const scale = (x1 - o.pad) / peak([...ha, ...hb], 0.5);
  const y = (day: number) => (o.height * day) / Math.max(1, n - 1);
  const side = (values: number[], sign: 1 | -1, from: number) => {
    const points = values.map((v, i) => [y(at[i]!), v * sign * scale] as const);
    return {
      ...sideways(points, from, o.height),
      edge: from - sign * peak(values) * scale,
    };
  };
  return {
    left: side(ha, 1, x1),
    right: side(hb, -1, x2),
    x1,
    x2,
    y,
    days: n,
    day: (py: number) => Math.round(clamp(py / o.height, 0, 1) * Math.max(0, n - 1)),
  };
}
