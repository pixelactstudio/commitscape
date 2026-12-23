import { useMemo } from "react";
import { layoutColumns } from "./columnsLayout";
import { count, dayName, dayOf } from "./format";
import { useArrival, usePointer, useWidth } from "./hooks";
import { clamp, paint } from "./math";
import { Surface, type TipSpec, Words } from "./surface";

export type ColumnsProps = {
  /** Commits in each week, the oldest first. */
  weeks: number[];
  mine?: number[];
  /** The date of the first week's first day. */
  start: string;
  label: string;
  height?: number;
  active?: number | null;
  onHover?: (week: number | null) => void;
  onSelect?: (week: number) => void;
  /** What one unit is, and what several are. */
  noun?: string;
  many?: string;
  /** What a column is called under the pointer. */
  titleOf?: (index: number) => string;
  still?: boolean;
  width?: number;
};

/** One column a week, yours at the bottom: for weeks with too few commits to make a hill. */
export function Columns({
  weeks,
  mine,
  start,
  label,
  height = 56,
  active,
  onHover,
  onSelect,
  noun = "commit",
  many,
  titleOf,
  still,
  width: fallback = 300,
}: ColumnsProps) {
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const layout = useMemo(
    () => layoutColumns(weeks, mine, width, height),
    [weeks, mine, width, height],
  );
  const pointer = usePointer<number>({
    active,
    onHover,
    onSelect,
    hit: (x) => (weeks.length ? layout.week(x) : null),
    step: (current, key) => {
      if (!weeks.length) return null;
      if (current === null) return weeks.length - 1;
      if (key === "Home") return 0;
      if (key === "End") return weeks.length - 1;
      return clamp(
        current + (key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1),
        0,
        weeks.length - 1,
      );
    },
  });
  const week = pointer.current;
  const tip: TipSpec | null =
    week === null
      ? null
      : {
          x: layout.middle(week),
          y: layout.top(week),
          title: titleOf?.(week) ?? `Week of ${dayName(dayOf(start, week * 7))}`,
          rows: [
            {
              name: count(weeks[week] ?? 0, noun, many),
              ...(mine?.[week] ? { value: `${mine[week]} yours` } : {}),
            },
          ],
        };
  if (!weeks.some(Boolean))
    return <Words title={`No ${many ?? `${noun}s`} in this Window`} height={height} />;
  return (
    <Surface box={box} label={label} width={width} height={height} pointer={pointer} tip={tip}>
      <g data-rise={height}>
        <path d={layout.all} fill={paint("data-amount-4")} />
        <path d={layout.yours} fill={paint("data-you")} />
      </g>
      <path d={`M0 ${height - 0.5}H${width}`} stroke={paint("line-strong")} />
      {week !== null ? (
        <rect
          x={layout.middle(week) - 3}
          y={height - 1}
          width={6}
          height={2}
          fill={paint("text-primary")}
        />
      ) : null}
    </Surface>
  );
}
