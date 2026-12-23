import { useId, useMemo } from "react";
import { layoutBackToBack } from "./backToBackLayout";
import { dateMarks, dayName, dayOf, num } from "./format";
import { useArrival, usePointer, useWidth } from "./hooks";
import { clamp, f1, paint, sum } from "./math";
import {
  DataTable,
  Label,
  Ramp,
  Surface,
  type RampName,
  type TipSpec,
} from "./surface";

export type Side = {
  name: string;
  /** What was done on each day. */
  days: number[];
  you?: boolean;
};

export type BackToBackProps = {
  left: Side;
  right: Side;
  start: string;
  label: string;
  height?: number;
  /** The room between the two, where the months stand when there is room for them. */
  gap?: number;
  pad?: number;
  active?: number | null;
  onHover?: (day: number | null) => void;
  onSelect?: (day: number) => void;
  still?: boolean;
  width?: number;
};

/** Two people's years on one spine. Time runs down; how far a shape reaches is how much was done that week. */
export function BackToBack({
  left,
  right,
  start,
  label,
  height = 300,
  gap = 52,
  pad = 4,
  active,
  onHover,
  onSelect,
  still,
  width: fallback = 400,
}: BackToBackProps) {
  const uid = useId();
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const layout = useMemo(
    () =>
      layoutBackToBack(left.days, right.days, { width, height, gap, pad }),
    [left.days, right.days, width, height, gap, pad],
  );
  const pointer = usePointer<number>({
    active,
    onHover,
    onSelect,
    hit: (_, y) => (layout.days ? layout.day(y) : null),
    step: (current, key) => {
      const last = layout.days - 1;
      if (current === null || key === "End") return last;
      if (key === "Home") return 0;
      const by = key === "ArrowUp" || key === "ArrowLeft" ? -7 : 7;
      return clamp(current + by, 0, last);
    },
  });
  const day = pointer.current;
  const week = (series: number[], at: number) =>
    sum(series.slice(Math.max(0, at - 3), at + 4));
  const tip: TipSpec | null =
    day === null
      ? null
      : {
          x: width / 2,
          y: layout.y(day),
          title: `Week of ${dayName(dayOf(start, day - 3))}`,
          rows: [left, right].map((s) => ({
            swatch: s.you ? "data-you" : "data-amount-5",
            name: s.name,
            value: num(week(s.days, day)),
          })),
          above: true,
        };
  const marks = dateMarks(start, 0, layout.days, height, 22);
  const sides = [
    { side: left, shape: layout.left, from: layout.x1, id: "l" },
    { side: right, shape: layout.right, from: layout.x2, id: "r" },
  ];

  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={height + 4}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["Person", "Done"]}
          rows={[left, right].map((s) => [s.name, sum(s.days)])}
        />
      }
    >
      {marks.map((m) => (
        <path
          key={m.at}
          d={`M0 ${f1(layout.y(m.at))}H${f1(layout.x1)}M${f1(layout.x2)} ${f1(layout.y(m.at))}H${width}`}
          stroke={paint("line-subtle")}
        />
      ))}
      {sides.map(({ side, shape, from, id }) => {
        const ramp: RampName = side.you ? "you" : "amount";
        return (
          <g key={id}>
            <defs>
              <Ramp
                id={`${uid}${id}`}
                ramp={ramp}
                from={from}
                to={shape.edge}
                across
              />
              <Ramp
                id={`${uid}${id}e`}
                ramp="crest"
                from={from}
                to={shape.edge}
                across
              />
            </defs>
            <path d={shape.area} fill={`url(#${uid}${id})`} />
            <path
              d={shape.line}
              fill="none"
              stroke={side.you ? paint("data-you") : `url(#${uid}${id}e)`}
              strokeWidth={1.5}
            />
          </g>
        );
      })}
      <path
        d={`M${f1(layout.x1 + 0.5)} 0V${height}M${f1(layout.x2 - 0.5)} 0V${height}`}
        stroke={paint("line-strong")}
      />
      {gap > 40
        ? marks.map((m) => (
            <Label
              key={m.at}
              x={width / 2}
              y={Math.round(layout.y(m.at)) - 1}
              anchor="middle"
              tone="text-tertiary"
            >
              {m.text}
            </Label>
          ))
        : null}
      {day !== null ? (
        <path
          d={`M0 ${f1(layout.y(day))}H${width}`}
          stroke={paint("text-primary")}
          pointerEvents="none"
        />
      ) : null}
    </Surface>
  );
}
