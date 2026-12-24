import { memo, useId, useMemo } from "react";
import { count, dayName, dayOf, num } from "./format";
import { useArrival, usePointer, useWidth } from "./hooks";
import { lifeScale, thread, weekUnder, type Life, type Thread } from "./lifeLinesLayout";
import { land, mono } from "./curve";
import { clamp, f1, heights, paint, peak } from "./math";
import { Label, Surface, type TipSpec } from "./surface";

export type LifeTarget = { person: string; week?: number };

export type LifeLinesProps = {
  people: Life[];
  /** The date of the first week's first day. */
  start: string;
  label: string;
  /** The scale, from `lifeScale`. Left out, the busiest of these people sets it. */
  max?: number;
  rowHeight?: number;
  /** Week numbers to draw a line at, such as each January. */
  grid?: number[];
  /** The Window, shaded in every row. */
  window?: [number, number];
  beads?: boolean;
  active?: LifeTarget | null;
  onHover?: (target: LifeTarget | null) => void;
  onSelect?: (target: LifeTarget) => void;
  /** A stretch of weeks was dragged across. */
  onWindow?: (from: number, to: number) => void;
  /** Rows of a list that answer on their own are not Tab stops. */
  quiet?: boolean;
  still?: boolean;
  width?: number;
};

const Row = memo(function Row({
  life,
  line,
  width,
  height,
  id,
  dim,
}: {
  life: Life;
  line: Thread | null;
  width: number;
  height: number;
  id: string;
  dim: boolean;
}) {
  if (!line) return null;
  const middle = height / 2;
  const note = life.state && life.state !== "Active" ? life.last : undefined;
  const room = note ? note.length * 6.2 : 0;
  const beside = line.end + 12 + room < width;
  const color = life.you ? "data-you" : "data-amount-4";
  return (
    <g
      style={{
        opacity: dim ? 0.35 : 1,
        transition: "opacity var(--move-quick)",
      }}
    >
      <g data-rise={middle}>
        {line.dot ? (
          <circle cx={line.end} cy={middle} r={3} fill={paint(color)} />
        ) : (
          <>
            <linearGradient
              id={id}
              gradientUnits="userSpaceOnUse"
              x1={line.from}
              x2={Math.max(line.from + 1, line.to)}
              y1={0}
              y2={0}
            >
              {line.stops.map((s, i) => (
                <stop key={i} offset={s.offset} stopColor={paint(s.token)} />
              ))}
            </linearGradient>
            <path d={line.area} fill={`url(#${id})`} />
          </>
        )}
        {line.beads.map((b) => (
          <circle
            key={b.x}
            cx={b.x}
            cy={middle}
            r={b.r}
            fill={paint(life.state === "Gone" ? "text-tertiary" : "data-amount-5")}
          />
        ))}
      </g>
      {life.state === "Gone" ? (
        <circle
          cx={line.end}
          cy={middle}
          r={4}
          fill={paint("surface-sheet")}
          stroke={paint("status-act")}
          strokeWidth={1.75}
        />
      ) : life.state === "Quiet" ? (
        <g>
          <circle
            cx={line.end}
            cy={middle}
            r={4}
            fill={paint("surface-sheet")}
            stroke={paint("status-watch")}
            strokeWidth={1.5}
          />
          <path d={`M${f1(line.end)} ${middle - 4}a4 4 0 0 0 0 8Z`} fill={paint("status-watch")} />
        </g>
      ) : null}
      {note ? (
        <Label
          x={beside ? line.end + 10 : Math.min(line.end + 4, width)}
          y={beside ? middle - 8 : middle - 23}
          anchor={beside ? "start" : "end"}
        >
          {note}
        </Label>
      ) : null}
    </g>
  );
});

