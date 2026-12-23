import { useId, useMemo } from "react";
import { count, dateMarks, dayName, dayOf, num } from "./format";
import { useArrival, usePointer, useWidth } from "./hooks";
import { clamp, f1, paint } from "./math";
import { DataTable, Label, Ramp, Surface, type TipSpec, Words } from "./surface";
import { layoutTide, type Release } from "./tideLayout";

export type TideProps = {
  /** Commits on each day, the first day first. */
  days: number[];
  start: string;
  releases: Release[];
  label: string;
  height?: number;
  /** Indexes of releases; `releases.length` is what waits. */
  active?: number | null;
  onHover?: (index: number | null) => void;
  onSelect?: (index: number) => void;
  still?: boolean;
  width?: number;
};

/** What waits to be released, rising day by day and falling when a release takes it. */
export function Tide({
  days,
  start,
  releases,
  label,
  height = 130,
  active,
  onHover,
  onSelect,
  still,
  width: fallback = 810,
}: TideProps) {
  const uid = useId();
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const layout = useMemo(
    () => layoutTide(days, releases, { width, height }),
    [days, releases, width, height],
  );
  const last = layout.marks.length;
  const pointer = usePointer<number>({
    active,
    onHover,
    onSelect,
    hit: (x) => (days.length ? layout.at(x) : null),
    step: (current, key) => {
      if (current === null || key === "End") return last;
      if (key === "Home") return 0;
      const by = key === "ArrowLeft" || key === "ArrowDown" ? -1 : 1;
      return clamp(current + by, 0, last);
    },
  });
  const current = pointer.current;
  const mark = current === null ? undefined : layout.marks[current];
  let tip: TipSpec | null = null;
  if (current !== null) {
    tip = mark
      ? {
          x: mark.x,
          y: mark.y,
          title: mark.name,
          rows: [
            {
              name: dayName(dayOf(start, mark.day), true),
              value: count(mark.commits, "commit"),
            },
          ],
        }
      : {
          x: layout.bar.x + 6,
          y: layout.bar.y,
          title: "Waiting for a release",
          rows: [{ name: count(layout.waiting, "commit") }],
        };
  }
  const marks = dateMarks(start, 0, days.length, layout.plot, 40);
  const bar = layout.bar;

  if (!days.some(Boolean)) return <Words title="No commits in this Window" height={height} />;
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
          columns={["Release", "Commits"]}
          rows={[...layout.marks.map((m) => [m.name, m.commits]), ["Waiting", layout.waiting]]}
        />
      }
    >
      <defs>
        <Ramp id={`${uid}a`} ramp="amount" from={height} to={layout.top} />
        <Ramp id={`${uid}e`} ramp="crest" from={height} to={layout.top} />
      </defs>
      {layout.grid.map((g) => (
        <path
          key={g.value}
          d={`M0 ${f1(g.y)}H${f1(layout.plot)}`}
          stroke={paint("line-subtle")}
        />
      ))}
      {marks.map((m) => (
        <path key={m.at} d={`M${f1(layout.x(m.at))} ${height}v5`} stroke={paint("line-strong")} />
      ))}
      <g data-rise={height}>
        <path d={layout.area} fill={`url(#${uid}a)`} />
        <path d={layout.line} fill="none" stroke={`url(#${uid}e)`} strokeWidth={1.5} />
        <path d={layout.stems} stroke={paint("text-primary")} strokeWidth={1.25} />
        {layout.marks.map((m, i) => (
          <circle
            key={m.name}
            cx={m.x}
            cy={m.y}
            r={current === i ? 4.5 : 3}
            fill={paint("text-primary")}
          />
        ))}
        <rect
          x={f1(bar.x)}
          y={f1(bar.y)}
          width={12}
          height={f1(bar.height)}
          rx={1.5}
          fill={paint(current === last ? "data-amount-6" : "data-amount-5")}
        />
      </g>
      <path d={`M0 ${height + 0.5}H${width}`} stroke={paint("line-strong")} />
      {layout.marks.map((m, i) =>
        layout.named.has(i) ? (
          <g key={m.name}>
            <Label
              x={Math.max(34, m.x + (m.x < 30 ? 20 : 4))}
              y={Math.round(m.y - 38)}
              anchor="end"
              kind="label-medium"
              tone="text-primary"
            >
              {m.name}
            </Label>
            <Label
              x={Math.max(34, m.x + (m.x < 30 ? 20 : 4))}
              y={Math.round(m.y - 22)}
              anchor="end"
              tone="text-secondary"
            >
              {num(m.commits)}
            </Label>
          </g>
        ) : null,
      )}
      <Label
        x={Math.round(bar.x)}
        y={Math.round(bar.y - 17)}
        kind="label-medium"
        tone="text-primary"
      >
        {num(layout.waiting)}
      </Label>
      {marks
        .filter((m) => layout.plot - layout.x(m.at) > 24)
        .map((m) => (
          <Label key={m.at} x={Math.round(layout.x(m.at)) + 4} y={height + 7} tone="text-tertiary">
            {m.text}
          </Label>
        ))}
    </Surface>
  );
}
