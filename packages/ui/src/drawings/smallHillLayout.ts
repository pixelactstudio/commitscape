import { crest, land } from "./curve";
import { f1, hill, lift, peak, rests, samples, type Point } from "./math";

export type Per = "day" | "week" | "month";

/** How far a commit is spread, how often the hill is sampled, and what turns a value into a week's. */
const GRAIN: Record<Per, { sigma: number; step: number; weekly: number }> = {
  day: { sigma: 5, step: 3, weekly: 1 },
  week: { sigma: 0.8, step: 1, weekly: 1 / 7 },
  month: { sigma: 0.5, step: 1, weekly: 1 / 30.44 },
};

const weekly = (values: readonly number[], at: readonly number[], per: Per) => {
  const g = GRAIN[per];
  const heights = hill(values, at, g.sigma);
  return g.weekly === 1 ? heights : heights.map((v) => v * g.weekly);
};

/** The one scale a column of small hills shares: the highest week of any of them. */
export function smallScale(rows: readonly (readonly number[])[], per: Per = "day"): number {
  return rows.reduce(
    (top, days) => Math.max(top, peak(weekly(days, samples(0, days.length, GRAIN[per].step), per))),
    per === "day" ? 1 : 0.1,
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
    per?: Per | undefined;
  },
) {
  const per = o.per ?? "day";
  const base = o.height - 8;
  const at = samples(0, days.length, GRAIN[per].step);
  const x = (day: number) => (day / Math.max(1, days.length - 1)) * o.width;
  const scale = (o.height - 9) / o.max;
  const draw = (series: readonly number[]) => {
    const values = lift(
      weekly(series, at, per).map((v) => Math.min(v, o.max)),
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
    quiet: rests(all.values, all.points, base),
    mineArea: me ? land(me.points, base) : "",
    mineLine: me ? crest(me.values, me.points, 0.1) : "",
    marks,
    myMarks,
  };
}