/** Who built it, from their first commit to their last: a row a person, so the drawing is the list. */
export function LifeLines({
  people,
  start,
  label,
  max,
  rowHeight = 52,
  grid,
  window: lit,
  beads,
  active,
  onHover,
  onSelect,
  onWindow,
  quiet,
  still,
  width: fallback = 654,
}: LifeLinesProps) {
  const uid = useId();
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const top = useMemo(() => max ?? lifeScale(people), [max, people]);
  const weeks = peak(people.map((p) => p.weeks.length));
  const lines = useMemo(
    () =>
      people.map((p) =>
        thread(p, {
          width,
          height: rowHeight,
          max: top,
          ...(beads ? { beads } : {}),
        }),
      ),
    [people, width, rowHeight, top, beads],
  );
  const ids = people.map((p) => p.id);
  const pointer = usePointer<LifeTarget>({
    active,
    onHover,
    onSelect,
    onBrush:
      onWindow &&
      ((a, b) =>
        onWindow(
          weekUnder(Math.min(a, b), width, weeks),
          weekUnder(Math.max(a, b), width, weeks) + 1,
        )),
    hit: (x, y) => {
      const person = ids[Math.floor(y / rowHeight)];
      return person ? { person, week: weekUnder(x, width, weeks) } : null;
    },
    step: (current, key) => {
      if (!ids.length) return null;
      if (!current) return { person: ids[0]!, week: weeks - 1 };
      let j = Math.max(0, ids.indexOf(current.person));
      let week = current.week ?? weeks - 1;
      if (key === "ArrowUp") j--;
      if (key === "ArrowDown") j++;
      if (key === "ArrowLeft") week--;
      if (key === "ArrowRight") week++;
      if (key === "Home") week = 0;
      if (key === "End") week = weeks - 1;
      return {
        person: ids[clamp(j, 0, ids.length - 1)]!,
        week: clamp(week, 0, weeks - 1),
      };
    },
  });
  const height = people.length * rowHeight;
  const x = (week: number) => (week / Math.max(1, weeks - 1)) * width;
  const current = pointer.current;
  const hot = current ? ids.indexOf(current.person) : -1;
  let tip: TipSpec | null = null;
  let dot: { x: number; y: number } | null = null;
  if (hot >= 0 && current?.week !== undefined) {
    const n = people[hot]!.weeks[current.week] ?? 0;
    dot = { x: x(current.week), y: hot * rowHeight + rowHeight / 2 };
    tip = {
      ...dot,
      title: `${people[hot]!.name}, week of ${dayName(dayOf(start, current.week * 7), true)}`,
      rows: [{ name: count(n, "commit") }],
    };
  }

  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={height}
      {...(quiet ? {} : { pointer })}
      tip={tip}
      overlay={
        pointer.brush ? (
          <div
            className="pointer-events-none absolute top-0 border-x border-line-strong bg-surface-selected opacity-50"
            style={{
              left: Math.min(...pointer.brush),
              width: Math.abs(pointer.brush[1] - pointer.brush[0]),
              height,
            }}
          />
        ) : null
      }
    >
      {lit ? (
        <rect
          x={x(lit[0])}
          y={0}
          width={Math.max(0, x(lit[1] - 1) - x(lit[0]))}
          height={height}
          fill={paint("surface-hover")}
        />
      ) : null}
      {grid?.map((week) => (
        <path key={week} d={`M${f1(x(week))} 0V${height}`} stroke={paint("line-subtle")} />
      ))}
      {people.map((p, i) => (
        <g key={p.id} transform={`translate(0 ${i * rowHeight})`}>
          <Row
            life={p}
            line={lines[i]!}
            width={width}
            height={rowHeight}
            id={`${uid}t${i}`}
            dim={hot >= 0 && hot !== i}
          />
        </g>
      ))}
      {dot ? (
        <circle
          cx={dot.x}
          cy={dot.y}
          r={4}
          fill={paint("text-primary")}
          stroke={paint("surface-sheet")}
          strokeWidth={2}
          pointerEvents="none"
        />
      ) : null}
    </Surface>
  );
}

/** Past sixty people the rest share one band: how many were Active each month. */
export function ActiveBand({
  active,
  label,
  height = 66,
  width: fallback = 400,
}: {
  active: number[];
  label: string;
  height?: number;
  width?: number;
}) {
  const [box, width] = useWidth(fallback);
  const top = peak(active, 1);
  const points = heights(active, 0, width, height - 2, (height - 8) / top);
  return (
    <Surface box={box} label={`${label}, up to ${num(top)}`} width={width} height={height}>
      <path d={land(points, height - 2)} fill={paint("data-amount-3")} />
      <path d={mono(points)} fill="none" stroke={paint("data-amount-5")} strokeWidth={1.5} />
      <path d={`M0 ${height - 1.5}H${width}`} stroke={paint("line-strong")} />
    </Surface>
  );
}
