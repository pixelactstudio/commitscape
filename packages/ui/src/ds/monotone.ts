const at = (n: number) => Math.round(n * 10) / 10;

/** A smooth path through points that never goes past them, so a curve cannot show a value the data does not have. */
export function monotone(points: readonly (readonly [number, number])[]): string {
  const [first] = points;
  if (!first) return "";
  if (points.length < 2) return `M${at(first[0])} ${at(first[1])}`;
  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0] = points[i]!;
    const [x1, y1] = points[i + 1]!;
    dx.push(x1 - x0);
    slope.push((y1 - y0) / (x1 - x0));
  }
  const tangent = points.map((_, i) => {
    if (i === 0) return slope[0]!;
    if (i === points.length - 1) return slope.at(-1)!;
    const a = slope[i - 1]!;
    const b = slope[i]!;
    if (a * b <= 0) return 0;
    const before = dx[i - 1]!;
    const after = dx[i]!;
    return (3 * (before + after)) / ((2 * after + before) / a + (after + 2 * before) / b);
  });
  let path = `M${at(first[0])} ${at(first[1])}`;
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0] = points[i]!;
    const [x1, y1] = points[i + 1]!;
    const third = dx[i]! / 3;
    path += `C${at(x0 + third)} ${at(y0 + tangent[i]! * third)} ${at(x1 - third)} ${at(y1 - tangent[i + 1]! * third)} ${at(x1)} ${at(y1)}`;
  }
  return path;
}

/** The area under a monotone curve of values, between `left` and `right`, standing on `base`. */
export function areaPath(
  values: readonly number[],
  left: number,
  right: number,
  base: number,
  scale: number,
): string {
  const step = (right - left) / Math.max(1, values.length - 1);
  const points = values.map((value, i) => [left + step * i, base - value * scale] as const);
  return `${monotone(points)}L${at(right)} ${at(base)}L${at(left)} ${at(base)}Z`;
}
