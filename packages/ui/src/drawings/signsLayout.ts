import { f1, heights, land, mono, peak, spot } from "./math";

export function layoutSign(
  values: readonly number[],
  o: { width: number; height: number; step?: boolean },
) {
  const top = peak(values, 1e-6) * 1.12;
  const scale = (o.height - 6) / top;
  const points = heights(values, 0, o.width, o.height, scale);
  const x = (i: number) => spot(i, values.length, 0, o.width);
  const y = (v: number) => o.height - v * scale;
  let line = mono(points);
  let area = land(points, o.height);
  if (o.step && points.length) {
    line = `M0 ${f1(y(values[0]!))}`;
    for (let i = 1; i < values.length; i++)
      if (values[i] !== values[i - 1])
        line += `H${f1(x(i))}V${f1(y(values[i]!))}`;
    line += `H${o.width}`;
    area = `${line}V${o.height}H0Z`;
  }
  return { line, area, x, y, top: o.height - top * scale };
}
