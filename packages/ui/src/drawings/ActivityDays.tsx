import { useId, useMemo } from "react";
import { layoutActivity } from "./activityLayout";
import { count, dateMarks, dayName, dayOf, short, textWidth } from "./format";
import { useArrival, usePointer, useTween, useWidth } from "./hooks";
import { clamp, f1, paint } from "./math";
import { DataTable, Label, Ramp, Surface, type TipSpec } from "./surface";

export type ActivityDaysProps = {
  /** What was added on each day: lines, commits or people. */
  added: number[];
  /** What was removed, drawn under the line. */
  removed?: number[];
  start: string;
  from?: number;
  to?: number;
  releases?: { day: number; name: string }[];
  /** People who came and went, each on their day. */
  moments?: { day: number; text: string }[];
  /** Words beside a day that removed far more than any other, whose bar is cut. */
  note?: { title: string; detail?: string };
  label: string;
  /** What one unit is. */
  noun?: string;
  /** The height of the largest day added. */
  up?: number;
  active?: number | null;
  onHover?: (day: number | null) => void;
  onSelect?: (day: number) => void;
  still?: boolean;
  width?: number;
};

const TOP = 74;

/** Every day of the Window: what was added above the line and what was removed below it. */
export function ActivityDays({
  added,
  removed,
  start,
  from: fromProp,
  to: toProp,
  releases,
  moments,
  note,
  label,
  noun = "line",
  up = 170,
  active,
  onHover,
  onSelect,
  still,
  width: fallback = 1150,
}: ActivityDaysProps) {
  const uid = useId();
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const top = releases || moments ? TOP : 8;
  const from = clamp(fromProp ?? 0, 0, Math.max(0, added.length - 1));
  const to = clamp(toProp ?? added.length, from, added.length);
  const [tFrom = from, tTo = to] = useTween([from, to], box);
  const layout = useMemo(
    () =>
      layoutActivity(added, removed, {
        width,
        up,
        from: Math.round(tFrom),
        to: Math.round(tTo),
      }),
    [added, removed, width, up, Math.round(tFrom), Math.round(tTo)],
  );
  const pointer = usePointer<number>({
    active,
    onHover,
    onSelect,
    hit: (x) => (x >= 44 ? layout.day(x) : null),
    step: (current, key, shift) => {
      if (current === null) return to - 1;
      if (key === "Home") return from;
      if (key === "End") return to - 1;
      const by =
        (key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : 0) *
          (shift ? 7 : 1) +
        (key === "ArrowUp" ? -7 : key === "ArrowDown" ? 7 : 0);
      return clamp(current + by, from, to - 1);
    },
  });

  const { zero, down, scale, x, plot, cut, bar } = layout;
  const bottom = zero + down + 2;
  const height = bottom + 26;
  const day = pointer.current;
  let tip: TipSpec | null = null;
  if (day !== null && day >= from && day < to)
    tip = {
      x: x(day) + bar / 2,
      y: top + zero - (added[day] ?? 0) * scale,
      title: dayName(dayOf(start, day), true),
      rows: [
        {
          swatch: "data-amount-5",
          name: removed ? "Added" : "",
          value: count(added[day] ?? 0, noun),
        },
        ...(removed
          ? [
              {
                swatch: "data-rest",
                name: "Removed",
                value: count(removed[day] ?? 0, noun),
              },
            ]
          : []),
      ],
    };

  const shownFrom = Math.round(tFrom);
  const marks = dateMarks(start, shownFrom, Math.round(tTo), plot, 30);
  const visible = <T extends { day: number }>(items: T[] | undefined) =>
    (items ?? []).filter((r) => r.day >= from && r.day < to);
  const cutLeft = cut ? cut.x + 22 + textWidth(note?.title ?? "", 7) > width : false;

  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={top + height}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["Month", "Added", ...(removed ? ["Removed"] : [])]}
          rows={monthly(start, added, removed, from, to)}
        />
      }
    >
      <defs>
        <Ramp id={`${uid}c`} ramp="crest" from={top + zero} to={top + zero - up} />
      </defs>
      {visible(releases).map((r) => (
        <path
          key={r.name}
          d={`M${f1(x(r.day))} 18V${top + zero}`}
          stroke={paint("line-default")}
        />
      ))}
      {visible(moments).map((m) => (
        <g key={m.text}>
          <path
            d={`M${f1(x(m.day))} 48V${top + zero}`}
            stroke={paint("text-tertiary")}
            strokeDasharray="1.5 3"
          />
          <circle cx={x(m.day)} cy={46} r={3} fill={paint("text-primary")} />
        </g>
      ))}
      {layout.grid.map((v) => (
        <path
          key={v}
          d={`M44 ${f1(top + zero - v * scale)}H${width}${
            removed && v * scale <= down
              ? `M44 ${f1(top + zero + v * scale)}H${width}`
              : ""
          }`}
          stroke={paint("line-subtle")}
        />
      ))}
      {marks.map((m) => (
        <path
          key={m.at}
          d={`M${f1(x(m.at))} ${top + bottom}v6`}
          stroke={paint("line-strong")}
        />
      ))}
      <g data-rise={top + zero}>
        <path
          d={layout.up}
          transform={`translate(0 ${top})`}
          fill={`url(#${uid}c)`}
        />
        <path
          d={layout.below}
          transform={`translate(0 ${top})`}
          fill={paint("data-rest")}
        />
        {cut ? (
          <g>
            <rect
              x={f1(cut.x - 1)}
              y={top + zero + 1}
              width={f1(bar + 1.4)}
              height={down}
              fill={paint("text-primary")}
            />
            <path
              d={`M${f1(cut.x - 7)} ${top + bottom - 22}l17 -9M${f1(cut.x - 7)} ${top + bottom - 15}l17 -9`}
              stroke={paint("surface-sheet")}
              strokeWidth={3}
            />
          </g>
        ) : null}
      </g>
      <path
        d={`M44 ${top + zero + 0.5}H${width}`}
        stroke={paint("line-strong")}
      />
      {releases ? (
        <Label x={0} y={0} tone="text-tertiary">
          Releases
        </Label>
      ) : null}
      {moments ? (
        <Label x={0} y={38} tone="text-tertiary">
          People
        </Label>
      ) : null}
      {visible(releases).map((r) => (
        <Label
          key={r.name}
          x={Math.min(width, Math.max(44, x(r.day)))}
          y={0}
          anchor={x(r.day) > width - 24 ? "end" : "middle"}
          kind="label-medium"
        >
          {r.name}
        </Label>
      ))}
      {visible(moments)
        .sort((a, b) => a.day - b.day)
        .map((m, i) => (
          <Label
            key={m.text}
            x={i === 0 ? x(m.day) - 8 : x(m.day) + 8}
            y={38}
            anchor={i === 0 ? "end" : "start"}
            tone="text-primary"
          >
            {m.text}
          </Label>
        ))}
      {[
        ...[...layout.grid].reverse(),
        0,
        ...(removed ? layout.grid.filter((v) => v * scale <= down) : []).map(
          (v) => -v,
        ),
      ].map((v) => (
        <Label
          key={v}
          x={0}
          y={Math.round(top + zero - v * scale - 8)}
          tone="text-tertiary"
        >
          {short(Math.abs(v))}
        </Label>
      ))}
      {marks
        .filter((m) => x(m.at) < width - 16)
        .map((m) => (
          <Label
            key={m.at}
            x={Math.round(x(m.at)) + 4}
            y={top + bottom + 8}
            tone="text-tertiary"
          >
            {m.text}
          </Label>
        ))}
      {cut && note ? (
        <g>
          <Label
            x={cutLeft ? cut.x - 22 : cut.x + 28}
            y={top + bottom - 56}
            anchor={cutLeft ? "end" : "start"}
            kind="body-medium"
            tone="text-primary"
          >
            {note.title}
          </Label>
          {note.detail ? (
            <Label
              x={cutLeft ? cut.x - 22 : cut.x + 28}
              y={top + bottom - 36}
              anchor={cutLeft ? "end" : "start"}
              kind="small"
            >
              {note.detail}
            </Label>
          ) : null}
        </g>
      ) : null}
      {tip ? (
        <path
          d={`M${f1(tip.x)} ${top}V${top + bottom}`}
          stroke={paint("text-primary")}
          pointerEvents="none"
        />
      ) : null}
    </Surface>
  );
}

function monthly(
  start: string,
  added: number[],
  removed: number[] | undefined,
  from: number,
  to: number,
): (string | number)[][] {
  const out = new Map<string, [number, number]>();
  for (let d = from; d < to; d++) {
    const date = dayOf(start, d);
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
    const [a, r] = out.get(key) ?? [0, 0];
    out.set(key, [a + (added[d] ?? 0), r + (removed?.[d] ?? 0)]);
  }
  return [...out].map(([k, [a, r]]) =>
    removed ? [k, a, r] : [k, a],
  );
}
