import { land, mono } from "./curve";
import { f1, peak, spot, type Point } from "./math";

export function layoutSign(
  values: readonly (number | null)[],
  o: { width: number; height: number; step?: boolean },
) {
  const top =
    peak(
      values.filter((v) => v !== null),
      1e-6,
    ) * 1.12;
  const scale = (o.height - 6) / top;
  const x = (i: number) => spot(i, values.length, 0, o.width);
  const y = (v: number) => o.height - v * scale;
  const runs: number[][] = [];
  values.forEach((v, i) => {
    if (v === null) return;
    const run = runs.at(-1);
    if (run && run.at(-1) === i - 1) run.push(i);
    else runs.push([i]);
  });
  let line = "";
  let area = "";
  for (const run of runs) {
    const points: Point[] = run.map((i) => [x(i), y(values[i]!)]);
    if (o.step) {
      let path = `M${f1(points[0]![0])} ${f1(points[0]![1])}`;
      for (const i of run.slice(1))
        if (values[i] !== values[i - 1]) path += `H${f1(x(i))}V${f1(y(values[i]!))}`;
      const end = run.at(-1) === values.length - 1 ? o.width : points.at(-1)![0];
      path += `H${f1(end)}`;
      line += path;
      area += `${path}V${o.height}H${f1(points[0]![0])}Z`;
    } else {
      line += mono(points);
      area += land(points, o.height);
    }
  }
  return { line, area, x, y, top: o.height - top * scale };
}
