import { memo, useId, useMemo } from "react";
import { useArrival, useWidth } from "./hooks";
import { paint, sum } from "./math";
import { layoutSmallHill, smallScale, type Per } from "./smallHillLayout";
import { Ramp, Surface, Words } from "./surface";

export type SmallHillProps = {
  /** Commits on each day, week or month (`per`), the first first. */
  days: number[];
  /** What each value of `days` covers. */
  per?: Per;
  mine?: number[];
  you?: boolean;
  /** The scale of the whole column, from `smallScale`. Left out, the hill has its own. */
  max?: number;
  label: string;
  height?: number;
  /** What stands where there was nothing. */
  empty?: string;
  still?: boolean;
  width?: number;
};

/** The same year in a row of a table, with a mark for every day, so a quiet row still says when. */
export const SmallHill = memo(function SmallHill({
  days,
  per = "day",
  mine,
  you,
  max,
  label,
  height = 44,
  empty = "None in 12 months",
  still,
  width: fallback = 232,
}: SmallHillProps) {
  const uid = useId();
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const own = useMemo(() => max ?? smallScale([days], per), [days, per, max]);
  const layout = useMemo(
    () => layoutSmallHill(days, { width, height, max: own, mine, you, per }),
    [days, width, height, own, mine, you, per],
  );
  if (!sum(days)) return <Words title={empty} height={height} />;
  const { base, top } = layout;
  return (
    <Surface box={box} label={label} width={width} height={height}>
      <defs>
        <Ramp id={`${uid}a`} ramp={you ? "you" : "amount"} from={base} to={top} />
        <Ramp id={`${uid}e`} ramp="crest" from={base} to={top} />
        {layout.mineArea ? <Ramp id={`${uid}m`} ramp="you" from={base} to={top} /> : null}
      </defs>
      <g data-rise={base}>
        <path d={layout.area} fill={`url(#${uid}a)`} />
        {layout.mineArea ? (
          <>
            <path d={layout.mineArea} fill={`url(#${uid}m)`} />
            <path d={layout.mineLine} fill="none" stroke={paint("data-you")} />
          </>
        ) : null}
        <path
          d={layout.line}
          fill="none"
          stroke={you ? paint("data-you") : `url(#${uid}e)`}
          strokeWidth={1.5}
        />
      </g>
      {layout.quiet ? (
        <path
          d={layout.quiet}
          fill="none"
          stroke={paint("line-strong")}
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeDasharray="0.1 4"
        />
      ) : null}
      <path d={layout.marks} stroke={paint("data-amount-4")} />
      <path d={layout.myMarks} stroke={paint("data-you")} />
    </Surface>
  );
});
