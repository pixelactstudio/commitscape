import {
  crest,
  f1,
  hill,
  land,
  lift,
  peak,
  samples,
  type Point,
} from "./math";

const SIGMA = 5;
const STEP = 3;

/** The one scale a column of small hills shares: the highest week of any of them. */
export function smallScale(rows: readonly (readonly number[])[]): number {
  return rows.reduce(
    (top, days) =>
      Math.max(
        top,
        peak(hill(days, samples(0, days.length, STEP), SIGMA)),
      ),
    1,
  );
}

export function layoutSmallHill(
  days: readonly number[],
  o: {
    width: number;
    height: number;
    max: number;
    mine?: readonly number[] | undefined;
    you?: boolean | undefined;
  },
) {
  const base = o.height - 8;
  const at = samples(0, days.length, STEP);
  const x = (day: number) => (day / Math.max(1, days.length - 1)) * o.width;
  const scale = (o.height - 9) / o.max;
  const draw = (series: readonly number[]) => {
    const values = lift(
      hill(series, at, SIGMA).map((v) => Math.min(v, o.max)),
      scale,
    );
    const points: Point[] = at.map((day, i) => [x(day), base - values[i]! * scale]);
    return { values, points };
  };
  const all = draw(days);
  const me = o.mine && !o.you ? draw(o.mine) : null;
  let marks = "";
  let myMarks = "";
  days.forEach((v, day) => {
    if (!v) return;
    const tick = `M${f1(x(day))} ${base + 3}v4`;
    if (o.you || o.mine?.[day]) myMarks += tick;
    else marks += tick;
  });
  return {
    base,
    top: base - o.max * scale,
    area: land(all.points, base),
    line: crest(all.values, all.points),
    mineArea: me ? land(me.points, base) : "",
    mineLine: me ? crest(me.values, me.points, 0.1) : "",
    marks,
    myMarks,
  };
}
