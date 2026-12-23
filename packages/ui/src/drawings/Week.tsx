import { useId, useMemo } from "react";
import { count, num, WEEKDAYS } from "./format";
import { useArrival, usePointer, useWidth } from "./hooks";
import { clamp, f1, paint } from "./math";
import { DataTable, Label, Ramp, Surface, type TipSpec } from "./surface";
import { layoutWeek } from "./weekLayout";

export type WeekTarget = { day: number; hour: number };

export type WeekProps = {
  /** Seven days from Monday, each with the commits of its 24 hours on the author's own clock. */
  hours: number[][];
  label: string;
  /** The height of the busiest hour, and from one day's line to the next. */
  peak?: number;
  gap?: number;
  /** Hours between the hour marks. */
  every?: number;
  active?: WeekTarget | null;
  onHover?: (target: WeekTarget | null) => void;
  onSelect?: (target: WeekTarget) => void;
  still?: boolean;
  width?: number;
};

const clock = (h: number) => `${String(h).padStart(2, "0")}:00`;
const SIDE = 44;

/** When people work: seven hills over 24 hours, or a mark a commit when there are too few for a hill. */
export function Week({
  hours,
  label,
  peak = 84,
  gap = 40,
  every = 3,
  active,
  onHover,
  onSelect,
  still,
  width: fallback = 680,
}: WeekProps) {
  const uid = useId();
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const plot = Math.max(1, width - SIDE * 2);
  const layout = useMemo(
    () => layoutWeek(hours, { width: plot, peak, gap }),
    [hours, plot, peak, gap],
  );
  const pointer = usePointer<WeekTarget>({
    active,
    onHover,
    onSelect,
    hit: (x, y) => ({ day: layout.day(y), hour: layout.hour(x - SIDE) }),
    step: (current, key) => {
      if (!current) return { day: 0, hour: 9 };
      let { day, hour } = current;
      if (key === "ArrowUp") day--;
      if (key === "ArrowDown") day++;
      if (key === "ArrowLeft") hour--;
      if (key === "ArrowRight") hour++;
      if (key === "Home") hour = 0;
      if (key === "End") hour = 23;
      return { day: clamp(day, 0, 6), hour: clamp(hour, 0, 23) };
    },
  });
  const current = pointer.current;
  const { few, rows, height } = layout;
  const hourX = (h: number) => (plot * h) / 24;
  const ticks = Array.from(
    { length: Math.floor(24 / every) + 1 },
    (_, i) => i * every,
  );
  let tip: TipSpec | null = null;
  if (current)
    tip = {
      x: SIDE + hourX(current.hour + 0.5),
      y: layout.ridge(current.day, current.hour),
      title: `${WEEKDAYS[current.day]}, ${clock(current.hour)} to ${clock(current.hour + 1)}`,
      rows: [{ name: count(hours[current.day]?.[current.hour] ?? 0, "commit") }],
    };

  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={height + 24}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["Day", ...Array.from({ length: 24 }, (_, h) => clock(h))]}
          rows={hours.map((d, i) => [WEEKDAYS[i]!, ...d])}
        />
      }
    >
      <g transform={`translate(${SIDE} 0)`}>
        {ticks.map((h) => (
          <path
            key={h}
            d={`M${f1(hourX(h))} ${few ? 0 : 20}V${height + 4}`}
            stroke={paint("line-subtle")}
          />
        ))}
        <rect
          x={hourX(9)}
          y={few ? 0 : 20}
          width={hourX(9)}
          height={height - (few ? 0 : 20)}
          fill={paint("surface-hover")}
        />
        {rows.map((row, day) => {
          const dim = current && current.day !== day;
          if (few)
            return (
              <g key={day}>
                <path
                  d={`M0 ${row.base + 0.5}H${plot}`}
                  stroke={paint("line-default")}
                />
                {(hours[day] ?? []).flatMap((n, h) =>
                  Array.from({ length: n }, (_, j) => (
                    <rect
                      key={`${h}-${j}`}
                      x={f1(hourX(h + 0.2) + j * 4)}
                      y={row.base - 12}
                      width={3}
                      height={12}
                      rx={1}
                      fill={paint("data-amount-4")}
                    />
                  )),
                )}
              </g>
            );
          return (
            <g
              key={day}
              data-rise={row.base}
              style={{
                opacity: dim ? 0.3 : 1,
                transition: "opacity var(--move-quick)",
              }}
            >
              <defs>
                <Ramp
                  id={`${uid}a${day}`}
                  ramp="amount"
                  from={row.base}
                  to={row.base - peak}
                />
                <Ramp
                  id={`${uid}e${day}`}
                  ramp="crest"
                  from={row.base}
                  to={row.base - peak}
                />
              </defs>
              <path
                d={row.area}
                fill={paint("surface-sheet")}
                fillOpacity={0.55}
              />
              <path d={row.area} fill={`url(#${uid}a${day})`} />
              <path
                d={row.line}
                fill="none"
                stroke={`url(#${uid}e${day})`}
                strokeWidth={1.5}
              />
            </g>
          );
        })}
        {current ? (
          <path
            d={`M${f1(hourX(current.hour + 0.5))} ${few ? 0 : 20}V${height}`}
            stroke={paint("text-primary")}
            pointerEvents="none"
          />
        ) : null}
      </g>
      {rows.map((row, day) => (
        <g key={day}>
          <Label x={0} y={row.base - 14} kind="label-medium">
            {WEEKDAYS[day]!.slice(0, 3)}
          </Label>
          <Label
            x={width}
            y={row.base - 14}
            kind="label-medium"
            tone="text-primary"
            anchor="end"
          >
            {num(row.total)}
          </Label>
        </g>
      ))}
      {ticks
        .filter((h) => h < 24)
        .map((h) => (
          <Label
            key={h}
            x={Math.round(SIDE + hourX(h)) + 4}
            y={height + 8}
            tone="text-tertiary"
          >
            {clock(h)}
          </Label>
        ))}
    </Surface>
  );
}
