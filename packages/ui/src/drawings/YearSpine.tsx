import { useId, useLayoutEffect, useMemo, useState } from "react";
import { count, dateMarks, dayName, dayOf } from "./format";
import { usePointer, useWidth } from "./hooks";
import { clamp, f1, paint, sum } from "./math";
import { layoutSpine, SPINE_WIDTH } from "./spineLayout";
import { DataTable, Label, Ramp, Surface, type TipSpec } from "./surface";

export type YearSpineProps = {
  /** Commits on each day, the oldest first. */
  days: number[];
  /** The ISO date of the first day. */
  start: string;
  /** The days the list beside it shows, first and last, as indexes into `days`. */
  shown?: readonly [number, number] | null;
  label: string;
  /** The height before it is measured. */
  height?: number;
  onSelect?: (day: number) => void;
};

/** A year beside a list, standing upright with today at the top: press a day to jump there. */
export function YearSpine({
  days,
  start,
  shown,
  label,
  height: fallback = 928,
  onSelect,
}: YearSpineProps) {
  const uid = useId();
  const [box] = useWidth(SPINE_WIDTH);
  const [height, setHeight] = useState(fallback);
  useLayoutEffect(() => {
    const el = box.current?.parentElement;
    if (!el) return;
    const read = () => {
      if (el.clientHeight > 0) setHeight(el.clientHeight);
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, [box]);
  const layout = useMemo(() => layoutSpine(days, height), [days, height]);
  const n = days.length;
  const pointer = usePointer<number>({
    onSelect,
    hit: (_, y) => (n ? layout.day(y) : null),
    step: (current, key) => {
      if (!n) return null;
      if (current === null) return shown?.[1] ?? n - 1;
      if (key === "Home") return n - 1;
      if (key === "End") return 0;
      const by = key === "ArrowUp" || key === "ArrowRight" ? 1 : -1;
      return clamp(current + by * (key === "ArrowUp" || key === "ArrowDown" ? 7 : 1), 0, n - 1);
    },
  });
  const day = pointer.current;
  const week = day === null ? 0 : sum(days.slice(Math.max(0, day - 6), day + 1));
  const tip: TipSpec | null =
    day === null
      ? null
      : {
          x: layout.base + 30,
          y: layout.y(day),
          title: dayName(dayOf(start, day), true),
          rows: [
            { name: count(days[day] ?? 0, "commit") },
            { name: `${count(week, "commit")} in the week to then` },
          ],
        };
  const months = dateMarks(start, 0, n, height * 3, 30).filter((m) => m.at < n);
  return (
    <Surface
      box={box}
      label={label}
      width={SPINE_WIDTH}
      height={height}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["Month", "Commits"]}
          rows={monthly(start, days)}
        />
      }
    >
      <defs>
        <Ramp id={`${uid}a`} ramp="amount" from={layout.base} to={SPINE_WIDTH - 8} across />
        <Ramp id={`${uid}e`} ramp="crest" from={layout.base} to={SPINE_WIDTH - 8} across />
      </defs>
      {months.map((m) => (
        <path
          key={m.at}
          d={`M${layout.base - 5} ${f1(layout.y(m.at))}h5`}
          stroke={paint("line-strong")}
        />
      ))}
      <path d={layout.area} fill={`url(#${uid}a)`} />
      <path d={layout.line} fill="none" stroke={`url(#${uid}e)`} strokeWidth={1.5} />
      <path
        d={`M${layout.base - 0.5} ${layout.top}V${layout.bottom}`}
        stroke={paint("line-strong")}
      />
      {months.map((m) => (
        <Label
          key={m.at}
          x={30}
          y={Math.round(layout.y(m.at)) - 18}
          anchor="end"
          tone="text-tertiary"
        >
          {m.text}
        </Label>
      ))}
      {shown ? (
        <rect
          x={layout.base - 6}
          y={f1(layout.y(shown[1]) - 6)}
          width={SPINE_WIDTH - layout.base + 2}
          height={f1(Math.max(12, layout.y(shown[0]) - layout.y(shown[1]) + 12))}
          rx={4}
          fill="none"
          stroke={paint("text-primary")}
          strokeWidth={1.5}
        />
      ) : null}
      {day !== null ? (
        <path
          d={`M${layout.base} ${f1(layout.y(day))}H${SPINE_WIDTH - 4}`}
          stroke={paint("text-primary")}
          pointerEvents="none"
        />
      ) : null}
    </Surface>
  );
}

function monthly(start: string, days: readonly number[]): (string | number)[][] {
  const out = new Map<string, number>();
  days.forEach((n, d) => {
    const date = dayOf(start, d);
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
    out.set(key, (out.get(key) ?? 0) + n);
  });
  return [...out].reverse().map(([k, n]) => [k, n]);
}
