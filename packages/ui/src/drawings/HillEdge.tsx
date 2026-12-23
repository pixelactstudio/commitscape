import { useId, useMemo } from "react";
import { mound, ridge, smoothed } from "./land-curves";
import { token } from "./drawing";

export type HillEdgeProps = {
  weeks: readonly number[];
  height: number;
  front?: string;
  back?: string;
  crest?: boolean;
  label?: string;
};

const WIDTH = 1440;
const AMOUNT: readonly [number, string][] = [
  [0, "data-hill-foot"],
  [0.12, "data-hill-low"],
  [0.38, "data-hill-mid"],
  [0.68, "data-hill-high"],
  [1, "data-hill-crest"],
];
const CREST: readonly [number, string][] = [
  [0, "data-amount-4"],
  [0.2, "data-amount-5"],
  [0.6, "data-amount-6"],
  [1, "data-amount-7"],
];

const highest = (values: readonly number[]) => Math.max(1e-9, ...values);

/**
 * The line between two sections of a page: the commits of a repository week by week, as two ridges
 * of land, or one hill lit on its crest. It stretches to any width.
 */
export function HillEdge(props: HillEdgeProps) {
  const { weeks, height, front = "data-amount-1", back = "data-amount-2", crest, label } = props;
  const id = useId();
  const shape = useMemo(() => {
    if (crest) {
      const v = smoothed(smoothed(weeks, 2), 1);
      const unit = (height * 0.88) / highest(v);
      return {
        area: mound(v, 0, WIDTH, height, unit),
        line: ridge(v, 0, WIDTH, height, unit),
        behind: "",
        top: height - highest(v) * unit,
      };
    }
    const near = smoothed(smoothed(weeks, 4), 3);
    const far = smoothed(smoothed(weeks, 9), 7);
    return {
      area: mound(near, 0, WIDTH, height, (height * 0.62) / highest(near)),
      behind: mound(far, 0, WIDTH, height, (height - 6) / highest(far)),
      line: "",
      top: 0,
    };
  }, [weeks, height, crest]);
  const gradient = (name: string, stops: readonly [number, string][]) => (
    <linearGradient
      id={`${id}${name}`}
      gradientUnits="userSpaceOnUse"
      x1="0"
      y1={height}
      x2="0"
      y2={shape.top}
    >
      {stops.map(([at, color]) => (
        <stop key={at} offset={at} style={{ stopColor: token(color) }} />
      ))}
    </linearGradient>
  );
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${height}`}
      width="100%"
      height={height}
      preserveAspectRatio="none"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className="block"
    >
      {crest ? (
        <>
          <defs>
            {gradient("fill", AMOUNT)}
            {gradient("line", CREST)}
          </defs>
          <path d={shape.area} fill={`url(#${id}fill)`} />
          <path
            d={shape.line}
            fill="none"
            stroke={`url(#${id}line)`}
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
          />
        </>
      ) : (
        <>
          <path d={shape.behind} fill={token(back)} />
          <path d={shape.area} fill={token(front)} />
        </>
      )}
    </svg>
  );
}
